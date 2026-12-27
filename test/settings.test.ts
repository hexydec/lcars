import assert from "node:assert/strict";
import { describe, it } from "node:test";
import config from "../core/config.ts";
import { subscribe, type Broadcast } from "../core/events.ts";
import { readSettings, saveSettings } from "../core/settings.ts";
import { run } from "./helpers.ts";

describe("settings", () => {
	it("are given to the setup panel as a copy, so its edits change nothing until they are saved", () => {
		const settings = readSettings();
		settings.crew.push({ name: "Troi", rank: "Counselor", bio: "", quarters: null, schedule: [] });
		settings.ship.decks.push({ rooms: [] });
		assert.equal(config.crew.length, 1);
		assert.equal(config.ship.decks.length, 1);
	});

	it("take effect as they are saved, telling the interface", async () => {
		const settings = readSettings(),
				sent: Broadcast[] = [],
				stop = subscribe(event => sent.push(event));
		settings.ship.name = "USS Endeavour";
		settings.crew.push({ name: "Troi", rank: "Counselor", bio: "", quarters: null, schedule: [] });
		assert.equal(await saveSettings(settings), null);
		stop();
		assert.equal(config.ship.name, "USS Endeavour");
		assert.ok(sent.some(event => event.type === "settings"));
		assert.ok(sent.some(event => event.type === "ship" && event.ship.name === "USS Endeavour"));
		assert.equal((await run("where is counselor troi")).reply, "Counselor Troi is not on board.");
	});
});
