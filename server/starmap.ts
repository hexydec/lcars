import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import data from "../starmap/systems.json" with { type: "json" };
import config from "./config.ts";
import { bare } from "./words.ts";

// a planet or moon by its class, such as M for Earth-like worlds and J for gas giants, and other names it is said or heard as
export type Planet = { name: string; class: string; moon?: string; aliases?: string[] };

// somewhere a ship can dock, in orbit of a planet or alone in space
export type Station = { name: string; kind: "starbase" | "station" | "shipyard"; orbit?: string; aliases?: string[] };

// a star system on the chart, in light years from Sol, with the east of the chart at positive x and the north at positive y;
// its main planet is the one ships orbit when no other is named
export type System = {
	name: string;
	aliases?: string[];
	x: number;
	y: number;
	power: string;
	star: string;
	description: string;
	main?: string;
	planets: Planet[];
	stations?: Station[];
};

export type Position = { x: number; y: number };

// somewhere asked for: a system, and a planet or station in it
export type Place = { system: System; planet: Planet | null; station: Station | null };

// what a planet of each class is called, where it is not simply a planet
const kinds: Record<string, string> = { D: "planetoid", H: "desert world", J: "gas giant", O: "ocean world", P: "ice world" };

export const powers: Record<string, string> = data.powers;
// the chart's systems, and those missions add, such as the Corvus system
const missionFolder = path.resolve(import.meta.dirname, "..", config.missions.folder);
const added: System[] = readdirSync(missionFolder).filter(file => file.endsWith(".json")).flatMap(file => JSON.parse(readFileSync(path.join(missionFolder, file), "utf8")).systems ?? []);
export const systems = [...data.systems as System[], ...added];

// a name with its spaces and apostrophes taken out, as speech recognition writes names in many ways, such as "qonos" or "starbase11"
function squash(text: string): string {
	return bare(text).replace(/[\s']/g, "");
}

// every name a place goes by: stations first, then planets, then systems, so "Earth" is the planet and "Sol" the system
const names: [string, Place][] = [
	...systems.flatMap(system => (system.stations ?? []).flatMap(station => [station.name, ...station.aliases ?? []].map(name => [squash(name), { system, planet: null, station }] as [string, Place]))),
	...systems.flatMap(system => system.planets.flatMap(planet => [planet.name, ...planet.aliases ?? []].map(name => [squash(name), { system, planet, station: null }] as [string, Place]))),
	...systems.flatMap(system => [system.name, `${system.name} system`, ...system.aliases ?? []].map(name => [squash(name), { system, planet: null, station: null }] as [string, Place]))
];

// the place a name refers to, or null when the chart has none
export function findPlace(name: string): Place | null {
	const wanted = squash(name);
	return names.find(([key]) => key === wanted)?.[1] ?? null;
}

export function findSystem(name: string): System | null {
	return systems.find(system => system.name === name) ?? null;
}

export function distance(a: Position, b: Position): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

// the system's planet ships orbit when none is named: its main planet, or its first Earth-like one, or its first
export function mainPlanet(system: System): Planet | null {
	return system.planets.find(planet => planet.name === system.main) ?? system.planets.find(planet => planet.class === "M") ?? system.planets[0] ?? null;
}

// an angle of a name's own, the same each time
function angleOf(name: string): number {
	return [...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 3600, 7) / 3600 * Math.PI * 2;
}

// how far out the edge of a system is, beyond its outermost planet, in the system's own units
export function edgeOf(system: System): number {
	return system.planets.filter(planet => !planet.moon).length + 2;
}

// where a planet or moon lies within its system, from its star in the system's own units: each planet further out than the one
// before, and a moon close by its planet, each at an angle of its own, so courses within a system have a direction
export function spot(system: System, name: string): Position {
	const planet = system.planets.find(item => item.name === name)!;
	const angle = angleOf(name);
	const around = planet.moon ? spot(system, planet.moon) : { x: 0, y: 0 };
	const out = planet.moon ? 0.25 : system.planets.filter(item => !item.moon).indexOf(planet) + 1;
	return { x: around.x + Math.cos(angle) * out, y: around.y + Math.sin(angle) * out };
}

// where a station lies within its system: beside the planet it is in orbit of, or out on its own
export function stationSpot(system: System, station: Station): Position {
	const angle = angleOf(station.name);
	const around = station.orbit ? spot(system, station.orbit) : { x: 0, y: 0 };
	const out = station.orbit ? 0.15 : edgeOf(system) / 2;
	return { x: around.x + Math.cos(angle) * out, y: around.y + Math.sin(angle) * out };
}

// where a planet or station lies within its system, or the system's star for the system itself
export function placeSpot(place: Place): Position {
	return place.station ? stationSpot(place.system, place.station) : place.planet ? spot(place.system, place.planet.name) : { x: 0, y: 0 };
}

// the systems nearest a position, closest first
export function nearest(position: Position, count: number, test: (system: System) => boolean = () => true): System[] {
	return systems.filter(test).sort((a, b) => distance(position, a) - distance(position, b)).slice(0, count);
}

// the starbase nearest a position, with the system it is in
export function nearestStarbase(position: Position): Place {
	const system = nearest(position, 1, item => (item.stations ?? []).some(station => station.kind === "starbase"))[0];
	return { system, planet: null, station: system.stations!.find(station => station.kind === "starbase")! };
}

// how a system is named in speech: "the Vulcan system", or a lone station's own name, such as "Starbase 11"
export function systemName(system: System): string {
	return system.planets.length ? `the ${system.name} system` : system.name;
}

// a planet as said in a list: "Earth, a class M planet", "Jupiter, a class J gas giant", or "Luna, a class D moon of Earth"
export function describePlanet(planet: Planet): string {
	return `${planet.name}, a class ${planet.class} ${planet.moon ? `moon of ${planet.moon}` : kinds[planet.class] ?? "planet"}`;
}

// what is in a system, as said: its planets, then its stations
export function describeSystem(system: System): string {
	const planets = system.planets.filter(planet => !planet.moon).length;
	const moons = system.planets.length - planets;
	const count = (amount: number, name: string) => `${amount} ${name}${amount === 1 ? "" : "s"}`;
	const stations = system.stations ?? [];
	const listed = system.planets.length
		? `${system.name} has ${count(planets, "planet")}${moons ? ` and ${count(moons, "moon")}` : ""}: ${system.planets.map(describePlanet).join("; ")}.`
		: "There are no planets.";
	const docks = stations.length ? ` ${stations.map(station => station.orbit ? `${station.name} is in orbit of ${station.orbit}` : `${station.name} is here`).join(". ")}.` : "";
	return `${listed}${docks}`;
}

// a system as the star chart shows it: its position, power and star, whether a starbase is there, and its planets and stations
type Charted = { name: string; x: number; y: number; power: string; star: string; starbase: boolean; planets: { name: string; description: string }[]; stations: string[]; description: string };

// the chart for the browser
export function chart(): { powers: Record<string, string>; systems: Charted[] } {
	return {
		powers,
		systems: systems.map(system => ({
			name: system.name,
			x: system.x,
			y: system.y,
			power: system.power,
			star: system.star,
			starbase: (system.stations ?? []).some(station => station.kind === "starbase"),
			planets: system.planets.map(planet => ({ name: planet.name, description: describePlanet(planet) })),
			stations: (system.stations ?? []).map(station => station.name),
			description: system.description
		}))
	};
}
