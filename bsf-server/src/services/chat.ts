import { sessionHandler, Session } from "./auth/auth";
import { ServerClasses } from "../const";
import { Battle, battleHandler } from "./battle/Battle";
import express from "express";
import { asyncRouter } from "../http/asyncRouter";
import { stripMarkup } from "../util/playerText";

export type ChatMessage = {
    class: ServerClasses;
    msg: string;
    room: string;
    user: number;
    username: string;
};

// The longest line the game lets a player type: the chat boxes in strand_chat.swf and
// battle_chat.swf both cap their text input at 140. Counted like JavaScript's `length` (UTF-16
// units), as Flash counts it.
export const CHAT_MAX_CHARS = 140;

export const ChatRouter = asyncRouter();

ChatRouter.post("/:room/:session_key", express.text(), (req, res) => {
    // Always 200, delivered or not: the game re-sends a refused line every second (Chat.as).
    res.send();
    const session: Session = (req as any).session;
    const room = req.params.room;

    // Text only. A JSON body has already been turned into an object by the app-wide JSON reader,
    // which runs before this route's own text reader. Log why, never the line itself.
    const drop = (reason: string) =>
        console.warn(`[CHAT] dropped a line from account=${session.account_id}: ${reason}`);
    if (typeof req.body !== "string") return drop("not text");
    if (req.body.length > CHAT_MAX_CHARS) return drop(`longer than ${CHAT_MAX_CHARS} characters`);
    const text = stripMarkup(req.body);
    if (!text) return drop("nothing left once markup was removed");

    const msg: ChatMessage = {
        class: ServerClasses.CHAT_MESSAGE,
        msg: text,
        room,
        // The player number, as the game expects (ChatSvc.java:28), not the Steam number.
        user: session.account_id,
        username: session.display_name,
    };
    if (room === "global") {
        sessionHandler.getSessions().forEach((session: Session) => {
            session.pushData(msg);
        });
        return;
    }
    // A battle line goes to the battle only when the room is the sender's own battle: the game
    // sends battle chat to the room named by the battle_id the server gave it (BattleChatHelper.as).
    // Any other room, a friend-lobby line say, reaches nobody.
    if (!session.battle_id || room !== session.battle_id) return drop("not their battle's room");
    const battle: Battle | undefined = battleHandler.getBattle(session.battle_id);
    if (!battle) return;

    sessionHandler
        .getSessions((s) => {
            return Object.keys(battle.parties).includes(s.session_key);
        })
        ?.forEach((s) => s.pushData(msg));
});
