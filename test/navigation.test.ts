import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { ship } from "../server/ship/model.ts";
import { laidInCourse } from "../server/ship/navigation.ts";
import { distance, edgeOf, findPlace, findSystem, spot, stationSpot, type Position } from "../server/starmap.ts";
import { asking } from "../server/state.ts";
import { route, run } from "./helpers.ts";

// move the clock on to the end of the journey under way
function arrive(): void {
	mock.timers.tick(ship.course!.arrives - Date.now() + 1);
}

// move the clock on to when the ship jumps to warp
function jump(): void {
	mock.timers.tick(ship.course!.jumps! - Date.now() + 1);
}

// the direction from one place to another, anticlockwise from east
function towards(from: Position, to: Position): number {
	return Math.atan2(to.y - from.y, to.x - from.x);
}

describe("navigation", () => {
	it("starts docked at Earth Spacedock", () => {
		assert.equal(ship.system, "Sol");
		assert.equal(ship.docked, "Earth Spacedock");
		const sol = findSystem("Sol")!;
		assert.deepEqual(ship.local, stationSpot(sol, sol.stations!.find(station => station.name === "Earth Spacedock")!));
	});

	it("lays in a course without engaging", async () => {
		const { reply } = await run("set a course for the Rigel system");
		assert.match(reply, /^Course laid in for the Rigel system, [\d.]+ light years away\.$/);
		assert.equal(ship.course, null);
		const laidIn = laidInCourse()!;
		assert.deepEqual({ ...laidIn, takes: null }, { leaving: "Earth Spacedock", to: "the Rigel system", warp: 6, impulse: 0, takes: null });
		assert.ok(laidIn.takes! > 0);
	});

	it("shows a course laid in at impulse for another system as beyond impulse range", async () => {
		await run("half impulse");
		assert.equal(laidInCourse()!.takes, null);
		await run("warp 6");
	});

	it("engages at cruising warp when no speed is given, turning and gathering speed before jumping to warp", async () => {
		const { reply } = await run("engage");
		assert.match(reply, /^Releasing docking clamps\. Engaging at warp 6\./);
		assert.equal(laidInCourse(), null);
		assert.equal(ship.course?.warp, 6);
		assert.ok(ship.course!.moves > ship.course!.departs);
		assert.equal(ship.course!.jumps, ship.course!.moves + 1400);
		assert.equal(ship.system, "Sol");
		jump();
		assert.equal(ship.system, null);
		assert.equal(ship.local, null);
		assert.equal(ship.heading, towards(findSystem("Sol")!, findSystem("Rigel")!));
	});

	it("drops out of warp at the edge of a system, and asks which planet", async () => {
		arrive();
		assert.equal(ship.system, "Rigel");
		assert.equal(ship.edge, true);
		assert.equal(ship.orbit, null);
		assert.deepEqual(ship.local, { x: -Math.cos(ship.heading) * edgeOf(findSystem("Rigel")!), y: -Math.sin(ship.heading) * edgeOf(findSystem("Rigel")!) });
		assert.notEqual(asking(), null);
		assert.equal((await run("where are we")).reply, "We are at the edge of the Rigel system.");
	});

	it("takes the planet by its place in the list, turning from the edge it came in at towards it, on a warp hop", async () => {
		const rigel = findSystem("Rigel")!;
		const edge = ship.local!;
		assert.equal(route("the second planet"), "helm");
		const { reply } = await run("the second planet");
		assert.equal(reply, "Moving to Rigel IV at warp 1.");
		assert.ok(ship.course!.moves > ship.course!.departs);
		assert.equal(asking(), null);
		assert.equal(ship.course?.planet, "Rigel IV");
		assert.equal(ship.heading, towards(edge, spot(rigel, "Rigel IV")));
	});

	it("drops out of the hop short of the planet, and enters orbit at full impulse", () => {
		arrive();
		assert.equal(ship.course?.warp, 0);
		arrive();
		assert.equal(ship.orbit, "Rigel IV");
		assert.equal(ship.edge, false);
		assert.deepEqual(ship.local, spot(findSystem("Rigel")!, "Rigel IV"));
	});

	it("drops out of warp short of a planet named in the course, going straight on to it at full impulse", async () => {
		const { reply } = await run("set course for Vulcan, warp 8, engage");
		assert.match(reply, /^Breaking orbit\. Engaging at warp 8\./);
		const heading = ship.heading;
		arrive();
		assert.equal(ship.system, "Vulcan");
		assert.equal(ship.course?.warp, 0);
		assert.equal(ship.course?.planet, "Vulcan");
		assert.equal(asking(), null);
		assert.ok(Math.abs(distance(ship.local!, spot(findSystem("Vulcan")!, "Vulcan")) - 1) < 1e-9);
		assert.ok(Math.abs(ship.heading - heading) < 1e-9);
		assert.equal(ship.course!.moves, ship.course!.departs);
		arrive();
		assert.equal(ship.orbit, "Vulcan");
	});

	it("hops at warp 1 within a system when no speed is given, heading from the planet it leaves", async () => {
		const vulcan = findSystem("Vulcan")!;
		await run("set course for T'Khut");
		assert.equal((await run("engage")).reply, "Breaking orbit. Moving to T'Khut at warp 1.");
		assert.equal(ship.heading, towards(spot(vulcan, "Vulcan"), spot(vulcan, "T'Khut")));
		arrive();
		arrive();
		assert.equal(ship.orbit, "T'Khut");
	});

	it("takes a planet by name after other commands, and stops asking once the ship leaves the edge", async () => {
		await run("set course for the Andoria system and engage");
		arrive();
		await run("shields up");
		assert.equal(route("Andoria"), "helm");
		assert.equal((await run("Andoria")).reply, "Moving to Andoria at warp 1.");
		assert.equal(asking(), null);
		await run("set course for the Rigel system, maximum warp, engage");
		arrive();
		await run("set course for Rigel II and engage");
		assert.equal(route("the second planet"), "model");
		await run("lower shields");
	});

	it("docks at a station named in the course", async () => {
		await run("set course for Deep Space 9 and engage");
		arrive();
		assert.equal(ship.course?.station, "Deep Space 9");
		assert.equal(ship.course!.moves, ship.course!.departs);
		arrive();
		assert.equal(ship.docked, "Deep Space 9");
		assert.equal(ship.orbit, "Bajor");
	});

	it("stops part way at impulse, and sets off again from there", async () => {
		const bajor = findSystem("Bajor")!;
		const from = ship.local!;
		const to = spot(bajor, "Bajor IX");
		await run("set course for Bajor IX, full impulse, engage");
		mock.timers.tick(ship.course!.moves - ship.course!.departs + (ship.course!.arrives - ship.course!.moves) / 2);
		await run("all stop");
		assert.equal(ship.system, "Bajor");
		assert.ok(distance(ship.local!, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }) < 1e-6);
		await run("set course for Bajor IX, full impulse, engage");
		assert.equal(ship.heading, towards(ship.local!, to));
		arrive();
		assert.equal(ship.orbit, "Bajor IX");
	});

	it("hops at warp within a system, dropping out short of the planet and going on at full impulse", async () => {
		const bajor = findSystem("Bajor")!;
		const from = ship.local!;
		const to = spot(bajor, "Bajor");
		assert.equal((await run("go to bajor, warp 2, engage")).reply, "Breaking orbit. Moving to Bajor at warp 2.");
		assert.equal(ship.heading, towards(from, to));
		jump();
		assert.equal(ship.system, null);
		assert.equal((await run("where are we")).reply, "We are at warp 2, en route to Bajor.");
		arrive();
		assert.equal(ship.system, "Bajor");
		assert.equal(ship.edge, false);
		assert.ok(Math.abs(distance(ship.local!, to) - Math.min(1, distance(from, to) / 2)) < 1e-9);
		assert.equal(ship.course?.planet, "Bajor");
		assert.equal(ship.course?.warp, 0);
		arrive();
		assert.equal(ship.orbit, "Bajor");
	});

	it("goes somewhere near at full impulse when no speed is given", async () => {
		assert.equal((await run("dock at Deep Space 9")).reply, "Breaking orbit. Moving to Deep Space 9 at full impulse.");
		arrive();
		assert.equal(ship.docked, "Deep Space 9");
	});

	it("changes speed at impulse at once, going on from where it is", async () => {
		const bajor = findSystem("Bajor")!;
		const from = ship.local!;
		const to = spot(bajor, "Bajor IX");
		await run("set course for Bajor IX, full impulse, engage");
		mock.timers.tick(ship.course!.moves - ship.course!.departs + (ship.course!.arrives - ship.course!.moves) / 2);
		assert.equal((await run("half impulse")).reply, "Moving to Bajor IX at half impulse.");
		assert.equal(ship.course?.impulse, 0.5);
		assert.ok(distance(ship.course!.start!, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }) < 1e-6);
		arrive();
		assert.equal(ship.orbit, "Bajor IX");
	});

	it("stays where it is when stopped before jumping to warp", async () => {
		const from = ship.local;
		await run("set course for Earth and engage");
		mock.timers.tick(500);
		assert.equal((await run("all stop")).reply, "All stop. We are in the Bajor system.");
		assert.deepEqual(ship.local, from);
	});

	it("changes speed at warp at once, and stops in deep space", async () => {
		await run("set course for Earth and engage");
		jump();
		mock.timers.tick(1000);
		assert.match((await run("warp 9")).reply, /^Engaging at warp 9\. Distance [\d.]+ light years\./);
		assert.equal(ship.course?.warp, 9);
		assert.equal(ship.course!.jumps, null);
		mock.timers.tick(1000);
		assert.match((await run("all stop")).reply, /^All stop\. We are in deep space, [\d.]+ light years from /);
		assert.equal(ship.system, null);
		assert.equal(ship.local, null);
	});

	it("refuses an unknown place and a warp factor beyond the maximum", async () => {
		assert.equal((await run("set course for Atlantis")).reply, "Unable to locate atlantis on the star charts.");
		assert.equal((await run("warp 10")).reply, "Unable to comply. Maximum warp is 9.2.");
	});

	it("takes a place by another name it is said or heard as", () => {
		assert.equal(findPlace("marse")?.planet?.name, "Mars");
		assert.equal(findPlace("vlucan")?.planet?.name, "Vulcan");
		assert.equal(findPlace("forty eridani")?.system.name, "Vulcan");
	});
});
