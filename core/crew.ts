import { allRooms, days, fullName, type Day, type Person, type Rule } from "../shared/settings.ts";
import type { PlanFocus } from "../shared/view.ts";
import { replies } from "./command.ts";
import config from "./config.ts";
import { broadcast } from "./events.ts";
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

// where a person is now, as a phrase such as "on the bridge", with the room's id, or null when they are not on board; outside their
// schedule they are in their quarters, if they have any
function whereabouts(person: Person, now: Date): { place: string; room: string | null } {
	const rule = person.schedule.find(item => covers(item, now)),
			id = !rule || rule.place === "quarters" ? person.quarters : rule.place === "away" ? null : rule.place,
			place = roomPlace(id);
	return { place: place ?? away, room: place ? id : null };
}

// lower case words only, so "Ten-Forward" and "ten forward" match
function simple(text: string): string {
	return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// the names a person goes by: their full name with and without the rank, their first and last names, their rank alone, and their
// rank with their last name, also as they are addressed by its last word, so a Lieutenant Commander is Commander Data
function names(person: Person): string[] {
	const parts = person.name.split(" "),
			last = parts.at(-1)!,
			addressed = person.rank.split(" ").at(-1)!;
	return [fullName(person), person.name, parts[0], last, ...person.rank ? [person.rank, `${person.rank} ${last}`, `${addressed} ${last}`] : []];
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

// whether some words are exactly a name a crew member goes by, as in "captain" or "Commander Patel"
export function isCrewName(text: string): boolean {
	return config.crew.some(person => names(person).map(simple).includes(simple(text)));
}

// a place or request without the small words, so "who is on the bridge" matches "on the bridge"
function bare(text: string): string {
	return text.toLowerCase().replace(/[^\p{L}\s]/gu, " ").replace(/\b(?:the|in|on|at|a)\b/g, " ").replace(/\s+/g, " ").trim();
}

// where crew members are: one person, everyone, or who is in a place, as said, with each room they are in by its id and who is there,
// or the room alone when nobody is in it; null when the request names none of these
function locate(query: string, now: Date = new Date()): { said: string; rooms: PlanFocus } | null {
	const all = config.crew.map(person => ({ person, ...whereabouts(person, now) })),
			people = named(query),
			words = bare(query),
			there = words ? all.filter(({ place }) => bare(place).includes(words)) : [],

			// every room on the ship, to answer for a place nobody is in
			places = allRooms(config.ship.decks).map(({ room, deck }) => ({ id: room.id, name: placeName(room, deck) })),
			place = words ? places.find(item => bare(item.name).includes(words)) : undefined,
			say = (found: typeof all) => ({
				said: found.map(({ person, place }) => `${fullName(person)} is ${place}.`).join(" "),
				rooms: { rooms: [...new Set(found.flatMap(({ room }) => room ? [room] : []))].map(id => ({ id, people: found.filter(({ room }) => room === id).map(({ person }) => fullName(person)) })) }
			});
	if (people.length) {
		return say(all.filter(({ person }) => people.includes(person)));
	} else if (!words || /^(?:everyone|everybody|all|crew|all crew|board|aboard|onboard|ship|board ship|aboard ship|onboard ship)$/.test(words)) {
		return say(all);
	} else if (there.length) {
		return say(there);
	} else if (place) {
		return { said: `Nobody is ${place.name} at present.`, rooms: { rooms: [{ id: place.id, people: [] }] } };
	}
	return null;
}

// where crew members are, shown on the ship's plan: "where is the captain", "who is on the bridge", "where is everyone", from what
// follows "where is" or "who is"
export const crewHandlers = replies({
	locate_crew: {
		parse: ({ path, rest }) => ({ person: [...path.slice(1), rest].join(" ").trim() }),
		ready: ({ person }) => locate(person) !== null,
		act: ({ person }) => reply => {
			const found = locate(person);
			if (found) {
				broadcast({ type: "panel", panel: "ship", focus: found.rooms });
				reply.push(found.said);
			} else {
				reply.push(`No crew member or place called ${person} is aboard.`);
			}
		}
	}
});
