import { Request, Response } from "express";

// One cookie's value from the request, or "" when it is not there. Shared by the Discord sign-in
// pages and the account delete page (#412).
export function readCookie(req: Request, name: string): string {
    return (
        (req.headers.cookie ?? "")
            .split(";")
            .map((c) => c.trim())
            .find((c) => c.startsWith(`${name}=`))
            ?.slice(name.length + 1) ?? ""
    );
}

// The plain web pages this server shows in a browser: the Discord sign-in steps (#251) and the
// privacy policy (#377). Moved here from auth/discord.ts so both can use them.

export const escapeHtml = (text: string): string =>
    text.replace(
        /[&<>"']/g,
        (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string
    );

// Every page links the privacy policy at the bottom, except the policy itself.
const POLICY_FOOTER = `<footer><p><a href="/privacy">Privacy policy</a></p></footer>`;

// One plain page for every answer the browser gets. `body` is HTML we wrote; anything that came
// from outside is escaped before it is put in. No scripts, nothing loaded from elsewhere, and
// never shown inside another site's frame, where a hidden page could trick the player into
// pressing Continue.
export function sendPage(
    res: Response,
    status: number,
    title: string,
    body: string,
    opts: { policyLink?: boolean } = {}
): void {
    const footer = opts.policyLink === false ? "" : POLICY_FOOTER;
    res.status(status)
        .set({
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Frame-Options": "DENY",
            "Content-Security-Policy":
                "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
            // The Discord sign-in code is in the address; do not pass it to the next site.
            "Referrer-Policy": "no-referrer",
        })
        .send(
            `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
                `<meta name="viewport" content="width=device-width, initial-scale=1">` +
                `<title>${escapeHtml(title)}</title>` +
                `<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.5}` +
                `.code{font-size:2.5rem;font-weight:bold;letter-spacing:.15em;margin:1rem 0}` +
                `button{font-size:1.1rem;padding:.6rem 1.4rem}` +
                `footer{margin-top:3rem;font-size:.9rem}</style>` +
                `</head><body><h1>${escapeHtml(title)}</h1>${body}${footer}</body></html>`
        );
}
