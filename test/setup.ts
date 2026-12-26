import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { mock } from "node:test";
import { normalise } from "../server/auth.ts";
import config from "../server/config.ts";

// a stand-in authorisation code, so the real one is never needed
export const code = "Picard four seven alpha";

// a scratch folder for everything the computer keeps, so the tests never touch the live ship, messages, timers or memory banks
const scratch = mkdtempSync(path.join(tmpdir(), "computer-test-"));
config.ship.file = path.join(scratch, "ship.json");
config.comms.file = path.join(scratch, "comms.json");
config.starmap.discovered = path.join(scratch, "discovered.json");
config.starmap.beacons = path.join(scratch, "beacons.json");
config.timers.file = path.join(scratch, "timers.json");
config.memory.root = path.join(scratch, "memory");
config.search.index = path.join(scratch, "index.json");
config.commands.index = path.join(scratch, "command-index.json");
config.music.root = "";
config.auth.codeHashes = [createHash("sha256").update(normalise(code).join("")).digest("hex")];
config.auth.commands = ["set_alert"];
config.auth.attempts = 3;

// a made-up ship and crew, always in the same place
config.ship.decks = [{ rooms: [{ id: "bridge", type: "bridge", size: "large" }, { id: "riker", type: "quarters", size: "small" }] }];
config.crew = [{ name: "Riker", rank: "Commander", bio: "", quarters: "riker", schedule: [{ days: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], from: "00:00", to: "23:59", place: "bridge" }] }];

// no outside service is reached, so the language models fail unless a test stands in for them
mock.method(globalThis, "fetch", (url: string) => Promise.reject(new Error(`No network in tests: ${url}`)));

// the clock, moved on by the tests, so journeys and countdowns pass at once
mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.parse("2026-12-22T10:00:00Z") });
