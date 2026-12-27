import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { clearMessages } from "../core/comms.ts";
import config from "../core/config.ts";
import { launch, ship } from "../core/ship/model.ts";
import { addVessel, clearSpace } from "../core/ship/programs.ts";
import { vessels, vesselValues, type Vessel } from "../core/ship/vessels.ts";
import { run } from "./helpers.ts";

// the clock moved on a second at a time, as the vessels' programs run each second, until a test passes or so many seconds have gone
function until(test: () => boolean, seconds: number): void {
	for (let i = 0; i < seconds && !test(); i++) {
		mock.timers.tick(1000);
	}
}

// the vessel of a kind in space
function vessel(name: string): Vessel {
	return vessels.find(item => item.spec.name === name)!;
}

describe("vessels", () => {
	beforeEach(async () => {
		Object.assign(ship, launch());
		await run("undock");
		mock.method(Math, "random", () => 0.999);
	});
	afterEach(() => {
		clearSpace();
		clearMessages();
		mock.restoreAll();
	});

	it("closes in from ahead of the ship, hails it, and attacks once the hail has been answered and its patience runs out", async () => {
		ship.shields = true;
		addVessel("Borg cube", null, null, 10, null);
		assert.equal(vessel("Borg cube").doing.state, "approaching");
		until(() => vessel("Borg cube").doing.state === "hailing", 60);
		assert.equal(vessel("Borg cube").doing.state, "hailing");
		assert.equal((await run("on screen")).reply, "On screen.");
		assert.equal(vessel("Borg cube").doing.state, "answered");
		assert.equal(vesselValues()["Borg cube"], "answered");
		until(() => vessel("Borg cube").fired !== null, 31);
		assert.equal(vessel("Borg cube").doing.state, "attacking");
		assert.ok(ship.charge < config.ship.shieldCapacity);
		assert.equal(ship.hull, 100);
	});

	it("adapts to the shields as they take its fire, until rotating their harmonics undoes it", async () => {
		ship.shields = true;
		addVessel("Borg cube", null, null, 1, { from: "the Borg Collective", text: "Resistance is futile." });
		until(() => vessel("Borg cube").doing.state === "hailing", 30);
		await run("on screen");
		until(() => vessel("Borg cube").announced, 120);
		assert.equal(vessel("Borg cube").announced, true);
		assert.ok(vessel("Borg cube").adapted.shields >= 0.6);
		assert.ok(ship.hull < 100);
		assert.equal((await run("rotate shield harmonics")).reply, "Shield harmonics rotated.");
		assert.equal(vessel("Borg cube").adapted.shields, 0);
		ship.shields = false;
		assert.equal((await run("rotate shield harmonics")).reply, "Unable to comply. Shields are lowered.");
	});

	it("gives up waiting for an answer, then warns, beams aboard and captures the ship while the shields are down", () => {
		ship.shields = false;
		addVessel("Borg cube", null, null, 1, null);
		until(() => vessel("Borg cube").doing.state === "attacking", 60);
		assert.equal(vessel("Borg cube").doing.state, "attacking");
		mock.timers.tick(1000);
		assert.equal(vessel("Borg cube").warned, true);
		assert.equal(ship.hull, 100);
		until(() => vessels.length === 0, 10);
		assert.equal(vessels.length, 0);
		assert.equal(ship.lost, "captured");
	});

	it("is hit by the ship's weapons, which it adapts to, and can be destroyed", async () => {
		assert.equal((await run("fire phasers")).reply, "There is no target.");
		addVessel("Borg cube", null, null, 0.5, null);
		assert.equal((await run("fire phasers at borg cube")).reply, "Direct hit. Their shields are at 97 percent.");
		assert.equal(vessel("Borg cube").doing.state, "attacking");
		await run("fire phasers at borg cube");
		await run("fire phasers at borg cube");
		assert.equal((await run("fire at them")).reply, "Direct hit. No effect. The Borg have adapted to our weapons.");
		assert.equal((await run("remodulate phasers")).reply, "Phaser frequencies remodulated.");
		assert.equal(vessel("Borg cube").adapted.weapons, 0);
		clearSpace();
		addVessel("Federation courier", null, null, 0.5, null);
		const replies: string[] = [];
		for (let i = 0; i < 8 && vessel("Federation courier").doing.state !== "destroyed"; i++) {
			replies.push((await run("fire photon torpedoes at courier")).reply);
		}
		assert.equal(replies.at(-1), "Direct hit. The Federation courier has been destroyed.");
		assert.equal(vesselValues()["Federation courier"], "destroyed");
		mock.timers.tick(4000);
		assert.equal(vessels.length, 0);
		assert.equal(vesselValues()["Federation courier"], "destroyed");
	});

	it("can't be hit out of weapons range", async () => {
		addVessel("Borg cube", null, null, 30, null);
		assert.equal((await run("fire")).reply, "Unable to comply. The Borg cube is out of weapons range.");
	});

	it("hails as a messenger, is put on screen when hailed back, and is on the sensors", async () => {
		addVessel("Federation courier", null, null, 2, { from: "Captain Reyes", text: "We bring orders from Starfleet." });
		assert.match((await run("scan")).reply, /Sensors detect a Federation courier\./);
		until(() => vessel("Federation courier").doing.state === "hailing", 30);
		assert.equal((await run("hail courier")).reply, "On screen.");
		assert.equal(vessel("Federation courier").doing.state, "holding");
		assert.equal((await run("hail them")).reply, "The courier is standing by.");
		assert.equal((await run("show courier")).reply, "On screen: the Federation courier.");
		mock.timers.tick(60000);
		assert.equal(vessel("Federation courier").doing.state, "holding");
		assert.equal(ship.hull, 100);
	});
});
