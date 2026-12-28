import { squash } from "../core/words.ts";
import { element } from "./dom.ts";
import { on } from "./events.ts";
import { register } from "./panels.ts";

export type Speaker = "user" | "computer" | "error" | "log" | "comms";

// a line of the conversation log: its words and the actions taken
export type Entry = {
	text: HTMLElement;
	actions: HTMLElement;
};

const speakers: Record<Speaker, string> = { user: "Crew", computer: "Computer", error: "Error", log: "Personal log", comms: "Comms" };

const panel = element(".lcars__panel--log");
const list = element<HTMLOListElement>(".lcars__log");
const counter = element(".lcars__counter");

function scroll(): void {
	panel.scrollTop = panel.scrollHeight;
}

export function addEntry(who: Speaker, text: string): Entry {
	const entry = document.createElement("li");
	entry.className = `lcars__entry lcars__entry--${who}`;
	entry.innerHTML = `<span class="lcars__entry-who"></span><span class="lcars__entry-text"></span><span class="lcars__entry-actions"></span>`;
	entry.children[0].textContent = speakers[who];
	entry.children[1].textContent = text;
	list.append(entry);
	scroll();
	counter.textContent = String(list.children.length).padStart(3, "0");
	return { text: entry.children[1] as HTMLElement, actions: entry.children[2] as HTMLElement };
}

// add a streamed sentence to an entry
export function appendText(entry: Entry, text: string): void {
	entry.text.textContent = [entry.text.textContent, text].filter(Boolean).join(" ");
	scroll();
}

// add an action to an entry
export function appendAction(entry: Entry, action: string): void {
	entry.actions.textContent = [entry.actions.textContent, action].filter(Boolean).join(" / ");
	scroll();
}

export function clearLog(): void {
	list.replaceChildren();
	counter.textContent = "000";
}

register("log", panel, element<HTMLButtonElement>("[data-action=log]"));

// a misheard name put right in the last thing said to the computer, as "tell me about baijor" becomes "tell me about Bajor": the fewest
// words whose letters run together are those heard
on("respelled", ({ heard, name }) => {
	const said = [...list.querySelectorAll<HTMLElement>(".lcars__entry--user .lcars__entry-text")].at(-1),
			text = said?.textContent ?? "",
			words = [...text.matchAll(/[\p{L}\p{N}'’]+/gu)],
			wanted = squash(heard),
			span = words.flatMap((first, i) => words.slice(i).map(last => ({ from: first.index, to: last.index + last[0].length })))
				.filter(({ from, to }) => squash(text.slice(from, to)) === wanted)
				.reduce<{ from: number; to: number } | null>((shortest, run) => !shortest || run.to - run.from < shortest.to - shortest.from ? run : shortest, null);
	if (said && span) {
		said.textContent = text.slice(0, span.from) + name + text.slice(span.to);
	}
});
