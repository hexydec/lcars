import corvus from "../missions/corvus.json" with { type: "json" };
import firstContact from "../missions/first-contact.json" with { type: "json" };
import ionStorm from "../missions/ion-storm.json" with { type: "json" };
import { changeAlert } from "./alert.ts";
import { acting, command, replies, type Act, type Command, type Handler, type Heard, type Needs, type Said } from "./command.ts";
import { announcement, receive, record } from "./comms.ts";
import { broadcast, onConnect, type Value } from "./events.ts";
import { push } from "./narrate.ts";
import { addContact, loseContact, setReadings } from "./ship/contacts.ts";
import { whereNow } from "./ship/navigation.ts";
import { findPhenomenonSpec, phenomenonValues } from "./ship/phenomena.ts";
import { addPhenomenon, addVessel, clearSpace, dismissVessel } from "./ship/programs.ts";
import { onLost, shipValues } from "./ship/systems.ts";
import { findSpec, vesselValues, type Hail } from "./ship/vessels.ts";
import { setMissionScene, setViewer, update } from "./ship/view.ts";
import { hasVoice, keep, prepareLine } from "./speech.ts";
import { discover, findSystem, forget, placeBeacon } from "./starmap.ts";
import { setCondition, type Condition as AlertCondition } from "./state.ts";
import { opening, respond, stockReplies, type Standing, type Talk } from "./talk.ts";
import { numberWords, squash } from "./words.ts";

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
// a hidden one, and lose it again; a vessel can be brought in, from a place in a system or ahead of the ship, arriving in about so many
// seconds, with a hail of its own, and sent away to warp; a phenomenon can be brought in the same way, to drift through; a message to
// someone can be recorded, the next thing said, then acted on as {1}; what is said can be sent to someone the mission talks with, whose
// reply comes as a message after a while, with what to do once it is answered: when they have agreed, when they have refused, or
// otherwise; a warning beacon can be left at the mouth of a wormhole in the system the ship is in, which stays once the mission ends;
// the ship's systems are its own, so a mission changes only its own values, and is won or failed by ending it, or lost when the ship is
type Action =
	| { say: string }
	| { message: { from: string; text: string; voice?: string; clip?: string; answered?: Action[] } }
	| { record: { to: string; do: Action[] } }
	| { talk: { to: string; said: string; agreed?: Action[]; refused?: Action[]; answered?: Action[] } }
	| { sound: string }
	| { play: string }
	| { set: Record<string, Value> }
	| { add: Record<string, number> }
	| { choose: Record<string, Value[]> }
	| { routine: string }
	| { stage: string }
	| { screen: string | null }
	| { beacon: string }
	| { viewer: boolean }
	| { alert: AlertCondition }
	| { discover: string }
	| { contact: { name: string; system: string; at: string; aliases?: string[] } }
	| { lose: string }
	| { vessel: { name: string; system?: string; from?: string; arrives?: number; hail?: Hail } }
	| { dismiss: string }
	| { phenomenon: { name: string; system?: string; from?: string; arrives?: number } }
	| { after: number; do: Action[] }
	| { if: Test; then: Action[]; else?: Action[] }
	| { end: "won" | "failed" };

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

// a mission: its commands, repeats and watches that apply in every stage, its routines, which are actions it can run by name, those it
// talks with, by name, and its limits, which keep values within a lowest and highest; the places it goes are on the star chart, hidden
// until found when they are new, and those it finds are hidden again as it starts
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
	talks?: Record<string, Talk>;
	commands?: MissionCommand[];
	every?: Every[];
	watch?: Watch[];
	stages: Record<string, Stage>;
};

// what was said that set actions going, kept with them: the words as said, to judge courtesy by, and what was captured, for {1} and on
type Words = { heard: string; captured: string[] };

// a stage as entered: its name, what is due in it, the seconds since, and which of its watches pass; each entry is a new one
type Entered = { name: string; timers: { at: number; do: Action[]; words: Words }[]; ticks: number; watched: boolean[] };

// the mission under way: the stage entered, its values, the talks with each it talks with, each after the one before, and its clock
type Running = {
	mission: Mission;
	stage: Entered;
	values: Record<string, Value>;
	standings: Record<string, Promise<Standing>>;
	elapsed: number;
	watched: boolean[];
	clock: ReturnType<typeof setInterval>;
};

// about how long a vessel or phenomenon brought in takes to reach the ship, in seconds, when the mission doesn't say
const defaultArrival = 30;

// actions set going by nothing said, such as a repeat or a watch
const unsaid: Words = { heard: "", captured: [] };

let running: Running | null = null;

// every mission, each a JSON file in missions/ imported here, with its audio clips in public/missions/; the files' types are read too
// narrowly to compare with a mission's
const all = [corvus, firstContact, ionStorm] as unknown as Mission[];

// the missions as the missions panel lists them
export function missionList(): Promise<{ title: string; description: string }[]> {
	return Promise.resolve(all.map(mission => ({ title: mission.title, description: mission.description })));
}

// tell the browser which mission is under way, if any
function show(): void {
	broadcast({ type: "mission", title: running?.mission.title ?? null });
}

// a value by name: the ship's own, such as hull, shields or the system it is in, a vessel's or phenomenon's state by its name, or
// the mission's
function valueOf(sim: Running, name: string): Value | undefined {
	return shipValues()[name] ?? vesselValues()[name] ?? phenomenonValues()[name] ?? sim.values[name];
}

// put values into text, whole numbers for numbers, and what a command captured for {1}, {2} and so on
function fill(text: string, sim: Running, words: Words): string {
	return text.replace(/\{(\w+)\}/g, (match, name: string) => {
		const value = /^\d+$/.test(name) ? words.captured[Number(name) - 1] : valueOf(sim, name);
		return typeof value === "number" ? String(Math.round(value)) : String(value ?? match);
	});
}

function passes(test: Test | undefined, sim: Running, words: Words): boolean {
	const value = (name: string) => valueOf(sim, fill(name, sim, words));
	return !test || (
		Object.entries(test.is ?? {}).every(([name, wanted]) => value(name) === wanted)
		&& Object.entries(test.below ?? {}).every(([name, limit]) => Number(value(name)) < limit)
		&& Object.entries(test.above ?? {}).every(([name, limit]) => Number(value(name)) > limit)
	);
}

// change one of the mission's values, kept within the mission's limits for it
function change(sim: Running, name: string, value: Value): void {
	const limit = sim.mission.limits?.[name];
	sim.values[name] = limit && typeof value === "number" ? Math.min(limit[1], Math.max(limit[0], value)) : value;
}

// whether the stage entry is still the one under way, as anything waiting on it is dropped once the mission moves on or ends
function current(stage: Entered): boolean {
	return running?.stage === stage;
}

// carry out a mission's actions, with the words that set them going; what is said goes in the reply when there is one, and is pushed
// to the browser otherwise
function run(actions: Action[], reply: string[] | null, words: Words): void {
	for (const action of actions) {
		if (running) {
			const sim = running,
					stage = sim.stage;
			if ("say" in action) {
				const text = fill(action.say, sim, words);
				if (reply) {
					reply.push(text);
				} else {
					push(text);
				}
			} else if ("message" in action) {
				receive(action.message.from, fill(action.message.text, sim, words), action.message.voice ?? null, action.message.clip ?? null, () => {
					if (current(stage)) {
						run(action.message.answered ?? [], null, words);
					}
				});
			} else if ("talk" in action) {
				const to = action.talk.to,
						talk = sim.mission.talks![to],
						said = fill(action.talk.said, sim, words);

				// each thing said waits for the reply to the one before, so it is judged on how the talks stand after it
				sim.standings[to] = (sim.standings[to] ?? Promise.resolve(opening)).then(standing => respond(talk, said, words.heard, standing).then(found => {
					if (current(stage)) {
						const answered = (found.ended === "agreed" ? action.talk.agreed : found.ended === "refused" ? action.talk.refused : action.talk.answered) ?? [];
						run([{ after: found.delay, do: [{ message: { from: talk.from, text: found.reply, voice: talk.voice, answered } }] }], null, words);
						return found.standing;
					}
					return standing;
				}).catch((error: Error) => {
					console.error(`Talking with ${to} failed: ${error.message}`);
					if (current(stage)) {
						push("No reply was received.");
					}
					return standing;
				}));
			} else if ("record" in action) {
				record(action.record.to, (said, reply) => {
					if (current(stage)) {
						run(action.record.do, reply, { heard: said.text, captured: [said.words] });
					}
				});
			} else if ("sound" in action) {
				push("", action.sound);
			} else if ("play" in action) {
				push("", null, null, action.play);
			} else if ("set" in action) {
				Object.entries(action.set).forEach(([name, value]) => change(sim, fill(name, sim, words), value));
			} else if ("add" in action) {
				Object.entries(action.add).forEach(([name, amount]) => {
					const key = fill(name, sim, words);
					change(sim, key, Number(valueOf(sim, key) ?? 0) + amount);
				});
			} else if ("choose" in action) {
				Object.entries(action.choose).forEach(([name, options]) => change(sim, fill(name, sim, words), options[Math.floor(Math.random() * options.length)]));
			} else if ("routine" in action) {
				run(sim.mission.routines?.[action.routine] ?? [], reply, words);
			} else if ("stage" in action) {
				enter(action.stage, reply, words);
			} else if ("screen" in action) {
				setMissionScene(action.screen);
			} else if ("beacon" in action) {
				const now = whereNow(),
						system = now.system ? findSystem(now.system) : null,
						wormhole = system?.wormholes?.find(item => item.name === action.beacon);
				if (system && wormhole && now.local) {
					placeBeacon(system, wormhole, now.local);
					update();
				}
			} else if ("viewer" in action) {
				setViewer(action.viewer);
			} else if ("alert" in action) {
				changeAlert(action.alert);
			} else if ("discover" in action) {
				discover(action.discover);
				update();
			} else if ("contact" in action) {
				addContact(action.contact.name, action.contact.aliases ?? [], action.contact.system, action.contact.at);
			} else if ("lose" in action) {
				loseContact(action.lose);
			} else if ("vessel" in action) {
				addVessel(action.vessel.name, action.vessel.system ?? null, action.vessel.from ?? null, action.vessel.arrives ?? defaultArrival, action.vessel.hail ?? null);
			} else if ("dismiss" in action) {
				dismissVessel(action.dismiss);
			} else if ("phenomenon" in action) {
				addPhenomenon(action.phenomenon.name, action.phenomenon.system ?? null, action.phenomenon.from ?? null, action.phenomenon.arrives ?? defaultArrival);
			} else if ("after" in action) {
				stage.timers.push({ at: Date.now() + action.after * 1000, do: action.do, words });
			} else if ("if" in action) {
				run(passes(action.if, sim, words) ? action.then : action.else ?? [], reply, words);
			} else if ("end" in action) {
				finish(action.end, reply);
			}
		}
	}
}

// a stage just entered, with nothing yet due in it
function entry(name: string): Entered {
	return { name, timers: [], ticks: 0, watched: [] };
}

// move to a stage, as a new entry even when it is the one under way, dropping anything still due from the one before
function enter(name: string, reply: string[] | null, words: Words): void {
	const sim = running!;
	sim.stage = entry(name);
	setReadings(sim.mission.stages[name].readings ?? {});
	run(sim.mission.stages[name].enter ?? [], reply, words);
}

// end the mission: won, failed, lost with the ship destroyed or captured, or aborted; the ship keeps whatever damage it took, the
// sensors lose whatever the mission had them find, and the vessels and phenomena it brought in are gone
function finish(outcome: "won" | "failed" | "lost" | "captured" | "ended", reply: string[] | null): void {
	const sim = running!;
	clearInterval(sim.clock);
	running = null;
	setCondition("normal");
	loseContact(null);
	clearSpace();
	setReadings({});
	setMissionScene(null);
	const closing = outcome === "won" ? "Mission complete."
		: outcome === "failed" ? "Mission failed."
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
function repeat(items: Every[], count: number, still: () => boolean): void {
	items.forEach(item => {
		if (still() && count % item.seconds === 0 && passes(item.when, running!, unsaid)) {
			run(item.do, null, unsaid);
		}
	});
}

// run each watch's actions once as its test starts to pass
function watch(items: Watch[], watched: boolean[], still: () => boolean): void {
	items.forEach((item, i) => {
		const passing = still() && passes(item.when, running!, unsaid);
		if (passing && !watched[i]) {
			run(item.do, null, unsaid);
		}
		watched[i] = passing;
	});
}

// once a second: run what is due until one moves the stage on, then the stage's repeats and watches, then the mission's own, which
// apply in every stage
function tick(): void {
	const sim = running!,
			entered = sim.stage,
			stage = sim.mission.stages[entered.name],
			now = Date.now(),
			due = entered.timers.filter(timer => timer.at <= now),
			sameStage = () => current(entered),
			stillRunning = () => running === sim;
	entered.timers = entered.timers.filter(timer => timer.at > now);
	entered.ticks++;
	sim.elapsed++;
	due.forEach(timer => {
		if (sameStage()) {
			run(timer.do, null, timer.words);
		}
	});
	repeat(stage.every ?? [], entered.ticks, sameStage);
	repeat(sim.mission.every ?? [], sim.elapsed, stillRunning);
	watch(stage.watch ?? [], entered.watched, sameStage);
	watch(sim.mission.watch ?? [], sim.watched, stillRunning);
}

function start(mission: Mission, reply: string[]): void {
	running = { mission, stage: entry(mission.start), values: { ...mission.values }, standings: {}, elapsed: 0, watched: [], clock: setInterval(tick, 1000) };
	reply.push(`Mission accepted: ${mission.title}.`);
	lines(mission).forEach(([text, voiceName]) => prepareLine(text, voiceName));
	forget(mission.hidden ?? []);
	setMissionScene(mission.screen ?? null);
	enter(mission.start, reply, unsaid);
	show();
}

// a command the mission under way understands, with the words that set it going: as they were said, and what its patterns captured
function understood(said: Said): { command: MissionCommand; words: Words } | null {
	const sim = running!,
			commands = [...sim.mission.stages[sim.stage.name].commands ?? [], ...sim.mission.commands ?? []],
			heard = aliased(said.words, sim.mission.aliases ?? {});
	for (const command of commands) {
		for (const pattern of command.heard) {
			const match = new RegExp(`^(?:${pattern})$`, "i").exec(heard),
					words = { heard: said.text, captured: match?.slice(1).map(part => numberWords[part] ?? part ?? "") ?? [] };
			if (match && passes(command.when, sim, words)) {
				return { command, words };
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
		} else if ("talk" in action) {
			walk([...action.talk.agreed ?? [], ...action.talk.refused ?? [], ...action.talk.answered ?? []]);
		} else if ("record" in action) {
			found.push(["Transmission cancelled.", "computer"]);
			walk(action.record.do);
		} else if ("phenomenon" in action) {
			found.push(...Object.values(findPhenomenonSpec(action.phenomenon.name)?.lines ?? {}).map((line): [string, string] => [line, "computer"]));
		} else if ("vessel" in action) {
			const spec = findSpec(action.vessel.name),
					hail = action.vessel.hail ?? spec?.hail;
			found.push(...Object.values(spec?.lines ?? {}).map((line): [string, string] => [line, "computer"]));
			found.push(...hail ? [[announcement(hail.from), "computer"], [hail.text, hail.voice && hasVoice(hail.voice) ? hail.voice : "computer"]] as [string, string][] : []);
		} else if ("after" in action) {
			walk(action.do);
		} else if ("if" in action) {
			walk([...action.then, ...action.else ?? []]);
		}
	});
	[...mission.commands ?? [], ...Object.values(mission.stages).flatMap(stage => stage.commands ?? [])].forEach(command => walk(command.do));
	[...mission.every ?? [], ...mission.watch ?? []].forEach(item => walk(item.do));
	Object.values(mission.routines ?? {}).forEach(walk);
	Object.values(mission.talks ?? {}).forEach(talk => {
		const voice = talk.voice && hasVoice(talk.voice) ? talk.voice : "computer";
		found.push([announcement(talk.from), "computer"], ...stockReplies(talk).map((text): [string, string] => [text, voice]));
	});
	Object.values(mission.stages).forEach(stage => {
		walk(stage.enter ?? []);
		[...stage.every ?? [], ...stage.watch ?? []].forEach(item => walk(item.do));
		found.push([(stage.hints ?? []).join(" "), "computer"]);
	});
	return found.filter(([text]) => text && !text.includes("{"));
}



// mission commands the phrase tree reaches, by name, each reply kept so it is voiced from the store when said again
function missionReplies(acts: Record<string, ((heard: Heard) => Act) | Needs>): Record<string, Handler> {
	return replies(Object.fromEntries(Object.entries(acts).map(([name, given]) => [name, (heard: Heard): Act => async reply => {
		await acting(name, given)(heard)(reply);
		keep(reply.join(" "));
	}])));
}

// starting a mission by name, "begin mission ion storm", or the list of them when none is named; listing them in the missions panel;
// aborting the one under way; and its hints, "what now", "what are our orders"
export const missionHandlers = missionReplies({
	begin_mission: {
		parse: ({ rest }) => ({ mission: rest }),
		ready: () => true,
		act: ({ mission }) => reply => {
			const name = squash(mission),
					wanted = name ? all.find(item => squash(item.title).includes(name) || name.includes(squash(item.title))) : undefined;
			if (running) {
				reply.push(`Unable to comply. The ${running.mission.title} mission is under way. Say abort mission first.`);
			} else if (wanted) {
				start(wanted, reply);
			} else {
				reply.push(`Missions available: ${all.map(item => item.title).join(", ")}. Say begin mission, then its name.`);
			}
		}
	},
	list_missions: () => reply => {
		broadcast({ type: "panel", panel: "missions", focus: null });
		reply.push(all.map(item => `${item.title}: ${item.description}`).join(" "));
	},
	abort_mission: () => reply => {
		if (running) {
			finish("ended", reply);
		} else {
			reply.push("No mission is in progress.");
		}
	},
	mission_hints: () => reply => {
		const given = running?.mission.stages[running.stage.name].hints ?? [];
		reply.push(!running ? "No mission is in progress." : given.length ? given.join(" ") : "No suggestions at this time.");
	}
});

// the commands of the mission under way, which come before the phrase tree, keeping the words as they were said for someone it talks
// with to judge their courtesy
export const missionOwn = missionCommand("mission", said => {
	const found = running ? understood(said) : null;
	return found && (reply => run(found.command.do, reply, found.words));
});

// the ship lost ends the mission under way, as it was destroyed or captured
onLost(how => {
	if (running) {
		finish(how === "captured" ? "captured" : "lost", null);
	}
});

onConnect(send => send({ type: "mission", title: running?.mission.title ?? null }));
