import { order } from "./conversation.ts";
import { element } from "./dom.ts";
import { on } from "./events.ts";

const hail = element<HTMLButtonElement>("[data-action=answer]");

// light the hail button in the top bar while a transmission waits to be answered, naming who it is from
on("comms", event => {
	const waiting = event.messages.filter(message => !message.read);
	hail.hidden = !waiting.length;
	hail.title = waiting.length ? `Transmission from ${[...new Set(waiting.map(message => message.from))].join(", ")}. Say "on screen" to answer.` : "";
});

// answer it, as "on screen" does
hail.addEventListener("click", () => order("on screen"));
