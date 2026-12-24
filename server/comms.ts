import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { command } from "./command.ts";
import config from "./config.ts";
import { broadcast, onConnect } from "./events.ts";
import { push } from "./narrate.ts";
import { setViewer } from "./ship/view.ts";
import { keep } from "./speech.ts";

// a message received over comms, in the voice of whoever sent it, kept until it is cleared
export type Message = { id: number; from: string; text: string; voice: string | null; received: string; read: boolean };

// what the browser is sent: the messages, newest first, with the text of only those that have been played
export type MessageView = Omit<Message, "voice" | "text"> & { text: string | null };

const file = path.resolve(import.meta.dirname, "..", config.comms.file);
const messages: Message[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
let saving = Promise.resolve();

// what to do once a message is answered, by its number, such as a mission's next move; not kept between runs
const answers = new Map<number, () => void>();

function view(): MessageView[] {
	return messages.map(({ voice, text, ...message }) => ({ ...message, text: message.read ? text : null })).reverse();
}

// save the messages and send them to the browser
function update(): void {
	const json = JSON.stringify(messages, null, "\t");
	saving = saving.then(async () => {
		await mkdir(path.dirname(file), { recursive: true });
		await writeFile(file, json);
	}).catch((error: Error) => console.error(`Unable to save messages: ${error.message}`));
	broadcast({ type: "comms", messages: view() });
}

// the words the computer announces a message with
export function announcement(from: string): string {
	return `Incoming transmission from ${from}.`;
}

// a message arrives as a hail: the computer announces it, and it waits to be answered, keeping only the most recent, with what to do
// once it is answered
export function receive(from: string, text: string, voice: string | null, answered: () => void = () => {}): void {
	const id = (messages.at(-1)?.id ?? 0) + 1;
	messages.push({ id, from, text, voice, received: new Date().toISOString(), read: false });
	messages.splice(0, Math.max(0, messages.length - config.comms.keep));
	answers.set(id, answered);
	keep(text, voice ?? "computer");
	push(announcement(from), "incoming");
	update();
}

// play a message on the main viewer and mark it read, running what was to be done once it was answered, the first time
export function playMessage(id: number): boolean {
	const message = messages.find(item => item.id === id);
	if (message) {
		message.read = true;
		setViewer(true);
		broadcast({ type: "panel", panel: "viewscreen" });
		push(message.text, null, message.voice, null, message.from);
		answers.get(id)?.();
		answers.delete(id);
		update();
	}
	return message !== undefined;
}

export function clearMessages(): void {
	messages.length = 0;
	answers.clear();
	update();
}

function unread(): Message[] {
	return messages.filter(message => !message.read);
}

// a list of who sent messages, as said: "Admiral Picard and Starfleet Command"
function senders(list: Message[]): string {
	const names = [...new Set(list.map(message => message.from))];
	return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

// answering a hail, "on screen", "answer", "put it through", while one is waiting; it comes before a mission's own commands, so
// "open a channel" answers rather than hails
export const answer = command("answer_hail", said => /^(?:on screen|onscreen|put (?:it|him|her|them) (?:on screen|through)|answer(?: it| hail| them| him| her)?|open (?:a )?channel|respond|accept(?: hail| transmission)?)$/.test(said.words) && unread().length ? reply => {
	reply.push("On screen.");
	unread().forEach(message => playMessage(message.id));
} : null);

// "any messages", "do we have new messages", "check comms"
const check = command("check_messages", said => /^(?:(?:do )?(?:i|we) have |are there )?(?:any )?(?:new )?messages$|^(?:check|any) (?:comms|messages)$/.test(said.words) ? reply => {
	const waiting = unread();
	reply.push(waiting.length ? `${waiting.length} transmission${waiting.length === 1 ? "" : "s"} waiting, from ${senders(waiting)}.` : "No new messages.");
} : null);

// "replay last message", "play my latest message again", "play messages", playing the newest again when none are waiting
const replay = command("replay_message", said => /^(?:replay|play again|repeat|play|read)(?: my)?(?: last| latest| new)? (?:message|messages|transmission)(?: again)?$|^(?:play|read) (?:it|them)$/.test(said.words) ? reply => {
	const waiting = unread();
	const last = messages.at(-1);
	if (waiting.length) {
		reply.push("On screen.");
		waiting.forEach(message => playMessage(message.id));
	} else if (last) {
		reply.push(`Message from ${last.from}.`);
		playMessage(last.id);
	} else {
		reply.push("There are no messages.");
	}
} : null);

// "clear messages", "delete all my messages"
const clear = command("clear_messages", said => /^(?:clear|delete|erase) (?:all )?(?:my )?messages$/.test(said.words) ? reply => {
	clearMessages();
	reply.push("Messages cleared.");
} : null);

export const commsCommands = [check, replay, clear];

onConnect(send => send({ type: "comms", messages: view() }));
