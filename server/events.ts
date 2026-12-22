import type { ServerResponse } from "node:http";
import type { Player } from "./music.ts";

export type Condition = "normal" | "yellow" | "red" | "blue";

// what the computer says when the condition changes
const conditionReplies: Record<Condition, string> = { normal: "Standing down.", red: "Red alert.", yellow: "Yellow alert.", blue: "Blue alert." };
export type Mode = "command" | "dictation";

export type Broadcast =
	| { type: "condition"; condition: Condition }
	| { type: "mode"; mode: Mode }
	| { type: "alert"; kind: "timer" | "reminder"; text: string; wav: string | null }
	| { type: "music"; player: Player }
	| { type: "destruct"; remaining: number | null; detonated: boolean };

// browsers listening for pushed events
const clients = new Set<ServerResponse>();
const connectHandlers: (() => void)[] = [];

// the ship's state, sent to each browser as it connects, with the time the self-destruct sequence ends while it runs
export const state: { condition: Condition; mode: Mode; destruct: number | null } = { condition: "normal", mode: "command", destruct: null };

export function broadcast(event: Broadcast): void {
	clients.forEach(res => res.write(`data: ${JSON.stringify(event)}\n\n`));
}

export function connected(): boolean {
	return clients.size > 0;
}

// run a handler whenever a browser connects, such as to deliver alerts that went off with no one listening
export function onConnect(handler: () => void): void {
	connectHandlers.push(handler);
}

// change the alert condition, returning what to say
export function setCondition(condition: Condition): string {
	state.condition = condition;
	broadcast({ type: "condition", condition });
	return conditionReplies[condition];
}

export function setMode(mode: Mode): void {
	state.mode = mode;
	broadcast({ type: "mode", mode });
}

// open a server-sent event stream to a browser
export function subscribe(res: ServerResponse): void {
	res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
	clients.add(res);
	res.on("close", () => clients.delete(res));
	res.write(`data: ${JSON.stringify({ type: "condition", condition: state.condition })}\n\n`);
	res.write(`data: ${JSON.stringify({ type: "mode", mode: state.mode })}\n\n`);
	res.write(`data: ${JSON.stringify({ type: "destruct", remaining: state.destruct === null ? null : state.destruct - Date.now(), detonated: false })}\n\n`);
	connectHandlers.forEach(handler => handler());
}
