import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { command } from "./command.ts";
import config from "./config.ts";
import { broadcast, onConnect } from "./events.ts";
import { push } from "./narrate.ts";
import { keep } from "./speech.ts";

// a message received over comms, in the voice of whoever sent it, kept until it is cleared
export type Message = { id: number; from: string; text: string; voice: string | null; received: string; read: boolean };

// what the browser is sent: the messages, newest first, with the text of only those that have been played
export type MessageView = Omit<Message, "voice" | "text"> & { text: string | null };

const file = path.resolve(import.meta.dirname, "..", config.comms.file);
const messages: Message[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
let saving = Promise.resolve();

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

// a message arrives: the incoming sound plays and it waits to be played, keeping only the most recent
export function receive(from: string, text: string, voice: string | null): void {
	messages.push({ id: (messages.at(-1)?.id ?? 0) + 1, from, text, voice, received: new Date().toISOString(), read: false });
	messages.splice(0, Math.max(0, messages.length - config.comms.keep));
	keep(text, voice ?? "computer");
	broadcast({ type: "effect", sound: "incoming" });
	update();
}

// play a message over the comms channel and mark it read, returning whether there is one by that number
export function playMessage(id: number): boolean {
	const message = messages.find(item => item.id === id);
	if (message) {
		message.read = true;
		push(message.text, null, message.voice, null, message.from);
		update();
	}
	return message !== undefined;
}

export function clearMessages(): void {
	messages.length = 0;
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

// "any messages", "do we have new messages", "check comms"
const check = command("check_messages", said => /^(?:(?:do )?(?:i|we) have |are there )?(?:any )?(?:new )?messages$|^(?:check|any) (?:comms|messages)$/.test(said.words) ? reply => {
	const waiting = unread();
	reply.push(waiting.length ? `${waiting.length} new message${waiting.length === 1 ? "" : "s"}, from ${senders(waiting)}.` : "No new messages.");
} : null);

// "play messages", "read my new messages", "play them", while some are waiting
const playNew = command("play_messages", said => /^(?:play|read)(?: my| new)? (?:message|messages)$|^(?:play|read) (?:it|them)$/.test(said.words) && unread().length ? reply => {
	const waiting = unread();
	reply.push(`Playing ${waiting.length === 1 ? "message" : `${waiting.length} messages`} from ${senders(waiting)}.`);
	waiting.forEach(message => playMessage(message.id));
} : null);

// "replay last message", "play my latest message again", or playing them when none are waiting
const replay = command("replay_message", said => /^(?:replay|play again|repeat|play|read)(?: my)?(?: last| latest)? (?:message|messages)(?: again)?$|^(?:play|read) (?:it|them)$/.test(said.words) ? reply => {
	const last = messages.at(-1);
	if (last) {
		reply.push(`Message from ${last.from}.`);
		playMessage(last.id);
	} else {
		reply.push("There are no messages.");
	}
} : null);

// "show messages", "open comms"
const show = command("show_messages", said => /^(?:show|open|display)(?: my)? (?:messages|comms)$/.test(said.words) ? reply => {
	broadcast({ type: "panel", panel: "comms" });
	reply.push(messages.length ? `${messages.length} message${messages.length === 1 ? "" : "s"}.` : "There are no messages.");
} : null);

// "clear messages", "delete all my messages"
const clear = command("clear_messages", said => /^(?:clear|delete|erase) (?:all )?(?:my )?messages$/.test(said.words) ? reply => {
	clearMessages();
	reply.push("Messages cleared.");
} : null);

export const commsCommands = [check, playNew, replay, show, clear];

onConnect(send => send({ type: "comms", messages: view() }));
