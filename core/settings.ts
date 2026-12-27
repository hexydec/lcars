import { allRooms, fullName, type Settings } from "../shared/settings.ts";
import { parseDay } from "../shared/stardate.ts";
import { candidates, hash } from "./auth.ts";
import config, { applySettings } from "./config.ts";
import { broadcast } from "./events.ts";
import { findPlace } from "./info.ts";
import { update } from "./ship/view.ts";
import { store, stored } from "./store.ts";

// the settings the setup panel edits: the ship and its crew, the home the weather is for, and the authorisation code, kept in the
// browser over those in config.json, taking effect as they are saved

// the settings as saved, with no code, as only its hash is kept, copied so the panel's edits change nothing until they are saved
export function readSettings(): Settings {
	return {
		ship: { name: config.ship.name, built: config.ship.built, decks: structuredClone(config.ship.decks) },
		crew: structuredClone(config.crew),
		home: config.weather.place,
		code: "",
		coded: config.auth.codeHashes.length > 0
	};
}

// whether the settings have been saved, as on a first visit they are set up on the startup screen
export function settingsSaved(): boolean {
	return stored<object | null>("settings", null) !== null;
}

// a time of day as 24 hour HH:MM
function isTime(time: string): boolean {
	return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
}

// the first reason the settings cannot be saved, or null when they can
function problem(settings: Settings): string | null {
	const { ship, crew } = settings,
			rooms = allRooms(ship.decks).map(({ room }) => room),
			ids = rooms.map(room => room.id),
			quarters = rooms.filter(room => room.type === "quarters").map(room => room.id),
			names = crew.map(fullName),
			rules = crew.flatMap(person => person.schedule.map(rule => ({ person, rule }))),
			badRule = rules.find(({ rule }) => !rule.days.length || !isTime(rule.from) || !isTime(rule.to) || rule.from === rule.to || !(["quarters", "away"].includes(rule.place) || ids.includes(rule.place))),
			checks: [boolean, string][] = [
				[ship.name === "", "Enter the ship's name."],
				[!parseDay(ship.built), "Enter the date the ship was built."],
				[!ship.decks.length, "The ship needs at least one deck."],
				[ids.some((id, i) => id === "" || ids.indexOf(id) !== i), "Every room needs its own id."],
				[crew.some(person => person.name === ""), "Every crew member needs a name."],
				[names.some((name, i) => names.indexOf(name) !== i), "Two crew members have the same name and rank."],
				[crew.some(person => person.quarters !== null && !quarters.includes(person.quarters)), "A crew member is assigned to quarters that are not on the ship."],
				[badRule !== undefined, `${badRule ? fullName(badRule.person) : ""}'s schedule needs a day, a place, and different start and end times for each entry.`],
				[settings.home === "", "Enter the home town for the weather."]
			];
	return checks.find(([failed]) => failed)?.[1] ?? null;
}

// save the settings over those kept already, with the home found on the map when it has changed and a new code's hashes in place of the
// old ones, whole and without its first word, as it is tried, and apply them at once, telling the interface; or say why they cannot be
// saved
export function saveSettings(settings: Settings): Promise<string | null> {
	const error = problem(settings);
	if (error) {
		return Promise.resolve(error);
	} else {
		return Promise.all([
			settings.home === config.weather.place ? Promise.resolve(config.weather) : findPlace(settings.home).then(place => place && { place: place.name, latitude: place.latitude, longitude: place.longitude }),
			settings.code ? Promise.all(candidates(settings.code).filter(Boolean).map(hash)) : Promise.resolve(config.auth.codeHashes)
		]).then(([weather, codeHashes]) => {
			if (weather) {
				store("settings", { ...stored("settings", {}), ship: settings.ship, crew: settings.crew, weather, auth: { codeHashes } });
				applySettings();
				broadcast({ type: "settings" });
				update();
				return null;
			}
			return `Unable to locate ${settings.home}.`;
		}, (failed: Error) => `Unable to look up ${settings.home}: ${failed.message}`);
	}
}
