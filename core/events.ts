import type { Focus, PhenomenonView, ShipView, VesselView } from "../shared/view.ts";
import type { Part, Readings } from "../shared/weather.ts";
import type { MessageView } from "./comms.ts";

import type { Condition, Mode } from "./state.ts";

// what the main panel of the interface shows when the computer changes it
export type Panel = "log" | "chart" | "viewscreen" | "missions" | "ship";

export type Broadcast =
	| { type: "condition"; condition: Condition }
	| { type: "mode"; mode: Mode }
	| { type: "alert"; kind: "timer" | "reminder"; text: string; wav: ArrayBuffer | null }
	| { type: "destruct"; remaining: number | null }
	| { type: "lost"; how: "destroyed" | "captured" }
	| { type: "ship"; ship: ShipView }
	| { type: "vessels"; vessels: VesselView[] }
	| { type: "phenomena"; phenomena: PhenomenonView[] }
	| { type: "chart" }
	| { type: "respelled"; heard: string; name: string }
	| { type: "settings" }
	| { type: "panel"; panel: Panel; focus: Focus | null }
	| { type: "mission"; title: string | null }
	| { type: "comms"; messages: MessageView[] }
	| { type: "recording"; to: string | null; sent: boolean }
	| { type: "effect"; sound: string }
	| { type: "weather"; readings: Readings; parts: Part[] }
	| { type: "speech"; text: string; wav: ArrayBuffer | null; sound: string | null; voice: string | null; clip: string | null; from: string | null };

// a mission's values and the ship's, such as hull integrity or whether the shields are raised
export type Value = number | boolean | string;

type Send = (event: Broadcast) => void;

// the interface, once it listens for events, and what runs as it starts listening
let listener: Send | null = null;
const connectHandlers: ((send: Send) => void)[] = [];

export function broadcast(event: Broadcast): void {
	listener?.(event);
}

export function connected(): boolean {
	return listener !== null;
}

// run a handler as the interface starts listening, or at once when it already is, with a way to send to it, such as to bring it up to date
export function onConnect(handler: (send: Send) => void): void {
	connectHandlers.push(handler);
	if (listener) {
		handler(listener);
	}
}

// pass events to the interface, bringing it up to date first, until the function returned is called
export function subscribe(send: Send): () => void {
	listener = send;
	connectHandlers.forEach(handler => handler(send));
	return () => {
		listener = null;
	};
}
