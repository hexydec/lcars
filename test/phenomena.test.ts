import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { launch, ship } from "../server/ship/model.ts";
import { phenomena, phenomenonValues } from "../server/ship/phenomena.ts";
import { addPhenomenon, clearSpace } from "../server/ship/programs.ts";
import { findSystem } from "../server/starmap.ts";
import { run } from "./helpers.ts";

// the clock moved on a second at a time, as the phenomena drift each second, until a test passes or so many seconds have gone
function until(test: () => boolean, seconds: number): void {
	for (let i = 0; i < seconds && !test(); i++) {
		mock.timers.tick(1000);
	}
}

// the ship put at rest in deep space in a system, away from its planets
function placeIn(name: string): void {
	const system = findSystem(name)!;
	Object.assign(ship, launch(), { docked: null, orbit: null, system: name, local: { x: 0.5, y: 2.5 }, position: { x: system.x, y: system.y }, heading: 0 });
}

describe("phenomena", () => {
	beforeEach(() => {
		placeIn("Kaelon");
		mock.method(Math, "random", () => 0.999);
	});
	afterEach(async () => {
		await run("abort mission");
		clearSpace();
		mock.restoreAll();
	});

	it("drifts in from ahead of the ship, strikes the shields while it engulfs the ship, then passes and is gone", () => {
		ship.shields = true;
		addPhenomenon("ion storm", null, null, 10);
		assert.equal(phenomenonValues()["ion storm"], "approaching");
		until(() => phenomena[0].state === "engulfing", 30);
		assert.equal(phenomena[0].state, "engulfing");
		assert.ok(ship.charge < 100);
		until(() => phenomena[0].state === "passed", 30);
		assert.equal(phenomena[0].state, "passed");
		assert.equal(ship.hull, 100);
		assert.ok(ship.charge > 0);
		until(() => phenomena.length === 0, 60);
		assert.equal(phenomena.length, 0);
		assert.equal(phenomenonValues()["ion storm"], "passed");
	});

	it("strikes the hull with the shields lowered", () => {
		ship.shields = false;
		addPhenomenon("ion storm", null, null, 5);
		until(() => phenomenonValues()["ion storm"] === "passed", 60);
		assert.ok(ship.hull < 100);
	});

	it("is found by the sensors", async () => {
		addPhenomenon("ion storm", null, null, 20);
		assert.match((await run("scan")).reply, /Sensors detect an ion storm\./);
	});

	it("is ridden out in the Ion Storm mission, which is won once it has passed", async () => {
		ship.shields = true;
		assert.equal((await run("begin mission ion storm")).reply.startsWith("Mission accepted: Ion Storm."), true);
		until(() => phenomena.length > 0, 20);
		assert.equal(phenomena.length, 1);
		assert.match((await run("scan")).reply, /An ion storm is crossing the system\./);
		until(() => phenomenonValues()["ion storm"] === "passed", 90);
		mock.timers.tick(3000);
		assert.equal((await run("abort mission")).reply, "No mission is in progress.");
		assert.equal(ship.hull, 100);
	});
});
