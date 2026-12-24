import type { Command } from "./command.ts";
import { broadcast, onConnect } from "./events.ts";

export type Condition = "normal" | "yellow" | "red" | "blue";
export type Mode = "command" | "dictation";

// a question the computer has asked, such as for the authorisation code: the command that takes the answer, until a time
type Prompt = { command: Command; until: number };

// what the computer is doing: the alert condition, taking commands or a personal log, when the self-destruct sequence ends
// while it runs, and the question waiting for an answer
export const state: { condition: Condition; mode: Mode; destruct: number | null; prompt: Prompt | null } = { condition: "normal", mode: "command", destruct: null, prompt: null };

// what the computer says when the condition changes
export const conditionReplies: Record<Condition, string> = { normal: "Standing down.", red: "Red alert.", yellow: "Yellow alert.", blue: "Blue alert." };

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

// start the self-destruct countdown, ending at a time, or stop it
export function setDestruct(ends: number | null): void {
	state.destruct = ends;
	broadcast({ type: "destruct", remaining: ends === null ? null : ends - Date.now(), detonated: false });
}

// ask a question: the next thing said goes first to the command given, for a time
export function ask(command: Command, milliseconds: number): void {
	state.prompt = { command, until: Date.now() + milliseconds };
}

// the command waiting for an answer, while there is time
export function asking(): Command | null {
	return state.prompt && Date.now() < state.prompt.until ? state.prompt.command : null;
}

// stop waiting for an answer
export function release(): void {
	state.prompt = null;
}

// a browser connecting is told the condition, the mode and any countdown
onConnect(send => {
	send({ type: "condition", condition: state.condition });
	send({ type: "mode", mode: state.mode });
	send({ type: "destruct", remaining: state.destruct === null ? null : state.destruct - Date.now(), detonated: false });
});
