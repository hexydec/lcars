import data from "../../starmap/phenomena.json" with { type: "json" };
import type { Position } from "../starmap.ts";

// the phenomena that can drift through space, such as an ion storm, and the ones that are, which a mission brings in; each drifts on in
// a straight line, striking the ship while it is inside, as the programs say

// a kind of phenomenon: its name and the other names it goes by, how a scan describes it, how the main viewer draws it, its radius, in a
// system's units, how fast it drifts, as times the ship's full impulse, the hit it strikes the ship with and how often, in seconds, and
// what the computer says as it engulfs the ship and as it passes
export type PhenomenonSpec = {
	name: string;
	aliases: string[];
	description: string;
	look: string;
	radius: number;
	speed: number;
	damage: { power: number; every: number };
	lines: { engulfing?: string; passed?: string };
};

// what a phenomenon is doing: drifting towards the ship, engulfing it, or past it
export type PhenomenonState = "approaching" | "engulfing" | "passed";

// a phenomenon in space: its kind, the system it is in and where, in the system's units, the way it drifts and how far each second, what
// it is doing, how far it has drifted and how far it drifts before it is gone, and when it last struck the ship, in milliseconds
export type Phenomenon = {
	spec: PhenomenonSpec;
	system: string;
	at: Position;
	heading: number;
	step: number;
	state: PhenomenonState;
	travelled: number;
	reach: number;
	struck: number | null;
};

export const phenomenonSpecs = data.phenomena as PhenomenonSpec[];

export const phenomena: Phenomenon[] = [];

// the phenomena gone from space, by name, until they are cleared, as each has passed the ship by then
export const passed = new Set<string>();

// a kind of phenomenon by its name
export function findPhenomenonSpec(name: string): PhenomenonSpec | null {
	return phenomenonSpecs.find(spec => spec.name === name) ?? null;
}

// the phenomena in a system
export function phenomenaIn(system: string): Phenomenon[] {
	return phenomena.filter(phenomenon => phenomenon.system === system);
}

// each phenomenon's state as a mission tests it, by its name: what it is doing, or passed once it is gone
export function phenomenonValues(): Record<string, string> {
	return Object.fromEntries([...[...passed].map(name => [name, "passed"] as const), ...phenomena.map(phenomenon => [phenomenon.spec.name, phenomenon.state] as const)]);
}
