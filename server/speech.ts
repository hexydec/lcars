import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import config from "./config.ts";
import { forSpeech, sentenceBreak } from "./spoken.ts";

type Pending = {
	resolve: () => void;
	reject: (error: Error) => void;
};

// a Piper process for one voice, with the requests waiting for it, answered in order as it reports each finished file
type Engine = {
	model: string;
	process: ChildProcessWithoutNullStreams | null;
	pending: Pending[];
};

// Piper paths in the config are relative to the project folder
const project = path.resolve(import.meta.dirname, "..");
const bin = path.resolve(project, config.piper.bin);
const model = path.resolve(project, config.piper.model);

// the computer's voice, and the other voices in the config by name, such as a character in a mission
const engines = new Map<string, Engine>([["computer", { model, process: null, pending: [] }]]);
Object.entries(config.piper.voices).forEach(([name, file]) => engines.set(name, { model: path.resolve(project, file), process: null, pending: [] }));

// Piper stopped or could not start: fail everything waiting and start afresh next time
function fail(engine: Engine, error: Error): void {
	engine.process = null;
	engine.pending.splice(0).forEach(request => request.reject(error));
}

// start Piper once for a voice and keep it loaded, reading one JSON request per line
function running(engine: Engine): ChildProcessWithoutNullStreams {
	if (!engine.process) {
		const child = spawn(bin, ["-m", engine.model, "--json-input", "--quiet", ...config.piper.args]);
		let stderr = "";
		child.stderr.on("data", chunk => stderr += chunk);
		createInterface({ input: child.stdout }).on("line", () => {
			engine.pending.shift()?.resolve();
			setImmediate(prepareNext);
		});
		child.on("error", error => fail(engine, error));
		child.on("exit", code => fail(engine, new Error(`Piper exited with ${code}: ${stderr.trim()}`)));
		engine.process = child;
	}
	return engine.process;
}

// whether a voice is set up, as missions name the voices they use
export function hasVoice(name: string): boolean {
	return engines.has(name);
}

// speak text into a temporary WAV file and return its bytes, with units and symbols written out as words
export async function synthesise(text: string, voiceName: string = "computer"): Promise<Buffer> {
	const engine = engines.get(voiceName)!;
	const file = path.join(tmpdir(), `computer-${randomUUID()}.wav`);
	const done = new Promise<void>((resolve, reject) => engine.pending.push({ resolve, reject }));
	running(engine).stdin.write(JSON.stringify({ text: forSpeech(text), output_file: file }) + "\n");
	await done;
	const wav = await readFile(file);
	await unlink(file);
	return wav;
}

export function piperRunning(): boolean {
	return engines.get("computer")!.process !== null;
}

// sentences the computer says often, voiced once and kept on disk, so they play without waiting for Piper
const stock = [
	"Processing.", "Acknowledged.", "Working.", "Unable to comply.", "Warning: the request could not be completed.",
	"Authorisation required.", "Authorisation accepted.", "Authorisation code rejected.", "Authorisation cancelled.", "Authorisation failed.", "Restricted access is locked.", "No request is awaiting authorisation.", "Self-destruct sequence has been terminated.", "Unable to comply. Self-destruct sequence in progress.", "No self-destruct sequence is active.",
	"Recording.", "Personal log closed.",
	"Playing audio.", "Audio paused.", "Resuming audio.", "Audio stopped.", "Next track.", "Previous track.", "No music is queued.",
	"Red alert.", "Yellow alert.", "Blue alert.", "Standing down.", "Shields raised.", "Shields lowered.", "Shields are already raised.", "Shields are already lowered.",
	"Mission aborted.", "Mission complete.", "Mission failed. The ship was destroyed.", "No mission is in progress.", "No suggestions at this time.", "On screen.", "Viewer off.", "Normal view.",
	"Warning: hull failure.", "Warning: hull integrity critical.", "Repairs are complete. All systems are operational.", "Repair crews dispatched. I will tell you when repairs are complete.", "There is no damage to repair.",
	"Warning: shields have failed.", "Warning: warp drive is offline. Dropping out of warp.", "Warning: warp drive is offline.", "Warning: impulse engines are offline. All stop.", "Warning: impulse engines are offline.", "Warning: weapons are offline.", "Warning: shield generator is offline. Shields are down.", "Warning: sensors are offline.", "Warning: communications are offline.", "Warning: structural integrity field is offline.",
	"Warp drive is back online.", "Impulse engines are back online.", "Weapons are back online.", "Shield generator is back online.", "Sensors are back online.", "Communications are back online.", "Structural integrity field is back online.",
	"Unable to comply. Warp drive is offline.", "Unable to comply. Impulse engines are offline.", "Unable to comply. Shield generator is offline.", "Unable to comply. Sensors are offline.", "Unable to comply. Communications are offline.", "Unable to comply. Structural integrity field is offline.",
	"Diverting power to the structural integrity field.", "The structural integrity field is already at maximum.", "Structural integrity field at normal power.", "The structural integrity field is at normal power.",
	"Phasers and photon torpedoes are ready.", "Weapons are offline.", "There is no target.", "Unable to comply. Weapons are offline.",
	"Shield harmonics rotated.", "Unable to comply. Shields are lowered.", "Phaser frequencies remodulated.", "There is no one to hail.", "There is no response.", "Mission failed. The ship was captured.", "No new messages.", "There are no messages.", "Messages cleared.", "Star chart.",
	"Timer set.", "Reminder set.", "Timer cancelled.", "Reminder cancelled.", "Timer complete."
];

// names the browser asks for fixed phrases by
const named: Record<string, string> = { processing: "Processing.", warning: "Warning: the request could not be completed." };

// lines that will be said again, such as a mission's, kept on disk like the stock sentences, by voice
const fixed = new Set<string>();

// the stored files are tied to the voice's file name and its settings, so changing either voices them afresh, and the same voice
// keeps its files however its path is written, such as with a lower case drive letter
const stamps = new Map<string, string>();
const stockFolder = path.join(project, "cache", "voice");
const kept = new Map<string, Promise<Buffer>>();

function stamp(voiceName: string): string {
	const file = engines.get(voiceName)!.model;
	if (!stamps.has(voiceName)) {
		stamps.set(voiceName, createHash("sha1").update(path.basename(file) + statSync(file + ".json").mtimeMs).digest("hex").slice(0, 10));
	}
	return stamps.get(voiceName)!;
}

// a line from the store, or voiced and stored
async function stored(text: string, voiceName: string): Promise<Buffer> {
	const file = path.join(stockFolder, `${stamp(voiceName)}-${createHash("sha1").update(text).digest("hex").slice(0, 16)}.wav`);
	const saved = await readFile(file).catch(() => null);
	if (saved) {
		return saved;
	} else {
		const wav = await synthesise(text, voiceName);
		await mkdir(stockFolder, { recursive: true });
		await writeFile(file, wav);
		return wav;
	}
}

// voice a sentence, from the store when it is a stock sentence or a line kept to be said again
export function voice(text: string, voiceName: string = "computer"): Promise<Buffer> {
	const key = `${voiceName}\n${text}`;
	if ((voiceName === "computer" && stock.includes(text)) || fixed.has(key)) {
		if (!kept.has(key)) {
			kept.set(key, stored(text, voiceName).catch((error: Error) => {
				kept.delete(key);
				throw error;
			}));
		}
		return kept.get(key)!;
	}
	return synthesise(text, voiceName);
}

// keep a line to be said again, whole as it is pushed to the browser and by sentence as replies are voiced, returning them
export function keep(text: string, voiceName: string = "computer"): string[] {
	const lines = [...new Set([text.trim(), ...text.split(sentenceBreak).map(line => line.trim())])].filter(line => /[\p{L}\p{N}]/u.test(line));
	lines.forEach(line => fixed.add(`${voiceName}\n${line}`));
	return lines;
}

// lines to voice ahead of time, in order, each waiting until no reply is being given and its voice has nothing else to say, so they
// never hold up what is said now
const ahead: { text: string; voiceName: string }[] = [];
let preparing = false;
let replying = 0;

// voice the next line ahead of time, once no reply is being given and its voice is free
function prepareNext(): void {
	const next = ahead[0];
	if (!preparing && !replying && next && !engines.get(next.voiceName)!.pending.length) {
		ahead.shift();
		preparing = true;
		voice(next.text, next.voiceName)
			.catch((error: Error) => console.error(`Unable to voice a line ahead of time: ${error.message}`))
			.finally(() => {
				preparing = false;
				setImmediate(prepareNext);
			});
	}
}

// hold back lines voiced ahead of time while a reply is given, until the returned function is called once it has been voiced
export function replyStarted(): () => void {
	replying++;
	return () => {
		replying--;
		setImmediate(prepareNext);
	};
}

// keep a line to be said later, such as on arriving somewhere, and voice it whole once the voice is free, behind anything said now, so
// it plays at once when it is said
export function prepareLater(text: string, voiceName: string = "computer"): void {
	keep(text, voiceName);
	ahead.push({ text, voiceName });
	setImmediate(prepareNext);
}

// keep a line and voice it ahead of time, one sentence after another, so live speech waits for one at most
export async function prepareLine(text: string, voiceName: string = "computer"): Promise<void> {
	for (const line of keep(text, voiceName)) {
		await voice(line, voiceName);
	}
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
