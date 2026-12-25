import { describeSystem, findSystem, known, placeSpot, wormholeSpot, type Position, type System } from "../starmap.ts";
import { spokenList } from "../../shared/spoken.ts";
import { bare } from "../words.ts";
import { phenomenaIn } from "./phenomena.ts";
import { vesselsIn } from "./vessels.ts";
import { update } from "./view.ts";

// something the sensors have found in a system that the chart does not show, such as an energy signature: what it is called and the
// other names it is said or heard as, how a scan describes it, the system it is in, and where it lies there, in the system's own
// units from its star, and the hidden wormhole it is the signature of, or whether it is a vessel or a phenomenon, which the main viewer
// draws as itself
export type Contact = { name: string; aliases: string[]; description: string; system: string; at: Position; wormhole?: string; vessel?: boolean; phenomenon?: boolean };

const contacts: Contact[] = [];

// what a mission adds to a scan of a system, by the system's name, such as where a missing ship's warp trail leads
let readings: Record<string, string> = {};

// a contact found where a planet, station or wormhole of a system lies, as a mission places it, even one the chart hides
export function addContact(name: string, aliases: string[], systemName: string, at: string): void {
	const system = findSystem(systemName)!;
	const planet = system.planets.find(item => item.name === at) ?? null;
	const station = system.stations?.find(item => item.name === at) ?? null;
	const wormhole = system.wormholes?.find(item => item.name === at) ?? null;
	contacts.push({ name, aliases, description: `the ${name}`, system: system.name, at: placeSpot({ system, planet, station, wormhole }) });
	update();
}

// the sensors lose a contact by its name, or every contact when none is given
export function loseContact(name: string | null): void {
	contacts.splice(0, contacts.length, ...contacts.filter(contact => name !== null && contact.name !== name));
	update();
}

// the signatures of a system's hidden wormholes, at their mouths, which the sensors detect until the chart shows them
function signatures(system: System): Contact[] {
	return (system.wormholes ?? []).filter(wormhole => wormhole.signature && !known(wormhole)).map(wormhole => ({
		name: wormhole.signature!.name,
		aliases: wormhole.signature!.aliases ?? [],
		description: wormhole.signature!.description,
		system: system.name,
		at: wormholeSpot(system, wormhole),
		wormhole: wormhole.name
	}));
}

// the contacts in a system: the signatures of its hidden wormholes, what a mission has found, then the vessels and phenomena there, where
// they are now
export function contactsIn(name: string): Contact[] {
	const system = findSystem(name);
	return [
		...system ? signatures(system) : [],
		...contacts.filter(contact => contact.system === name),
		...vesselsIn(name).map(vessel => ({ name: vessel.spec.name, aliases: vessel.spec.aliases, description: vessel.spec.description, system: name, at: vessel.at, vessel: true })),
		...phenomenaIn(name).map(phenomenon => ({ name: phenomenon.spec.name, aliases: phenomenon.spec.aliases, description: phenomenon.spec.description, system: name, at: phenomenon.at, phenomenon: true }))
	];
}

// a contact in a system by a name it goes by, or its first when none is given
export function findContact(system: string, name: string | null): Contact | null {
	const wanted = name === null ? null : bare(name);
	return contactsIn(system).find(contact => wanted === null || [contact.name, ...contact.aliases].some(other => bare(other) === wanted)) ?? null;
}

// what a mission adds to scans, by system, or nothing with an empty set
export function setReadings(added: Record<string, string>): void {
	readings = added;
}

// a scan of a system: what is in it, and in the system the ship is in, its sensor contacts and what a mission adds
export function sensorScan(system: System, here: boolean): string {
	const found = here ? contactsIn(system.name) : [];
	return [
		describeSystem(system),
		found.length ? `Sensors detect ${spokenList(found.map(contact => contact.description), "conjunction")}.` : "",
		here ? readings[system.name] ?? "" : ""
	].filter(Boolean).join(" ");
}
