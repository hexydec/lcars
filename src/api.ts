import config from "../core/config.ts";
import { subscribe } from "../core/events.ts";
import { missionList as missions } from "../core/mission.ts";
import { respond } from "../core/pipeline.ts";
import { plan } from "../core/plan.ts";
import { readSettings, saveSettings as save } from "../core/settings.ts";
import { chart } from "../core/starmap.ts";
import { release, state, type Question } from "../core/state.ts";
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
	| { type: "audio"; wav: ArrayBuffer }
	| { type: "error"; text: string }
	| { type: "done"; reply: string };

export type Condition = "normal" | "yellow" | "red" | "blue";
export type Mode = "command" | "dictation";


export type PushEvent =
	| { type: "condition"; condition: Condition }
	| { type: "mode"; mode: Mode }
	| { type: "alert"; kind: "timer" | "reminder"; text: string; wav: ArrayBuffer | null }
	| { type: "destruct"; remaining: number | null }
	| { type: "lost"; how: "destroyed" | "captured" }
	| { type: "ship"; ship: Ship }
	| { type: "vessels"; vessels: VesselView[] }
	| { type: "phenomena"; phenomena: PhenomenonView[] }
	| { type: "chart" }
	| { type: "respelled"; heard: string; name: string }
	| { type: "settings" }
	| { type: "panel"; panel: Panel; focus: Focus | null }
	| { type: "mission"; title: string | null }
	| { type: "comms"; messages: Message[] }
	| { type: "recording"; to: string | null; sent: boolean }
	| { type: "effect"; sound: string }
	| { type: "weather"; readings: Readings; parts: Part[] }
	| { type: "speech"; text: string; wav: ArrayBuffer | null; sound: string | null; voice: string | null; clip: string | null; from: string | null };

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

// ask a question, yielding each event of the answer as it comes, with the last few turns of the conversation
export function ask(question: string, history: Turn[], speak: boolean, signal: AbortSignal): AsyncGenerator<AnswerEvent> {
	return respond(history.slice(-config.historyLength), question, speak, signal);
}

// tell the computer core the user cancelled, dropping any request waiting for authorisation
export function cancelRequest(): void {
	release();
}

// what the computer core waits for an answer to: the authorisation code, a message being recorded, or where to go
export function asked(): Question["state"] {
	return state.question.state;
}

export function starChart(): Promise<StarChart> {
	return Promise.resolve(chart());
}

// the missions there are, each with what the list says of it
export type MissionInfo = { title: string; description: string };

export function missionList(): Promise<MissionInfo[]> {
	return missions();
}

export function shipPlan(): Promise<Plan> {
	return Promise.resolve(plan());
}

// the saved settings
export function loadSettings(): Promise<Settings> {
	return Promise.resolve(readSettings());
}

// save the settings, failing with the reason when they cannot be saved
export function saveSettings(settings: Settings): Promise<void> {
	return save(settings).then(error => error ? Promise.reject(new Error(error)) : undefined);
}

// receive the events the computer core pushes, such as the ship's state and speech to play
export function listen(onEvent: (event: PushEvent) => void): void {
	subscribe(onEvent);
}
