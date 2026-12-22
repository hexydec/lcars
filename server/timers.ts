import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import config from "./config.ts";
import { broadcast, connected, onConnect } from "./events.ts";
import { synthesise } from "./speech.ts";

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
		return `Timer ${name}: ${spokenDuration((timer.due - Date.now()) / 1000)} remaining`;
	}
	return `Reminder ${name}: ${new Date(timer.due).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`;
}

// the set_timer tool: a countdown from a duration, or a reminder at a time
export async function setTimer(args: Record<string, string>): Promise<string> {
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

export function listTimers(): Promise<string> {
	return Promise.resolve(timers.length ? timers.toSorted((a, b) => a.due - b.due).map(describe).join("\n") : "No timers or reminders are set.");
}

// the cancel_timer tool: cancel by label, or every one with "all"
export async function cancelTimer(label: string): Promise<string> {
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
