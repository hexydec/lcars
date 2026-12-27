import data from "../../starmap/vessels.json" with { type: "json" };
import type { Position } from "../starmap.ts";
import { bare } from "../words.ts";
import type { Build, Craft } from "./damage.ts";

// the vessels that can be out in space, and the ones that are, which a mission brings in; each runs a program, as the programs say

// a hail: who it is from, what it says, the voice it is said in, if not the computer's, and an audio clip from the missions folder played
// in place of the words, if any
export type Hail = { from: string; text: string; voice?: string; clip?: string };

// what a vessel says, or the computer says of it: as it first fires, gives up waiting for an answer, locks on to the crew while the
// shields are down, beams aboard, adapts to the shields, shrugs off the ship's weapons, and answers being hailed
export type Lines = { firing?: string; impatient?: string; locking?: string; boarding?: string; adapted?: string; immune?: string; hailed?: string };

// a kind of vessel: its name and the other names it goes by, how a scan describes it, how the main viewer draws it and its radius, in
// a system's units, how fast it goes, as times the ship's full impulse, its program, how it takes a hit, its weapons, how much it adapts
// to the ship's shields and weapons with each shot, as a share, and the sound as it has adapted, how near it beams aboard from, in a
// system's units, how long it waits after its hail is answered, in seconds, its hail, and what it says
export type Spec = {
	name: string;
	aliases: string[];
	description: string;
	look: string;
	size: number;
	speed: number;
	program: "hostile" | "messenger";
	build: Build;
	weapons?: { power: number; every: number; range: number; sound: string; beam: string };
	adapts?: { shields: number; weapons: number };
	adaptSound?: string;
	boards?: number;
	patience?: number;
	hail?: Hail;
	lines: Lines;
};

// what a vessel is doing: closing in on the ship, waiting for its hail to be answered, answered, holding near the ship with nothing to
// say, attacking, going to warp, or destroyed
export type State = "approaching" | "hailing" | "answered" | "holding" | "attacking" | "leaving" | "destroyed";

// a vessel in space: its kind and its hail, the system it is in and where, in the system's units, the way it heads and how far it moves
// this second, what it is doing, when it hailed and its message, when its hail was answered, whether it has warned of locking on while
// the shields are down, how far it has adapted to the ship's shields and weapons and whether it has said so, when it last fired, the
// weapon the ship last hit it with, and when it was destroyed or began to leave, in milliseconds; its shields, hull and parts are a
// craft's, as any hit changes them
export type Vessel = Craft & {
	spec: Spec;
	hail: Hail | null;
	system: string;
	at: Position;
	heading: number;
	step: number;
	state: State;
	hailed: number | null;
	message: number | null;
	answered: number | null;
	warned: boolean;
	adapted: { shields: number; weapons: number };
	announced: boolean;
	fired: number | null;
	weapon: "phaser" | "torpedo" | null;
	ended: number | null;
};

export const specs = data.vessels as Spec[];

export const vessels: Vessel[] = [];

// how each vessel no longer in space ended, destroyed or gone to warp, by its name, until the vessels are cleared
export const departed = new Map<string, State>();

// a kind of vessel by its name
export function findSpec(name: string): Spec | null {
	return specs.find(spec => spec.name === name) ?? null;
}

// a vessel in a system by a name it goes by, still there to be found, as one destroyed or gone to warp is not
export function findVessel(system: string, name: string): Vessel | null {
	const wanted = bare(name);
	return vessels.find(vessel => vessel.system === system && present(vessel) && [vessel.spec.name, ...vessel.spec.aliases].some(other => bare(other) === wanted)) ?? null;
}

// whether a vessel is still there, rather than destroyed or gone to warp
export function present(vessel: Vessel): boolean {
	return vessel.state !== "destroyed" && vessel.state !== "leaving";
}

// the vessels in a system that are still there
export function vesselsIn(system: string): Vessel[] {
	return vessels.filter(vessel => vessel.system === system && present(vessel));
}

// each vessel's state as a mission tests it, by the vessel's name: what it is doing, or how it ended once it is gone
export function vesselValues(): Record<string, string> {
	return Object.fromEntries([...departed, ...vessels.map(vessel => [vessel.spec.name, vessel.state] as const)]);
}
