import { describe, it, expect, vi, afterEach } from "vitest";
import express from "express";
import request from "supertest";
import app from "../../src/app";
import { INSTALLER, installerProblem, InstallerRelease } from "../../src/installerRelease";
import { downloadPageRouter } from "../../src/services/downloadPage";

// #465: the official download page. It has two states, before and after the installer is
// published, and both are checked here whatever src/installerRelease.ts holds today, so filling
// that file in at release time breaks no test.

// Made up: no such release or file exists.
const EXAMPLE: InstallerRelease = {
    releaseTag: "client-v9.8",
    fileName: "BSF-Client-Setup-9.8.7.exe",
    version: "9.8.7",
    sha256: "0123456789abcdef".repeat(4),
};

function pageFor(release: InstallerRelease | null) {
    const server = express();
    server.use("/download", downloadPageRouter(release));
    return request(server).get("/download");
}

// BSF-Client #139: the game asks this at launch, to learn whether a newer setup file is out.
function versionFor(release: InstallerRelease | null) {
    const server = express();
    server.use("/download", downloadPageRouter(release));
    return request(server).get("/download/version");
}

// Every address the page links to.
const linksIn = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);

afterEach(() => {
    vi.restoreAllMocks();
});

describe("GET /download on the real server", () => {
    it("shows the page to someone who is not signed in", async () => {
        const res = await request(app).get("/download");
        expect(res.status).toBe(200);
        expect(res.headers["content-type"]).toContain("text/html");
        expect(res.text).toContain("official download page");
        expect(res.text).toContain('<a href="/privacy">');
    });

    it("stays small and loads nothing else, because the server pays for what it sends", async () => {
        const res = await request(app).get("/download");
        expect(res.status).toBe(200);
        expect(Buffer.byteLength(res.text)).toBeLessThan(10_000);
        expect(res.text).not.toMatch(/<(script|img|link|iframe|video)\b|@import|url\(/i);
    });

    it("has details that pass the checks, or none yet", () => {
        expect(INSTALLER === null ? null : installerProblem(INSTALLER)).toBeNull();
    });
});

describe("GET /download/version, the newest setup file's version (BSF-Client #139)", () => {
    it("answers the version and nothing else, as plain text that is not stored", async () => {
        const res = await versionFor(EXAMPLE);
        expect(res.status).toBe(200);
        expect(res.headers["content-type"]).toBe("text/plain; charset=utf-8");
        expect(res.headers["cache-control"]).toBe("no-store");
        expect(res.text).toBe("9.8.7");
    });

    it("answers an empty text while no installer is out", async () => {
        const res = await versionFor(null);
        expect(res.status).toBe(200);
        expect(res.headers["content-type"]).toBe("text/plain; charset=utf-8");
        expect(res.text).toBe("");
    });

    it("answers someone who is not signed in on the real server", async () => {
        const res = await request(app).get("/download/version");
        expect(res.status).toBe(200);
        expect(res.text).toBe(INSTALLER?.version ?? "");
    });

    it("gives the same version as the page", async () => {
        const page = await pageFor(EXAMPLE);
        const version = (await versionFor(EXAMPLE)).text;
        expect(page.text).toContain(`Version ${version}<br>`);
    });

    it("still answers when the page's text file could not be read", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.resetModules();
        vi.doMock("fs", async (importOriginal) => {
            const real = await importOriginal<typeof import("fs")>();
            const readFileSync = () => {
                throw new Error("made up: the file is missing");
            };
            return { ...real, default: { ...real, readFileSync }, readFileSync };
        });
        try {
            const { downloadPageRouter: withoutText } = await import("../../src/services/downloadPage");
            const server = express();
            server.use("/download", withoutText(EXAMPLE));
            expect((await request(server).get("/download")).status).toBe(503);
            const res = await request(server).get("/download/version");
            expect(res.status).toBe(200);
            expect(res.text).toBe("9.8.7");
        } finally {
            vi.doUnmock("fs");
            vi.resetModules();
        }
    });
});

describe("The download page before the installer is out", () => {
    it("says so plainly, and shows no file name, fingerprint or file link", async () => {
        const res = await pageFor(null);
        expect(res.status).toBe(200);
        expect(res.text).toContain("The installer is not out yet");
        expect(res.text).not.toMatch(/\.exe/i);
        expect(res.text).not.toMatch(/[0-9a-f]{64}/i);
        expect(linksIn(res.text).filter((href) => href.includes("/releases/download/"))).toEqual([]);
    });

    it("says the steps below are for later, and that <file> stands for something", async () => {
        const res = await pageFor(null);
        expect(res.text).toContain("The steps below are for when it is out");
        expect(res.text).toContain("<code>&lt;file&gt;</code> stands for");
    });

    // "Latest" becomes the installer's own release once that is published.
    it("links the original game's own release, not whichever is the latest", async () => {
        const res = await pageFor(null);
        expect(linksIn(res.text).filter((href) => href.includes("/BSF-Client/releases"))).toEqual([
            "https://github.com/Banner-Saga-Factions/BSF-Client/releases/tag/client-v1.0.1",
        ]);
    });

    it("already explains the fingerprint check and the Windows warning", async () => {
        const res = await pageFor(null);
        expect(res.text).toContain("Get-FileHash &lt;file&gt;");
        expect(res.text).toContain("Windows protected your PC");
        expect(res.text).toContain("Run anyway");
        expect(res.text).not.toContain("{{");
    });
});

describe("The download page once the installer is out", () => {
    it("shows the file's name, version and fingerprint as its own text", async () => {
        const res = await pageFor(EXAMPLE);
        expect(res.status).toBe(200);
        const text = res.text.replace(/<[^>]*>/g, "");
        expect(text).toContain(EXAMPLE.fileName);
        expect(text).toContain("Version 9.8.7");
        // Capitals, as Get-FileHash prints it.
        expect(text).toContain(EXAMPLE.sha256.toUpperCase());
        expect(res.text).not.toContain("not out yet");
        expect(res.text).not.toContain("The steps below are for when it is out");
        expect(res.text).not.toContain("{{");
    });

    it("links the installer on GitHub's releases, never on this server", async () => {
        const res = await pageFor(EXAMPLE);
        const installerLinks = linksIn(res.text).filter((href) => href.endsWith(".exe"));
        expect(installerLinks).toEqual([
            "https://github.com/Banner-Saga-Factions/BSF-Client/releases/download/client-v9.8/BSF-Client-Setup-9.8.7.exe",
        ]);
    });

    // The notes hold the known faults and the link to the original game, which this page leaves out.
    it("links the release notes of the same release", async () => {
        const res = await pageFor(EXAMPLE);
        expect(linksIn(res.text)).toContain(
            "https://github.com/Banner-Saga-Factions/BSF-Client/releases/tag/client-v9.8"
        );
    });

    it("gives the check command with the real file name in it", async () => {
        const res = await pageFor(EXAMPLE);
        expect(res.text).toContain("Get-FileHash &quot;$HOME\\Downloads\\BSF-Client-Setup-9.8.7.exe&quot;");
    });
});

describe("Installer details with a mistake in them", () => {
    it.each([
        ["a fingerprint one character short", { sha256: EXAMPLE.sha256.slice(1) }],
        ["a fingerprint one character long", { sha256: EXAMPLE.sha256 + "0" }],
        ["a fingerprint with a letter that is not hex", { sha256: "g" + EXAMPLE.sha256.slice(1) }],
        ["a fingerprint with a line break after it", { sha256: EXAMPLE.sha256 + "\n" }],
        ["no fingerprint", { sha256: "" }],
        ["a file name for another version", { fileName: "BSF-Client-Setup-9.8.6.exe" }],
        ["a file name with a folder in it", { fileName: "../BSF-Client-Setup-9.8.7.exe" }],
        ["a version that is not three numbers", { version: "9.8" }],
        ["a release tag that is not a client release", { releaseTag: "latest" }],
    ])("%s is refused: the page stays not out, and the log says why", async (_name, mistake) => {
        const logged = vi.spyOn(console, "error").mockImplementation(() => {});
        const bad = { ...EXAMPLE, ...mistake };
        expect(installerProblem(bad)).not.toBeNull();
        const res = await pageFor(bad);
        expect(res.text).toContain("The installer is not out yet");
        expect(res.text).not.toContain(".exe");
        expect(logged).toHaveBeenCalledWith(expect.stringContaining("[DOWNLOAD-PAGE]"));
        const version = await versionFor(bad);
        expect(version.status).toBe(200);
        expect(version.text).toBe("");
    });

    it("the example the mistakes are made from is itself accepted", () => {
        expect(installerProblem(EXAMPLE)).toBeNull();
    });
});
