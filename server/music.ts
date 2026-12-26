import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { replies } from "./command.ts";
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

// the tracks in the library that match a search
async function searchMusic(query: string): Promise<string> {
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

// queue the tracks that match and start the first; a request naming nothing, such as "some music", shuffles the whole library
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

// pause, resume, stop, skip or say what is playing, also used by the player's own buttons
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

// how a request to play music asks for it shuffled, at its end
const randomly = / (?:on shuffle|shuffled|at random|in random order|randomly)$/;

// playing music: "play the prodigy", "shuffle drum and bass", "play me destination unknown on shuffle"; searching the library, as in
// "do we have any music by the prodigy"; saying what is playing, and
// pausing, resuming, skipping back and forth and stopping what is queued
export const musicHandlers = replies({
	// the music asked for is the part named band, whatever it is, as the small model copies the description of a part named query
	play_music: {
		parse: ({ path, rest }) => ({ band: ` ${rest}`.replace(randomly, "").trim().replace(/^me /, ""), shuffle: path[0] === "shuffle" ? "shuffle" : randomly.exec(` ${rest}`)?.[0].trim() ?? "" }),
		ready: ({ band }) => Boolean(band),
		act: ({ band, shuffle }) => reply => (band ? playMusic(band, Boolean(shuffle)) : Promise.resolve("Please specify what to play.")).then(found => {
			reply.push(found);
		})
	},
	search_music: {
		parse: ({ rest }) => ({ band: rest.replace(/^(?:for|by|called|named) /, "") }),
		ready: ({ band }) => Boolean(band),
		act: ({ band }) => reply => (band ? searchMusic(band) : Promise.resolve("Please specify what to search for.")).then(found => {
			reply.push(found);
		})
	},
	music_status: () => reply => {
		reply.push(controlMusic("status"));
	},
	pause_music: () => reply => {
		reply.push(controlMusic("pause"));
	},
	resume_music: () => reply => {
		reply.push(controlMusic("resume"));
	},
	next_track: () => reply => {
		reply.push(controlMusic("next"));
	},
	previous_track: () => reply => {
		reply.push(controlMusic("previous"));
	},
	stop_music: () => reply => {
		reply.push(controlMusic("stop"));
	}
});

// send the player's state to each browser as it connects, and index the library in the background
onConnect(send => send({ type: "music", player }));
if (configured()) {
	tracks().catch((error: Error) => console.error(`Music scan failed: ${error.message}`));
}
