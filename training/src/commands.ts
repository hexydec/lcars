import { addDays, call, clock, isoDate, reply, use, voice, type Scenario } from "./build.ts";
import { between, chance, fill, pick, sample, weighted } from "./random.ts";
import { crew, type World } from "./world.ts";

// commands carried out by a tool: timers, reminders, alerts, music, crew locations, status and the personal log

const units = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

// a number as speech recognition might give it: digits, or words
export function spokenNumber(n: number): string {
	const words = n < 20 ? units[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${units[n % 10]}` : ""}`;
	return chance(0.5) ? String(n) : words;
}

function plural(n: number, unit: string): string {
	return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

// how the timer tool says a duration, as hours, minutes and seconds
export function spokenDuration(seconds: number): string {
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor(seconds % 3600 / 60);
	const rest = seconds % 60;
	return [[hours, "hour"], [minutes, "minute"], [rest, "second"]].filter(([n]) => n).map(([n, unit]) => plural(n as number, unit as string)).join(" ");
}

// a duration: how it is said, how the model writes it for the tool, and its length in seconds
function duration(): { said: string; arg: string; seconds: number } {
	return weighted<() => { said: string; arg: string; seconds: number }>([
		[6, () => {
			const n = pick([1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30, 40, 45, 50, 60, 90]);
			return { said: n === 1 ? pick(["a minute", "one minute", "1 minute"]) : `${spokenNumber(n)} minutes`, arg: plural(n, "minute"), seconds: n * 60 };
		}],
		[2, () => {
			const n = pick([1, 2, 3, 4]);
			return { said: n === 1 ? pick(["an hour", "one hour"]) : `${spokenNumber(n)} hours`, arg: plural(n, "hour"), seconds: n * 3600 };
		}],
		[2, () => {
			const n = pick([10, 15, 20, 30, 40, 45, 90]);
			return { said: `${spokenNumber(n)} seconds`, arg: plural(n, "second"), seconds: n };
		}],
		[1, () => ({ said: "half an hour", arg: "30 minutes", seconds: 1800 })],
		[1, () => ({ said: pick(["an hour and a half", "one and a half hours"]), arg: "1 hour 30 minutes", seconds: 5400 })],
		[1, () => ({ said: pick(["a quarter of an hour", "quarter of an hour"]), arg: "15 minutes", seconds: 900 })],
		[1, () => {
			const m = pick([2, 3, 4, 5, 10]);
			return { said: `${spokenNumber(m)} and a half minutes`, arg: `${m} minutes 30 seconds`, seconds: m * 60 + 30 };
		}],
		[1, () => {
			const h = pick([1, 2]);
			const m = pick([10, 15, 20, 30, 45]);
			return { said: `${h === 1 ? pick(["an hour", "one hour"]) : `${spokenNumber(h)} hours`} and ${spokenNumber(m)} minutes`, arg: `${plural(h, "hour")} ${plural(m, "minute")}`, seconds: h * 3600 + m * 60 };
		}]
	])();
}

const timerLabels = ["tea", "the eggs", "the pasta", "the oven", "the washing", "my break", "the bread", "the pizza", "the roast", "the rice", "the potatoes", "stretching", "the laundry", "the cake", "meditation", "the parking"];
const tasks = ["call the doctor", "ring mum", "take my tablets", "water the plants", "check the post", "feed the fish", "book the car in", "pay the gas bill", "send the report", "go to the gym", "put the bins out", "move the washing", "phone the bank", "join the meeting", "collect the parcel", "stretch", "check the oven", "call the plumber", "renew the insurance", "charge the tricorder"];

export function timer(): Scenario {
	const length = duration();
	const label = pick(timerLabels);
	const task = pick(tasks);
	const [template, labelled] = weighted<[string, "none" | "label" | "task"]>([
		[3, ["set a timer for {d}", "none"]],
		[2, ["timer {d}", "none"]],
		[2, ["{d} timer", "none"]],
		[2, ["start a {d} timer", "none"]],
		[2, ["set a {d} timer for {l}", "label"]],
		[2, ["set a timer for {d} for {l}", "label"]],
		[1, ["can you time {d} for me", "none"]],
		[1, ["count down {d}", "none"]],
		[1, ["i need a timer for {d}", "none"]],
		[1, ["give me {d} on the clock", "none"]],
		[1, ["{l} timer {d} please", "label"]],
		[1, ["let me know when {d} is up", "none"]],
		[3, ["remind me in {d} to {t}", "task"]],
		[2, ["in {d} remind me to {t}", "task"]],
		[1, ["tell me to {t} in {d}", "task"]],
		[1, ["give me a shout in {d} to {t}", "task"]]
	]);
	const argLabel = labelled === "label" ? label.replace(/^(?:the|my) /, "") : labelled === "task" ? task : "";
	const heard = `Timer set for ${spokenDuration(length.seconds)}.`;
	return {
		category: "timer",
		say: voice(fill(template, { d: length.said, l: label, t: task })),
		steps: [use("set_timer", { duration: length.arg, ...argLabel ? { label: argLabel } : {} }, heard)],
		heard
	};
}

// a time of day for a reminder: how it is said, the hour and minute, and whether it is tomorrow
function timeOfDay(): { said: string; hour: number; minute: number; tomorrow: boolean } {
	const tomorrow = chance(0.3);
	const hour = between(6, 22);
	const minute = pick([0, 0, 0, 15, 30, 45, 10, 20, 40, 50, 5]);
	const twelve = hour % 12 || 12;
	const meridiem = hour < 12 ? "am" : "pm";
	const part = hour < 12 ? "in the morning" : hour < 18 ? "in the afternoon" : "in the evening";
	const words = weighted<string>([
		[3, minute === 0 ? `${spokenNumber(twelve)} ${meridiem}` : `${twelve}:${String(minute).padStart(2, "0")} ${meridiem}`],
		[2, `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`],
		[2, minute === 0 ? `${spokenNumber(twelve)} o'clock ${part}` : minute === 30 ? `half past ${spokenNumber(twelve)} ${part}` : minute === 15 ? `quarter past ${spokenNumber(twelve)} ${part}` : minute === 45 ? `quarter to ${spokenNumber((twelve % 12) + 1)} ${part}` : `${twelve}:${String(minute).padStart(2, "0")} ${part}`],
		[1, hour === 12 && minute === 0 ? "noon" : `${twelve}:${String(minute).padStart(2, "0")} ${meridiem}`]
	]);
	return { said: !tomorrow ? `at ${words}` : chance(0.5) ? `tomorrow at ${words}` : `at ${words} tomorrow`, hour, minute, tomorrow };
}

export function reminder(world: World): Scenario {
	const time = timeOfDay();
	const task = pick(tasks);
	const template = pick([
		"remind me to {t} {w}", "remind me {w} to {t}", "set a reminder {w} to {t}", "{w} remind me to {t}",
		"don't let me forget to {t} {w}", "can you remind me to {t} {w}", "i need a reminder {w} to {t}", "remind me {w} that i need to {t}"
	]);
	const due = time.tomorrow ? addDays(world.now, 1) : new Date(world.now);
	due.setHours(time.hour, time.minute, 0, 0);
	if (!time.tomorrow && due.getTime() <= world.now.getTime()) {
		due.setDate(due.getDate() + 1);
	}
	const arg = `${time.tomorrow ? "tomorrow " : ""}${String(time.hour).padStart(2, "0")}:${String(time.minute).padStart(2, "0")}`;
	const heard = `Reminder set for ${due.toLocaleString("en-GB", { weekday: "long", hour: "2-digit", minute: "2-digit" })}.`;
	return {
		category: "reminder",
		say: voice(fill(template, { t: task, w: time.said })),
		steps: [use("set_timer", { time: arg, label: task }, heard)],
		heard
	};
}

// a reminder on a date: "on the 24th of March at 6pm", written for the tool as YYYY-MM-DD HH:MM
export function datedReminder(world: World): Scenario {
	const days = between(2, 60);
	const due = addDays(world.now, days);
	const hour = between(7, 21);
	due.setHours(hour, 0, 0, 0);
	const month = due.toLocaleDateString("en-GB", { month: "long" });
	const day = due.getDate();
	const ordinal = `${day}${day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th"}`;
	const task = pick(tasks);
	const said = fill(pick(["remind me on the {o} of {m} at {h} to {t}", "remind me to {t} on {m} the {o} at {h}", "set a reminder for {d} {m} at {h} to {t}"]), {
		o: ordinal, m: month, d: String(day), t: task, h: `${hour % 12 || 12}${hour < 12 ? "am" : "pm"}`
	});
	const heard = `Reminder set for ${due.toLocaleString("en-GB", { weekday: "long", hour: "2-digit", minute: "2-digit" })}.`;
	return {
		category: "reminder",
		say: voice(said),
		steps: [use("set_timer", { time: `${isoDate(due)} ${String(hour).padStart(2, "0")}:00`, label: task }, heard)],
		heard
	};
}

export function cancelTimer(): Scenario {
	const label = pick([...timerLabels, ...tasks]).replace(/^(?:the|my) /, "");
	const [template, arg, heard] = weighted<[string, string, string]>([
		[3, [`cancel the ${label} timer`, label, "Timer cancelled."]],
		[2, [`stop the ${label} timer`, label, "Timer cancelled."]],
		[2, [`cancel the reminder to ${label}`, label, "Reminder cancelled."]],
		[1, [`forget the reminder about ${label}`, label, "Reminder cancelled."]],
		[2, ["cancel all timers", "all", `${between(2, 4)} timers and reminders cancelled.`]],
		[1, ["clear all my reminders", "all", `${between(2, 4)} timers and reminders cancelled.`]],
		[1, ["delete every timer", "all", `${between(2, 4)} timers and reminders cancelled.`]],
		[1, ["get rid of all the timers and reminders", "all", `${between(2, 4)} timers and reminders cancelled.`]]
	]);
	return { category: "cancel timer", say: voice(template), steps: [use("cancel_timer", { label: arg }, heard)], heard };
}

// listing timers: the tool lists them and the model says them, or answers about one
export function listTimers(world: World): Scenario {
	const set = sample(timerLabels, between(0, 3)).map(label => ({ label: label.replace(/^(?:the|my) /, ""), left: between(20, 3600) }));
	const reminders = chance(0.4) ? [{ label: pick(tasks), at: addDays(world.now, between(0, 1)) }] : [];
	reminders.forEach(item => item.at.setHours(between(8, 21), pick([0, 15, 30, 45])));
	const lines = [
		...set.map(item => `Timer ${item.label}: ${spokenDuration(item.left)} remaining`),
		...reminders.map(item => `Reminder ${item.label}: ${item.at.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`)
	];
	const result = lines.length ? lines.join("\n") : "No timers or reminders are set.";
	const asked = set.length && chance(0.4) ? set[0] : null;
	const say = asked
		? pick([`how long is left on the ${asked.label} timer`, `how long until the ${asked.label} is done`, `how much time is left for the ${asked.label}`])
		: pick(["what timers are set", "do i have any timers running", "list my timers", "what reminders do i have", "are there any timers", "how long is left on my timers", "what have i got set"]);
	const text = asked
		? `The ${asked.label} timer has ${spokenDuration(asked.left)} remaining.`
		: !lines.length
			? "No timers or reminders are set."
			: [
				...set.map(item => `${item.label.charAt(0).toUpperCase() + item.label.slice(1)} timer: ${spokenDuration(item.left)} remaining.`),
				...reminders.map(item => `Reminder to ${item.label}, ${item.at.toLocaleString("en-GB", { weekday: "long", hour: "2-digit", minute: "2-digit" })}.`)
			].join(" ");
	return { category: "list timers", say: voice(say), steps: [use("list_timers", {}, result), reply(text)], heard: text };
}

export function alert(): Scenario {
	const [said, level] = weighted<[string, string]>([
		[3, [pick(["go to red alert", "red alert now", "sound red alert", "battle stations", "set condition red", "we need red alert", "initiate red alert", "red alert all decks", "general quarters"]), "red"]],
		[2, [pick(["go to yellow alert", "yellow alert please", "set yellow alert", "condition yellow", "raise the alert to yellow", "we should go to yellow alert"]), "yellow"]],
		[1, [pick(["go to blue alert", "blue alert", "set condition blue", "initiate blue alert"]), "blue"]],
		[3, [pick(["stand down", "stand down from red alert", "cancel the alert", "end red alert", "return to normal", "condition green", "all clear", "cancel yellow alert", "stand down from alert status", "secure from red alert"]), "normal"]]
	]);
	const heard = level === "normal" ? "Standing down. Condition normal." : `${level.charAt(0).toUpperCase() + level.slice(1)} alert.`;
	return { category: "alert", say: voice(said), steps: [use("set_alert", { level }, heard)], heard };
}

const artists = ["The Prodigy", "Daft Punk", "Queen", "David Bowie", "Fleetwood Mac", "Massive Attack", "Radiohead", "Kate Bush", "The Beatles", "Pink Floyd", "Miles Davis", "Nina Simone", "Bjork", "Portishead", "Aphex Twin", "Kraftwerk", "Abba", "Underworld", "The Chemical Brothers", "Goldie"];
const songs: [string, string][] = [
	["Firestarter", "The Prodigy"], ["Around the World", "Daft Punk"], ["Bohemian Rhapsody", "Queen"], ["Heroes", "David Bowie"], ["Dreams", "Fleetwood Mac"],
	["Teardrop", "Massive Attack"], ["Karma Police", "Radiohead"], ["Running Up That Hill", "Kate Bush"], ["Here Comes the Sun", "The Beatles"], ["Time", "Pink Floyd"],
	["So What", "Miles Davis"], ["Feeling Good", "Nina Simone"], ["Glory Box", "Portishead"], ["The Model", "Kraftwerk"], ["Dancing Queen", "Abba"], ["Born Slippy", "Underworld"]
];
const albums: [string, string][] = [
	["The Fat of the Land", "The Prodigy"], ["Discovery", "Daft Punk"], ["A Night at the Opera", "Queen"], ["Rumours", "Fleetwood Mac"], ["Mezzanine", "Massive Attack"],
	["OK Computer", "Radiohead"], ["Hounds of Love", "Kate Bush"], ["Abbey Road", "The Beatles"], ["The Dark Side of the Moon", "Pink Floyd"], ["Kind of Blue", "Miles Davis"], ["Dummy", "Portishead"]
];

export function playMusic(): Scenario {
	const shuffled = chance(0.3);
	const [what, query, heard] = weighted<[string, string, string]>([
		[3, (() => { const artist = pick(artists); return [pick([artist, `some ${artist}`, `something by ${artist}`, `anything by ${artist}`]), artist.toLowerCase(), `Playing ${between(6, 40)} tracks by ${artist}.`] as [string, string, string]; })()],
		[3, (() => { const [song, artist] = pick(songs); return [pick([song, `${song} by ${artist}`, `the song ${song}`]), song.toLowerCase(), `Playing ${song} by ${artist}.`] as [string, string, string]; })()],
		[2, (() => { const [album, artist] = pick(albums); return [pick([`the album ${album}`, `${album} by ${artist}`, `${artist}'s album ${album}`]), album.toLowerCase(), `Playing ${album} by ${artist}.`] as [string, string, string]; })()]
	]);
	const said = shuffled
		? fill(pick(["shuffle {w}", "play {w} on shuffle", "put on {w} shuffled", "play {w} in random order"]), { w: what })
		: fill(pick(["play {w}", "put on {w}", "can you play {w}", "i'd like to hear {w}", "let's have {w}", "play me {w}", "start playing {w}"]), { w: what });
	return { category: "play music", say: voice(said), steps: [use("play_music", { query, ...shuffled ? { shuffle: "yes" } : {} }, heard)], heard };
}

export function musicControl(): Scenario {
	const [said, action, heard] = weighted<[string, string, string]>([
		[2, [pick(["pause the music", "hold the music", "pause playback", "can you pause that", "pause this song"]), "pause", "Paused."]],
		[2, [pick(["resume the music", "carry on playing", "unpause the music", "keep playing", "start the music again"]), "resume", "Resuming."]],
		[2, [pick(["stop the music", "turn the music off", "stop playing", "kill the music", "enough music"]), "stop", "Music stopped."]],
		[2, [pick(["skip this song", "next track", "play the next song", "skip this one", "next song please"]), "next", `Playing ${pick(songs)[0]}.`]],
		[1, [pick(["go back a track", "previous song", "play the last song again", "back one track"]), "previous", `Playing ${pick(songs)[0]}.`]],
		[2, [pick(["what's this song", "what is playing", "who sings this", "what am i listening to", "what track is this"]), "status", (() => { const [song, artist] = pick(songs); return `Playing ${song} by ${artist}.`; })()]]
	]);
	return { category: "music control", say: voice(said), steps: [use("music_control", { action }, heard)], heard };
}

export function searchMusic(): Scenario {
	const artist = pick(artists);
	const found = songs.filter(([, by]) => by === artist);
	const tracks = found.length ? found.map(([song]) => song) : [`Track ${between(1, 9)}`];
	const missing = chance(0.2);
	const result = missing ? `No music matches ${artist.toLowerCase()}.` : `${tracks.length} track${tracks.length === 1 ? "" : "s"} found:\n${tracks.map(song => `${song} by ${artist} (${albums.find(([, by]) => by === artist)?.[0] ?? "Singles"})`).join("\n")}`;
	const text = missing ? `There is no music by ${artist} in the library.` : `The library has ${tracks.length} track${tracks.length === 1 ? "" : "s"} by ${artist}: ${tracks.join(", ")}.`;
	return {
		category: "search music",
		say: voice(pick([`do i have any ${artist}`, `is there any ${artist} in the library`, `what songs by ${artist} have we got`, `search the music for ${artist}`, `have we got anything by ${artist}`])),
		steps: [use("search_music", { query: artist.toLowerCase() }, result), reply(text)],
		heard: text
	};
}

const places = ["the bridge", "engineering", "sickbay", "ten forward", "the holodeck", "the observation lounge", "the transporter room", "the ready room", "stellar cartography", "the shuttle bay"];

export function locateCrew(): Scenario {
	const member = pick(crew);
	const place = pick(places);
	const [said, query, heard] = weighted<[string, string, string]>([
		[3, [pick([`can you tell me where ${member.name.toLowerCase()} is`, `where is ${member.rank.toLowerCase()} ${member.name.toLowerCase()} right now`, `locate ${member.name.toLowerCase()}`, `find ${member.rank.toLowerCase()} ${member.name.toLowerCase()} for me`, `where's ${member.name.toLowerCase()} at the moment`, `do you know where ${member.name.toLowerCase()} is`]), member.name.toLowerCase(), `${member.rank} ${member.name} is in ${place}.`]],
		[2, [pick([`who's in ${place} right now`, `is anyone in ${place}`, `who is in ${place} at the moment`, `tell me who's in ${place}`]), place.replace(/^the /, ""), `In ${place}: ${sample(crew, between(1, 3)).map(person => `${person.rank} ${person.name}`).join(", ")}.`]],
		[1, [pick(["where is everyone", "where is all the crew", "give me the location of every crew member", "where is the senior staff"]), "", sample(crew, 4).map(person => `${person.rank} ${person.name}: ${pick(places)}.`).join(" ")]]
	]);
	return { category: "locate crew", say: voice(said), steps: [{ calls: [call("locate_crew", query ? { query } : {})], results: [heard] }], heard };
}

export function statusReport(): Scenario {
	const heard = `All systems normal. Processor load ${between(3, 60)} percent. Memory ${between(20, 80)} percent in use.`;
	return {
		category: "status",
		say: voice(pick(["run a diagnostic", "how are your systems", "report your condition", "run a level one diagnostic", "are all your systems working", "computer diagnostic", "how are you running", "check your own systems", "give me a full status report on yourself", "what's your current status"])),
		steps: [use("status_report", {}, heard)],
		heard
	};
}

export function personalLog(): Scenario {
	return {
		category: "personal log",
		say: voice(pick(["begin personal log", "start a personal log", "i want to record a personal log", "record a log entry", "personal log", "open a new personal log", "start recording my log", "captain's log", "begin recording a personal log entry", "computer personal log stardate"])),
		steps: [use("start_personal_log", {}, "Recording.")],
		heard: "Recording."
	};
}

