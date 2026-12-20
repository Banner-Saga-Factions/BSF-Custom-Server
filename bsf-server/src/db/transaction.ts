import type { DatabaseSync, SQLInputValue } from "node:sqlite";

// All-or-nothing database work (#412). Every step inside a transaction lands, or none does.
//
// The work runs without pausing: the database calls here answer at once, and a block that
// tried to wait (an `async` function) would let other requests write in the middle of it. So a
// block that hands back a promise is refused and what it did before its first wait is undone.
// Once the transaction has ended, its steps refuse to run, so anything the block tries after a
// wait fails instead of landing outside the transaction.
//
// Kept apart from connection.ts so tests can run the real begin/commit/undo steps against
// their own in-memory database.

export type TransactionSteps = {
    all<T>(sql: string, params?: SQLInputValue[]): T[];
    get<T>(sql: string, params?: SQLInputValue[]): T | null;
    // Returns how many rows the statement changed.
    run(sql: string, params?: SQLInputValue[]): number;
};

export function runTransaction<T>(db: DatabaseSync, work: (tx: TransactionSteps) => T): T {
    let closed = false;
    const open = (sql: string) => {
        if (closed) throw new Error("runTransaction: the transaction has already ended");
        return db.prepare(sql);
    };
    const tx: TransactionSteps = {
        all: <R>(sql: string, params?: SQLInputValue[]) => open(sql).all(...(params ?? [])) as R[],
        get: <R>(sql: string, params?: SQLInputValue[]) => (open(sql).get(...(params ?? [])) as R) ?? null,
        run: (sql: string, params?: SQLInputValue[]) => Number(open(sql).run(...(params ?? [])).changes),
    };
    // IMMEDIATE takes the write lock at the start, so nothing else can write between our reads
    // and our writes.
    db.exec("BEGIN IMMEDIATE");
    try {
        const result = work(tx);
        if (result instanceof Promise) {
            // The promise is dropped, so mark it handled; the steps it already took are undone
            // below, and any later ones fail because the transaction is closed.
            result.catch(() => {});
            throw new Error("runTransaction: the work must not wait (it returned a promise)");
        }
        db.exec("COMMIT");
        return result;
    } catch (err) {
        try {
            db.exec("ROLLBACK");
        } catch {
            // A failed undo must not hide the error that caused it.
        }
        throw err;
    } finally {
        closed = true;
    }
}
