import { music, type Player } from "./api.ts";
import { element } from "./dom.ts";
import { on } from "./events.ts";
import { addEntry } from "./log.ts";
import { register } from "./panels.ts";

// how loud music plays while the computer is listening for a command or speaking
const duckedLevel = 0.2;

const audio = new Audio();
const panel = element(".lcars__panel--music");
const dom = {
	title: panel.querySelector<HTMLElement>(".lcars__now-title")!,
	detail: panel.querySelector<HTMLElement>(".lcars__now-detail")!,
	current: panel.querySelector<HTMLElement>(".lcars__time--current")!,
	total: panel.querySelector<HTMLElement>(".lcars__time--total")!,
	seek: panel.querySelector<HTMLInputElement>(".lcars__seek")!,
	volume: panel.querySelector<HTMLInputElement>(".lcars__volume input")!,
	toggle: panel.querySelector<HTMLButtonElement>("[data-music=toggle]")!,
	search: panel.querySelector<HTMLFormElement>(".lcars__music-search")!,
	queue: panel.querySelector<HTMLOListElement>(".lcars__queue")!
};

let state: Player = { queue: [], index: 0, status: "stopped" };
let ducked = false;

function failed(message: string): void {
	addEntry("error", message);
}

function clock(seconds: number): string {
	const whole = Number.isFinite(seconds) ? Math.floor(seconds) : 0;
	return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}

function setVolume(): void {
	audio.volume = Number(dom.volume.value) * (ducked ? duckedLevel : 1);
}

function send(command: Parameters<typeof music>[0]): void {
	music(command).catch((error: Error) => failed(error.message));
}

// show the queue, marking the current track
function renderQueue(): void {
	dom.queue.replaceChildren(...state.queue.map((track, i) => {
		const item = document.createElement("li");
		const button = document.createElement("button");
		button.type = "button";
		button.textContent = `${track.title}${track.artist ? ` / ${track.artist}` : ""}`;
		button.addEventListener("click", () => send({ index: i }));
		item.append(button);
		item.setAttribute("aria-current", String(i === state.index));
		return item;
	}));
	dom.queue.querySelector("[aria-current=true]")?.scrollIntoView({ block: "nearest" });
}

// follow the player state from the computer core: change track, play, pause or stop
function update(player: Player): void {
	const track = player.queue[player.index];
	const src = track ? "/api/music/file?path=" + encodeURIComponent(track.path) : "";
	state = player;
	dom.title.textContent = track?.title ?? "No audio selected";
	dom.detail.textContent = track ? [track.artist, track.album].filter(Boolean).join(" / ") : "";
	dom.toggle.textContent = player.status === "playing" ? "Pause" : "Play";
	renderQueue();
	if (track && audio.dataset.src !== src) {
		audio.dataset.src = src;
		audio.src = src;
	}
	if (player.status === "playing") {
		audio.play().catch((error: Error) => failed(`Audio playback: ${error.message}`));
	} else {
		audio.pause();
	}
	if (player.status === "stopped") {
		audio.currentTime = 0;
	}
}

// lower the music while the computer is listening for a command or speaking
export function duck(on: boolean): void {
	ducked = on;
	setVolume();
}

// move to the next track at the end of each one, stopping after the last
audio.addEventListener("ended", () => send({ action: state.index + 1 < state.queue.length ? "next" : "stop" }));

audio.addEventListener("loadedmetadata", () => {
	dom.seek.max = String(Math.floor(audio.duration));
	dom.total.textContent = clock(audio.duration);
});

audio.addEventListener("timeupdate", () => {
	dom.seek.value = String(Math.floor(audio.currentTime));
	dom.current.textContent = clock(audio.currentTime);
});

dom.seek.addEventListener("input", () => audio.currentTime = Number(dom.seek.value));
dom.volume.addEventListener("input", setVolume);

// transport buttons
panel.querySelectorAll<HTMLButtonElement>("[data-music]").forEach(button => {
	button.addEventListener("click", () => {
		const action = button.dataset.music!;
		send({ action: action === "toggle" ? (state.status === "playing" ? "pause" : "resume") : action });
	});
});

// search: play in order, or shuffled
dom.search.addEventListener("submit", event => {
	event.preventDefault();
	const query = new FormData(dom.search).get("query");
	if (typeof query === "string" && query.trim()) {
		send({ query: query.trim(), shuffle: event.submitter?.getAttribute("name") === "shuffle" });
	}
});

on("music", event => update(event.player));
register("music", panel, element<HTMLButtonElement>("[data-action=music]"));
setVolume();
