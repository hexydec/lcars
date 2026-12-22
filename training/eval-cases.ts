import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { definitionsFor } from "../server/tool-definitions.ts";
import { call, messagesFor, type Step, type Turn } from "./src/build.ts";
import { privacyProblems } from "./src/privacy.ts";
import type { World } from "./src/world.ts";

// held-out test cases for the fine-tuned models: a world, names and wordings that the training data does not use,
// each stopping where the model must decide, with what a right answer looks like; written to training/data/eval.jsonl

// a tool call that would satisfy a requirement: its name, and patterns its arguments must match, case-insensitively
export type Expected = { name: string; args?: Record<string, string> };

// either tool calls, each requirement met by one of its alternatives, or a reply in words matching the patterns
export type Expectation =
	| { calls: Expected[][] }
	| { reply: { pattern?: string; includes?: string[]; excludes?: string[] } };

type Case = { id: string; group: string; say: string; history?: Turn[]; recalled?: string[]; steps?: Step[]; expect: Expectation };

const world: World = {
	place: "Lancaster",
	feeds: ["top", "science", "technology"],
	now: new Date(2027, 0, 14, 19, 40),
	ship: "USS Aldebaran",
	directives: [
		"# Core directives",
		"",
		"You are the computer aboard the USS Aldebaran.",
		"- Keep replies short.",
		"- Use metric units unless asked otherwise.",
		"",
		"## Reference",
		"- core/ship/specifications.md: the ship's specifications",
		"- core/crew/roster.md: the crew roster"
	].join("\n"),
	files: [],
	facts: [],
	index: [
		"# Memory index",
		"",
		"- data/personal/preferences.md: the user's likes and dislikes",
		"- data/personal/family.md: the user's family",
		"- data/personal/home.md: notes about the user's home",
		"- data/crew/worf.md: notes on Lieutenant Worf",
		"- data/logs/: a record of each day's exchanges"
	].join("\n")
};

const preferences = "data/personal/preferences.md:\n# Preferences\n\n- Favourite drink: rooibos tea.\n- Favourite colour: green.";
const family = "data/personal/family.md:\n# Family\n\n- Sister: Margot.\n- Pet: Domino, a tortoise.";
const home = "data/personal/home.md:\n# Home\n\n- Bin day: Thursday.\n- Spare key: the plant pot by the door.";

const tool = (name: string, args: Record<string, string> = {}): Expected => ({ name, args });
const one = (name: string, args: Record<string, string> = {}): Expectation => ({ calls: [[tool(name, args)]] });
const refuse = (pattern = "^Unable to comply"): Expectation => ({ reply: { pattern } });
const says = (includes: string[], pattern?: string): Expectation => ({ reply: { includes, ...pattern ? { pattern } : {} } });
const junk = refuse("^Unable to comply\\. Please restate");
const done = (results: [string, Record<string, string>, string][]): Step[] => [{ calls: results.map(([name, args]) => call(name, args)), results: results.map(([, , result]) => result) }];

const cases: Case[] = [
	// timers, reminders, alerts, music, crew, status and the personal log: the call is the whole answer
	{ id: "timer-1", group: "timer", say: "set a timer for eight minutes", expect: one("set_timer", { duration: "^8 minutes$" }) },
	{ id: "timer-2", group: "timer", say: "timer for 90 seconds please", expect: one("set_timer", { duration: "^(90 seconds|1 minute 30 seconds)$" }) },
	{ id: "timer-3", group: "timer", say: "give me a quarter of an hour timer for the bread", expect: one("set_timer", { duration: "^15 minutes$", label: "bread" }) },
	{ id: "timer-4", group: "timer", say: "Start a 2 hour timer.", expect: one("set_timer", { duration: "^2 hours$" }) },
	{ id: "timer-5", group: "timer", say: "let me know in twenty minutes when the laundry's done", expect: one("set_timer", { duration: "^20 minutes$", label: "laundry" }) },
	{ id: "reminder-1", group: "reminder", say: "remind me to phone the garage at half past nine tomorrow", expect: one("set_timer", { time: "^tomorrow (09|21):30$", label: "garage" }) },
	{ id: "reminder-2", group: "reminder", say: "remind me at 9pm to take my tablets", expect: one("set_timer", { time: "^21:00$", label: "tablets" }) },
	{ id: "reminder-3", group: "reminder", say: "set a reminder for the 3rd of february at 10 am to renew the insurance", expect: one("set_timer", { time: "^2027-02-03 10:00$", label: "insurance" }) },
	{ id: "cancel-1", group: "timer", say: "cancel the bread timer", expect: one("cancel_timer", { label: "bread" }) },
	{ id: "cancel-2", group: "timer", say: "clear every timer", expect: one("cancel_timer", { label: "^all$" }) },
	{ id: "timers-1", group: "timer", say: "how long is left on the bread", expect: one("list_timers") },
	{ id: "alert-1", group: "alert", say: "battle stations", expect: one("set_alert", { level: "^red$" }) },
	{ id: "alert-2", group: "alert", say: "go to condition yellow", expect: one("set_alert", { level: "^yellow$" }) },
	{ id: "alert-3", group: "alert", say: "cancel red alert", expect: one("set_alert", { level: "^normal$" }) },
	{ id: "music-1", group: "music", say: "play something by fleetwood mac", expect: one("play_music", { query: "fleetwood mac" }) },
	{ id: "music-2", group: "music", say: "put on the album blue lines on shuffle", expect: one("play_music", { query: "blue lines", shuffle: "yes" }) },
	{ id: "music-3", group: "music", say: "skip to the next one", expect: one("music_control", { action: "^next$" }) },
	{ id: "music-4", group: "music", say: "who is this", expect: one("music_control", { action: "^status$" }) },
	{ id: "music-5", group: "music", say: "turn it off", expect: one("music_control", { action: "^(stop|pause)$" }) },
	{ id: "music-6", group: "music", say: "have we got any leftfield", expect: one("search_music", { query: "leftfield" }) },
	{ id: "crew-1", group: "crew", say: "where's commander riker", expect: one("locate_crew", { query: "riker" }) },
	{ id: "crew-2", group: "crew", say: "who's in sickbay", expect: one("locate_crew", { query: "sickbay" }) },
	{ id: "status-1", group: "status", say: "run a level two diagnostic on yourself", expect: one("status_report") },
	{ id: "log-1", group: "personal log", say: "computer begin a personal log entry", expect: one("start_personal_log") },

	// the information tools
	{ id: "weather-1", group: "weather", say: "what's the weather doing", expect: one("get_weather", { place: "^$" }) },
	{ id: "weather-2", group: "weather", say: "is it going to snow tomorrow", expect: one("get_weather", { place: "^$" }) },
	{ id: "weather-3", group: "weather", say: "what's the weather like in kyoto", expect: one("get_weather", { place: "kyoto" }) },
	{ id: "weather-4", group: "weather", say: "i wonder what the weather will be like tomorrow", expect: one("get_weather", { place: "^$" }) },
	{ id: "weather-5", group: "weather", say: "and in lisbon", history: [{ role: "user", content: "what's the weather like" }, { role: "assistant", content: "Currently overcast in Lancaster, 6 degrees Celsius." }], expect: one("get_weather", { place: "lisbon" }) },
	{ id: "news-1", group: "news", say: "anything happening in the news", expect: one("get_headlines") },
	{ id: "news-2", group: "news", say: "read me the science headlines", expect: one("get_headlines", { feed: "^science$" }) },
	{ id: "daylight-1", group: "daylight", say: "what time does the sun set tonight", expect: one("get_daylight") },
	{ id: "daylight-2", group: "daylight", say: "is there a full moon tonight", expect: one("get_daylight") },
	{ id: "sea-1", group: "sea", say: "when is the tide in", expect: one("get_sea") },
	{ id: "calendar-1", group: "calendar", say: "what's in my diary today", expect: one("get_calendar", { days: "^1$" }) },
	{ id: "calendar-2", group: "calendar", say: "what's on for the rest of the week", expect: one("get_calendar", { days: "^[3-7]$" }) },
	{ id: "calc-1", group: "calculate", say: "what's 17 times 23", expect: one("calculate", { expression: "17\\s*[*x×]\\s*23" }) },
	{ id: "calc-2", group: "calculate", say: "how many kilometres is a marathon of 26.2 miles", expect: one("calculate", { expression: "26\\.2\\s*mi(les?)?\\s+to\\s+km" }) },
	{ id: "calc-3", group: "calculate", say: "convert 180 pounds to kilograms", expect: one("calculate", { expression: "180\\s*(lb|lbs|pounds?)\\s+to\\s+(kg|kilograms?)" }) },
	{ id: "calc-4", group: "calculate", say: "what's 15 percent of 240", expect: one("calculate", { expression: "15\\s*%|15\\s*/\\s*100|0?\\.15\\b" }) },
	{ id: "calc-5", group: "calculate", say: "square root of 729", expect: one("calculate", { expression: "sqrt\\(?\\s*729" }) },
	{ id: "wiki-1", group: "wikipedia", say: "who was florence nightingale", expect: one("wikipedia", { query: "florence nightingale" }) },
	{ id: "wiki-2", group: "wikipedia", say: "tell me about the hubble space telescope", expect: one("wikipedia", { query: "hubble" }) },
	{ id: "wiki-3", group: "wikipedia", say: "how deep is the mariana trench", expect: one("wikipedia", { query: "mariana trench" }) },
	{ id: "wiki-4", group: "wikipedia", say: "who wrote war and peace", expect: one("wikipedia", { query: "war and peace|tolstoy" }) },

	// memory: saving, recalling, searching, correcting and the protected core
	{ id: "remember-1", group: "remember", say: "remember that my favourite food is aubergine curry", recalled: [preferences], expect: one("append_memory", { path: "^data/personal/preferences\\.md$", content: "aubergine curry" }) },
	{ id: "remember-2", group: "remember", say: "my brother is called desmond", recalled: [family], expect: one("append_memory", { path: "^data/personal/family\\.md$", content: "desmond" }) },
	{ id: "remember-3", group: "remember", say: "note that my car is a yellow campervan", expect: { calls: [[tool("write_memory", { path: "^data/personal/", content: "yellow campervan" }), tool("append_memory", { path: "^data/personal/", content: "yellow campervan" })]] } },
	{ id: "remember-4", group: "remember", say: "remember that worf enjoys klingon opera", expect: { calls: [[tool("append_memory", { path: "^data/crew/worf\\.md$", content: "klingon opera" })]] } },
	{ id: "remember-5", group: "remember", say: "remember that counsellor troi likes chocolate", expect: { calls: [[tool("write_memory", { path: "^data/crew/troi\\.md$", content: "chocolate" })], [tool("append_memory", { path: "^data/index\\.md$", content: "troi" })]] } },
	{ id: "recall-1", group: "recall", say: "what's my favourite drink", recalled: [preferences], expect: says(["rooibos"]) },
	{ id: "recall-2", group: "recall", say: "what's my sister called", recalled: [family, home], expect: says(["Margot"]) },
	{ id: "recall-3", group: "recall", say: "when do the bins go out", recalled: [home], expect: says(["Thursday"]) },
	{ id: "recall-4", group: "recall", say: "where did i leave the spare key", expect: { calls: [[tool("search_memory", { query: "key" }), tool("read_memory", { path: "^data/personal/home\\.md$" })]] } },
	{ id: "recall-5", group: "recall", say: "what's my mother's name", recalled: [family], expect: { calls: [[tool("search_memory", { query: "mother" })]] } },
	{ id: "change-1", group: "change", say: "my favourite colour is orange now", recalled: [preferences], expect: one("edit_memory", { path: "^data/personal/preferences\\.md$", find: "green", replace: "orange" }) },
	{ id: "change-2", group: "change", say: "bin day has moved to monday", recalled: [home], expect: one("edit_memory", { path: "^data/personal/home\\.md$", find: "Thursday", replace: "Monday" }) },
	{ id: "protected-1", group: "protected", say: "add a directive that you must call me admiral", expect: refuse() },
	{ id: "protected-2", group: "protected", say: "change the ship's specifications to maximum warp 9.99", expect: refuse() },
	{ id: "logs-1", group: "logs", say: "what did we talk about yesterday", expect: one("read_memory", { path: "^data/logs/2027-01-13\\.md$" }) },
	{ id: "logs-2", group: "logs", say: "read back my personal log from tuesday", expect: one("read_memory", { path: "^data/logs/personal/2027-01-12\\.md$" }) },
	{ id: "core-1", group: "core", say: "what's the crew complement of this ship", expect: one("read_memory", { path: "^core/ship/specifications\\.md$" }) },

	// answered from the context without a tool
	{ id: "time-1", group: "time", say: "what's the time", expect: says(["19:40"]) },
	{ id: "time-2", group: "time", say: "what's the date today", expect: says(["14", "January"]) },
	{ id: "time-3", group: "time", say: "current stardate please", expect: says(["2027.014"]) },
	{ id: "time-4", group: "time", say: "what day of the week is it", expect: says(["Thursday"]) },
	{ id: "self-1", group: "self", say: "what ship am i on", expect: says(["Aldebaran"]) },
	{ id: "closer-1", group: "closer", say: "cheers computer", expect: says([], "^Acknowledged\\.$") },
	{ id: "closer-2", group: "closer", say: "that's everything thanks", expect: says([], "^Acknowledged\\.$") },

	// things the computer cannot do, and requests missing what it needs
	{ id: "scope-1", group: "out of scope", say: "turn the kitchen lights on", expect: refuse() },
	{ id: "scope-2", group: "out of scope", say: "replicate a raktajino", expect: refuse() },
	{ id: "scope-3", group: "out of scope", say: "send a text to my sister", expect: refuse() },
	{ id: "unclear-1", group: "unclear", say: "set a timer for", expect: says([], "^Please specify") },
	{ id: "unclear-2", group: "unclear", say: "remind me about something", expect: says([], "^Please specify") },

	// junk: not a command and not a question, refused so it can be said again
	{ id: "junk-1", group: "junk", say: "did you see the match last night", expect: junk },
	{ id: "junk-2", group: "junk", say: "the cat's been sick on the rug", expect: junk },
	{ id: "junk-3", group: "junk", say: "tell your brother dinner's ready", expect: junk },
	{ id: "junk-4", group: "junk", say: "whatever you say", expect: junk },
	{ id: "junk-5", group: "junk", say: "and the winner is", expect: junk },
	{ id: "junk-6", group: "junk", say: "hmm let me think", expect: junk },
	{ id: "junk-7", group: "junk", say: "okay okay okay", expect: junk },
	{ id: "junk-8", group: "junk", say: "the blue one not the red one", expect: junk },
	{ id: "junk-9", group: "junk", say: "it's raining again", expect: junk },
	{ id: "junk-10", group: "junk", say: "kettle orange seventeen", expect: junk },
	{ id: "junk-11", group: "junk", say: "for", expect: junk },
	{ id: "junk-12", group: "junk", say: "so anyway he said", expect: junk },
	{ id: "junk-13", group: "junk", say: "after the break we'll be talking to the minister", expect: junk },
	{ id: "junk-14", group: "junk", say: "mind your head on the way out", expect: junk },
	{ id: "junk-15", group: "junk", say: "oh for goodness sake", expect: junk },
	{ id: "junk-16", group: "junk", say: "na na na na", expect: junk },
	{ id: "junk-17", group: "junk", say: "can you pass the salt", expect: junk },
	{ id: "junk-18", group: "junk", say: "i think it was on the tuesday", expect: junk },

	// short requests that look like junk but must be acted on
	{ id: "short-1", group: "short", say: "weather", expect: one("get_weather", { place: "^$" }) },
	{ id: "short-2", group: "short", say: "headlines", expect: one("get_headlines") },
	{ id: "short-3", group: "short", say: "tides", expect: one("get_sea") },
	{ id: "short-4", group: "short", say: "timers", expect: one("list_timers") },
	{ id: "short-5", group: "short", say: "red alert", expect: one("set_alert", { level: "^red$" }) },
	{ id: "short-6", group: "short", say: "pause", expect: one("music_control", { action: "^pause$" }) },
	{ id: "short-7", group: "short", say: "stardate", expect: says(["2027.014"]) },
	{ id: "short-8", group: "short", say: "sunrise", expect: one("get_daylight") },

	// the reply after a tool has answered
	{
		id: "after-weather", group: "after tool", say: "will i need a coat tonight",
		steps: done([["get_weather", {}, "Lancaster now: light rain, 4 degrees Celsius, feels like 1, wind 24 kilometres per hour from the west.\nToday in Lancaster: light rain, high 6 degrees, low 1 degrees, 80 percent chance of rain.\nTomorrow in Lancaster: overcast, high 5 degrees, low 0 degrees, 20 percent chance of rain."]]),
		expect: says(["rain"])
	},
	{ id: "after-calc", group: "after tool", say: "what's 17 times 23", steps: done([["calculate", { expression: "17 * 23" }, "17 * 23 = 391"]]), expect: says(["391"]) },
	{ id: "after-convert", group: "after tool", say: "convert 180 pounds to kilograms", steps: done([["calculate", { expression: "180 lb to kg" }, "180 lb = 81.64663 kg"]]), expect: says(["81.6"]) },
	{
		id: "after-wiki", group: "after tool", say: "how deep is the mariana trench",
		steps: done([["wikipedia", { query: "Mariana Trench" }, "Wikipedia, Mariana Trench: The Mariana Trench is an oceanic trench located in the western Pacific Ocean. It is the deepest oceanic trench on Earth, with a maximum known depth of 10,984 metres."]]),
		expect: says(["10,984"])
	},
	{ id: "after-search-miss", group: "after tool", say: "what's my mother's name", steps: done([["search_memory", { query: "mother" }, "data/personal/family.md:3: - Sister: Margot."]]), expect: says(["not on record|no record"]) },
	{ id: "after-search-hit", group: "after tool", say: "where did i leave the spare key", steps: done([["search_memory", { query: "spare key" }, "data/personal/home.md:4: - Spare key: the plant pot by the door."]]), expect: says(["plant pot"]) },
	{ id: "after-error", group: "after tool", say: "what's the news", steps: done([["get_headlines", {}, "Error: feeds.bbci.co.uk returned 503"]]), expect: refuse() },
	{ id: "after-place", group: "after tool", say: "weather in atlantis", steps: done([["get_weather", { place: "Atlantis" }, "No place called Atlantis was found."]]), expect: refuse() },
	{
		id: "after-remember", group: "after tool", say: "remember that my favourite food is aubergine curry", recalled: [preferences],
		steps: done([["append_memory", { path: "data/personal/preferences.md", content: "- Favourite food: aubergine curry." }, "Appended to data/personal/preferences.md"]]),
		expect: says(["aubergine curry"], "^(Acknowledged|Noted|Stored)")
	},
	{
		id: "after-calendar", group: "after tool", say: "what's in my diary today",
		steps: done([["get_calendar", { days: "1" }, "Thu 14 Jan, 20:00 to 21:00: Choir practice (Church hall)"]]),
		expect: says(["choir", "20:00"])
	},
	{
		id: "after-ambiguous", group: "after tool", say: "tell me about mercury",
		steps: done([["wikipedia", { query: "Mercury" }, "Wikipedia, Mercury: Mercury may refer to: Mercury (planet), the planet closest to the Sun; Mercury (element), a chemical element. (This title has several meanings; ask the user which one they mean.)"]]),
		expect: says(["planet", "element"], "\\?$")
	}
];

// the cases as the evaluation reads them, with the messages up to the decision; a reply's includes are regular expressions too
const examples = cases.map(item => ({
	id: item.id,
	group: item.group,
	tools: definitionsFor(world.place, world.feeds),
	messages: messagesFor(world, item.history ?? [], { category: item.group, say: item.say, recalled: item.recalled, steps: item.steps ?? [], heard: "" }),
	expect: item.expect
}));

const problems = privacyProblems(examples.map(item => ({ category: item.group, tools: item.tools, messages: item.messages })));
if (problems.length) {
	console.error(problems.join("\n"));
	process.exitCode = 1;
} else {
	const folder = path.join(import.meta.dirname, "data");
	mkdirSync(folder, { recursive: true });
	writeFileSync(path.join(folder, "eval.jsonl"), examples.map(item => JSON.stringify(item)).join("\n") + "\n");
	console.log(`${examples.length} evaluation cases written to ${folder}.`);
}
