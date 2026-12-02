import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../../src/app";

// #377: the privacy policy page. Its wording is checked against the code by hand, through
// docs/privacy-data-map.md; these tests only check that it is served safely to anyone.
describe("GET /privacy", () => {
    it("shows the policy to someone who is not signed in", async () => {
        const res = await request(app).get("/privacy");
        expect(res.status).toBe(200);
        expect(res.headers["content-type"]).toContain("text/html");
        expect(res.text).toContain("<title>Privacy policy</title>");
        expect(res.text).toContain("Last updated");
    });

    it("cannot be framed by another site and runs no scripts", async () => {
        const res = await request(app).get("/privacy");
        expect(res.headers["x-frame-options"]).toBe("DENY");
        expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
        expect(res.text).not.toMatch(/<script/i);
    });

    it("does not link to itself at the bottom, as the other pages do", async () => {
        const res = await request(app).get("/privacy");
        expect(res.text).not.toContain("<footer>");
    });
});
