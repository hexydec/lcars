import type { ServerResponse } from "node:http";
import type { Focus, PhenomenonView, ShipView, VesselView } from "../shared/view.ts";
import type { Part, Readings } from "../shared/weather.ts";
import type { MessageView } from "./comms.ts";
import type { Player } from "./music.ts";
import type { Condition, Mode } from "./state.ts";

// what the main panel of the interface shows when the computer changes it
export type Panel = "log" | "chart" | "viewscreen" | "missions" | "ship";

export type Broadcast =
	| { type: "condition"; condition: Condition }
	| { type: "mode"; mode: Mode }
	| { type: "alert"; kind: "timer" | "reminder"; text: string; wav: string | null }
	| { type: "music"; player: Player }
	| { type: "destruct"; remaining: number | null }
	| { type: "lost"; how: "destroyed" | "captured" }
	| { type: "ship"; ship: ShipView }
	| { type: "vessels"; vessels: VesselView[] }
	| { type: "phenomena"; phenomena: PhenomenonView[] }
	| { type: "chart" }
	| { type: "panel"; panel: Panel; focus: Focus | null }
	| { type: "mission"; title: string | null }
	| { type: "comms"; messages: MessageView[] }
	| { type: "recording"; to: string | null; sent: boolean }
	| { type: "effect"; sound: string }
	| { type: "weather"; readings: Readings; parts: Part[] }
	| { type: "speech"; text: string; wav: string; sound: string | null; voice: string | null; clip: string | null; from: string | null };

// a mission's values and the ship's, such as hull integrity or whether the shields are raised
export type Value = number | boolean | string;

type Send = (event: Broadcast) => void;

// browsers listening for pushed events
const clients = new Set<ServerResponse>();
const connectHandlers: ((send: Send) => void)[] = [];

function write(res: ServerResponse, event: Broadcast): void {
	res.write(`data: ${JSON.stringify(event)}\n\n`);
}

export function broadcast(event: Broadcast): void {
	clients.forEach(res => write(res, event));
}

export function connected(): boolean {
	return clients.size > 0;
}

// run a handler whenever a browser connects, with a way to send to that browser alone, such as to bring it up to date
export function onConnect(handler: (send: Send) => void): void {
	connectHandlers.push(handler);
}

// open a server-sent event stream to a browser
// how soon the browser connects again when the stream drops, as when the computer core restarts, in milliseconds
const retry = 1000;

export function subscribe(res: ServerResponse): void {
	res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
	res.write(`retry: ${retry}

`);
	clients.add(res);
	res.on("close", () => clients.delete(res));
	connectHandlers.forEach(handler => handler(event => write(res, event)));
}
