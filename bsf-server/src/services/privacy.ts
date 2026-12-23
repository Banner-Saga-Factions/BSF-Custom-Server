import { readFileSync } from "fs";
import { asyncRouter } from "../http/asyncRouter";
import { sendPage } from "./webPage";

// #377: the privacy policy, at /privacy. Anyone can read it, signed in or not, so it is mounted
// outside the session gate in app.ts. The text is a file we wrote, read once at start-up the way
// the leaderboard's baseline is (src/db/leaderboard.ts). Every statement in it is matched to the
// code in docs/privacy-data-map.md: change the two together.

export const PrivacyRouter = asyncRouter();

let policyBody: string | null = null;
try {
    policyBody = readFileSync("./data/privacy-policy.html", "utf-8");
} catch (err) {
    console.error("[PRIVACY] Failed to load data/privacy-policy.html:", err);
}

PrivacyRouter.get("/", (_req, res) => {
    if (policyBody === null) {
        sendPage(res, 503, "Privacy policy", "<p>The privacy policy could not be loaded. Please try again later.</p>", {
            policyLink: false,
        });
        return;
    }
    sendPage(res, 200, "Privacy policy", policyBody, { policyLink: false });
});
