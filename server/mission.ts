import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { changeAlert } from "./alert.ts";
import { command, type Act, type Command, type Said } from "./command.ts";
import { announcement, receive } from "./comms.ts";
import config from "./config.ts";
import { broadcast, onConnect, type Value } from "./events.ts";
import { push } from "./narrate.ts";
import { addContact, loseContact, setReadings } from "./ship/contacts.ts";
import { destroyShip, onDestroyed, openBreach, setShipValue, shipValues } from "./ship/systems.ts";
import { setMissionScene, setViewer, update } from "./ship/view.ts";
import { hasVoice, keep, prepareLine } from "./speech.ts";
import { discover, forget } from "./starmap.ts";
import { setCondition, type Condition as AlertCondition } from "./state.ts";
import { bare, numberWords } from "./words.ts";

// a test on the mission's values and the ship's: each value named in "is" must equal its value, and each in "below" or "above" be less or more;
// names can include values in braces, such as "sealed{deck}"
type Test = {
	is?: Record<string, Value>;
	below?: Record<string, number>;
	above?: Record<string, number>;
};

// what a mission can do; text can include values in braces, such as "Hull integrity at {hull} percent."; a message is a hail that
// waits to be answered, with what to do once it is, if the stage that sent it is still under way; a hidden system or wormhole can be
// added to the chart; the sensors can find a contact the ship can approach, where a planet, station or wormhole of a system lies, even
// a hidden one, and lose it again; the ship can be lost with it destroyed or captured
type Action =
	| { say: string }
	| { message: { from: string; text: string; voice?: string; answered?: Action[] } }
	| { sound: string }
	| { effect: string }
	| { play: string }
	| { set: Record<string, Value> }
	| { add: Record<string, number> }
	| { choose: Record<string, Value[]> }
	| { routine: string }
	| { stage: string }
	| { screen: string | null }
	| { viewer: boolean }
	| { alert: AlertCondition }
	| { breach: true }
	| { discover: string }
	| { contact: { name: string; system: string; at: string; aliases?: string[] } }
	| { lose: string }
	| { after: number; do: Action[] }
	| { if: Test; then: Action[]; else?: Action[] }
	| { end: "won" | "lost" | "captured" };

// a command the mission understands: the ways of saying it, as patterns over the simplified words, and what it does;
// the first whose pattern matches and whose test passes is used, and what a pattern captures is available as {1}, {2} and so on
type MissionCommand = {
	heard: string[];
	when?: Test;
	do: Action[];
};

// actions repeated every so many seconds while a test passes, and actions run once as a test starts to pass
type Every = { seconds: number; when?: Test; do: Action[] };
type Watch = { when: Test; do: Action[] };

// a stage: what it does as it begins, the commands it understands, its repeats and watches, what it adds to a scan of a system, by
// the system's name, and its hints
type Stage = {
	enter?: Action[];
	commands?: MissionCommand[];
	every?: Every[];
	watch?: Watch[];
	readings?: Record<string, string>;
	hints?: string[];
};

// a mission: its commands, repeats and watches that apply in every stage, its routines, which are actions it can run by name, and its
// limits, which keep values within a lowest and highest; the places it goes are on the star chart, hidden until found when they are new,
// and those it finds are hidden again as it starts
type Mission = {
	title: string;
	description: string;
	start: string;
	hidden?: string[];
	screen?: string;
	aliases?: Record<string, string[]>;
	values: Record<string, Value>;
	limits?: Record<string, [number, number]>;
	routines?: Record<string, Action[]>;
	commands?: MissionCommand[];
	every?: Every[];
	watch?: Watch[];
	stages: Record<string, Stage>;
};

type Running = {
	mission: Mission;
	stage: string;
	values: Record<string, Value>;
	captured: string[];
	timers: { at: number; do: Action[] }[];
	ticks: number;
	elapsed: number;
	watched: boolean[];
	watchedAlways: boolean[];
	clock: NodeJS.Timeout;
};

// the ship's values a mission can change
const shipSettable = new Set(["hull", "shields", "weapons"]);

const folder = path.resolve(import.meta.dirname, "..", config.missions.folder);

let running: Running | null = null;

async function missions(): Promise<Mission[]> {
	const files = (await readdir(folder)).filter(file => file.endsWith(".json"));
	return Promise.all(files.map(async file => JSON.parse(await readFile(path.join(folder, file), "utf8"))));
}

// the missions as the missions panel lists them
export async function missionList(): Promise<{ title: string; description: string }[]> {
	return (await missions()).map(mission => ({ title: mission.title, description: mission.description }));
}

// tell the browser which mission is under way, if any
function show(): void {
	broadcast({ type: "mission", title: running?.mission.title ?? null });
}

// a value by name: the ship's own, such as hull, shields or the system it is in, or the mission's
function valueOf(sim: Running, name: string): Value | undefined {
	return shipValues()[name] ?? sim.values[name];
}

// put values into text, whole numbers for numbers, and what a command captured for {1}, {2} and so on
function fill(text: string, sim: Running): string {
	return text.replace(/\{(\w+)\}/g, (match, name: string) => {
		const value = /^\d+$/.test(name) ? sim.captured[Number(name) - 1] : valueOf(sim, name);
		return typeof value === "number" ? String(Math.round(value)) : String(value ?? match);
	});
}

function passes(test: Test | undefined, sim: Running): boolean {
	const value = (name: string) => valueOf(sim, fill(name, sim));
	return !test || (
		Object.entries(test.is ?? {}).every(([name, wanted]) => value(name) === wanted)
		&& Object.entries(test.below ?? {}).every(([name, limit]) => Number(value(name)) < limit)
		&& Object.entries(test.above ?? {}).every(([name, limit]) => Number(value(name)) > limit)
	);
}

// change a value: the ship's hull, shields or weapons, or one of the mission's own, kept within the mission's limits for it
function change(sim: Running, name: string, value: Value): void {
	const limit = sim.mission.limits?.[name];
	if (shipSettable.has(name)) {
		setShipValue(name, value);
	} else {
		sim.values[name] = limit && typeof value === "number" ? Math.min(limit[1], Math.max(limit[0], value)) : value;
	}
}

// carry out a mission's actions; what is said goes in the reply when there is one, and is pushed to the browser otherwise
function run(actions: Action[], reply: string[] | null): void {
	for (const action of actions) {
		if (running) {
			const sim = running;
			if ("say" in action) {
				const text = fill(action.say, sim);
				if (reply) {
					reply.push(text);
				} else {
					push(text);
				}
			} else if ("message" in action) {
				const stage = sim.stage;
				receive(action.message.from, fill(action.message.text, sim), action.message.voice ?? null, () => {
					if (running === sim && sim.stage === stage) {
						run(action.message.answered ?? [], null);
					}
				});
			} else if ("sound" in action) {
				push("", action.sound);
			} else if ("effect" in action) {
				broadcast({ type: "effect", sound: action.effect });
			} else if ("play" in action) {
				push("", null, null, action.play);
			} else if ("set" in action) {
				Object.entries(action.set).forEach(([name, value]) => change(sim, fill(name, sim), value));
			} else if ("add" in action) {
				Object.entries(action.add).forEach(([name, amount]) => {
					const key = fill(name, sim);
					change(sim, key, Number(valueOf(sim, key) ?? 0) + amount);
				});
			} else if ("choose" in action) {
				Object.entries(action.choose).forEach(([name, options]) => change(sim, fill(name, sim), options[Math.floor(Math.random() * options.length)]));
			} else if ("routine" in action) {
				run(sim.mission.routines?.[action.routine] ?? [], reply);
			} else if ("stage" in action) {
				enter(action.stage, reply);
			} else if ("screen" in action) {
				setMissionScene(action.screen);
			} else if ("viewer" in action) {
				setViewer(action.viewer);
			} else if ("alert" in action) {
				changeAlert(action.alert);
			} else if ("breach" in action) {
				openBreach();
			} else if ("discover" in action) {
				discover(action.discover);
				update();
			} else if ("contact" in action) {
				addContact(action.contact.name, action.contact.aliases ?? [], action.contact.system, action.contact.at);
			} else if ("lose" in action) {
				loseContact(action.lose);
			} else if ("after" in action) {
				sim.timers.push({ at: Date.now() + action.after * 1000, do: action.do });
			} else if ("if" in action) {
				run(passes(action.if, sim) ? action.then : action.else ?? [], reply);
			} else if (action.end === "lost" || action.end === "captured") {
				finish(action.end, reply);
				destroyShip();
			} else {
				finish(action.end, reply);
			}
		}
	}
}

// move to a stage, dropping anything still due from the one before
function enter(name: string, reply: string[] | null): void {
	const sim = running!;
	sim.stage = name;
	sim.timers = [];
	sim.ticks = 0;
	sim.watched = [];
	setReadings(sim.mission.stages[name].readings ?? {});
	run(sim.mission.stages[name].enter ?? [], reply);
}

// end the mission: won, lost with the ship destroyed or captured, or aborted; the ship keeps whatever damage it took, and the sensors
// lose whatever the mission had them find
function finish(outcome: "won" | "lost" | "captured" | "ended", reply: string[] | null): void {
	const sim = running!;
	clearInterval(sim.clock);
	running = null;
	setCondition("normal");
	loseContact(null);
	setReadings({});
	setMissionScene(null);
	const closing = outcome === "won" ? "Mission complete."
		: outcome === "lost" ? "Mission failed. The ship was destroyed."
		: outcome === "captured" ? "Mission failed. The ship was captured."
		: "Mission aborted.";
	if (reply) {
		reply.push(closing);
	} else {
		push(closing);
	}
	show();
}

// run repeating actions that are due, while what they belong to is still current, as an action can move on or end the mission
function repeat(items: Every[], count: number, current: () => boolean): void {
	items.forEach(item => {
		if (current() && count % item.seconds === 0 && passes(item.when, running!)) {
			run(item.do, null);
		}
	});
}

// run each watch's actions once as its test starts to pass
function watch(items: Watch[], watched: boolean[], current: () => boolean): void {
	items.forEach((item, i) => {
		const passing = current() && passes(item.when, running!);
		if (passing && !watched[i]) {
			run(item.do, null);
		}
		watched[i] = passing;
	});
}

// once a second: run what is due, then the stage's repeats and watches, then the mission's own, which apply in every stage
function tick(): void {
	const sim = running!;
	const current = sim.stage;
	const stage = sim.mission.stages[current];
	const now = Date.now();
	const due = sim.timers.filter(timer => timer.at <= now);
	const sameStage = () => running === sim && sim.stage === current;
	const stillRunning = () => running === sim;
	sim.timers = sim.timers.filter(timer => timer.at > now);
	sim.ticks++;
	sim.elapsed++;
	due.forEach(timer => run(timer.do, null));
	repeat(stage.every ?? [], sim.ticks, sameStage);
	repeat(sim.mission.every ?? [], sim.elapsed, stillRunning);
	watch(stage.watch ?? [], sim.watched, sameStage);
	watch(sim.mission.watch ?? [], sim.watchedAlways, stillRunning);
}

function start(mission: Mission, reply: string[]): void {
	running = { mission, stage: mission.start, values: { ...mission.values }, captured: [], timers: [], ticks: 0, elapsed: 0, watched: [], watchedAlways: [], clock: setInterval(tick, 1000) };
	reply.push(`Mission accepted: ${mission.title}.`);
	forget(mission.hidden ?? []);
	setMissionScene(mission.screen ?? null);
	enter(mission.start, reply);
	show();
}

// a command the mission under way understands, with what its patterns captured
function understood(words: string): { command: MissionCommand; captured: string[] } | null {
	const sim = running!;
	const commands = [...sim.mission.stages[sim.stage].commands ?? [], ...sim.mission.commands ?? []];
	const heard = aliased(words, sim.mission.aliases ?? {});
	for (const command of commands) {
		for (const pattern of command.heard) {
			const match = new RegExp(`^(?:${pattern})$`, "i").exec(heard);
			if (match && passes(command.when, sim)) {
				return { command, captured: match.slice(1).map(part => numberWords[part] ?? part ?? "") };
			}
		}
	}
	return null;
}

// the words with the mission's names put right where speech recognition spells them otherwise, such as "klon" for "kaelon";
// each name's other spellings are patterns over whole words
function aliased(words: string, aliases: Record<string, string[]>): string {
	return Object.entries(aliases).reduce((text, [name, others]) => text.replace(new RegExp(`\\b(?:${others.join("|")})\\b`, "gi"), name), words);
}

// a mission command, whose reply is kept so it is voiced from the store when said again
function missionCommand(name: string, match: (said: Said) => Act | null): Command {
	return command(name, said => {
		const act = match(said);
		return act && (async reply => {
			await act(reply);
			keep(reply.join(" "));
		});
	});
}

// the fixed lines a mission speaks, with the voice of each, leaving out those that include values
function lines(mission: Mission): [string, string][] {
	const found: [string, string][] = [[`Mission accepted: ${mission.title}.`, "computer"]];
	const walk = (actions: Action[]): void => actions.forEach(action => {
		if ("say" in action) {
			found.push([action.say, "computer"]);
		} else if ("message" in action) {
			found.push([announcement(action.message.from), "computer"], [action.message.text, action.message.voice && hasVoice(action.message.voice) ? action.message.voice : "computer"]);
			walk(action.message.answered ?? []);
		} else if ("after" in action) {
			walk(action.do);
		} else if ("if" in action) {
			walk([...action.then, ...action.else ?? []]);
		}
	});
	[...mission.commands ?? [], ...Object.values(mission.stages).flatMap(stage => stage.commands ?? [])].forEach(command => walk(command.do));
	[...mission.every ?? [], ...mission.watch ?? []].forEach(item => walk(item.do));
	Object.values(mission.routines ?? {}).forEach(walk);
	Object.values(mission.stages).forEach(stage => {
		walk(stage.enter ?? []);
		[...stage.every ?? [], ...stage.watch ?? []].forEach(item => walk(item.do));
		found.push([(stage.hints ?? []).join(" "), "computer"]);
	});
	return found.filter(([text]) => text && !text.includes("{"));
}

// voice every mission's fixed lines ahead of time, one after another, so missions speak without waiting for Piper
export async function prepareMissions(): Promise<void> {
	for (const mission of await missions()) {
		for (const [text, voiceName] of lines(mission)) {
			await prepareLine(text, voiceName);
		}
	}
}

// a name without its spaces, as speech recognition may run words together, such as "ionstorm"
function squash(text: string): string {
	return bare(text).replace(/ /g, "");
}

// an audio clip from the missions folder, by its file name alone, or null when there is none
export async function clip(name: string): Promise<Buffer | null> {
	const valid = /^[\w.-]+\.(?:mp3|ogg|wav)$/i.test(name);
	return valid ? readFile(path.join(folder, name)).catch(() => null) : null;
}

// starting a mission: "begin mission ion storm", or "start mission" for a list of them
const begin = missionCommand("begin_mission", said => {
	const asked = /^(?:begin|start|accept|load|initiate|commence|engage|run) (?:mission|missions)(?: (.+))?$/.exec(said.words);
	return asked && (async reply => {
		const all = await missions();
		const name = squash(asked[1] ?? "");
		const wanted = name ? all.find(item => squash(item.title).includes(name) || name.includes(squash(item.title))) : undefined;
		if (running) {
			reply.push(`Unable to comply. The ${running.mission.title} mission is under way. Say abort mission first.`);
		} else if (wanted) {
			start(wanted, reply);
		} else {
			reply.push(`Missions available: ${all.map(item => item.title).join(", ")}. Say begin mission, then its name.`);
		}
	});
});

// "list missions", "what missions are available", "show missions", which opens the missions panel
const list = missionCommand("list_missions", said => /\b(?:missions|assignments)\b/.test(said.words) && /\b(?:list|what|which|available|show|any)\b/.test(said.words) ? async reply => {
	const all = await missions();
	broadcast({ type: "panel", panel: "missions" });
	reply.push(all.map(item => `${item.title}: ${item.description}`).join(" "));
} : null);

// "abort mission", "end mission"
const abort = missionCommand("abort_mission", said => /^(?:end|exit|stop|terminate|abort|cancel|abandon) (?:mission|missions)$/.test(said.words) ? reply => {
	if (running) {
		finish("ended", reply);
	} else {
		reply.push("No mission is in progress.");
	}
} : null);

// "what now", "what are our orders", while a mission is under way
const hints = missionCommand("mission_hints", said => {
	const asked = running && /^(?:options|help|hints?|what (?:can|should|do) (?:i|we) do(?: now)?|what now|orders|what are (?:our|my) orders)$/.test(said.words);
	const given = running?.mission.stages[running.stage].hints ?? [];
	return asked ? reply => {
		reply.push(given.length ? given.join(" ") : "No suggestions at this time.");
	} : null;
});

// the commands of the mission under way
const own = missionCommand("mission", said => {
	const found = running ? understood(said.words) : null;
	return found && (reply => {
		running!.captured = found.captured;
		run(found.command.do, reply);
	});
});

export const missionCommands = [begin, list, abort, hints, own];

// the ship lost to a failing hull ends the mission under way
onDestroyed(() => {
	if (running) {
		finish("lost", null);
	}
});

onConnect(send => send({ type: "mission", title: running?.mission.title ?? null }));
