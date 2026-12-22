import { marked } from "marked";
import type { Condition, MemoryNode } from "./api.ts";

export type State = "offline" | "idle" | "awaiting" | "thinking" | "speaking" | "recording";
export type Speaker = "user" | "computer" | "error" | "log";

const labels: Record<State, string> = {
	offline: "Offline",
	idle: "Listening",
	awaiting: "Awaiting command",
	thinking: "Processing",
	speaking: "Responding",
	recording: "Recording log"
};

const speakers: Record<Speaker, string> = { user: "Crew", computer: "Computer", error: "Error", log: "Personal log" };

const conditions: Record<Condition, string> = { normal: "", yellow: "Yellow alert", red: "Red alert", blue: "Blue alert" };

// show raw HTML in memory files as text rather than markup
marked.use({
	renderer: {
		html: ({ text }) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
	}
});

function element<T extends HTMLElement>(selector: string): T {
	return document.querySelector<T>(selector)!;
}

export const dom = {
	status: element(".lcars__status"),
	condition: element(".lcars__condition"),
	shields: element(".lcars__shields"),
	simulation: element(".lcars__simulation"),
	viewer: element(".lcars__viewer"),
	screen: element<HTMLCanvasElement>(".lcars__screen"),
	viewerZoom: element(".lcars__viewer-zoom"),
	meter: element(".lcars__meter-level"),
	counter: element(".lcars__counter"),
	log: element<HTMLOListElement>(".lcars__log"),
	logPanel: element(".lcars__panel--log"),
	memoryPanel: element(".lcars__panel--memory"),
	musicPanel: element(".lcars__panel--music"),
	destructPanel: element(".lcars__panel--destruct"),
	destructTime: element(".lcars__destruct-time"),
	detonation: element(".lcars__detonation"),
	tree: element<HTMLUListElement>(".lcars__tree"),
	doc: element(".lcars__doc"),
	form: element<HTMLFormElement>(".lcars__input"),
	input: element<HTMLInputElement>(".lcars__input .lcars__input-text"),
	buttons: {
		listen: element<HTMLButtonElement>("[data-action=listen]"),
		mute: element<HTMLButtonElement>("[data-action=mute]"),
		cancel: element<HTMLButtonElement>("[data-action=cancel]"),
		log: element<HTMLButtonElement>("[data-action=log]"),
		memory: element<HTMLButtonElement>("[data-action=memory]"),
		music: element<HTMLButtonElement>("[data-action=music]"),
		clear: element<HTMLButtonElement>("[data-action=clear]")
	}
};

export function setState(state: State): void {
	dom.status.dataset.state = state;
	dom.status.textContent = labels[state];
}

// show the microphone level, scaled so quiet speech still moves the bar
export function setLevel(level: number): void {
	dom.meter.style.width = `${Math.min(Math.sqrt(level) * 100, 100)}%`;
}

// recolour the interface for an alert condition
export function setCondition(condition: Condition): void {
	document.body.dataset.condition = condition;
	dom.condition.textContent = conditions[condition];
}

export function setShields(raised: boolean): void {
	dom.shields.hidden = !raised;
}

// show the running simulation's title and hull integrity, or hide it when none is running
export function setSimulation(title: string | null, hull: number | null): void {
	dom.simulation.hidden = title === null;
	dom.simulation.textContent = title === null ? "" : `Simulation: ${title}${hull === null ? "" : ` · Hull ${Math.max(0, Math.round(hull))}%`}`;
}

// add a line to the conversation log
export type Entry = {
	text: HTMLElement;
	actions: HTMLElement;
};

function scrollLog(): void {
	dom.logPanel.scrollTop = dom.logPanel.scrollHeight;
}

export function addEntry(who: Speaker, text: string): Entry {
	const entry = document.createElement("li");
	entry.className = `lcars__entry lcars__entry--${who}`;
	entry.innerHTML = `<span class="lcars__entry-who"></span><span class="lcars__entry-text"></span><span class="lcars__entry-actions"></span>`;
	entry.children[0].textContent = speakers[who];
	entry.children[1].textContent = text;
	dom.log.append(entry);
	scrollLog();
	dom.counter.textContent = String(dom.log.children.length).padStart(3, "0");
	return { text: entry.children[1] as HTMLElement, actions: entry.children[2] as HTMLElement };
}

// add a streamed sentence to an entry
export function appendText(entry: Entry, text: string): void {
	entry.text.textContent = [entry.text.textContent, text].filter(Boolean).join(" ");
	scrollLog();
}

// add a memory action to an entry
export function appendAction(entry: Entry, action: string): void {
	entry.actions.textContent = [entry.actions.textContent, action].filter(Boolean).join(" / ");
	scrollLog();
}

export function clearLog(): void {
	dom.log.replaceChildren();
	dom.counter.textContent = "000";
}

export function showPanel(panel: "log" | "memory" | "music" | "destruct"): void {
	dom.destructPanel.hidden = panel !== "destruct";
	dom.logPanel.hidden = panel !== "log";
	dom.memoryPanel.hidden = panel !== "memory";
	dom.musicPanel.hidden = panel !== "music";
	dom.buttons.log.setAttribute("aria-pressed", String(panel === "log"));
	dom.buttons.memory.setAttribute("aria-pressed", String(panel === "memory"));
	dom.buttons.music.setAttribute("aria-pressed", String(panel === "music"));
}

// lock the interface to the self-destruct countdown, or release it
export function showDestruct(active: boolean): void {
	if (active) {
		document.body.dataset.destruct = "";
	} else {
		delete document.body.dataset.destruct;
	}
	[dom.buttons.log, dom.buttons.memory, dom.buttons.music, dom.buttons.clear].forEach(button => button.disabled = active);
	showPanel(active ? "destruct" : "log");
}

// the time left before the warp core overloads, as minutes and seconds
export function setCountdown(milliseconds: number): void {
	const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
	dom.destructTime.textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

// the screen goes dead for a while when the warp core overloads
export function showDetonation(): void {
	dom.detonation.hidden = false;
	setTimeout(() => dom.detonation.hidden = true, 15000);
}

// render the memory folder tree, calling onOpen when a file is clicked
export function renderTree(nodes: MemoryNode[], onOpen: (path: string) => void, list: HTMLUListElement = dom.tree): void {
	list.replaceChildren(...nodes.map(node => {
		const item = document.createElement("li");
		if (node.type === "dir") {
			const label = document.createElement("span");
			label.className = "lcars__tree-dir";
			label.textContent = node.name;
			const children = document.createElement("ul");
			renderTree(node.children ?? [], onOpen, children);
			item.append(label, children);
		} else {
			const button = document.createElement("button");
			button.type = "button";
			button.className = "lcars__tree-file";
			button.dataset.path = node.path;
			button.textContent = node.name.replace(/\.md$/, "");
			button.addEventListener("click", () => onOpen(node.path));
			item.append(button);
		}
		if (node.protected && !node.path.includes("/")) {
			const lock = document.createElement("span");
			lock.className = "lcars__lock";
			lock.textContent = "Locked";
			item.firstElementChild!.after(lock);
		}
		return item;
	}));
}

export function showDoc(path: string, markdown: string): void {
	dom.doc.innerHTML = marked.parse(markdown, { async: false });
	dom.tree.querySelectorAll<HTMLButtonElement>(".lcars__tree-file").forEach(button => {
		button.setAttribute("aria-current", String(button.dataset.path === path));
	});
}
