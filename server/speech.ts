import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import config from "./config.ts";
import { forSpeech } from "./spoken.ts";

type Pending = {
	resolve: () => void;
	reject: (error: Error) => void;
};

// Piper paths in the config are relative to the project folder
const project = path.resolve(import.meta.dirname, "..");
const bin = path.resolve(project, config.piper.bin);
const model = path.resolve(project, config.piper.model);

// requests waiting for Piper, answered in order as it reports each finished file
const pending: Pending[] = [];
let piper: ChildProcessWithoutNullStreams | null = null;

// Piper stopped or could not start: fail everything waiting and start afresh next time
function fail(error: Error): void {
	piper = null;
	pending.splice(0).forEach(request => request.reject(error));
}

// start Piper once and keep the voice loaded, reading one JSON request per line
function running(): ChildProcessWithoutNullStreams {
	if (!piper) {
		const child = spawn(bin, ["-m", model, "--json-input", "--quiet", ...config.piper.args]);
		let stderr = "";
		child.stderr.on("data", chunk => stderr += chunk);
		createInterface({ input: child.stdout }).on("line", () => pending.shift()?.resolve());
		child.on("error", error => fail(error));
		child.on("exit", code => fail(new Error(`Piper exited with ${code}: ${stderr.trim()}`)));
		piper = child;
	}
	return piper;
}

// speak text into a temporary WAV file and return its bytes, with units and symbols written out as words
export async function synthesise(text: string): Promise<Buffer> {
	const file = path.join(tmpdir(), `computer-${randomUUID()}.wav`);
	const done = new Promise<void>((resolve, reject) => pending.push({ resolve, reject }));
	running().stdin.write(JSON.stringify({ text: forSpeech(text).replace(/\s+/g, " "), output_file: file }) + "\n");
	await done;
	const wav = await readFile(file);
	await unlink(file);
	return wav;
}

export function piperRunning(): boolean {
	return piper !== null;
}

// sentences the computer says often, voiced once and kept on disk, so they play without waiting for Piper
const stock = [
	"Processing.", "Acknowledged.", "Working.", "Unable to comply.", "Warning: the request could not be completed.",
	"Authorisation required.", "Authorisation accepted.", "Authorisation code rejected.", "Authorisation cancelled.", "Authorisation failed.", "Restricted access is locked.", "No request is awaiting authorisation.", "Self-destruct sequence has been terminated.", "Unable to comply. Self-destruct sequence in progress.", "No self-destruct sequence is active.",
	"Recording.", "Personal log closed.",
	"Playing audio.", "Audio paused.", "Resuming audio.", "Audio stopped.", "Next track.", "Previous track.", "No music is queued.",
	"Red alert.", "Yellow alert.", "Blue alert.", "Standing down.",
	"Timer set.", "Reminder set.", "Timer cancelled.", "Reminder cancelled.", "Timer complete."
];

// names the browser asks for fixed phrases by
const named: Record<string, string> = { processing: "Processing.", warning: "Warning: the request could not be completed." };

// the stored files are tied to the voice and its settings, so changing either voices them afresh
const voiceStamp = createHash("sha1").update(model + statSync(model + ".json").mtimeMs).digest("hex").slice(0, 10);
const stockFolder = path.join(project, "cache", "voice");
const kept = new Map<string, Promise<Buffer>>();

async function stored(text: string): Promise<Buffer> {
	const file = path.join(stockFolder, `${voiceStamp}-${createHash("sha1").update(text).digest("hex").slice(0, 16)}.wav`);
	const saved = await readFile(file).catch(() => null);
	if (saved) {
		return saved;
	}
	const wav = await synthesise(text);
	await mkdir(stockFolder, { recursive: true });
	await writeFile(file, wav);
	return wav;
}

// voice a sentence, from the store when it is a stock sentence
export function voice(text: string): Promise<Buffer> {
	if (stock.includes(text)) {
		if (!kept.has(text)) {
			kept.set(text, stored(text).catch((error: Error) => {
				kept.delete(text);
				throw error;
			}));
		}
		return kept.get(text)!;
	}
	return synthesise(text);
}

// a fixed phrase by name, for the browser
export function phrase(name: string): Promise<Buffer> | null {
	return Object.hasOwn(named, name) ? voice(named[name]) : null;
}

// voice every stock sentence ahead of time, one after another
export async function prepareVoice(): Promise<void> {
	for (const text of stock) {
		await voice(text);
	}
}
