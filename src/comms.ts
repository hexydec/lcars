import { clearMessages, playMessage, type Message } from "./api.ts";
import { context } from "./audio.ts";
import { element } from "./dom.ts";
import { on } from "./events.ts";
import { register } from "./panels.ts";

const button = element<HTMLButtonElement>("[data-action=comms]");
const list = element<HTMLOListElement>(".lcars__messages");

// the messages, newest first
let messages: Message[] = [];

// list the messages, each with a button to play it, and light the comms control while any are unplayed
function show(): void {
	const unread = messages.filter(message => !message.read).length;
	button.dataset.unread = String(unread);
	button.textContent = unread ? `Comms ${unread}` : "Comms";
	list.replaceChildren(...messages.map(message => {
		const item = document.createElement("li");
		item.className = "lcars__message";
		item.dataset.read = String(message.read);
		item.innerHTML = `<span class="lcars__message-from"></span><time class="lcars__message-time"></time><button class="lcars__pill lcars__message-play" type="button"></button><p class="lcars__message-text"></p>`;
		item.querySelector(".lcars__message-from")!.textContent = message.from;
		item.querySelector("time")!.dateTime = message.received;
		item.querySelector("time")!.textContent = new Date(message.received).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
		item.querySelector(".lcars__message-text")!.textContent = message.text ?? "Message not yet played.";
		const play = item.querySelector<HTMLButtonElement>(".lcars__message-play")!;
		play.textContent = message.read ? "Replay" : "Play";
		play.addEventListener("click", () => playMessage(message.id));
		return item;
	}));
	if (!messages.length) {
		const empty = document.createElement("li");
		empty.className = "lcars__message lcars__message--empty";
		empty.textContent = "No messages.";
		list.append(empty);
	}
}

on("comms", event => {
	messages = event.messages;
	show();
});

register("comms", element(".lcars__panel--comms"), button);

// comms opens the messages and plays the oldest one not yet played
button.addEventListener("click", () => {
	const next = messages.findLast(message => !message.read);
	context.resume();
	if (next) {
		playMessage(next.id);
	}
});

element<HTMLButtonElement>("[data-action=clear-messages]").addEventListener("click", clearMessages);
