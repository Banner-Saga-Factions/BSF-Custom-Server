import { spawnSync } from "child_process";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

// The environment without git's own variables or PR_BODY. Inside the commit hook of a worktree, git
// sets GIT_DIR and GIT_INDEX_FILE; passed on, they would point a throwaway repository's commands at
// the real one and commit into it.
export const cleanEnv = () =>
    Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_") && key !== "PR_BODY"));

// A new git repository in the temp folder, for tests that need real commits. Signing and hooks are
// off, so this machine's git settings cannot change the result. Call remove() in a finally block.
export function throwawayRepo(prefix: string) {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    const env = cleanEnv();
    const git = (...args: string[]) => {
        const settings = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"];
        const run = spawnSync("git", [...settings, "-c", "core.hooksPath=/dev/null", ...args], {
            cwd: dir,
            env,
            encoding: "utf8",
        });
        if (run.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${run.stderr}`);
    };
    const runScript = (script: string, args: string[], cwd = dir) =>
        spawnSync(process.execPath, [script, ...args], { encoding: "utf8", cwd, env });
    const remove = () => rmSync(dir, { recursive: true, force: true });
    return { dir, git, runScript, remove };
}
