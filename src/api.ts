import type { Deck, Person, Settings } from "../shared/settings.ts";
import type { Focus, PhenomenonView, ShipView, VesselView } from "../shared/view.ts";
import type { Part, Readings } from "../shared/weather.ts";

export type { Settings } from "../shared/settings.ts";
export type { Day, Icon, Part, Readings } from "../shared/weather.ts";

// the ship's name, the stardate it was built, its decks and crew, for its schematic
export type Plan = { name: string; built: string; decks: Deck[]; crew: Person[] };

export type Turn = {
	role: "user" | "assistant";
	content: string;
};

// the tone before a reply: an action carried out, the self-destruct klaxon, or a refusal
export type Confirm = "executed" | "klaxon" | "denied";

// what a reply streams: the actions taken, notice that the code is wanted or that the model is working, the tone before the reply,
// its sentences and their audio, and the whole reply at the end
export type AnswerEvent =
	| { type: "action"; text: string }
	| { type: "secret" }
	| { type: "model" }
	| { type: "confirm"; sound: Confirm }
	| { type: "sentence"; text: string }
	| { type: "audio"; wav: string }
	| { type: "error"; text: string }
	| { type: "done"; reply: string };

export type Condition = "normal" | "yellow" | "red" | "blue";
export type Mode = "command" | "dictation";

export type Track = {
	path: string;
	title: string;
	album: string;
	artist: string;
};

export type Player = {
	queue: Track[];
	index: number;
	status: "playing" | "paused" | "stopped";
};

export type PushEvent =
	| { type: "condition"; condition: Condition }
	| { type: "mode"; mode: Mode }
	| { type: "alert"; kind: "timer" | "reminder"; text: string; wav: string | null }
	| { type: "music"; player: Player }
	| { type: "destruct"; remaining: number | null }
	| { type: "lost"; how: "destroyed" | "captured" }
	| { type: "ship"; ship: Ship }
	| { type: "vessels"; vessels: VesselView[] }
	| { type: "phenomena"; phenomena: PhenomenonView[] }
	| { type: "chart" }
	| { type: "panel"; panel: Panel; focus: Focus | null }
	| { type: "mission"; title: string | null }
	| { type: "comms"; messages: Message[] }
	| { type: "recording"; to: string | null; sent: boolean }
	| { type: "effect"; sound: string }
	| { type: "weather"; readings: Readings; parts: Part[] }
	| { type: "speech"; text: string; wav: string; sound: string | null; voice: string | null; clip: string | null; from: string | null };

// a message received over comms, newest first, with its text only once it has been played
export type Message = { id: number; from: string; text: string | null; received: string; read: boolean };

// what the main panel shows when the computer changes it
export type Panel = "log" | "chart" | "viewscreen" | "missions" | "ship";

export type { ChartFocus, Focus, Layout, PhenomenonView, PlanFocus, Position, Screen, VesselView } from "../shared/view.ts";
export type Ship = ShipView;

// a system on the star chart: its position, power and star, whether a starbase is there, its planets and stations, and its wormholes
// with where each leads
export type Charted = { name: string; x: number; y: number; power: string; star: string; starbase: boolean; planets: { name: string; description: string }[]; stations: string[]; wormholes: { name: string; to: string }[]; description: string };

// the star chart: each power's colour, and each system
export type StarChart = {
	powers: Record<string, string>;
	systems: Charted[];
};

export async function request(url: string, init?: RequestInit): Promise<Response> {
	const response = await fetch(url, init);
	if (response.ok) {
		return response;
	}
	throw new Error((await response.json()).error);
}

// ask a question, yielding each event of the streamed answer as it arrives
export async function* ask(question: string, history: Turn[], speak: boolean, signal: AbortSignal): AsyncGenerator<AnswerEvent> {
	const response = await request("/api/ask", {
		method: "POST",
		signal,
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ question, history, speak })
	});
	let buffer = "";
	for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
		buffer += chunk;
		const lines = buffer.split("\n");
		buffer = lines.pop()!;
		for (const line of lines) {
			yield JSON.parse(line);
		}
	}
}

// tell the computer core the user cancelled, dropping any request waiting for authorisation
export async function cancelRequest(): Promise<void> {
	await request("/api/cancel", { method: "POST" });
}

export async function starChart(): Promise<StarChart> {
	return (await request("/api/starmap")).json();
}

// the missions there are, each with what the list says of it
export type MissionInfo = { title: string; description: string };

export function missionList(): Promise<MissionInfo[]> {
	return request("/api/missions").then(response => response.json());
}

export function shipPlan(): Promise<Plan> {
	return request("/api/plan").then(response => response.json());
}

// the saved settings, and the models the LLM server has
export function loadSettings(): Promise<{ settings: Settings; models: string[] }> {
	return request("/api/setup").then(response => response.json());
}

// save the settings to config.local.json, failing with the reason when they cannot be saved
export function saveSettings(settings: Settings): Promise<void> {
	return request("/api/setup", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(settings)
	}).then(() => undefined);
}

// how long to wait before connecting again to the computer core's events, when the browser has given up on them, in milliseconds
const reconnectAfter = 1000;

// receive events pushed by the computer core: the browser reconnects by itself when the connection drops, but gives up when it is
// answered with an error, as while the computer core restarts, so then connect again
export function listen(onEvent: (event: PushEvent) => void): void {
	const source = new EventSource("/api/events");
	source.addEventListener("message", message => onEvent(JSON.parse(message.data)));
	source.addEventListener("error", () => {
		if (source.readyState === EventSource.CLOSED) {
			setTimeout(() => listen(onEvent), reconnectAfter);
		}
	});
}

// send a command to the music player: a search to play, a queue position, or an action such as pause
export async function music(command: { query: string; shuffle: boolean } | { index: number } | { action: string }): Promise<string> {
	return (await (await request("/api/music", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(command)
	})).json()).result;
}
