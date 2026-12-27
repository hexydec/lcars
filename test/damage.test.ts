import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import config from "../core/config.ts";
import { hit, offlineList, recharge, type Build, type Craft } from "../core/ship/damage.ts";
import { currentCourse, currentTransit, dockedStation, launch, ship } from "../core/ship/model.ts";
import { enterWormhole } from "../core/ship/navigation.ts";
import { damageReport, hitShip } from "../core/ship/systems.ts";
import { findSystem } from "../core/starmap.ts";
import { run } from "./helpers.ts";

// a craft built simply: shields holding 100, a hull that 400 takes from whole to failing, plating taking half off, and the
// structural integrity field half again
const build: Build = { capacity: 100, recharge: 5, delay: 4, strength: 400, plating: 0.5, integrity: 0.5, failure: 0.04, decks: 4 };

// a whole craft, its shields raised or lowered
function craft(shields: boolean): Craft {
	return { shields, charge: 100, hull: 100, plating: 100, breaches: [], offline: [], integrity: false, struck: 0 };
}

// whether two amounts are the same, allowing for rounding
function close(actual: number, expected: number): void {
	assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
}

// rolls that never break anything, or always do, choosing the first thing that can break
function lucky(): void {
	mock.method(Math, "random", () => 0.999);
}
function unlucky(): void {
	mock.method(Math, "random", () => 0);
}

describe("damage", () => {
	beforeEach(() => {
		Object.assign(ship, launch());
	});
	afterEach(() => {
		mock.restoreAll();
	});

	it("takes a hit on the shields while they hold charge, and on the hull once they are empty", () => {
		const target = craft(true);
		lucky();
		assert.deepEqual(hit(target, build, 60, 1000), { absorbed: 60, emptied: false, lost: 0, failed: null, breached: null });
		assert.equal(target.charge, 40);
		assert.equal(target.hull, 100);
		const outcome = hit(target, build, 60, 2000);
		assert.equal(outcome.absorbed, 40);
		assert.equal(outcome.emptied, true);
		close(outcome.lost, 20 * 0.5 / 400 * 100);
		close(target.plating, 100 - 20 / 400 * 100);
	});

	it("takes the whole hit with the shields lowered, less as the plating wears, and less again with the structural integrity field on", () => {
		const target = craft(false);
		lucky();
		close(hit(target, build, 40, 1000).lost, 5);
		close(target.plating, 90);
		close(hit(target, build, 40, 1000).lost, 40 * 0.55 / 4);
		target.integrity = true;
		close(hit(target, build, 40, 1000).lost, 40 * (1 - 0.5 * 0.8) * 0.5 / 4);
	});

	it("may breach a deck or knock out a part when a hit gets through, but never when the shields take it all", () => {
		const target = craft(true);
		unlucky();
		assert.equal(hit(target, build, 50, 1000).breached, null);
		target.shields = false;
		assert.equal(hit(target, build, 50, 1000).breached, 1);
		assert.deepEqual(target.breaches, [1]);
		mock.method(Math, "random", () => 0.89);
		assert.equal(hit(target, build, 400, 1000).failed, "communications");
		assert.deepEqual(target.offline, ["communications"]);
	});

	it("recharges the shields once the craft hasn't been hit for a while", () => {
		const target = craft(true);
		target.charge = 0;
		target.struck = 1000;
		recharge(target, build, 4000);
		assert.equal(target.charge, 0);
		recharge(target, build, 5000);
		assert.equal(target.charge, 5);
	});

	it("says which parts are knocked out", () => {
		assert.equal(offlineList(["warp"]), "Warp drive is offline.");
		assert.equal(offlineList(["impulse"]), "Impulse engines are offline.");
		assert.equal(offlineList(["warp", "sensors"]), "Warp drive and sensors are offline.");
	});

	it("refuses to go at warp or impulse without the drive for it, and stops when the drive is knocked out under way", async () => {
		ship.offline = ["warp"];
		assert.equal((await run("set course for Vulcan, warp 8, engage")).reply, "Unable to comply. Warp drive is offline.");
		ship.offline = ["impulse"];
		assert.equal((await run("orbit Earth")).reply, "Unable to comply. Impulse engines are offline.");
		ship.offline = [];
		await run("set course for Vulcan, warp 8, engage");
		mock.timers.tick(currentCourse()!.jumps! - Date.now() + 1000);
		ship.shields = false;
		mock.method(Math, "random", () => 0);
		ship.breaches = [1, 2, 3, 4].slice(0, config.ship.decks.length);
		hitShip(400);
		assert.equal(ship.offline.includes("warp"), true);
		assert.equal(currentCourse(), null);
		assert.match(damageReport(), /Warp drive is offline\./);
	});

	it("says what the ship can do without its drives", async () => {
		ship.offline = ["warp"];
		assert.equal((await run("can we go to warp")).reply, "Impulse only. Warp drive is offline.");
		ship.offline = ["impulse"];
		assert.equal((await run("can we go to warp")).reply, `Warp only, up to warp ${config.ship.maxWarp}. Impulse engines are offline.`);
		ship.offline = ["warp", "impulse"];
		assert.match((await run("can we go to warp")).reply, /^Negative\. Warp drive and impulse engines are offline\.$/i);
		ship.offline = [];
	});

	it("can't raise the shields or reinforce the hull without the parts for them", async () => {
		ship.offline = ["shields", "integrity"];
		assert.equal((await run("raise shields")).reply, "Unable to comply. Shield generator is offline.");
		assert.equal((await run("divert power to structural integrity")).reply, "Unable to comply. Structural integrity field is offline.");
		ship.offline = [];
		assert.equal((await run("divert power to structural integrity")).reply, "Diverting power to the structural integrity field.");
		assert.equal(ship.integrity, true);
		assert.equal((await run("structural integrity off")).reply, "Structural integrity field at normal power.");
		assert.equal(ship.integrity, false);
	});

	it("repairs the hull, the plating and each part knocked out", async () => {
		ship.hull = 95;
		ship.plating = 98;
		ship.offline = ["sensors"];
		assert.equal((await run("send repair crews")).reply, "Repair crews dispatched. I will tell you when repairs are complete.");
		mock.timers.tick(config.ship.systemRepairSeconds * 1000);
		assert.deepEqual(ship.offline, []);
		assert.equal(ship.hull, 100);
		assert.equal(ship.repairs.state, "none");
	});

	it("stays lost once destroyed, refusing orders, until a new ship is commissioned", async () => {
		ship.shields = false;
		ship.hull = 1;
		hitShip(400);
		assert.equal(ship.lost, "destroyed");
		assert.equal(ship.hull, 0);
		assert.equal((await run("status report")).reply, "Unable to comply. The ship has been destroyed. Say restart to take command of a new one.");
		mock.timers.tick(10000);
		assert.equal(ship.lost, "destroyed");
		assert.equal((await run("restart")).reply, `Starfleet has commissioned a new ship. The ${config.ship.name} is waiting for you at ${config.ship.start}.`);
		assert.equal(ship.lost, null);
		assert.equal(ship.hull, 100);
		assert.equal(dockedStation(), config.ship.start);
	});

	it("is struck by a wormhole's forces as often as they strike while it passes through, but not by a stable wormhole's", () => {
		const corvus = findSystem("Corvus")!,
				bajor = findSystem("Bajor")!;
		lucky();
		ship.shields = false;
		enterWormhole(bajor, bajor.wormholes![0]);
		mock.timers.tick(currentTransit()!.emerges - Date.now() + 1);
		assert.equal(ship.hull, 100);
		enterWormhole(corvus, corvus.wormholes![0]);
		mock.timers.tick(3000);
		assert.ok(ship.hull < 100);
		const after = ship.hull;
		mock.timers.tick(1000);
		assert.equal(ship.hull, after);
		mock.timers.tick(2000);
		assert.ok(ship.hull < after);
	});
});
