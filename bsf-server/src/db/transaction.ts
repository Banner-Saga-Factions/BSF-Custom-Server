import type { DatabaseSync, SQLInputValue } from "node:sqlite";

// All-or-nothing database work (#412). Every step inside a transaction lands, or none does.
//
// The work runs without pausing: the database calls here answer at once, and a block that
// tried to wait (an `async` function) would let other requests write in the middle of it. So a
// block that hands back a promise is refused and everything it did is undone.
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
    const tx: TransactionSteps = {
        all: <R>(sql: string, params?: SQLInputValue[]) => db.prepare(sql).all(...(params ?? [])) as R[],
        get: <R>(sql: string, params?: SQLInputValue[]) => (db.prepare(sql).get(...(params ?? [])) as R) ?? null,
        run: (sql: string, params?: SQLInputValue[]) => Number(db.prepare(sql).run(...(params ?? [])).changes),
    };
    // IMMEDIATE takes the write lock at the start, so nothing else can write between our reads
    // and our writes.
    db.exec("BEGIN IMMEDIATE");
    let result: T;
    try {
        result = work(tx);
        if (result instanceof Promise) {
            // The promise is dropped, so mark it handled; its steps are undone below either way.
            result.catch(() => {});
            throw new Error("runTransaction: the work must not wait (it returned a promise)");
        }
    } catch (err) {
        db.exec("ROLLBACK");
        throw err;
    }
    db.exec("COMMIT");
    return result;
}
