import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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
config.timers.file = path.join(scratch, "timers.json");
config.memory.root = path.join(scratch, "memory");
config.search.index = path.join(scratch, "index.json");
config.music.root = "";
config.auth.codeHashes = [createHash("sha256").update(normalise(code).join("")).digest("hex")];
config.auth.tools = ["set_alert"];
config.auth.attempts = 3;

// a made-up crew, always in the same place
mkdirSync(path.join(config.memory.root, "core", "crew"), { recursive: true });
writeFileSync(path.join(config.memory.root, "core", "crew", "schedule.json"), JSON.stringify({
	common: [],
	free: ["in Ten Forward"],
	crew: { "Commander Riker": { names: ["Riker", "Commander"], quarters: "in his quarters", rules: [{ from: "00:00", to: "23:59", place: "on the bridge" }] } }
}));

// the clock, moved on by the tests, so journeys and countdowns pass at once
mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.parse("2026-12-22T10:00:00Z") });
