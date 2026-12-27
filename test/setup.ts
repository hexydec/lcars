import "./browser.ts";
import { createHash } from "node:crypto";
import { mock } from "node:test";
import { normalise } from "../core/auth.ts";
import config from "../core/config.ts";
import { provideEmbedder } from "../core/models.ts";

// a stand-in authorisation code, so the real one is never needed
export const code = "Picard four seven alpha";

config.auth.codeHashes = [createHash("sha256").update(normalise(code).join("")).digest("hex")];
config.auth.commands = ["set_alert"];
config.auth.attempts = 3;

// a made-up ship and crew, always in the same place
config.ship.decks = [{ rooms: [{ id: "bridge", type: "bridge", size: "large" }, { id: "riker", type: "quarters", size: "small" }] }];
config.crew = [{ name: "Riker", rank: "Commander", bio: "", quarters: "riker", schedule: [{ days: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], from: "00:00", to: "23:59", place: "bridge" }] }];

// a stand-in for the embedding model: each word counted in one of a fixed number of places, so sentences sharing words lie close
export function vector(text: string): number[] {
	return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).reduce((counts, word) => {
		const place = [...word].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 512, 7);
		counts[place]++;
		return counts;
	}, Array<number>(512).fill(0));
}

// the stand-in scores sentences sharing a word or two higher than the real model does, so a command is recognised from its examples only when nearer
provideEmbedder(texts => Promise.resolve(texts.map(vector)));
config.commands.minScore = 0.78;

// no outside service is reached unless a test stands in for it
mock.method(globalThis, "fetch", (url: string) => Promise.reject(new Error(`No network in tests: ${url}`)));

// the clock, moved on by the tests, so journeys and countdowns pass at once
mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.parse("2026-12-22T10:00:00Z") });
