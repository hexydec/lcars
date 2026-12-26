import { existsSync, statSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { allRooms, days, fullName, roomTypes, sizes, type Deck, type Person, type Room, type Rule, type Settings } from "../shared/settings.ts";
import { parseDay } from "../shared/stardate.ts";
import config, { localFile, merge } from "./config.ts";

const baseFile = path.resolve(import.meta.dirname, "..", "config.json");

function readJson(file: string): Promise<Record<string, unknown>> {
	return readFile(file, "utf8").then(text => JSON.parse(text));
}

function readLocal(): Promise<Record<string, unknown>> {
	return existsSync(localFile) ? readJson(localFile) : Promise.resolve({});
}

// the settings as saved, read afresh so a save shows before the computer core restarts
export function readSettings(): Promise<Settings> {
	return Promise.all([readJson(baseFile), readLocal()]).then(([base, local]) => {
		merge(base, local);
		const saved = base as typeof config;
		return {
			model: saved.llm.model,
			ship: { name: saved.ship.name, built: saved.ship.built, decks: saved.ship.decks },
			crew: saved.crew,
			music: { root: saved.music.root }
		};
	});
}

// the LLM server's models, less the embedding models for memory search and recognising commands, named with or without the tag
// Ollama gives the latest version, or none when it cannot be reached
export function listModels(): Promise<string[]> {
	const embedding = [config.search.model, config.commands.model].flatMap(name => [name, `${name}:latest`]);
	return fetch(`${config.llm.url}/models`)
		.then(response => response.ok ? response.json() : { data: [] })
		.then((list: { data: { id: string }[] }) => list.data.map(model => model.id).filter(id => !embedding.includes(id)).sort())
		.catch(() => []);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRoom(value: unknown): value is Room {
	return isRecord(value) && typeof value.id === "string" && typeof value.type === "string" && value.type in roomTypes && typeof value.size === "string" && value.size in sizes;
}

function isDeck(value: unknown): value is Deck {
	return isRecord(value) && Array.isArray(value.rooms) && value.rooms.every(isRoom);
}

function isRule(value: unknown): value is Rule {
	return isRecord(value) && Array.isArray(value.days) && value.days.every(day => days.includes(day))
		&& typeof value.from === "string" && typeof value.to === "string" && typeof value.place === "string";
}

function isPerson(value: unknown): value is Person {
	return isRecord(value) && typeof value.name === "string" && typeof value.rank === "string" && typeof value.bio === "string"
		&& (value.quarters === null || typeof value.quarters === "string") && Array.isArray(value.schedule) && value.schedule.every(isRule);
}

// check the settings sent by the browser
export function isSettings(value: Record<string, unknown>): value is Settings {
	const { ship, music } = value;
	return typeof value.model === "string" && isRecord(ship) && isRecord(music) && Array.isArray(value.crew) && value.crew.every(isPerson)
		&& typeof ship.name === "string" && typeof ship.built === "string" && typeof music.root === "string"
		&& Array.isArray(ship.decks) && ship.decks.every(isDeck);
}

function isFolder(folder: string): boolean {
	const full = path.resolve(folder);
	return existsSync(full) && statSync(full).isDirectory();
}

// a time of day as 24 hour HH:MM
function isTime(time: string): boolean {
	return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
}

// the first reason the settings cannot be saved, or null when they can
function problem(settings: Settings): string | null {
	const { ship, music, crew } = settings,
			rooms = allRooms(ship.decks).map(({ room }) => room),
			ids = rooms.map(room => room.id),
			quarters = rooms.filter(room => room.type === "quarters").map(room => room.id),
			names = crew.map(fullName),
			rules = crew.flatMap(person => person.schedule.map(rule => ({ person, rule }))),
			badRule = rules.find(({ rule }) => !rule.days.length || !isTime(rule.from) || !isTime(rule.to) || rule.from === rule.to || !(["quarters", "away"].includes(rule.place) || ids.includes(rule.place))),
			checks: [boolean, string][] = [
				[settings.model === "", "Choose a model."],
				[ship.name === "", "Enter the ship's name."],
				[!parseDay(ship.built), "Enter the date the ship was built."],
				[!ship.decks.length, "The ship needs at least one deck."],
				[ids.some((id, i) => id === "" || ids.indexOf(id) !== i), "Every room needs its own id."],
				[crew.some(person => person.name === ""), "Every crew member needs a name."],
				[names.some((name, i) => names.indexOf(name) !== i), "Two crew members have the same name and rank."],
				[crew.some(person => person.quarters !== null && !quarters.includes(person.quarters)), "A crew member is assigned to quarters that are not on the ship."],
				[badRule !== undefined, `${badRule ? fullName(badRule.person) : ""}'s schedule needs a day, a place, and different start and end times for each entry.`],
				[music.root !== "" && !isFolder(music.root), `${music.root} is not a folder.`]
			];
	return checks.find(([failed]) => failed)?.[1] ?? null;
}

// save the settings into the local file, keeping its other settings, or say why they cannot be saved
export function saveSettings(settings: Settings): Promise<string | null> {
	const error = problem(settings);
	if (error) {
		return Promise.resolve(error);
	} else {
		return readLocal()
			.then(local => {
				merge(local, { llm: { model: settings.model }, ship: settings.ship, crew: settings.crew, music: settings.music });
				return writeFile(localFile, JSON.stringify(local, null, "\t") + "\n");
			})
			.then(() => null);
	}
}
