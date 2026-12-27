import type { Command } from "./command.ts";
import { broadcast, onConnect } from "./events.ts";

export type Condition = "normal" | "yellow" | "red" | "blue";
export type Mode = "command" | "dictation";

// a question the computer has asked, with the command that takes the answer: for the authorisation code, for a message being
// recorded to someone, or for where to go in a system the ship waits at the edge of
export type Question =
	| { state: "none" }
	| { state: "code"; answer: Command }
	| { state: "recording"; to: string; answer: Command }
	| { state: "destination"; system: string; answer: Command };

// what the computer is doing: the alert condition, taking commands or a personal log, and the question waiting for an answer
export const state: { condition: Condition; mode: Mode; question: Question } = { condition: "normal", mode: "command", question: { state: "none" } };

// when the question waiting goes unanswered
let expiry: ReturnType<typeof setTimeout> | undefined;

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

// the one place the question changes: the one before it ends, a message being recorded telling the interface whether it was sent,
// and the next one waits for its answer until its time runs out
function change(next: Question, answered: boolean, milliseconds: number): void {
	clearTimeout(expiry);
	if (state.question.state === "recording") {
		broadcast({ type: "recording", to: null, sent: answered });
	}
	state.question = next;
	if (next.state === "recording") {
		broadcast({ type: "recording", to: next.to, sent: false });
	}
	if (next.state !== "none") {
		expiry = setTimeout(release, milliseconds);
	}
}

// ask a question, for a time, any before it going unanswered: the next thing said goes first to its command
export function ask(question: Exclude<Question, { state: "none" }>, milliseconds: number): void {
	change(question, false, milliseconds);
}

// the command waiting for an answer
export function asking(): Command | null {
	return state.question.state === "none" ? null : state.question.answer;
}

// stop waiting for an answer, once it is given, or unanswered, as when it is cancelled or its time runs out
export function release(answered: boolean = false): void {
	change({ state: "none" }, answered, 0);
}

// a browser connecting is told the condition and the mode
onConnect(send => {
	send({ type: "condition", condition: state.condition });
	send({ type: "mode", mode: state.mode });
});
