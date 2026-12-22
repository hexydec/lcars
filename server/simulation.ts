import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import config from "./config.ts";
import { broadcast, onConnect, setCondition, type Condition as AlertCondition, type Value } from "./events.ts";
import type { Event } from "./llm.ts";
import { bare } from "./quick.ts";
import { hasVoice, keep, prepareLine, voice } from "./speech.ts";

// a test on the simulation's values: each value named in "is" must equal its value, and each in "below" or "above" be less or more
type Test = {
	is?: Record<string, Value>;
	below?: Record<string, number>;
	above?: Record<string, number>;
};

// what a scenario can do; text can include values in braces, such as "Hull integrity at {hull} percent."
type Action =
	| { say: string }
	| { message: { from: string; text: string; voice?: string } }
	| { sound: string }
	| { play: string }
	| { set: Record<string, Value> }
	| { add: Record<string, number> }
	| { stage: string }
	| { screen: string }
	| { viewer: boolean }
	| { alert: AlertCondition }
	| { after: number; do: Action[] }
	| { if: Test; then: Action[]; else?: Action[] }
	| { travel: Journey }
	| { end: "won" | "lost" };

// a command the scenario understands: the ways of saying it, as patterns over the simplified words, and what it does;
// the first whose pattern matches and whose test passes is used, and what a pattern captures is available as {1}, {2} and so on
type Command = {
	heard: string[];
	when?: Test;
	do: Action[];
};

type Stage = {
	enter?: Action[];
	commands?: Command[];
	every?: { seconds: number; when?: Test; do: Action[] }[];
	watch?: { when: Test; do: Action[] }[];
	hints?: string[];
};

type Scenario = {
	title: string;
	description: string;
	start: string;
	screen?: string;
	aliases?: Record<string, string[]>;
	values: Record<string, Value>;
	commands?: Command[];
	stages: Record<string, Stage>;
};

// a journey at warp: depart runs once the course is accepted, and arrive when the ship gets there
type Journey = {
	to: string;
	lightYears: number;
	warp?: string;
	depart?: Action[];
	arrive: Action[];
};

type Running = {
	scenario: Scenario;
	stage: string;
	values: Record<string, Value>;
	captured: string[];
	shown: string;
	screen: string;
	viewer: boolean;
	magnify: number;
	timers: { at: number; do: Action[] }[];
	ticks: number;
	watched: boolean[];
	clock: NodeJS.Timeout;
};

const folder = path.resolve(import.meta.dirname, "..", config.simulation.folder);
const numbers: Record<string, string> = { zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };

let running: Running | null = null;

// speech pushed to the browser in order, as each takes a moment to voice
let pushing = Promise.resolve();

async function scenarios(): Promise<Scenario[]> {
	const files = (await readdir(folder)).filter(file => file.endsWith(".json"));
	return Promise.all(files.map(async file => JSON.parse(await readFile(path.join(folder, file), "utf8"))));
}

// send the simulation's state to the browser when it has changed, or always when asked, as when a browser connects
function show(always: boolean = false): void {
	const event = running
		? { type: "simulation" as const, title: running.scenario.title, values: running.values, screen: running.viewer ? { scene: running.screen, magnify: running.magnify } : null }
		: { type: "simulation" as const, title: null, values: {}, screen: null };
	const sent = JSON.stringify(event);
	if (always || !running || running.shown !== sent) {
		broadcast(event);
	}
	if (running) {
		running.shown = sent;
	}
}

// put values into text, whole numbers for numbers, and what a command captured for {1}, {2} and so on
function fill(text: string, sim: Running): string {
	return text.replace(/\{(\w+)\}/g, (match, name: string) => {
		const value = /^\d+$/.test(name) ? sim.captured[Number(name) - 1] : sim.values[name];
		return typeof value === "number" ? String(Math.round(value)) : String(value ?? match);
	});
}

function passes(test: Test | undefined, values: Record<string, Value>): boolean {
	return !test || (
		Object.entries(test.is ?? {}).every(([name, value]) => values[name] === value)
		&& Object.entries(test.below ?? {}).every(([name, limit]) => Number(values[name]) < limit)
		&& Object.entries(test.above ?? {}).every(([name, limit]) => Number(values[name]) > limit)
	);
}

// speak in the browser outside a reply, after an optional sound, in the computer's voice or another set up in the config,
// or play an audio clip from the scenarios folder
function push(text: string, sound: string | null, speaker: string | null = null, clip: string | null = null): void {
	const named = speaker !== null && hasVoice(speaker) ? speaker : null;
	keep(text, named ?? "computer");
	pushing = pushing.then(async () => {
		const wav = text ? (await voice(text, named ?? "computer")).toString("base64") : "";
		broadcast({ type: "speech", text, wav, sound, voice: named, clip });
	}).catch((error: Error) => console.error(`Simulation speech failed: ${error.message}`));
}

// the warp factor asked for: "maximum warp", "warp 9.2", "warp nine point two", or cruising speed when none is given
function warpFactor(text: string): number {
	const digits = text.toLowerCase().split(/\s+/).map(word => numbers[word] ?? word).join(" ").replace(/\s*point\s*/g, ".");
	const given = /\d+(?:\.\d+)?/.exec(digits);
	return /\bmax/.test(digits) ? config.simulation.maxWarp : given ? Number(given[0]) : config.simulation.cruisingWarp;
}

// ship time, as days and hours, or hours and minutes for shorter journeys, leaving out parts that are none
function shipTime(hours: number): string {
	const unit = (count: number, name: string) => count ? `${count} ${name}${count === 1 ? "" : "s"}` : "";
	const wholeHours = Math.round(hours);
	const minutes = Math.max(1, Math.round(hours * 60));
	const parts = wholeHours >= 24
		? [unit(Math.floor(wholeHours / 24), "day"), unit(wholeHours % 24, "hour")]
		: [unit(Math.floor(minutes / 60), "hour"), unit(minutes % 60, "minute")];
	return parts.filter(Boolean).join(" ");
}

// carry out a scenario's actions; what is said goes in the reply when there is one, and is pushed to the browser otherwise
function run(actions: Action[], reply: string[] | null): void {
	for (const action of actions) {
		if (running) {
			const sim = running;
			if ("say" in action) {
				const text = fill(action.say, sim);
				if (reply) {
					reply.push(text);
				} else {
					push(text, null);
				}
			} else if ("message" in action) {
				push(`Incoming message from ${action.message.from}.`, "incoming");
				push(fill(action.message.text, sim), null, action.message.voice ?? null);
			} else if ("sound" in action) {
				push("", action.sound);
			} else if ("play" in action) {
				push("", null, null, action.play);
			} else if ("set" in action) {
				Object.entries(action.set).forEach(([name, value]) => sim.values[fill(name, sim)] = value);
			} else if ("add" in action) {
				Object.entries(action.add).forEach(([name, amount]) => {
					const key = fill(name, sim);
					sim.values[key] = Number(sim.values[key] ?? 0) + amount;
				});
			} else if ("stage" in action) {
				enter(action.stage, reply);
			} else if ("screen" in action) {
				sim.screen = action.screen;
				sim.magnify = 1;
			} else if ("viewer" in action) {
				sim.viewer = action.viewer;
			} else if ("alert" in action) {
				setCondition(action.alert);
			} else if ("after" in action) {
				sim.timers.push({ at: Date.now() + action.after * 1000, do: action.do });
			} else if ("if" in action) {
				run(passes(action.if, sim.values) ? action.then : action.else ?? [], reply);
			} else if ("travel" in action) {
				travel(action.travel, reply);
			} else {
				finish(action.end, reply);
			}
		}
	}
}

// set off at warp, with the journey's ship time shortened to seconds
function travel(journey: Journey, reply: string[] | null): void {
	const sim = running!;
	const warp = warpFactor(fill(journey.warp ?? "", sim));
	const say = (text: string) => reply ? reply.push(text) : push(text, null);
	if (warp > config.simulation.maxWarp) {
		say(`Unable to comply. Maximum warp is ${config.simulation.maxWarp}.`);
	} else {
		const hours = journey.lightYears / warp ** (10 / 3) * 24 * 365.25;
		const seconds = Math.min(30, Math.max(3, hours / 24 * config.simulation.secondsPerDay));
		say(`Course laid in for ${journey.to}, warp ${warp}. Estimated arrival in ${shipTime(hours)}.`);
		run([{ screen: "warp" }, ...journey.depart ?? []], reply);
		sim.values.warp = warp;
		sim.timers.push({ at: Date.now() + seconds * 1000, do: [{ set: { warp: 0 } }, { screen: "stars" }, ...journey.arrive] });
	}
}

// move to a stage, dropping anything still due from the one before
function enter(name: string, reply: string[] | null): void {
	const sim = running!;
	sim.stage = name;
	sim.timers = [];
	sim.ticks = 0;
	sim.watched = [];
	run(sim.scenario.stages[name].enter ?? [], reply);
}

// end the simulation, the ship destroyed or the scenario won
function finish(outcome: "won" | "lost" | "ended", reply: string[] | null): void {
	const sim = running!;
	clearInterval(sim.clock);
	running = null;
	setCondition("normal");
	// the destruction follows whatever is still being said
	if (outcome === "lost") {
		pushing = pushing.then(() => broadcast({ type: "destruct", remaining: null, detonated: true }));
	}
	const closing = outcome === "won" ? "Simulation complete." : outcome === "lost" ? "Simulation terminated. The ship was destroyed." : "Simulation ended.";
	if (reply) {
		reply.push(closing);
	} else {
		push(closing, null);
	}
	show();
}

// once a second: run what is due, the stage's repeating actions, and its watches, each of which acts once as its test starts to pass
function tick(): void {
	const sim = running!;
	const current = sim.stage;
	const stage = sim.scenario.stages[current];
	const now = Date.now();
	const due = sim.timers.filter(timer => timer.at <= now);
	sim.timers = sim.timers.filter(timer => timer.at > now);
	sim.ticks++;
	due.forEach(timer => run(timer.do, null));
	(stage.every ?? []).filter(item => running === sim && sim.stage === current && sim.ticks % item.seconds === 0 && passes(item.when, sim.values)).forEach(item => run(item.do, null));
	(stage.watch ?? []).forEach((item, i) => {
		const passing = passes(item.when, sim.values);
		if (running === sim && sim.stage === current && passing && !sim.watched[i]) {
			run(item.do, null);
		}
		sim.watched[i] = passing;
	});
	show();
}

async function start(scenario: Scenario, reply: string[]): Promise<void> {
	running = { scenario, stage: scenario.start, values: { ...scenario.values }, captured: [], shown: "", screen: scenario.screen ?? "stars", viewer: false, magnify: 1, timers: [], ticks: 0, watched: [], clock: setInterval(tick, 1000) };
	reply.push(`Simulation loaded: ${scenario.title}.`);
	enter(scenario.start, reply);
	show();
}

// a command the running scenario understands, with what its patterns captured
function understood(words: string): { command: Command; captured: string[] } | null {
	const sim = running!;
	const commands = [...sim.scenario.stages[sim.stage].commands ?? [], ...sim.scenario.commands ?? []];
	const heard = aliased(words, sim.scenario.aliases ?? {});
	for (const command of commands) {
		for (const pattern of command.heard) {
			const match = new RegExp(`^(?:${pattern})$`, "i").exec(heard);
			if (match && passes(command.when, sim.values)) {
				return { command, captured: match.slice(1).map(part => numbers[part] ?? part ?? "") };
			}
		}
	}
	return null;
}

// the words with the scenario's names put right where speech recognition spells them otherwise, such as "klon" for "kaelon";
// each name's other spellings are patterns over whole words
function aliased(words: string, aliases: Record<string, string[]>): string {
	return Object.entries(aliases).reduce((text, [name, others]) => text.replace(new RegExp(`\\b(?:${others.join("|")})\\b`, "gi"), name), words);
}

// the reply as events, as quick commands give it, kept so it is voiced from the store when said again
async function* respond(question: string, tool: string, act: (reply: string[]) => void | Promise<void>): AsyncGenerator<Event> {
	const reply: string[] = [];
	yield { type: "log", question };
	yield { type: "action", text: tool, direct: true };
	await act(reply);
	const text = reply.join(" ") || "Acknowledged.";
	keep(text);
	yield { type: "text", text };
	show();
}

// the fixed lines a scenario speaks, with the voice of each, leaving out those that include values
function lines(scenario: Scenario): [string, string][] {
	const found: [string, string][] = [[`Simulation loaded: ${scenario.title}.`, "computer"]];
	const walk = (actions: Action[]): void => actions.forEach(action => {
		if ("say" in action) {
			found.push([action.say, "computer"]);
		} else if ("message" in action) {
			found.push([`Incoming message from ${action.message.from}.`, "computer"], [action.message.text, action.message.voice && hasVoice(action.message.voice) ? action.message.voice : "computer"]);
		} else if ("after" in action) {
			walk(action.do);
		} else if ("if" in action) {
			walk([...action.then, ...action.else ?? []]);
		} else if ("travel" in action) {
			walk([...action.travel.depart ?? [], ...action.travel.arrive]);
		}
	});
	[...scenario.commands ?? [], ...Object.values(scenario.stages).flatMap(stage => stage.commands ?? [])].forEach(command => walk(command.do));
	Object.values(scenario.stages).forEach(stage => {
		walk(stage.enter ?? []);
		[...stage.every ?? [], ...stage.watch ?? []].forEach(item => walk(item.do));
		found.push([(stage.hints ?? []).join(" "), "computer"]);
	});
	return found.filter(([text]) => text && !text.includes("{"));
}

// voice every scenario's fixed lines ahead of time, one after another, so simulations speak without waiting for Piper
export async function prepareSimulations(): Promise<void> {
	for (const scenario of await scenarios()) {
		for (const [text, voiceName] of lines(scenario)) {
			await prepareLine(text, voiceName);
		}
	}
}

// a name without its spaces, as speech recognition may run words together, such as "ionstorm"
function squash(text: string): string {
	return bare(text).replace(/ /g, "");
}

// an audio clip from the scenarios folder, by its file name alone, or null when there is none
export async function clip(name: string): Promise<Buffer | null> {
	const valid = /^[\w.-]+\.(?:mp3|ogg|wav)$/i.test(name);
	return valid ? readFile(path.join(folder, name)).catch(() => null) : null;
}

// simulation commands: starting, listing and ending simulations, asking what to do, the running scenario's own commands, and the main viewer
export function simulationCommand(question: string): (() => AsyncGenerator<Event>) | null {
	const words = bare(question);
	const begin = /^(?:begin|start|runs?|load|initiate|commence|engage) (?:simulation|program|scenario)(?: (.+))?$/.exec(words);
	const scenario = running ? understood(words) : null;
	const viewer = running ? viewing(words) : null;
	if (begin) {
		return () => respond(question, "simulation", async reply => {
			const all = await scenarios();
			const name = squash(begin[1] ?? "");
			const wanted = name ? all.find(item => squash(item.title).includes(name) || name.includes(squash(item.title))) : all.length === 1 ? all[0] : undefined;
			if (running) {
				reply.push(`Unable to comply. ${running.scenario.title} is running. Say end simulation first.`);
			} else if (wanted) {
				await start(wanted, reply);
			} else {
				reply.push(`Simulations available: ${all.map(item => item.title).join(", ")}. Say begin simulation, then its name.`);
			}
		});
	} else if (/\b(?:simulations|programs|scenarios)\b/.test(words) && /\b(?:list|what|which|available|show)\b/.test(words)) {
		return () => respond(question, "simulation", async reply => {
			const all = await scenarios();
			reply.push(all.map(item => `${item.title}: ${item.description}`).join(" "));
		});
	} else if (/^(?:end|exit|stop|terminate|abort|cancel|freeze) (?:simulation|program|scenario)$/.test(words)) {
		return () => respond(question, "simulation", reply => {
			if (running) {
				finish("ended", reply);
			} else {
				reply.push("No simulation is running.");
			}
		});
	} else if (running && /^(?:options|help|hints?|what (?:can|should|do) (?:i|we) do(?: now)?|what now)$/.test(words)) {
		const hints = running.scenario.stages[running.stage].hints ?? [];
		return () => respond(question, "simulation", reply => {
			reply.push(hints.length ? hints.join(" ") : "No suggestions at this time.");
		});
	} else if (scenario) {
		return () => respond(question, "simulation", reply => {
			running!.captured = scenario.captured;
			run(scenario.command.do, reply);
		});
	} else if (viewer) {
		return () => respond(question, "viewscreen", reply => viewer(running!, reply));
	}
	return null;
}

// the main viewer, which every scenario has unless its own commands say otherwise: on and off, and magnification,
// as a factor such as "magnify factor four", or doubling or halving when none is given
function viewing(words: string): ((sim: Running, reply: string[]) => void) | null {
	const magnify = /^(?:magnify|magnification|zoom in|enhance|increase magnification)(?: by)?(?: factor)?(?: (\w+(?: point \w+)?))?(?: times)?$/.exec(words);
	const given = magnify?.[1] ? Number(magnify[1].split(" ").map(word => numbers[word] ?? word).join(" ").replace(" point ", ".")) : null;
	const zoom = (sim: Running, factor: number, reply: string[]) => {
		sim.viewer = true;
		sim.magnify = Math.min(config.simulation.maxMagnify, Math.max(1, Math.round(factor * 10) / 10));
		reply.push(sim.magnify === 1 ? "Normal view." : `Magnification factor ${sim.magnify}.`);
	};
	if (/^(?:(?:put (?:it |them |us )?)?on (?:screen|viewer|main viewer)|onscreen|(?:main )?(?:viewer|viewscreen|screen) on|(?:activate|show) (?:main )?(?:viewer|viewscreen|screen)|show (?:me|us)(?: (?:it|view))?)$/.test(words)) {
		return (sim, reply) => {
			sim.viewer = true;
			reply.push("On screen.");
		};
	} else if (/^(?:off screen|offscreen|(?:main )?(?:viewer|viewscreen|screen) off|(?:close|clear|deactivate|hide) (?:main )?(?:viewer|viewscreen|screen))$/.test(words)) {
		return (sim, reply) => {
			sim.viewer = false;
			reply.push("Viewer off.");
		};
	} else if (/^(?:normal view|reset (?:view|magnification)|magnification off|cancel magnification)$/.test(words)) {
		return (sim, reply) => zoom(sim, 1, reply);
	} else if (/^(?:zoom out|reduce magnification|decrease magnification)$/.test(words)) {
		return (sim, reply) => zoom(sim, sim.magnify / 2, reply);
	} else if (magnify && given === null) {
		return (sim, reply) => zoom(sim, sim.magnify * 2, reply);
	} else if (magnify && !Number.isNaN(given)) {
		return (sim, reply) => zoom(sim, given!, reply);
	}
	return null;
}

// whether a simulation is running
export function simulating(): boolean {
	return running !== null;
}

onConnect(() => show(true));
