import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { command, replies, type Said } from "./command.ts";
import config from "./config.ts";
import { broadcast, onConnect } from "./events.ts";
import { push } from "./narrate.ts";
import { offlineList } from "./ship/damage.ts";
import { online } from "./ship/model.ts";
import { setViewer } from "./ship/view.ts";
import { keep } from "./speech.ts";
import { ask, asking, release } from "./state.ts";
import { cancels } from "./words.ts";

// a message received over comms, in the voice of whoever sent it or as an audio clip, kept until it is cleared
export type Message = { id: number; from: string; text: string; voice: string | null; clip: string | null; received: string; read: boolean };

// what the browser is sent: the messages, newest first, with the text of only those that have been played
export type MessageView = Omit<Message, "voice" | "clip" | "text"> & { text: string | null };

const file = path.resolve(import.meta.dirname, "..", config.comms.file);
const messages: Message[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
let saving = Promise.resolve();

// what to do once a message is answered, by its number, such as a mission's next move; not kept between runs
const answers = new Map<number, () => void>();

// how long the computer waits for a message to be said, once it is recording one, long enough to type a considered one
const recordFor = 300000;

function view(): MessageView[] {
	return messages.map(({ voice, clip, text, ...message }) => ({ ...message, text: message.read ? text : null })).reverse();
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
// once it is answered; it is known by the number it is given
export function receive(from: string, text: string, voice: string | null, clip: string | null, answered: () => void = () => {}): number {
	const id = (messages.at(-1)?.id ?? 0) + 1;
	messages.push({ id, from, text, voice, clip, received: new Date().toISOString(), read: false });
	messages.splice(0, Math.max(0, messages.length - config.comms.keep));
	answers.set(id, answered);
	keep(text, voice ?? "computer");
	push(announcement(from), "incoming");
	update();
	return id;
}

// recording a message to someone: the main viewer shows the transmission being recorded, and whatever is said next is the message,
// sent on with the reply for what the computer says of it; or it is dropped, when it is cancelled or nothing is said in time
export function record(to: string, sent: (said: Said, reply: string[]) => void): void {
	const taking = command("transmission", said => reply => {
		release();
		if (cancels.test(said.text)) {
			broadcast({ type: "recording", to: null, sent: false });
			reply.push("Transmission cancelled.");
		} else {
			broadcast({ type: "recording", to: null, sent: true });
			sent(said, reply);
		}
	});
	setViewer(true);
	broadcast({ type: "panel", panel: "viewscreen", focus: null });
	broadcast({ type: "recording", to, sent: false });
	ask(taking, recordFor);
	setTimeout(() => {
		if (asking() === taking) {
			release();
			broadcast({ type: "recording", to: null, sent: false });
		}
	}, recordFor);
}

// play a message on the main viewer and mark it read, running what was to be done once it was answered, the first time
export function playMessage(id: number): boolean {
	const message = messages.find(item => item.id === id);
	if (message) {
		message.read = true;
		setViewer(true);
		broadcast({ type: "panel", panel: "viewscreen", focus: null });
		push(message.text, null, message.voice, message.clip ?? null, message.from);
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

// whether a hail is waiting to be answered
export function hailWaiting(): boolean {
	return unread().length > 0;
}

// answering a hail while one is waiting and communications are working, saying how many messages are waiting and who from, playing
// those waiting or else the newest again, and clearing them all
export const commsHandlers = replies({
	answer_hail: () => reply => {
		if (!hailWaiting()) {
			reply.push("There is no incoming transmission.");
		} else if (online("communications")) {
			reply.push("On screen.");
			unread().forEach(message => playMessage(message.id));
		} else {
			reply.push(`Unable to comply. ${offlineList(["communications"])}`);
		}
	},
	check_messages: () => reply => {
		const waiting = unread();
		reply.push(waiting.length ? `${waiting.length} transmission${waiting.length === 1 ? "" : "s"} waiting, from ${senders(waiting)}.` : "No new messages.");
	},
	replay_message: () => reply => {
		const waiting = unread(),
				last = messages.at(-1);
		if (waiting.length) {
			reply.push("On screen.");
			waiting.forEach(message => playMessage(message.id));
		} else if (last) {
			reply.push(`Message from ${last.from}.`);
			playMessage(last.id);
		} else {
			reply.push("There are no messages.");
		}
	},
	clear_messages: () => reply => {
		clearMessages();
		reply.push("Messages cleared.");
	}
});

onConnect(send => send({ type: "comms", messages: view() }));
