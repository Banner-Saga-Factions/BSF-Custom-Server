import { sessionHandler, Session } from "./auth/auth";
import { ServerClasses } from "../const";
import { Battle, battleHandler } from "./battle/Battle";
import express from "express";
import { asyncRouter } from "../http/asyncRouter";

export type ChatMessage = {
    class: ServerClasses;
    msg: string;
    room: string;
    user: number;
    username: string;
};

export const ChatRouter = asyncRouter();

ChatRouter.post("/:room/:session_key", express.text(), (req, res) => {
    res.send();
    let session: Session = (req as any).session;
    let msg: ChatMessage = {
        class: ServerClasses.CHAT_MESSAGE,
        msg: req.body,
        room: req.params.room,
        // The in-game account number, as the 2013 server sent (ChatSystem.java) and as the game
        // expects: it marks the sender online in the friends list by this number. A Steam
        // player's user_id is their Steam number, which every other player would see (#377).
        user: session.account_id,
        username: session.display_name,
    };
    if (req.params.room === "global") {
        sessionHandler.getSessions().forEach((session: Session) => {
            session.pushData(msg);
        });
    } else if (session.battle_id) {
        let battle: Battle | undefined = battleHandler.getBattle(session.battle_id);
        if (!battle) return;

        sessionHandler
            .getSessions((s) => {
                return Object.keys(battle?.parties).includes(s.session_key);
            })
            ?.forEach((s) => s.pushData(msg));
    }
});
