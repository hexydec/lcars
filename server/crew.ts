import { allRooms, days, fullName, type Day, type Person, type Rule } from "../shared/settings.ts";
import { command } from "./command.ts";
import config from "./config.ts";
import { placeName } from "./plan.ts";

const away = "not on board";

function minutes(time: string): number {
	const [hours, mins] = time.split(":").map(Number);
	return hours * 60 + mins;
}

// whether a rule covers a moment, including the part of an overnight range that falls on the next day
function covers(rule: Rule, now: Date): boolean {
	const at = now.getHours() * 60 + now.getMinutes(),
			from = minutes(rule.from),
			to = minutes(rule.to),
			today = days[now.getDay()],
			yesterday = days[(now.getDay() + 6) % 7],
			on = (day: Day) => rule.days.includes(day);
	return from < to
		? on(today) && at >= from && at < to
		: (on(today) && at >= from) || (on(yesterday) && at < to);
}

// a room by its id, as said, or null when there is no such room
function roomPlace(id: string | null): string | null {
	const found = allRooms(config.ship.decks).find(item => item.room.id === id);
	return found ? placeName(found.room, found.deck) : null;
}

// where a person is now, as a phrase such as "on the bridge"; outside their schedule they are in their quarters, if they have any
function whereabouts(person: Person, now: Date): string {
	const rule = person.schedule.find(item => covers(item, now)),
			place = rule ? rule.place : "quarters";
	return place === "away" ? away : place === "quarters" ? roomPlace(person.quarters) ?? away : roomPlace(place) ?? away;
}

// lower case words only, so "Ten-Forward" and "ten forward" match
function simple(text: string): string {
	return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// the names a person goes by: their full name with and without the rank, their first and last names, and their rank alone
function names(person: Person): string[] {
	const parts = person.name.split(" "),
			last = parts.at(-1)!;
	return [fullName(person), person.name, parts[0], last, ...person.rank ? [person.rank, `${person.rank} ${last}`] : []];
}

// the people a request names, by any name they go by; the longest name said wins, so "Commander Patel" picks Patel alone
// where "commander" might pick several
function named(query: string): Person[] {
	const words = ` ${simple(query)} `,
			longest = (person: Person) => Math.max(0, ...names(person).map(simple).filter(alias => alias && words.includes(` ${alias} `)).map(alias => alias.length)),
			matches = config.crew.map(person => ({ person, length: longest(person) })).filter(match => match.length > 0),
			best = Math.max(0, ...matches.map(match => match.length));
	return matches.filter(match => match.length === best).map(match => match.person);
}

// whether a request names a crew member
export function isCrew(query: string): boolean {
	return named(query).length > 0;
}

// a place or request without the small words, so "who is on the bridge" matches "on the bridge"
function bare(text: string): string {
	return text.toLowerCase().replace(/[^\p{L}\s]/gu, " ").replace(/\b(?:the|in|on|at|a)\b/g, " ").replace(/\s+/g, " ").trim();
}

// where crew members are: one person, everyone, or who is in a place; null when the request names none of these
export function locate(query: string, now: Date = new Date()): string | null {
	const all = config.crew.map(person => ({ person, place: whereabouts(person, now) })),
			people = named(query),
			words = bare(query),
			there = words ? all.filter(({ place }) => bare(place).includes(words)) : [],

			// every room on the ship, to answer for a place nobody is in
			places = allRooms(config.ship.decks).map(({ room, deck }) => placeName(room, deck)),
			place = words ? places.find(item => bare(item).includes(words)) : undefined,
			say = (found: typeof all) => found.map(({ person, place }) => `${fullName(person)} is ${place}.`).join(" ");
	if (people.length) {
		return say(all.filter(({ person }) => people.includes(person)));
	} else if (!words || /^(?:everyone|everybody|all|crew|all crew|board|aboard|onboard|ship|board ship|aboard ship|onboard ship)$/.test(words)) {
		return say(all);
	} else if (there.length) {
		return say(there);
	} else if (place) {
		return `Nobody is ${place} at present.`;
	}
	return null;
}

// where crew members are: "where is the captain", "who is on the bridge", "where is everyone";
// "who is" asks after a place, as "who is the captain" asks who they are, which the language model answers
export const crew = command("locate_crew", said => {
	const [, asked = "", query = ""] = /^(where|who)(?: is| are|s) (.+)$/.exec(said.words) ?? [],
			found = query && (asked === "where" || !isCrew(query)) ? locate(query) : null;
	if (found) {
		return reply => {
			reply.push(found);
		};
	}
	return null;
});
