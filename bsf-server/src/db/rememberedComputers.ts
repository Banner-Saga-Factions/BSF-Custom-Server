import crypto from "crypto";
import { inTransaction } from "./connection";

// Computers a Discord player asked us to remember (#397). See
// src/db/migrations/008_remembered_computer.sql.
//
// The game holds a token, "<computer id>.<secret>", and sends it instead of opening the browser.
// Every use replaces the secret. The one before keeps working until the new one is known to have
// arrived (confirmComputer), so a lost reply locks nobody out.
//
// NEVER log a token or either part of it. Only hashes are stored.
//
// Nothing here waits, so the sign-in route can go from an accepted token to a session with no
// other request in between.

export const MAX_COMPUTERS = 10;
export const UNUSED_LIMIT_MS = 90 * 24 * 60 * 60 * 1000;
const CLEANUP_EVERY_MS = 24 * 60 * 60 * 1000;

const TOKEN_RE = /^([0-9a-f]{32})\.([0-9a-f]{64})$/;

// A fast hash is enough: both parts are random, not words a person chose.
const hash = (text: string): string => crypto.createHash("sha256").update(text).digest("hex");
const newSecret = (): string => crypto.randomBytes(32).toString("hex");
const timeText = (ms: number): string => new Date(ms).toISOString();
// A computer last used before this has gone unused for too long.
const oldestAllowed = (now: number): string => timeText(now - UNUSED_LIMIT_MS);

const sameHash = (a: string, b: string | null): boolean =>
    b !== null && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// The token's two parts, or undefined when it is not one.
function readToken(token: unknown): { id: string; secret: string } | undefined {
    const match = typeof token === "string" ? TOKEN_RE.exec(token) : null;
    return match ? { id: match[1], secret: match[2] } : undefined;
}

// Remembers one more computer for this player and returns its token. At the limit, the player's
// computers unused for longest are forgotten to make room.
export function rememberComputer(externalId: string, now: number = Date.now()): string {
    const id = crypto.randomBytes(16).toString("hex");
    const secret = newSecret();
    inTransaction((tx) => {
        tx.run(
            `DELETE FROM remembered_computer WHERE computer_hash IN (
                 SELECT computer_hash FROM remembered_computer WHERE external_id = ?
                  ORDER BY last_used_at DESC LIMIT -1 OFFSET ?)`,
            [externalId, MAX_COMPUTERS - 1]
        );
        tx.run(
            `INSERT INTO remembered_computer
                 (computer_hash, provider, external_id, token_hash, created_at, last_used_at)
             VALUES (?, 'discord', ?, ?, ?, ?)`,
            [hash(id), externalId, hash(secret), timeText(now), timeText(now)]
        );
    });
    return `${id}.${secret}`;
}

// Which reply to wait for; confirmComputer takes it back. Hashes only.
export type ComputerReceipt = { computerHash: string; tokenHash: string };

export type ComputerUse =
    | { externalId: string; accountId: number; username: string; token: string; receipt: ComputerReceipt }
    | { refused: "malformed" | "unknown" | "expired" | "replaced" | "no-account" | "other-provider" };

type StoredComputer = {
    external_id: string;
    token_hash: string;
    previous_token_hash: string | null;
    last_used_at: string;
    provider: string | null;
    account_id: number | null;
    username: string | null;
};

// Why this computer may not sign in, or undefined when it may.
function whyRefused(row: StoredComputer, tokenHash: string, now: number) {
    if (row.last_used_at < oldestAllowed(now)) return "expired" as const;
    // Somebody holds an old copy. We cannot tell which of the two is the player, so neither gets in.
    if (!sameHash(tokenHash, row.token_hash) && !sameHash(tokenHash, row.previous_token_hash)) {
        return "replaced" as const;
    }
    if (row.account_id === null || row.username === null) return "no-account" as const;
    if (row.provider !== "discord") return "other-provider" as const;
    return undefined;
}

// Signs in with a token: says who the player is and gives the computer a new token. Every refusal
// of a computer we know also forgets it.
//
// It only ever reads account_numbers and accounts. Asking accountNumberFor instead would give a
// deleted player a new number (#412).
export function useComputer(token: unknown, now: number = Date.now()): ComputerUse {
    const sent = readToken(token);
    if (!sent) return { refused: "malformed" };
    const computerHash = hash(sent.id);
    const usedHash = hash(sent.secret);
    // Every refusal must RETURN from this block: throwing would undo the DELETE.
    return inTransaction((tx): ComputerUse => {
        const row = tx.get<StoredComputer>(
            `SELECT c.external_id, c.token_hash, c.previous_token_hash, c.last_used_at,
                    n.provider, n.account_id, a.username
               FROM remembered_computer c
               LEFT JOIN account_numbers n ON n.external_id = c.external_id
               LEFT JOIN accounts a ON a.user_id = c.external_id
              WHERE c.computer_hash = ?`,
            [computerHash]
        );
        if (!row) return { refused: "unknown" };
        const refused = whyRefused(row, usedHash, now);
        if (refused) {
            tx.run("DELETE FROM remembered_computer WHERE computer_hash = ?", [computerHash]);
            return { refused };
        }
        const secret = newSecret();
        const tokenHash = hash(secret);
        // The token just used is the one the game holds if this reply is lost.
        tx.run(
            `UPDATE remembered_computer SET token_hash = ?, previous_token_hash = ?, last_used_at = ?
              WHERE computer_hash = ?`,
            [tokenHash, usedHash, timeText(now), computerHash]
        );
        return {
            externalId: row.external_id,
            accountId: Number(row.account_id),
            username: String(row.username),
            token: `${sent.id}.${secret}`,
            receipt: { computerHash, tokenHash },
        };
    });
}

// The game has the token this receipt belongs to, so the one before stops working. Does nothing
// when that token has itself been replaced since.
export function confirmComputer({ computerHash, tokenHash }: ComputerReceipt): void {
    inTransaction((tx) =>
        tx.run("UPDATE remembered_computer SET previous_token_hash = NULL WHERE computer_hash = ? AND token_hash = ?", [
            computerHash,
            tokenHash,
        ])
    );
}

// Forgets the computer this token belongs to, whichever of its tokens it is. Safe to repeat;
// anything that is not a token is ignored.
export function forgetComputer(token: unknown): void {
    const sent = readToken(token);
    if (!sent) return;
    inTransaction((tx) => tx.run("DELETE FROM remembered_computer WHERE computer_hash = ?", [hash(sent.id)]));
}

export type RememberedSignIn = { addedAt: string; lastUsedAt: string };

// This player's remembered computers, the last used first.
export function listComputers(externalId: string): RememberedSignIn[] {
    return inTransaction((tx) =>
        tx.all<RememberedSignIn>(
            `SELECT created_at AS addedAt, last_used_at AS lastUsedAt
               FROM remembered_computer WHERE external_id = ? ORDER BY last_used_at DESC`,
            [externalId]
        )
    );
}

// Forgets all of this player's computers. Returns how many were deleted.
export function forgetAllComputers(externalId: string): number {
    return inTransaction((tx) => tx.run("DELETE FROM remembered_computer WHERE external_id = ?", [externalId]));
}

// Returns how many were deleted.
export function deleteExpiredComputers(now: number = Date.now()): number {
    return inTransaction((tx) =>
        tx.run("DELETE FROM remembered_computer WHERE last_used_at < ?", [oldestAllowed(now)])
    );
}

// Deletes expired computers now and once a day. src/index.ts starts it, so importing this module
// starts no timer. Returns a function that stops it.
export function startExpiredComputerCleanup(): () => void {
    const run = () => {
        try {
            const deleted = deleteExpiredComputers();
            if (deleted > 0) console.log(`[DB] forgot ${deleted} remembered computer(s) unused for 90 days`);
        } catch (err) {
            console.error("[DB] could not delete expired remembered computers:", err);
        }
    };
    run();
    const timer = setInterval(run, CLEANUP_EVERY_MS);
    timer.unref();
    return () => clearInterval(timer);
}
