import { readFileSync } from "fs";
import { asyncRouter } from "../http/asyncRouter";
import { InstallerRelease, installerProblem } from "../installerRelease";
import { escapeHtml, sendPage } from "./webPage";

// #465: the official download page, at /download. Anyone can read it, signed in or not, so it is
// mounted outside the session gate in app.ts. It is not the older /services/download (download.ts).
// /download/version gives the game the newest setup file's version, from the same details
// (BSF-Client #139).
//
// The installer itself is never served from here, only linked on GitHub: the server gets 1 GB of
// free outbound traffic a month (docs/Deployment.md), and one installer is about 777 MB.

const CLIENT_RELEASES = "https://github.com/Banner-Saga-Factions/BSF-Client/releases";

// The original game's own release. Not ".../latest", which becomes the installer's release once
// that is published.
const ORIGINAL_GAME = `${CLIENT_RELEASES}/tag/client-v1.0.1`;

const TITLE = "Download The Banner Saga Factions";

// The text that is the same before and after the release, read once at start-up like the privacy
// policy. {{INSTALLER}} and {{CHECK_COMMAND}} in it are filled in below.
let template: string | null = null;
try {
    template = readFileSync("./data/download-page.html", "utf-8");
} catch (err) {
    console.error("[DOWNLOAD-PAGE] Failed to load data/download-page.html:", err);
}

const NOT_OUT_YET =
    `<p><strong>The installer is not out yet.</strong> There is nothing to install from this page today. ` +
    `When the installer is released, its name, its fingerprint and the link to it will be here. ` +
    `Until then, a setup file that says it is ours is not.</p>` +
    `<p>The steps below are for when it is out. In them, <code>&lt;file&gt;</code> stands for the setup file.</p>` +
    `<p>You can already play with the original game, set up for the community server. It is a zip file, not an ` +
    `installer, and it needs Steam. Get it from ` +
    `<a href="${ORIGINAL_GAME}">our releases page on GitHub</a>.</p>`;

function installerBlock(release: InstallerRelease): string {
    const file = escapeHtml(release.fileName);
    const link = `${CLIENT_RELEASES}/download/${escapeHtml(release.releaseTag)}/${file}`;
    return (
        `<p><a href="${link}"><strong>Download the installer for Windows</strong></a> (the file is on GitHub)</p>` +
        `<p>Version ${escapeHtml(release.version)}<br>File name: <code>${file}</code></p>` +
        `<p>Fingerprint (SHA-256):<br>` +
        // Capitals, as Get-FileHash prints it. The style lets it wrap on a narrow screen.
        `<code style="overflow-wrap:anywhere">${escapeHtml(release.sha256.toUpperCase())}</code></p>` +
        `<p>What is different, the known faults and the original game are in the ` +
        `<a href="${CLIENT_RELEASES}/tag/${escapeHtml(release.releaseTag)}">release notes</a>.</p>`
    );
}

function pageBody(text: string, release: InstallerRelease | null): string {
    const command = release === null ? "Get-FileHash <file>" : `Get-FileHash "$HOME\\Downloads\\${release.fileName}"`;
    const installer = release === null ? NOT_OUT_YET : installerBlock(release);
    // Functions, because a "$" in a plain replacement text has a special meaning.
    return text.replace("{{INSTALLER}}", () => installer).replace("{{CHECK_COMMAND}}", () => escapeHtml(command));
}

// Details with a mistake in them are never shown: a wrong fingerprint would tell every player that
// a good file is a fake. The page then stays as it was before the release.
function checked(release: InstallerRelease | null): InstallerRelease | null {
    const problem = release === null ? null : installerProblem(release);
    if (problem === null) return release;
    console.error(
        `[DOWNLOAD-PAGE] src/installerRelease.ts: ${problem}. The page says the installer is not out, and /download/version is empty.`
    );
    return null;
}

export function downloadPageRouter(release: InstallerRelease | null) {
    const router = asyncRouter();
    const newest = checked(release);
    const body = template === null ? null : pageBody(template, newest);
    router.get("/", (_req, res) => {
        if (body === null) {
            sendPage(res, 503, TITLE, "<p>This page could not be loaded. Please try again later.</p>");
            return;
        }
        sendPage(res, 200, TITLE, body);
    });
    // The game asks before anyone has signed in. An empty text means no setup file is out.
    router.get("/version", (_req, res) => {
        res.status(200)
            .set({ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" })
            .send(newest === null ? "" : newest.version);
    });
    return router;
}
