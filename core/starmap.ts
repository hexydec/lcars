import data from "../starmap/systems.json" with { type: "json" };
import { inBay } from "../shared/dock.ts";
import config from "./config.ts";
import { broadcast } from "./events.ts";
import { store, stored } from "./store.ts";
import { editDistance, squash } from "./words.ts";

// a planet or moon by its class, such as M for Earth-like worlds and J for gas giants, other names it is said or heard as, whether the
// Borg have assimilated it, and how it looks on the main viewer when not as its class does, such as a desert world of class M
export type Planet = { name: string; class: string; moon?: string; aliases?: string[]; assimilated?: boolean; look?: string };

// somewhere a ship can dock, in orbit of a planet or alone in space, and how it looks on the main viewer, when not as its kind does
export type Station = { name: string; kind: "starbase" | "station" | "shipyard"; orbit?: string; aliases?: string[]; look?: string };

// how each kind of station looks on the main viewer, unless it has a look of its own
const stationLooks: Record<Station["kind"], string> = { starbase: "spacedock", shipyard: "drydock", station: "regula" };

// one mouth of a wormhole: the system its other mouth is in, which goes by the same name, how long the ship takes to pass through
// from this mouth, in seconds, how the main viewer draws it, the energy its forces strike a ship with and how often, in seconds, while
// it is drawn into this mouth and passes through from it, and whether the chart hides it until the ship finds it; while it is hidden,
// the sensors can detect it as a signature, by the name and other names it goes by, as described in a scan; and it can draw in a ship
// that comes within its pull, in the system's units, hidden or not
export type Wormhole = {
	name: string;
	to: string;
	seconds: number;
	look?: WormholeLook;
	damage?: { power: number; every: number };
	aliases?: string[];
	undiscovered?: boolean;
	signature?: { name: string; aliases?: string[]; description: string };
	pull?: number;
};

// how a wormhole's mouth is drawn: a swirling vortex, or an energy distortion of turning wisps and sparks
export type WormholeLook = "vortex" | "anomaly";

// how the main viewer draws a wormhole's mouth: by its look, or as a vortex
export function wormholeLook(wormhole: Wormhole): WormholeLook {
	return wormhole.look ?? "vortex";
}

// a star system on the chart, in light years from Sol, with the east of the chart at positive x and the north at positive y;
// its main planet is the one ships orbit when no other is named, and the chart hides it until the ship finds it when undiscovered
export type System = {
	name: string;
	aliases?: string[];
	x: number;
	y: number;
	power: string;
	star: string;
	description: string;
	main?: string;
	undiscovered?: boolean;
	planets: Planet[];
	stations?: Station[];
	wormholes?: Wormhole[];
};

export type Position = { x: number; y: number };

// somewhere asked for: a system, and a planet, station or wormhole in it
export type Place = { system: System; planet: Planet | null; station: Station | null; wormhole: Wormhole | null };

// what a planet of each class is called, where it is not simply a planet
const kinds: Record<string, string> = { D: "planetoid", H: "desert world", J: "gas giant", O: "ocean world", P: "ice world" };

export const powers: Record<string, string> = data.powers;
export const systems = data.systems as System[];

// the hidden systems and wormholes the ship has found, kept between runs
// a warning beacon: the system it was placed in, the wormhole whose mouth it marks there, and where it is, in the system's units
export type Beacon = { system: string; wormhole: string; at: Position };

// how far from a wormhole's mouth a warning beacon is placed, in a system's units
const beaconGap = 0.3;

const discovered = new Set<string>(stored<string[]>("discovered", [])),
		beacons: Beacon[] = stored("beacons", []);

// whether the chart shows a system or wormhole: always, unless it is hidden until the ship finds it
export function known(item: System | Wormhole): boolean {
	return !item.undiscovered || discovered.has(item.name);
}


// save the hidden systems and wormholes the ship has found, and send the browser the new chart
function saveDiscovered(): void {
	store("discovered", [...discovered]);
	broadcast({ type: "chart" });
}

// add a hidden system or wormhole to the chart
export function discover(name: string): void {
	if (!discovered.has(name)) {
		discovered.add(name);
		saveDiscovered();
	}
}

// hide found systems and wormholes again, with the beacons marking them, as a mission that finds them does as it starts
export function forget(names: string[]): void {
	const kept = beacons.filter(beacon => !names.includes(beacon.system) && !names.includes(beacon.wormhole));
	if (names.some(name => discovered.has(name))) {
		names.forEach(name => discovered.delete(name));
		saveDiscovered();
	}
	if (kept.length < beacons.length) {
		beacons.splice(0, beacons.length, ...kept);
		store("beacons", beacons);
	}
}

// mark a wormhole's mouth with a warning beacon, a little way out from it towards a position, such as the ship's, in place of any there
export function placeBeacon(system: System, wormhole: Wormhole, from: Position): void {
	const mouth = wormholeSpot(system, wormhole),
			apart = distance(from, mouth),
			at = apart > 0 ? { x: mouth.x + (from.x - mouth.x) / apart * beaconGap, y: mouth.y + (from.y - mouth.y) / apart * beaconGap } : { x: mouth.x + beaconGap, y: mouth.y };
	beacons.splice(0, beacons.length, ...beacons.filter(beacon => beacon.system !== system.name || beacon.wormhole !== wormhole.name), { system: system.name, wormhole: wormhole.name, at });
	store("beacons", beacons);
}

// where the warning beacons in a system are, in its units
export function beaconsIn(system: System): Position[] {
	return beacons.filter(beacon => beacon.system === system.name).map(beacon => beacon.at);
}

// the wormholes of a system that the chart shows
export function wormholesOf(system: System): Wormhole[] {
	return known(system) ? (system.wormholes ?? []).filter(known) : [];
}

// a wormhole as said: by its name, or while the chart hides it by its signature, or as the anomaly
export function wormholeName(wormhole: Wormhole): string {
	return known(wormhole) ? `the ${wormhole.name}` : `the ${wormhole.signature?.name ?? "anomaly"}`;
}

// a name a place goes by: run together, as written, and the place
type Name = { key: string; name: string; place: Place };

// every name a place goes by: stations first, then planets, then systems, so "Earth" is the planet and "Sol" the system
const names: Name[] = [
	...systems.flatMap(system => (system.stations ?? []).flatMap(station => [station.name, ...station.aliases ?? []].map(name => ({ key: squash(name), name, place: { system, planet: null, station, wormhole: null } })))),
	...systems.flatMap(system => system.planets.flatMap(planet => [planet.name, ...planet.aliases ?? []].map(name => ({ key: squash(name), name, place: { system, planet, station: null, wormhole: null } })))),
	...systems.flatMap(system => [system.name, `${system.name} system`, ...system.aliases ?? []].map(name => ({ key: squash(name), name, place: { system, planet: null, station: null, wormhole: null } })))
];

// how many letters a name heard may be out by and still be taken for a name, by that name's length: none for the shortest, as "cars" is
// too near "mars", and more for longer names
function leeway(length: number): number {
	return length <= 4 ? 0 : length <= 7 ? 1 : length <= 11 ? 2 : 3;
}

// the names of the places the chart shows
function charted(): Name[] {
	return names.filter(entry => known(entry.place.system));
}

// the name nearest one misheard, run together, within its leeway, or null when none is near enough or two names are as near
function nearestName(wanted: string, among: Name[]): Name | null {
	const scored = among.map(entry => ({ entry, apart: editDistance(wanted, entry.key) })).filter(({ entry, apart }) => apart <= leeway(entry.key.length)).sort((a, b) => a.apart - b.apart),
			best = scored[0] ?? null;
	return best && !scored.some(other => other.entry.key !== best.entry.key && other.apart === best.apart) ? best.entry : null;
}

// the place on the chart a name refers to, or the one whose name is nearest when speech recognition misspelt it, or null when the chart
// has none
export function findPlace(name: string): Place | null {
	const wanted = squash(name),
			among = charted();
	return (among.find(entry => entry.key === wanted) ?? nearestName(wanted, among))?.place ?? null;
}

// the name of a place as written, when a name heard only nearly matches it, as "baijor" does "Bajor", or null when it matches one
// exactly or none at all
export function respelling(name: string): string | null {
	const wanted = squash(name),
			among = charted();
	return among.some(entry => entry.key === wanted) ? null : nearestName(wanted, among)?.name ?? null;
}

export function findSystem(name: string): System | null {
	return systems.find(system => system.name === name) ?? null;
}

export function distance(a: Position, b: Position): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

// the names a wormhole goes by: its own, its aliases, and those of the signature either of its mouths shows while it is hidden
function wormholeNames(wormhole: Wormhole): string[] {
	return systems.flatMap(system => system.wormholes ?? []).filter(item => item.name === wormhole.name).flatMap(item => [item.name, ...item.aliases ?? [], ...item.signature ? [item.signature.name, ...item.signature.aliases ?? []] : []]);
}

// the mouth of a wormhole on the chart nearest a position, by a name it goes by, or any when asked for "the wormhole" or "the conduit",
// as both mouths of a wormhole share its name
export function findWormhole(name: string, from: Position): Place | null {
	const wanted = squash(name);
	const any = /^(?:wormhole|conduit)$/.test(wanted);
	const found = systems.flatMap(system => wormholesOf(system)
		.filter(wormhole => any || wormholeNames(wormhole).some(other => squash(other) === wanted))
		.map(wormhole => ({ system, planet: null, station: null, wormhole })));
	return found.sort((a, b) => distance(from, a.system) - distance(from, b.system))[0] ?? null;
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

// the way a station's docking bay runs, which a ship docked there faces: along its orbit, a quarter turn on from where it lies
export function bayHeading(station: Station): number {
	return angleOf(station.name) + Math.PI / 2;
}

// a point on the line down the middle of a station's docking bay within its system, a distance along it from the bay's middle, such
// as the berth a docked ship lies in
export function baySpot(system: System, station: Station, along: number): Position {
	return inBay(stationSpot(system, station), bayHeading(station), along);
}

// how a station looks on the main viewer
export function stationLook(station: Station): string {
	return station.look ?? stationLooks[station.kind];
}

// where a wormhole's mouth lies within its system: out towards the edge, at an angle of its own
export function wormholeSpot(system: System, wormhole: Wormhole): Position {
	const angle = angleOf(wormhole.name);
	const out = edgeOf(system) * 0.75;
	return { x: Math.cos(angle) * out, y: Math.sin(angle) * out };
}

// where a planet, station or wormhole lies within its system, or the system's star for the system itself
export function placeSpot(place: Place): Position {
	return place.wormhole ? wormholeSpot(place.system, place.wormhole)
		: place.station ? stationSpot(place.system, place.station)
		: place.planet ? spot(place.system, place.planet.name)
		: { x: 0, y: 0 };
}

// the systems on the chart nearest a position, closest first
export function nearest(position: Position, count: number, test: (system: System) => boolean = () => true): System[] {
	return systems.filter(system => known(system) && test(system)).sort((a, b) => distance(position, a) - distance(position, b)).slice(0, count);
}

// the starbase nearest a position, with the system it is in
export function nearestStarbase(position: Position): Place {
	const system = nearest(position, 1, item => (item.stations ?? []).some(station => station.kind === "starbase"))[0];
	return { system, planet: null, station: system.stations!.find(station => station.kind === "starbase")!, wormhole: null };
}

// how a system is named in speech: "the Vulcan system", or a lone station's own name, such as "Starbase 11"
export function systemName(system: System): string {
	return system.planets.length ? `the ${system.name} system` : system.name;
}

// a system as said, by its name, unless the chart hides it, as where a wormhole leads
export function chartedName(name: string): string {
	const system = findSystem(name)!;
	return known(system) ? systemName(system) : "an uncharted system";
}

// a planet as said in a list: "Earth, a class M planet", "Jupiter, a class J gas giant", or "Luna, a class D moon of Earth"
export function describePlanet(planet: Planet): string {
	return `${planet.name}, a class ${planet.class} ${planet.moon ? `moon of ${planet.moon}` : kinds[planet.class] ?? "planet"}`;
}

// what is in a system, as said: its planets, then its stations and wormholes
export function describeSystem(system: System): string {
	const planets = system.planets.filter(planet => !planet.moon).length;
	const moons = system.planets.length - planets;
	const count = (amount: number, name: string) => `${amount} ${name}${amount === 1 ? "" : "s"}`;
	const stations = system.stations ?? [];
	const wormholes = wormholesOf(system);
	const listed = system.planets.length
		? `${system.name} has ${count(planets, "planet")}${moons ? ` and ${count(moons, "moon")}` : ""}: ${system.planets.map(describePlanet).join("; ")}.`
		: "There are no planets.";
	const docks = stations.length ? ` ${stations.map(station => station.orbit ? `${station.name} is in orbit of ${station.orbit}` : `${station.name} is here`).join(". ")}.` : "";
	const mouths = wormholes.length ? ` ${wormholes.map(wormhole => `The ${wormhole.name} is here, leading to ${chartedName(wormhole.to)}`).join(". ")}.` : "";
	return `${listed}${docks}${mouths}`;
}

// a system as the star chart shows it: its position, power and star, whether a starbase is there, its planets and stations, and its
// wormholes with where each leads
type Charted = { name: string; x: number; y: number; power: string; star: string; starbase: boolean; planets: { name: string; description: string }[]; stations: string[]; wormholes: { name: string; to: string }[]; description: string };

// the chart for the browser: the systems it shows, and the powers they belong to
export function chart(): { powers: Record<string, string>; systems: Charted[] } {
	const shown = systems.filter(known);
	return {
		powers: Object.fromEntries(Object.entries(powers).filter(([power]) => shown.some(system => system.power === power))),
		systems: shown.map(system => ({
			name: system.name,
			x: system.x,
			y: system.y,
			power: system.power,
			star: system.star,
			starbase: (system.stations ?? []).some(station => station.kind === "starbase"),
			planets: system.planets.map(planet => ({ name: planet.name, description: describePlanet(planet) })),
			stations: (system.stations ?? []).map(station => station.name),
			wormholes: wormholesOf(system).map(wormhole => ({ name: wormhole.name, to: chartedName(wormhole.to) })),
			description: system.description
		}))
	};
}
