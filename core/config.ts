import base from "../config.json" with { type: "json" };
import type { Deck, Person } from "../shared/settings.ts";
import { stored } from "./store.ts";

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

// the settings saved in the setup panel, such as the ship, its crew and the authorisation code's hash, over those in config.json, as
// the page loads and each time they are saved
export function applySettings(): void {
	merge(base, stored("settings", {}));
}

applySettings();

// the accepted code hashes and the pronunciations are empty in the base file, the corrections to what is heard can be added to, and
// the decks and crew are read as plain strings, so their types are given here
type Config = Omit<typeof base, "auth" | "listen" | "piper" | "ship" | "crew"> & {
	listen: Omit<typeof base.listen, "corrections"> & { corrections: Record<string, string> };
	auth: Omit<typeof base.auth, "codeHashes"> & { codeHashes: string[] };
	piper: Omit<typeof base.piper, "pronounce" | "voices" | "inference"> & { pronounce: Record<string, string>; voices: Record<string, string>; inference: Record<string, Record<string, number>> };
	ship: Omit<typeof base.ship, "decks"> & { decks: Deck[] };
	crew: Person[];
};

export default base as Config;
