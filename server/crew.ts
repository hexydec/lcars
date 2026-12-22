import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { command } from "./command.ts";
import { root } from "./memory.ts";

const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
type Day = typeof days[number];

// a place someone is in at certain times, such as "in engineering" from 09:00 to 17:00 on weekdays;
// "quarters" means the person's own quarters, and a range that passes midnight belongs to the day it starts on
type Rule = {
	days?: Day[];
	from: string;
	to: string;
	place: string;
};

type Person = {
	names: string[];
	quarters: string;
	rules: Rule[];
	free?: string[];

	// false to keep to their own rules only, as the ship's cats do not follow the crew's meals and sleep
	shared?: boolean;
};

// each person's own rules are checked first, then the rules everyone shares, and outside them all a free-time place is picked
type Schedule = {
	common: Rule[];
	free: string[];
	crew: Record<string, Person>;
};

const scheduleFile = path.join(root, "core", "crew", "schedule.json");

// the schedule is read on each request, so edits take effect at once
function schedule(): Schedule {
	return JSON.parse(readFileSync(scheduleFile, "utf8"));
}

function minutes(time: string): number {
	const [hours, mins] = time.split(":").map(Number);
	return hours * 60 + mins;
}

// whether a rule covers a moment, including the part of an overnight range that falls on the next day
function covers(rule: Rule, now: Date): boolean {
	const at = now.getHours() * 60 + now.getMinutes();
	const from = minutes(rule.from);
	const to = minutes(rule.to);
	const today = days[now.getDay()];
	const yesterday = days[(now.getDay() + 6) % 7];
	const on = (day: Day) => !rule.days || rule.days.includes(day);
	return from < to
		? on(today) && at >= from && at < to
		: (on(today) && at >= from) || (on(yesterday) && at < to);
}

// a free-time place, picked at random but kept for the hour, so asking again gives the same answer
function freePlace(name: string, choices: string[], now: Date): string {
	const hour = `${now.toDateString()} ${now.getHours()}`;
	const seed = parseInt(createHash("sha1").update(`${name} ${hour}`).digest("hex").slice(0, 8), 16);
	return choices[seed % choices.length];
}

// where a person is now, as a phrase such as "on the bridge" or "not on board"
function whereabouts(name: string, person: Person, ship: Schedule, now: Date): string {
	const rule = [...person.rules, ...(person.shared === false ? [] : ship.common)].find(item => covers(item, now));
	const place = rule ? rule.place : freePlace(name, person.free ?? ship.free, now);
	return place === "quarters" ? person.quarters : place;
}

// lower case words only, so "Ten-Forward" and "ten forward" match
function simple(text: string): string {
	return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// the people a request names, by full name or any other name they go by, such as a first name or rank;
// the longest name said wins, so a cat's own name picks that cat alone where "cats" picks every cat
function named(ship: Schedule, query: string): string[] {
	const words = ` ${simple(query)} `;
	const longest = (name: string) => Math.max(0, ...[name, ...ship.crew[name].names].map(simple).filter(alias => words.includes(` ${alias} `)).map(alias => alias.length));
	const matches = Object.keys(ship.crew).map(name => ({ name, length: longest(name) })).filter(match => match.length > 0);
	const best = Math.max(0, ...matches.map(match => match.length));
	return matches.filter(match => match.length === best).map(match => match.name);
}

// whether a request names a crew member
export function isCrew(query: string): boolean {
	return named(schedule(), query).length > 0;
}

// a place or request without the small words, so "who is on the bridge" matches "on the bridge"
function bare(text: string): string {
	return text.toLowerCase().replace(/[^\p{L}\s]/gu, " ").replace(/\b(?:the|in|on|at|a)\b/g, " ").replace(/\s+/g, " ").trim();
}

// where crew members are: one person, everyone, or who is in a place; null when the request names none of these
export function locate(query: string, now: Date = new Date()): string | null {
	const ship = schedule();
	const all = Object.entries(ship.crew).map(([name, person]) => ({ name, place: whereabouts(name, person, ship, now) }));
	const people = named(ship, query);
	const words = bare(query);
	const there = words ? all.filter(({ place }) => bare(place).includes(words)) : [];

	// every place the schedule knows, to answer for a place nobody is in
	const places = [...ship.common, ...Object.values(ship.crew).flatMap(item => item.rules)].map(rule => rule.place).concat(ship.free).filter(item => item !== "quarters");
	const place = words ? places.find(item => bare(item).includes(words)) : undefined;
	if (people.length) {
		return all.filter(({ name }) => people.includes(name)).map(({ name, place }) => `${name} is ${place}.`).join(" ");
	} else if (!words || /^(?:everyone|everybody|all|crew|all crew|board|aboard|onboard|ship|board ship|aboard ship|onboard ship)$/.test(words)) {
		return all.map(({ name, place }) => `${name} is ${place}.`).join(" ");
	} else if (there.length) {
		return there.map(({ name, place }) => `${name} is ${place}.`).join(" ");
	} else if (place) {
		return `Nobody is ${place} at present.`;
	}
	return null;
}

// where crew members are: "where is the captain", "who is on the bridge", "where is everyone";
// "who is" asks after a place, as "who is the captain" asks who they are, which the language model answers
export const crew = command("locate_crew", said => {
	const [, asked = "", query = ""] = /^(where|who)(?: is| are|s) (.+)$/.exec(said.words) ?? [];
	const found = query && (asked === "where" || !isCrew(query)) ? locate(query) : null;
	if (found) {
		return reply => {
			reply.push(found);
		};
	}
	return null;
});
