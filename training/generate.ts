import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { conversation, voice, type Example, type Scenario, type Turn } from "./src/build.ts";
import * as commands from "./src/commands.ts";
import * as information from "./src/information.ts";
import * as memory from "./src/memory.ts";
import { privacyProblems } from "./src/privacy.ts";
import { chance, pick, seed, weighted } from "./src/random.ts";
import * as talk from "./src/talk.ts";
import { makeWorld, type World } from "./src/world.ts";

// generate the fine-tuning conversations: training/data/train.jsonl and valid.jsonl, after checking no private detail is in them

const options = parseArgs({
	options: {
		count: { type: "string", default: "8000" },
		valid: { type: "string", default: "400" },
		seed: { type: "string", default: "1701" }
	}
}).values;

// a scenario with any history it brings, such as the question a follow-up follows
type Made = { history: Turn[]; scenario: Scenario };

const alone = (make: (world: World) => Scenario) => (world: World): Made => ({ history: [], scenario: make(world) });

// the mix of requests, by weight
const mix: [number, (world: World) => Made][] = [
	[5, alone(commands.timer)],
	[3, alone(commands.reminder)],
	[1, alone(commands.datedReminder)],
	[2, alone(commands.cancelTimer)],
	[2, alone(commands.listTimers)],
	[3, alone(commands.alert)],
	[4, alone(commands.playMusic)],
	[3, alone(commands.musicControl)],
	[1.5, alone(commands.searchMusic)],
	[3, alone(commands.locateCrew)],
	[1.5, alone(commands.statusReport)],
	[1.5, alone(commands.personalLog)],

	[6, alone(information.weather)],
	[2, information.weatherFollowUp],
	[0.7, alone(information.weatherUnknownPlace)],
	[3, alone(information.headlines)],
	[2.5, alone(information.daylight)],
	[2, alone(information.sea)],
	[3, alone(information.calendar)],
	[1, alone(information.findAppointment)],
	[5, alone(information.calculation)],
	[6, alone(information.wikipedia)],
	[1.5, () => information.wikipediaFollowUp()],
	[1, alone(information.serviceDown)],

	[5, alone(memory.remember)],
	[1, alone(memory.rememberPerson)],
	[4, alone(memory.recallAnswer)],
	[3, alone(memory.searchAnswer)],
	[2, alone(memory.notOnRecord)],
	[3, alone(memory.change)],
	[1, alone(memory.forget)],
	[1.5, alone(memory.readFile)],
	[1, alone(memory.aboutMe)],
	[1.5, alone(memory.readLog)],
	[1, alone(memory.readPersonalLog)],
	[0.7, alone(memory.listFiles)],
	[1.5, alone(memory.protectedRefusal)],
	[1.5, alone(memory.readCore)],
	[0.7, alone(memory.readClassified)],

	[4, alone(talk.timeAndDate)],
	[8, alone(talk.junk)],
	[5, alone(talk.shortCommand)],
	[2.5, alone(talk.outOfScope)],
	[2, alone(talk.unclear)],
	[2, alone(talk.helmFallback)],
	[2.5, alone(talk.closer)],
	[2, alone(talk.self)],
	[1.5, alone(talk.plainKnowledge)]
];

// earlier exchanges that the ship's own command handling answered, which the client keeps in the history the model sees
const shipExchanges: [string, string][] = [
	["set a course for vulcan", "Course laid in for Vulcan, 16 light years away. Please specify a warp speed."],
	["warp 6 engage", "Engaging at warp 6. Distance 16 light years. Estimated arrival at Vulcan in 4 minutes."],
	["raise shields", "Shields raised."],
	["lower shields", "Shields lowered."],
	["on screen", "On screen."],
	["viewer off", "Viewer off."],
	["magnify factor 4", "Magnification factor 4."],
	["full stop", "We are not moving."],
	["standard orbit", "There is no planet here to orbit."],
	["where are we", "We are in the Sol system."],
	["how long until we arrive", "Arrival at Earth in 2 minutes."],
	["set a course for starbase 74 maximum warp engage", "Engaging at warp 9. Distance 5 light years. Estimated arrival at Starbase 74 in 1 minute."],
	["damage report", "Hull integrity at 100 percent. All systems are operational."],
	["seal deck 7", "There is no hull breach on deck 7."],
	["take us to the third planet at half impulse", "Moving to Sol III at half impulse."],
	["dock at the starbase", "We are already docked at Earth Spacedock."]
];

const exchange = (say: string, heard: string): Turn[] => [{ role: "user", content: say }, { role: "assistant", content: heard }];

// an earlier exchange, with the one before it for a follow-up: another request in the same world, a ship command, or junk
function earlier(world: World): Turn[] {
	return weighted<() => Turn[]>([
		[6, () => { const made = weighted(mix)(world); return [...made.history, ...exchange(made.scenario.say, made.scenario.heard)]; }],
		[2, () => { const [say, heard] = pick(shipExchanges); return exchange(voice(say), heard); }],
		[1, () => exchange(talk.junk().say, talk.restate)]
	])();
}

function example(): Example {
	const world = makeWorld();
	const made = weighted(mix)(world);
	const before = Array.from({ length: weighted([[5, 0], [3, 1], [2, 2], [1, 3]]) }, () => earlier(world)).flat();
	const history = [...before, ...made.history].slice(-10);

	// other requests are sometimes given recalled lines that have nothing to do with them, as the semantic recall brings
	const scenario = made.scenario.recalled === undefined && chance(0.2) ? { ...made.scenario, recalled: memory.distractors(world, []) } : made.scenario;
	return conversation(world, history, scenario);
}

function generate(count: number): Example[] {
	return Array.from({ length: count }, example);
}

// the training and validation sets come from different seeds, so the validation conversations are not copies of training ones
seed(Number(options.seed));
const train = generate(Number(options.count));
seed(Number(options.seed) + 1000003);
const valid = generate(Number(options.valid));

const problems = privacyProblems([...train, ...valid]);
if (problems.length) {
	console.error(problems.slice(0, 20).join("\n"));
	console.error(`${problems.length} privacy problems found. Nothing was written.`);
	process.exitCode = 1;
} else {
	const folder = path.join(import.meta.dirname, "data");
	mkdirSync(folder, { recursive: true });
	writeFileSync(path.join(folder, "train.jsonl"), train.map(item => JSON.stringify(item)).join("\n") + "\n");
	writeFileSync(path.join(folder, "valid.jsonl"), valid.map(item => JSON.stringify(item)).join("\n") + "\n");

	// the mix by category, and the size of the conversations
	const counts = new Map<string, number>();
	train.forEach(item => counts.set(item.category, (counts.get(item.category) ?? 0) + 1));
	const characters = train.reduce((sum, item) => sum + JSON.stringify(item).length, 0);
	console.log([...counts.entries()].sort((a, b) => b[1] - a[1]).map(([category, n]) => `${String(n).padStart(6)}  ${category}`).join("\n"));
	console.log(`${train.length} training and ${valid.length} validation conversations written to ${folder}, averaging ${Math.round(characters / train.length)} characters.`);
}
