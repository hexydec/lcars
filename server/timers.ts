import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { replies } from "./command.ts";
import config from "./config.ts";
import { broadcast, connected, onConnect } from "./events.ts";
import { synthesise } from "./speech.ts";
import { digits, numberWords } from "./words.ts";

type Timer = {
	kind: "timer" | "reminder";
	label: string;
	due: number;
};

const file = path.resolve(import.meta.dirname, "..", config.timers.file);

// timers and reminders waiting to go off, kept on disk so they survive a restart
const timers: Timer[] = await readFile(file, "utf8").then(JSON.parse, () => []);

function save(): Promise<void> {
	return mkdir(path.dirname(file), { recursive: true }).then(() => writeFile(file, JSON.stringify(timers, null, "\t")));
}

const unitSeconds: Record<string, number> = { h: 3600, m: 60, s: 1 };

// read a duration such as "5 minutes", "1 hour 30 minutes", "90 seconds" or "10m", a bare number being minutes
function parseDuration(text: string): number {
	const parts = [...text.toLowerCase().matchAll(/(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)?\b/g)];
	const seconds = parts.reduce((total, [, amount, unit]) => total + Number(amount) * unitSeconds[unit?.[0] ?? "m"], 0);
	if (seconds > 0) {
		return seconds;
	}
	throw new Error(`Cannot read the duration "${text}". Give it as a number and unit, e.g. 5 minutes`);
}

// read a time of day such as "15:30", "3pm" or "tomorrow 9:00", or a date and time such as "2026-12-24 18:00", as the next time it comes round
function parseTime(text: string): number {
	const match = /^\s*(?:(\d{4}-\d{2}-\d{2})|(tomorrow))?[\sT,]*(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\s*$/i.exec(text);
	if (match) {
		const [, date, tomorrow, hour, minute = "0", meridiem] = match;
		const due = date ? new Date(`${date}T00:00`) : new Date();
		due.setHours(Number(hour) % (meridiem ? 12 : 24) + (meridiem?.toLowerCase() === "pm" ? 12 : 0), Number(minute), 0, 0);
		if (tomorrow || (!date && due.getTime() <= Date.now())) {
			due.setDate(due.getDate() + 1);
		}
		return due.getTime();
	}
	throw new Error(`Cannot read the time "${text}". Give it as HH:MM, optionally after tomorrow or a YYYY-MM-DD date`);
}

function spokenDuration(seconds: number): string {
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor(seconds % 3600 / 60);
	const rest = Math.round(seconds % 60);
	return [[hours, "hour"], [minutes, "minute"], [rest, "second"]]
		.filter(([amount]) => amount)
		.map(([amount, unit]) => `${amount} ${unit}${amount === 1 ? "" : "s"}`)
		.join(" ") || "0 seconds";
}

function describe(timer: Timer): string {
	const name = timer.label || "unnamed";
	if (timer.kind === "timer") {
		return `Timer ${name}: ${spokenDuration((timer.due - Date.now()) / 1000)} remaining.`;
	}
	return `Reminder ${name}: ${new Date(timer.due).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.`;
}

// set a countdown from a duration, or a reminder at a time
async function setTimer(args: Record<string, string>): Promise<string> {
	const label = (args.label ?? "").trim();
	if (args.duration) {
		const seconds = parseDuration(args.duration);
		timers.push({ kind: "timer", label, due: Date.now() + seconds * 1000 });
		await save();
		return `Timer set for ${spokenDuration(seconds)}.`;
	} else if (args.time) {
		const timer: Timer = { kind: "reminder", label, due: parseTime(args.time) };
		timers.push(timer);
		await save();
		return `Reminder set for ${new Date(timer.due).toLocaleString("en-GB", { weekday: "long", hour: "2-digit", minute: "2-digit" })}.`;
	} else {
		throw new Error("Give either a duration for a timer or a time for a reminder");
	}
}

function listTimers(): Promise<string> {
	return Promise.resolve(timers.length ? timers.toSorted((a, b) => a.due - b.due).map(describe).join("\n") : "No timers or reminders are set.");
}

// cancel a timer by label, or every one with "all"
async function cancelTimer(label: string): Promise<string> {
	const needle = label.trim().toLowerCase();
	const matches = timers.filter(timer => needle === "all" || timer.label.toLowerCase().includes(needle));
	if (matches.length) {
		matches.forEach(timer => timers.splice(timers.indexOf(timer), 1));
		await save();
		return matches.length === 1 ? `${matches[0].kind === "timer" ? "Timer" : "Reminder"} cancelled.` : `${matches.length} timers and reminders cancelled.`;
	}
	return `No timer or reminder matches ${label}. ${await listTimers()}`;
}

export function activeTimers(): number {
	return timers.length;
}

// how a timer or reminder is said once bare: an amount of time, as in "for 1 hour 30 minutes", a time of day, as in "at 7 30 pm",
// a number alone after "for" or "in", and what it is for, as in "called pasta" or "to call home"
const amounts = /\b(?:(?:for|in) )?(\d+(?:\.\d+)?|an) (hours?|hrs?|minutes?|mins?|seconds?|secs?)\b/g,
		clock = /\b(?:(?:at|for) )?([01]?\d|2[0-3])(?: (\d{2}))? ?(am|pm|a m|p m|oclock|o clock)\b|\bat ([01]?\d|2[0-3])(?: (\d{2}))?\b|\bfor ([01]?\d|2[0-3]) (\d{2})\b/,
		alone = /\b(for|in) (\d+(?:\.\d+)?)\b/,
		named = /\b(?:called|named|labelled) (.+)$/,
		purpose = /\b(?:to|for) (?!\d)(.+)$/;

// what a timer or reminder was asked for with, as set_timer takes it: a duration, or else a time of day, the next day when
// "tomorrow" was said, and the label; a number alone is minutes for a timer and the hour for a reminder, except after "in"
function asked(text: string, reminder: boolean): Record<string, string> {
	const words = text.split(" ").map(word => numberWords[word] ?? word).join(" "),
			lengths = [...words.matchAll(amounts)],
			time = lengths.length ? null : clock.exec(words),
			number = lengths.length || time ? null : alone.exec(words),
			hour = time ? time[1] ?? time[4] ?? time[6] : number && reminder && number[1] === "for" ? number[2] : null,
			minutes = time?.[2] ?? time?.[5] ?? time?.[7] ?? "00",
			meridiem = /^[ap]/.test(time?.[3] ?? "") ? `${time![3][0]}m` : "",
			left = [...lengths, time, number].reduce((so, match) => match ? so.replace(match[0], " ") : so, words).replace(/\s+/g, " ").trim(),
			label = (named.exec(left) ?? purpose.exec(left))?.[1] ?? "";
	return {
		label,
		...lengths.length ? { duration: lengths.map(([, amount, unit]) => `${amount === "an" ? 1 : amount} ${unit}`).join(" ") } : {},
		...hour ? { time: `${/\btomorrow\b/.test(words) ? "tomorrow " : ""}${hour}:${minutes}${meridiem}` } : {},
		...number && !hour ? { duration: `${number[2]} minutes` } : {}
	};
}

// setting, listing and cancelling timers and reminders: "set a timer for 5 minutes called pasta", "remind me to call home at 3 pm",
// "wake me at 7 tomorrow", "what timers are set", "cancel the pasta timer" or "cancel all timers"
export const timerHandlers = replies({
	set_timer: {
		parse: ({ path, rest }) => {
			const text = [...path, rest].join(" "),
					reminder = /\b(?:remind|reminder|alarm|wake)\b/.exec(text)?.[0] ?? "",
					args = asked(text, Boolean(reminder));
			return { duration: args.duration ?? "", time: args.time ?? "", label: args.label || (/^wake\b/.test(path[0]) ? "wake up" : ""), reminder };
		},
		ready: ({ duration, time }) => Boolean(duration || time),
		act: ({ duration, time, label, reminder }) => reply => {
			const args = { duration: digits(duration).replace(/\ban?\b/, "1"), time: digits(time), label };
			return (duration || time ? setTimer(args).catch(() => time ? "Please specify a time." : "Please specify a duration.") : Promise.resolve(reminder ? "Please specify a time." : "Please specify a duration.")).then(said => {
				reply.push(said);
			});
		}
	},
	list_timers: () => reply => listTimers().then(list => {
		reply.push(list);
	}),

	// one timer, or all of them, by its label or when it is the only one; with several and no label, which one is asked
	cancel_timer: {
		parse: ({ path, rest }) => ({ label: rest.replace(/^(?:for|called|named|labelled) /, "") || (/^all |s$/.test(path.at(-1) ?? "") ? "all" : "") }),
		ready: () => true,
		act: ({ label }) => reply => (activeTimers() && (label || activeTimers() === 1) ? cancelTimer(/^all\b/.test(label) || !label ? "all" : label) : listTimers().then(list => activeTimers() ? `Which one? ${list}` : list)).then(said => {
			reply.push(said);
		})
	}
});

// announce a timer or reminder in every browser, spoken in the computer's voice
async function announce(timer: Timer): Promise<void> {
	const text = timer.kind === "timer" ? `Timer complete${timer.label ? `: ${timer.label}` : ""}.` : `Reminder: ${timer.label || "the time you set has arrived"}.`;
	const wav = await synthesise(text).then(buffer => buffer.toString("base64"), (error: Error) => {
		console.error(`Alert speech failed: ${error.message}`);
		return null;
	});
	broadcast({ type: "alert", kind: timer.kind, text, wav });
}

// take the timers that are due off the list and announce them, holding them until a browser is listening
function deliver(): void {
	const now = Date.now();
	const due = connected() ? timers.filter(timer => timer.due <= now) : [];
	if (due.length) {
		due.forEach(timer => timers.splice(timers.indexOf(timer), 1));
		save().catch((error: Error) => console.error(`Saving timers failed: ${error.message}`));
		due.forEach(announce);
	}
}

setInterval(deliver, 1000);
onConnect(deliver);
