import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { command } from "./command.ts";
import config from "./config.ts";
import { broadcast, onConnect } from "./events.ts";

export type Track = {
	path: string;
	title: string;
	album: string;
	artist: string;
};

type Indexed = Track & {
	words: string;
	folderWords: string;
	titleWords: string;
};

export type Player = {
	queue: Track[];
	index: number;
	status: "playing" | "paused" | "stopped";
};

const types: Record<string, string> = {
	".mp3": "audio/mpeg",
	".ogg": "audio/ogg",
	".opus": "audio/ogg",
	".flac": "audio/flac",
	".m4a": "audio/mp4",
	".wav": "audio/wav"
};

// words that describe the request rather than the music, so are not required to match
const filler = new Set(["the", "a", "an", "by", "some", "music", "song", "songs", "track", "tracks", "album", "from", "of", "play", "me", "and"]);

const root = config.music.root ? path.resolve(config.music.root) : "";
const rescanAfter = 10 * 60000;

let library: Indexed[] = [];
let scanned = 0;

// the player's state, shared by every browser
const player: Player = { queue: [], index: 0, status: "stopped" };

function words(text: string): string {
	return text.toLowerCase().replace(/&/g, " and ").replace(/['’]/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// title, album and artist from a path laid out as artist/album/01 - title.mp3
function describe(relative: string): Indexed {
	const parts = relative.split("/");
	const title = path.basename(relative, path.extname(relative)).replace(/^[\d\s._-]+(?=\D)/, "").trim();
	const album = parts.at(-2) ?? "";
	const artist = parts.at(-3) ?? "";
	return { path: relative, title, album, artist, words: words(relative.replace(/\.[^.]+$/, "")), folderWords: words(path.dirname(relative)), titleWords: words(title) };
}

// list every audio file below the music folder, rescanning when the list is old
async function tracks(): Promise<Indexed[]> {
	if (Date.now() - scanned > rescanAfter) {
		const entries = await readdir(root, { recursive: true, withFileTypes: true });
		library = entries
			.filter(entry => entry.isFile() && Object.hasOwn(types, path.extname(entry.name).toLowerCase()))
			.map(entry => describe(path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join("/")))
			.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
		scanned = Date.now();
	}
	return library;
}

// whether every word starts a word in the text
function holds(text: string, wanted: string[]): boolean {
	return wanted.every(word => ` ${text}`.includes(` ${word}`));
}

// tracks whose path holds every meaningful word of the query: a whole artist or album when the words name its folder, otherwise the songs whose titles hold them
function wantedWords(query: string): string[] {
	return words(query).split(" ").filter(word => word && !filler.has(word));
}

async function find(query: string): Promise<Indexed[]> {
	const wanted = wantedWords(query);
	const matches = wanted.length ? (await tracks()).filter(track => holds(track.words, wanted)) : [];
	const songs = matches.filter(track => holds(track.titleWords, wanted));
	return matches.some(track => holds(track.folderWords, wanted)) || !songs.length ? matches : songs;
}

function spoken(track: Track): string {
	return `${track.title}${track.artist ? ` by ${track.artist}` : ""}`;
}

function update(): void {
	broadcast({ type: "music", player });
}

function configured(): boolean {
	return root !== "";
}

const notConfigured = "No music folder is configured. Set music.root in config.local.json.";

// the search_music tool
export async function searchMusic(query: string): Promise<string> {
	if (configured()) {
		const found = await find(query);
		const list = found.slice(0, 10).map(track => `${spoken(track)} (${track.album})`).join("\n");
		return found.length ? `${found.length} track${found.length === 1 ? "" : "s"} found${found.length > 10 ? ", the first 10" : ""}:\n${list}` : `No music matches ${query}.`;
	}
	return notConfigured;
}

// a copy in random order
function shuffled<T>(items: T[]): T[] {
	const copy = [...items];
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[copy[i], copy[j]] = [copy[j], copy[i]];
	}
	return copy;
}

// the play_music tool: queue the tracks that match and start the first; a request naming nothing, such as "some music", shuffles the whole library
export async function playMusic(query: string, shuffle: boolean = false): Promise<string> {
	if (configured()) {
		const anything = wantedWords(query).length === 0;
		const matches = anything ? await tracks() : await find(query);
		const found = (shuffle || anything ? shuffled(matches) : matches).slice(0, config.music.queue);
		if (found.length) {
			player.queue = found.map(({ path, title, album, artist }) => ({ path, title, album, artist }));
			player.index = 0;
			player.status = "playing";
			update();
			return "Playing audio.";
		}
		return `No music matches ${query}.`;
	}
	return notConfigured;
}

const confirmations: Record<string, string> = {
	pause: "Audio paused.",
	resume: "Resuming audio.",
	play: "Resuming audio.",
	stop: "Audio stopped.",
	next: "Next track.",
	previous: "Previous track."
};

// the music_control tool, also used by the player's own buttons
export function controlMusic(action: string): string {
	const current = player.queue[player.index];
	const command = action.trim().toLowerCase();
	if (!current) {
		return "No music is queued.";
	} else if (command === "pause") {
		player.status = "paused";
	} else if (command === "resume" || command === "play") {
		player.status = "playing";
	} else if (command === "stop") {
		player.status = "stopped";
	} else if (command === "next" && player.index + 1 < player.queue.length) {
		player.index++;
		player.status = "playing";
	} else if (command === "previous" && player.index > 0) {
		player.index--;
		player.status = "playing";
	} else if (command === "next" || command === "previous") {
		return `There is no ${command} track.`;
	} else if (command === "status") {
		return `${player.status === "stopped" ? "Stopped" : player.status === "paused" ? "Paused" : "Playing"}: ${spoken(current)}, track ${player.index + 1} of ${player.queue.length}.`;
	} else {
		throw new Error(`Unknown action ${action}. Use pause, resume, stop, next, previous or status`);
	}
	update();
	return confirmations[command];
}

// play a queue track chosen in the player
export function playIndex(index: number): string {
	if (index >= 0 && index < player.queue.length) {
		player.index = index;
		player.status = "playing";
		update();
		return "Playing audio.";
	}
	return "No such track in the queue.";
}

// stream an audio file to the browser, honouring range requests so it can seek
export async function serveTrack(req: IncomingMessage, res: ServerResponse, requested: string): Promise<void> {
	const full = path.resolve(root, requested);
	const type = types[path.extname(full).toLowerCase()];
	if (configured() && full.startsWith(root + path.sep) && type) {
		const { size } = await stat(full);
		const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
		const start = range?.[1] ? Number(range[1]) : range?.[2] ? Math.max(size - Number(range[2]), 0) : 0;
		const end = range?.[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
		res.writeHead(range ? 206 : 200, {
			"Content-Type": type,
			"Content-Length": end - start + 1,
			"Accept-Ranges": "bytes",
			...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {})
		});
		createReadStream(full, { start, end }).pipe(res);
	} else {
		res.writeHead(404, { "Content-Type": "text/plain" });
		res.end("Not found");
	}
}

export function musicPlayer(): Player {
	return player;
}

// playing music: "play the prodigy", "shuffle drum and bass", "play some music", "play destination unknown on shuffle"
const playPattern = /^(play|shuffle|put on)\s+(?:me\s+)?(.+?)(\s+(?:on shuffle|shuffled|at random|in random order|randomly))?$/i;

export const play = command("play_music", said => {
	const match = playPattern.exec(said.text.replace(/\bplease\b/gi, "").replace(/[.!?,]+$/, "").replace(/\s+/g, " ").trim());
	if (match) {
		const shuffle = match[1].toLowerCase() === "shuffle" || match[3] !== undefined;
		return async reply => {
			reply.push(await playMusic(match[2], shuffle));
		};
	}
	return null;
});

// the words for what can be done to the music, alone or with the music named before or after them, as in "pause", "next track",
// "music off" or "turn off the music"
const things = "(?:music|audio|song|track|tune|playback|it)";

function control(verbs: string): RegExp {
	return new RegExp(`^(?:${things} )?(?:${verbs})(?: ${things})?$`);
}

const controls: [string, RegExp][] = [
	["pause", control("pause|hold")],
	["resume", control("resume|unpause|continue|carry on|restart|play")],
	["next", control("next|skip|forward")],
	["previous", control("previous|back|go back|last")],
	["stop", control("stop|end|halt|silence|kill|off|turn off|switch off")],
	["stop", new RegExp(`^(?:turn|switch) ${things} off$`)]
];

// controlling the music, while there is music queued
export const musicControl = command("music_control", said => {
	const action = player.queue.length > 0 ? controls.find(([, pattern]) => pattern.test(said.words))?.[0] : undefined;
	if (action) {
		return reply => {
			reply.push(controlMusic(action));
		};
	}
	return null;
});

// send the player's state to each browser as it connects, and index the library in the background
onConnect(send => send({ type: "music", player }));
if (configured()) {
	tracks().catch((error: Error) => console.error(`Music scan failed: ${error.message}`));
}
