import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import base from "../config.json" with { type: "json" };
import type { Deck, Person } from "../shared/settings.ts";

// private settings, such as the calendar link and the authorisation code hash, are kept in config.local.json, out of git
export const localFile = path.resolve(import.meta.dirname, "..", "config.local.json");

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

// copy each local value over the base, recursing into objects
export function merge(target: Record<string, unknown>, source: Record<string, unknown>): void {
	for (const [key, value] of Object.entries(source)) {
		if (isObject(value) && isObject(target[key])) {
			merge(target[key], value);
		} else {
			target[key] = value;
		}
	}
}

if (existsSync(localFile)) {
	merge(base, JSON.parse(readFileSync(localFile, "utf8")));
}

// the accepted code hashes and the pronunciations are empty in the base file, and the decks and crew are read as plain strings,
// so their types are given here
type Config = Omit<typeof base, "auth" | "piper" | "ship" | "crew"> & {
	auth: Omit<typeof base.auth, "codeHashes"> & { codeHashes: string[] };
	piper: Omit<typeof base.piper, "pronounce" | "voices"> & { pronounce: Record<string, string>; voices: Record<string, string> };
	ship: Omit<typeof base.ship, "decks"> & { decks: Deck[] };
	crew: Person[];
};

export default base as Config;
