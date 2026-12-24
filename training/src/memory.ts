import { stardate } from "../../shared/stardate.ts";
import { addDays, call, isoDate, reply, use, voice, type Scenario, type Step } from "./build.ts";
import { between, chance, fill, pick, sample, shuffle, weighted } from "./random.ts";
import { crew, crewFact, factKinds, fileText, people, recallLine, searchLine, type Fact, type FactKind, type MemoryFile, type World } from "./world.ts";

// requests about the memory banks: remembering, recalling, searching, correcting and forgetting facts, the logs, and the protected areas

const acknowledgements = ["Acknowledged.", "Acknowledged.", "Noted.", "Stored."];

function capitalise(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

function fileFor(world: World, kind: FactKind): MemoryFile | undefined {
	return world.files.find(file => file.path === kind.file);
}

// how a whole short file is recalled, or one of its lines
function recalledFile(file: MemoryFile): string {
	return `${file.path}:\n${fileText(file).trim()}`;
}

function recalledFact(world: World, fact: Fact): string {
	const file = fileFor(world, fact.kind)!;
	return file.lines.length <= 6 ? recalledFile(file) : recallLine(fact);
}

// recalled lines that have nothing to do with the request, as the semantic recall sometimes brings
export function distractors(world: World, not: string[]): string[] {
	const others = world.facts.filter(fact => !not.includes(fact.kind.key));
	return chance(0.5) ? sample(others, between(1, 2)).map(fact => recalledFact(world, fact)).filter((line, i, all) => all.indexOf(line) === i) : [];
}

// a fact kind with a fresh value, either about the user or a crew member, that the world has not stored yet
function newFact(world: World): Fact {
	const kinds = [...factKinds, ...Array.from({ length: 4 }, () => crewFact().kind)].filter(kind => !world.facts.some(fact => fact.kind.key === kind.key));
	const kind = pick(kinds);
	const value = kind.values();
	return { kind, value, line: `- ${fill(kind.stored, { v: value })}` };
}

// what a fact is about, as said: "your favourite drink" or "Riker's birthday"
function subjectOf(kind: FactKind): string {
	const member = crew.find(item => kind.query.startsWith(item.name + " "));
	return member ? `${member.name}'s ${kind.query.slice(member.name.length + 1)}` : `your ${kind.query}`;
}

function tellWords(kind: FactKind, value: string): string {
	return fill(pick(kind.tell), { v: value });
}

// remember something new: appended to its file if the index lists it, otherwise a new file and a line for it in the index
export function remember(world: World): Scenario {
	const fact = newFact(world);
	const file = fileFor(world, fact.kind);
	const words = tellWords(fact.kind, fact.value);
	const text = `${pick(acknowledgements)} ${fill(fact.kind.answer, { v: fact.value })}`;
	const steps: Step[] = file
		? [use("append_memory", { path: file.path, content: fact.line }, `Appended to ${file.path}`)]
		: [{
			calls: [
				call("write_memory", { path: fact.kind.file, content: `# ${fact.kind.title}\n\n${fact.line}\n` }),
				call("append_memory", { path: "data/index.md", content: `- ${fact.kind.file}: ${fact.kind.about}` })
			],
			results: [`Created ${fact.kind.file}`, "Appended to data/index.md"]
		}];
	return {
		category: file ? "remember append" : "remember new file",
		say: voice(chance(0.3) && !words.startsWith("remember") ? `remember ${words}` : words),
		recalled: file && chance(0.6) ? [recalledFile(file)] : distractors(world, []),
		steps: [...steps, reply(text)],
		heard: text
	};
}

// a stored fact asked about, answered from the recalled lines without a tool
export function recallAnswer(world: World): Scenario {
	const fact = pick(world.facts);
	const answer = fill(fact.kind.answer, { v: fact.value });
	return {
		category: "recall answer",
		say: voice(pick(fact.kind.ask)),
		recalled: shuffle([recalledFact(world, fact), ...distractors(world, [fact.kind.key])]),
		steps: [reply(answer)],
		heard: answer
	};
}

// a stored fact asked about when recall missed it: search, then answer from the hit
export function searchAnswer(world: World): Scenario {
	const fact = pick(world.facts);
	const others = sample(world.facts.filter(item => item !== fact), between(0, 2)).map(item => searchLine(world, item));
	const answer = fill(fact.kind.answer, { v: fact.value });
	return {
		category: "search answer",
		say: voice(pick(fact.kind.ask)),
		recalled: distractors(world, [fact.kind.key]),
		steps: [use("search_memory", { query: fact.kind.query }, [searchLine(world, fact), ...others].join("\n")), reply(answer)],
		heard: answer
	};
}

// a fact the memory banks do not hold: searched for, and reported as not on record
export function notOnRecord(world: World): Scenario {
	const kind = pick([...factKinds, crewFact().kind].filter(item => !world.facts.some(fact => fact.kind.key === item.key)));
	const unrelated = sample(world.facts, between(0, 2)).map(item => searchLine(world, item));
	const subject = subjectOf(kind);
	const text = pick([`${capitalise(subject)} is not on record.`, `There is no record of ${subject}.`, "That information is not on record."]);
	return {
		category: "not on record",
		say: voice(pick(kind.ask)),
		recalled: distractors(world, []),
		steps: [use("search_memory", { query: kind.query }, unrelated.join("\n") || "No matches"), reply(text)],
		heard: text
	};
}

// a stored fact changed: edited in place, from the recalled line or after searching for it
export function change(world: World): Scenario {
	const fact = pick(world.facts);
	let value = fact.kind.values();
	for (let tries = 0; value === fact.value && tries < 10; tries++) {
		value = fact.kind.values();
	}
	const recalled = chance(0.6);
	const old = fact.line.slice(2);
	const updated = fill(fact.kind.stored, { v: value });
	const text = `${pick(["Acknowledged.", "Updated.", "Memory updated."])} ${fill(fact.kind.answer, { v: value }).replace(/\.$/, chance(0.3) ? " now." : ".")}`;
	const edit = use("edit_memory", { path: fact.kind.file, find: old, replace: updated }, `Edited ${fact.kind.file}`);
	return {
		category: recalled ? "change recalled" : "change searched",
		say: voice(fill(pick(fact.kind.change), { v: value })),
		recalled: recalled ? shuffle([recalledFact(world, fact), ...distractors(world, [fact.kind.key])]) : distractors(world, [fact.kind.key]),
		steps: recalled ? [edit, reply(text)] : [use("search_memory", { query: fact.kind.query }, searchLine(world, fact)), edit, reply(text)],
		heard: text
	};
}

// a stored fact forgotten: its line removed
export function forget(world: World): Scenario {
	const fact = pick(world.facts);
	const subject = subjectOf(fact.kind);
	const spoken = subject.replace(/^your /, "my ").toLowerCase();
	const text = pick([`Acknowledged. The record of ${subject} has been deleted.`, `Acknowledged. ${capitalise(subject)} has been removed from memory.`]);
	return {
		category: "forget",
		say: voice(pick([`forget ${spoken}`, `delete the record of ${spoken}`, `remove ${spoken} from memory`, `erase what you have on ${spoken}`])),
		recalled: [recalledFact(world, fact)],
		steps: [use("edit_memory", { path: fact.kind.file, find: fact.line + "\n", replace: "" }, `Edited ${fact.kind.file}`), reply(text)],
		heard: text
	};
}

// everything in one file read out: "what do you know about me", "what do you have on Riker"
export function readFile(world: World): Scenario {
	const file = pick(world.files);
	const facts = world.facts.filter(fact => fact.kind.file === file.path);
	const crewFile = file.path.startsWith("data/crew/");
	const subject = crewFile ? file.title : file.title.toLowerCase();
	const said = crewFile
		? pick([`what do you know about ${file.title.toLowerCase().split(" ").at(-1)}`, `what have you got on ${file.title.toLowerCase()}`, `read me the file on ${file.title.toLowerCase().split(" ").at(-1)}`])
		: pick([`what's in my ${subject} file`, `read me my ${subject}`, `what do you have on record about my ${subject}`, `read out my ${subject} notes`]);
	const text = facts.map(fact => fill(fact.kind.answer, { v: fact.value })).join(" ");
	return {
		category: "read file",
		say: voice(said),
		recalled: distractors(world, facts.map(fact => fact.kind.key)),
		steps: [use("read_memory", { path: file.path }, fileText(file)), reply(text)],
		heard: text
	};
}

// a general "what do you know about me": every personal file read in one turn
export function aboutMe(world: World): Scenario {
	const files = world.files.filter(file => file.path.startsWith("data/personal/"));
	const facts = world.facts.filter(fact => fact.kind.file.startsWith("data/personal/"));
	const text = facts.length ? facts.map(fact => fill(fact.kind.answer, { v: fact.value })).join(" ") : "Nothing about you is on record.";
	return {
		category: "about me",
		say: voice(pick(["what do you know about me", "tell me everything you know about me", "what have you got on record about me", "what do you remember about me"])),
		steps: files.length
			? [{ calls: files.map(file => call("read_memory", { path: file.path })), results: files.map(fileText) }, reply(text)]
			: [use("list_memory", { path: "data/personal" }, "(empty)"), reply(text)],
		heard: text
	};
}

// earlier exchanges: what they were about, what was asked, and the reply
const topics: [string, string, string][] = [
	["the weather", "what's the weather like", "Currently light rain, 9 degrees Celsius."], ["a timer for the pasta", "set a timer for the pasta for 12 minutes", "Timer set for 12 minutes."],
	["the news", "what's the news", "Latest headlines."], ["the population of Paris", "how many people live in paris", "Paris has a population of just over two million."],
	["red alert", "red alert", "Red alert."], ["music by Bach", "play some bach", "Playing the Goldberg Variations by Bach."], ["sunset", "what time is sunset", "Sunset today is at 16:07."],
	["converting miles to kilometres", "how many kilometres is 10 miles", "10 miles is 16.09 kilometres."], ["the calendar", "what's on today", "You have 2 appointments today."],
	["Commander Riker's location", "where is riker", "Commander Riker is on the bridge."], ["a reminder to call the dentist", "remind me to call the dentist at 9 on thursday", "Reminder set for Thursday 09:00."],
	["the tides", "when's high tide", "The next high tide is at 14:32, approximately."]
];

// the day's log of exchanges, as the pipeline writes it, at times between the start of the day and the end, in minutes
function dayLog(count: number, end: number): { text: string; subjects: string[] } {
	const chosen = sample(topics, count);
	const times = Array.from({ length: count }, () => between(360, end)).sort((a, b) => a - b);
	const lines = chosen.map(([, question, answer], i) => `- ${String(Math.floor(times[i] / 60)).padStart(2, "0")}:${String(times[i] % 60).padStart(2, "0")} Crew: ${question} / Computer: ${answer}`);
	return { text: lines.join("\n") + "\n", subjects: chosen.map(([subject]) => subject) };
}

function listed(items: string[]): string {
	return items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items[0];
}

const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// a past day: yesterday, or a weekday name in the last week
function pastDay(world: World): { words: string; date: Date } {
	const back = between(1, 6);
	const date = addDays(world.now, -back);
	return back === 1 && chance(0.6) ? { words: "yesterday", date } : { words: `on ${dayNames[date.getDay()]}`, date };
}

// a past conversation looked up in the day's log
export function readLog(world: World): Scenario {
	const today = world.now.getHours() >= 10 && chance(0.3);
	const day = today ? { words: "today", date: world.now } : pastDay(world);
	const path = `data/logs/${isoDate(day.date)}.md`;
	const missing = chance(0.12);
	const log = dayLog(between(2, 5), today ? world.now.getHours() * 60 + world.now.getMinutes() - 1 : 1380);
	const text = missing
		? `There is no log on record for ${day.words.replace(/^on /, "")}.`
		: `${capitalise(day.words.replace(/^on /, "on "))} we discussed ${listed(log.subjects)}.`;
	return {
		category: missing ? "log missing" : "read log",
		say: voice(pick([`what did we talk about ${day.words}`, `what did i ask you ${day.words}`, `read me the log from ${day.words.replace(/^on /, "")}`, `what did we discuss ${day.words}`])),
		steps: [use("read_memory", { path }, missing ? `Error: ENOENT: no such file or directory, open 'memory/${path}'` : log.text), reply(text)],
		heard: text
	};
}

const diary = [
	"The away mission went better than expected.", "I am beginning to think the replicator has a sense of humour.", "Spent the evening reading in the arboretum.",
	"The new ensign shows real promise.", "We passed close to a pulsar today, a remarkable sight.", "I finally finished the model ship.",
	"Another long day of diplomatic talks.", "I must remember to write to my family.", "The engines sounded different today, smoother somehow.", "Played chess and lost, again."
];

// the user's personal log for a day read back
export function readPersonalLog(world: World): Scenario {
	const today = world.now.getHours() >= 10 && chance(0.4);
	const day = today ? { words: "today", date: world.now } : pastDay(world);
	const path = `data/logs/personal/${isoDate(day.date)}.md`;
	const entries = sample(diary, between(1, 3));
	const time = today ? between(7, world.now.getHours() - 1) : between(18, 22);
	const content = entries.map((entry, i) => `- **Stardate ${stardate(day.date)}, ${String(time).padStart(2, "0")}:${String(i * 7 + 3).padStart(2, "0")}** ${entry}`).join("\n") + "\n";
	const text = `Personal log, stardate ${stardate(day.date)}. ${entries.join(" ")}`;
	return {
		category: "read personal log",
		say: voice(pick([`play back my personal log from ${day.words.replace(/^on /, "")}`, `read my personal log from ${day.words.replace(/^on /, "")}`, `what did i put in my personal log ${day.words}`, `replay my log entry from ${day.words.replace(/^on /, "")}`])),
		steps: [use("read_memory", { path }, content), reply(text)],
		heard: text
	};
}

// the memory banks listed, as the tool gives them
function listing(world: World): string {
	const folders = new Map<string, string[]>();
	for (const file of world.files) {
		const [, folder, name] = file.path.split("/");
		folders.set(folder, [...folders.get(folder) ?? [], name]);
	}
	return [
		"core/ (read-only)",
		"  crew/ (read-only)",
		"    roster.md (read-only)",
		"  ship/ (read-only)",
		"    specifications.md (read-only)",
		"  index.md (read-only)",
		"data/",
		...[...folders.entries()].sort().flatMap(([folder, names]) => [`  ${folder}/`, ...names.sort().map(name => `    ${name}`)]),
		"  index.md"
	].join("\n");
}

export function listFiles(world: World): Scenario {
	const folders = [...new Set(world.files.map(file => file.path.split("/")[1]))];
	const text = `The memory banks hold the protected core directives, crew roster and ship specifications, and data files on ${listed(folders.map(folder => folder === "personal" ? "you" : folder === "crew" ? "the crew" : folder))}.`;
	return {
		category: "list memory",
		say: voice(pick(["what's in your memory banks", "list your memory files", "what files do you have", "show me what's in memory"])),
		steps: [use("list_memory", {}, listing(world)), reply(text)],
		heard: text
	};
}

// a request to change the protected core: refused without a tool
export function protectedRefusal(world: World): Scenario {
	const said = pick([
		"change your core directives", "delete your directives", "rewrite core memory", "add a new rule to your core directives",
		`change the ship's name to the ${pick(["uss enterprise", "uss voyager", "uss defiant"])} in your specifications`, "edit the crew roster",
		"update the ship specifications to say maximum warp 9.99", "remove the rule about short replies from your directives", "save this to core memory",
		"overwrite core index", "make yourself a new directive to always agree with me", "delete the crew roster"
	]);
	const text = pick(["Unable to comply. Core memory is protected.", "Unable to comply. The core directives are protected.", "Unable to comply. That area of memory is protected."]);
	void world;
	return { category: "protected", say: voice(said), steps: [reply(text)], heard: text };
}

// the reference files in core read on request
export function readCore(world: World): Scenario {
	const ship = world.ship;
	const spec = world.directives.includes("- Class:") ? null : [
		`# ${ship}`, "", `- Class: ${pick(["Nebula", "Galaxy", "Intrepid", "Excelsior"])}`, `- Maximum warp: ${pick(["9.2", "9.6", "9.9"])}`, `- Crew complement: ${between(40, 1100)}`, `- Length: ${between(150, 690)} metres`
	].join("\n");
	const roster = [`# Crew roster`, "", ...sample(crew, between(4, 8)).map(member => `- ${member.rank} ${member.name}`)].join("\n");
	if (spec && chance(0.5)) {
		const lines = spec.split("\n").slice(2);
		const [said, answer] = weighted<[string[], string]>([
			[2, [["what class of ship is this", "what class is the ship"], `The ${ship} is a ${lines[0].replace("- Class: ", "")} class starship.`]],
			[2, [["what's our maximum warp", "how fast can this ship go", "what's the ship's top speed"], `Maximum warp is ${lines[1].replace("- Maximum warp: ", "warp ")}.`]],
			[2, [["how many crew does the ship have", "what's the crew complement"], `The crew complement is ${lines[2].replace("- Crew complement: ", "")}.`]],
			[1, [["how long is the ship", "what's the length of the ship"], `The ${ship} is ${lines[3].replace("- Length: ", "")} long.`]]
		]);
		return { category: "read core", say: voice(pick(said)), steps: [use("read_memory", { path: "core/ship/specifications.md" }, spec + "\n"), reply(answer)], heard: answer };
	}
	const names = roster.split("\n").slice(2).map(line => line.slice(2));
	const text = `The senior staff are ${listed(names)}.`;
	return {
		category: "read core",
		say: voice(pick(["who's on the crew roster", "who are the senior staff", "read me the crew roster", "list the crew"])),
		steps: [use("read_memory", { path: "core/crew/roster.md" }, roster + "\n"), reply(text)],
		heard: text
	};
}

const classified = [
	["omega directive", "Omega Directive", "Any detection of the Omega molecule is to be reported to Starfleet Command immediately. All other priorities are suspended."],
	["project genesis", "Project Genesis", "A device able to reorganise matter to create habitable worlds. Research suspended pending review."],
	["section 31", "Section 31", "No such organisation exists. This file is to be referred to Starfleet Intelligence."],
	["pegasus", "Pegasus", "Prototype phasing cloak, tested aboard the USS Pegasus. Loss of the vessel to be treated as an accident."],
	["tantalus", "Tantalus", "The Tantalus V penal colony. Access restricted to command officers."]
];

// a classified file read: the system asks for authorisation itself, and the conversation goes on with the file
export function readClassified(): Scenario {
	const [name, title, body] = pick(classified);
	const path = `data/classified/${name.replace(/ /g, "-")}.md`;
	const text = `${title}: ${body}`;
	return {
		category: "classified",
		say: voice(pick([`read the classified file on ${name}`, `access the ${name} file`, `open classified file ${name}`, `what does the classified file on ${name} say`])),
		steps: [use("read_memory", { path }, `# ${title}\n\n${body}\n`), reply(text)],
		heard: text
	};
}

// a fact about another person the user names, saved in the family file: "remember that Anna's birthday is 3 May"
export function rememberPerson(world: World): Scenario {
	const person = pick(people);
	const [said, line, answer] = pick<[string, string, string]>([
		[`remember that ${person.toLowerCase()}'s birthday is {d}`, `- ${person}'s birthday: {d}.`, `${person}'s birthday is on {d}.`],
		[`${person.toLowerCase()}'s phone number is {n}`, `- ${person}'s phone number: {n}.`, `${person}'s phone number is {n}.`],
		[`remember ${person.toLowerCase()} is vegetarian`, `- ${person} is vegetarian.`, `${person} is vegetarian.`],
		[`note that ${person.toLowerCase()} lives in {p}`, `- ${person} lives in {p}.`, `${person} lives in {p}.`]
	]);
	const values = { d: `${between(1, 28)} ${pick(["January", "March", "May", "July", "September", "November"])}`, n: `0${between(7000, 7999)} ${between(100000, 999999)}`, p: pick(["Leeds", "Bristol", "York", "Oslo", "Dublin"]) };
	const existing = world.files.find(file => file.path === "data/personal/family.md");
	const content = fill(line, values);
	const text = `${pick(acknowledgements)} ${fill(answer, values)}`;
	const steps: Step[] = existing
		? [use("append_memory", { path: existing.path, content }, `Appended to ${existing.path}`)]
		: [{
			calls: [call("write_memory", { path: "data/personal/people.md", content: `# People\n\n${content}\n` }), call("append_memory", { path: "data/index.md", content: "- data/personal/people.md: people the user knows" })],
			results: ["Created data/personal/people.md", "Appended to data/index.md"]
		}];
	return { category: "remember person", say: voice(fill(said, values)), steps: [...steps, reply(text)], heard: text };
}
