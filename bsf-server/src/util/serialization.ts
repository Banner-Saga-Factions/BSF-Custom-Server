// Packages a player's waiting messages into the one reply the game reads.
//
// The game reads each reply in one piece, and a reply it cannot read is lost with no second
// attempt. So each message is packaged on its own: one that cannot be packaged is left out and
// logged, and every other message still arrives. The log line
// names the message's class and the kind of error, never its content, which may be player text.
// This cannot throw.
export function packageMessages(messages: readonly unknown[], who: string): string {
    const parts: string[] = [];
    for (const message of messages) {
        let text: string | undefined;
        let problem: string | undefined;
        try {
            text = JSON.stringify(message);
            if (text === undefined) problem = "nothing to send";
        } catch (err) {
            problem = err instanceof Error ? err.name : typeof err;
        }
        if (problem !== undefined || text === undefined) {
            console.error(
                `[GAME-POLL] dropped a message for ${who} that could not be packaged: class=${classOf(message)} (${problem})`
            );
            continue;
        }
        parts.push(text);
    }
    return "[" + parts.join(",") + "]";
}

// Read inside a try, so even an object whose `class` cannot be read cannot make this throw.
function classOf(message: unknown): string {
    try {
        const cls =
            message !== null && typeof message === "object" ? (message as { class?: unknown }).class : undefined;
        return typeof cls === "string" ? cls : typeof cls;
    } catch {
        return "unreadable";
    }
}
