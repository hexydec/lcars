import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { subscribe } from "../core/events.ts";
import { addContact, findContact, loseContact, setReadings } from "../core/ship/contacts.ts";
import { currentCourse, currentTransit, dockedStation, legOf, orbitedPlanet, ship } from "../core/ship/model.ts";
import { laidInCourse, location, navigationState, whereNow } from "../core/ship/navigation.ts";
import { shipValues } from "../core/ship/systems.ts";
import { bayHeading, baySpot, beaconsIn, chart, discover, distance, edgeOf, findPlace, forget, findSystem, known, placeBeacon, spot, stationSpot, systems, wormholeSpot, type Position } from "../core/starmap.ts";
import { berthAt, clearing, lineUp } from "../shared/dock.ts";
import { asking, setCondition, state } from "../core/state.ts";
import { along, berthing, drawnFrom, ends, shortest, turnFor, unberthing, way } from "../shared/motion.ts";
import type { ShipView } from "../shared/view.ts";
import { route, run } from "./helpers.ts";

// move the clock on to the end of the journey under way
function arrive(): void {
	mock.timers.tick(currentCourse()!.arrives - Date.now() + 1);
}

// move the clock on to when the ship jumps to warp
function jump(): void {
	mock.timers.tick(currentCourse()!.jumps! - Date.now() + 1);
}

// the direction from one place to another, anticlockwise from east
function towards(from: Position, to: Position): number {
	return Math.atan2(to.y - from.y, to.x - from.x);
}

// the ship as the interface is sent it, by listening just long enough to be sent it
function seen(): ShipView {
	let found: ShipView | null = null;
	subscribe(event => {
		found = event.type === "ship" ? event.ship : found;
	})();
	return found!;
}

// the ship's journeys are tested without wormholes' forces striking it, which the damage tests cover, so it is never lost on the way
systems.forEach(system => system.wormholes?.forEach(wormhole => delete wormhole.damage));

describe("navigation", () => {
	it("starts docked at Earth Spacedock, in the berth of its docking bay, facing along it", () => {
		assert.equal(whereNow().system, "Sol");
		assert.equal(dockedStation(), "Earth Spacedock");
		const sol = findSystem("Sol")!,
				station = sol.stations!.find(item => item.name === "Earth Spacedock")!;
		assert.deepEqual(whereNow().local, baySpot(sol, station, berthAt));
		assert.equal(ship.heading, bayHeading(station));
	});

	it("lays in a course without engaging", async () => {
		const { reply } = await run("set a course for the Rigel system");
		assert.match(reply, /^Course laid in for the Rigel system, [\d.]+ light years away\.$/);
		assert.equal(currentCourse(), null);
		const laidIn = laidInCourse()!;
		assert.deepEqual({ ...laidIn, takes: null }, { leaving: "Earth Spacedock", to: "the Rigel system", warp: 9.2, impulse: 0, takes: null, after: 0 });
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
		assert.equal(currentCourse()?.warp, 6);
		assert.ok(currentCourse()!.moves > currentCourse()!.departs);
		assert.equal(currentCourse()!.jumps, currentCourse()!.moves + 1400);
		assert.equal(whereNow().system, "Sol");
		jump();
		assert.equal(whereNow().system, null);
		assert.equal(whereNow().local, null);
		assert.equal(ship.heading, towards(findSystem("Sol")!, findSystem("Rigel")!));
	});

	it("drops out of warp at the edge of a system, and asks which planet", async () => {
		arrive();
		assert.equal(whereNow().system, "Rigel");
		assert.equal((ship.at.state === "edge"), true);
		assert.equal(orbitedPlanet(), null);
		assert.deepEqual(whereNow().local, { x: -Math.cos(ship.heading) * edgeOf(findSystem("Rigel")!), y: -Math.sin(ship.heading) * edgeOf(findSystem("Rigel")!) });
		assert.notEqual(asking(), null);
		assert.equal((await run("where are we")).reply, "We are at the edge of the Rigel system.");
	});

	it("takes the planet by its place in the list, turning from the edge it came in at towards it, on a warp hop", async () => {
		const rigel = findSystem("Rigel")!;
		const edge = whereNow().local!;
		assert.equal(route("the second planet"), "helm");
		const { reply } = await run("the second planet");
		assert.equal(reply, "Moving to Rigel IV at warp 1.");
		assert.ok(currentCourse()!.moves > currentCourse()!.departs);
		assert.equal(asking(), null);
		assert.equal(currentCourse()?.planet, "Rigel IV");
		assert.equal(ship.heading, towards(edge, spot(rigel, "Rigel IV")));
	});

	it("drops out of the hop short of the planet, and enters orbit at full impulse", () => {
		arrive();
		assert.equal(currentCourse()?.warp, 0);
		arrive();
		assert.equal(orbitedPlanet(), "Rigel IV");
		assert.equal((ship.at.state === "edge"), false);
		assert.deepEqual(whereNow().local, spot(findSystem("Rigel")!, "Rigel IV"));
	});

	it("drops out of warp short of a planet named in the course, going straight on to it at full impulse", async () => {
		const { reply } = await run("set course for Vulcan, warp 8, engage");
		assert.match(reply, /^Breaking orbit\. Engaging at warp 8\./);
		const heading = ship.heading;
		arrive();
		assert.equal(whereNow().system, "Vulcan");
		assert.equal(currentCourse()?.warp, 0);
		assert.equal(currentCourse()?.planet, "Vulcan");
		assert.equal(asking(), null);
		assert.ok(Math.abs(distance(whereNow().local!, spot(findSystem("Vulcan")!, "Vulcan")) - 1) < 1e-9);
		assert.ok(Math.abs(ship.heading - heading) < 1e-9);
		assert.equal(currentCourse()!.moves, currentCourse()!.departs);
		assert.ok(currentCourse()!.arrives - currentCourse()!.moves >= 10000);
		arrive();
		assert.equal(orbitedPlanet(), "Vulcan");
	});

	it("hops at warp 1 within a system when no speed is given, heading from the planet it leaves", async () => {
		const vulcan = findSystem("Vulcan")!;
		await run("set course for T'Khut");
		assert.equal((await run("engage")).reply, "Breaking orbit. Moving to T'Khut at warp 1.");
		assert.equal(ship.heading, towards(spot(vulcan, "Vulcan"), spot(vulcan, "T'Khut")));
		arrive();
		arrive();
		assert.equal(orbitedPlanet(), "T'Khut");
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

	it("holds position near a station named in the course, and docks at the nearest station when told to", async () => {
		const bajor = findSystem("Bajor")!,
				station = bajor.stations!.find(item => item.name === "Deep Space 9")!;
		await run("set course for Deep Space 9 and engage");
		arrive();
		assert.equal(currentCourse()?.station, "Deep Space 9");
		assert.equal(currentCourse()!.short, true);
		assert.equal(currentCourse()!.moves, currentCourse()!.departs);
		arrive();
		assert.equal(dockedStation(), null);
		assert.ok(Math.abs(distance(whereNow().local!, stationSpot(bajor, station)) - 0.25) < 1e-9);
		assert.equal((await run("approach Deep Space 9")).reply, "We are holding position near Deep Space 9.");
		assert.equal((await run("dock")).reply, "Moving to Deep Space 9 at full impulse.");
		arrive();
		assert.equal(dockedStation(), "Deep Space 9");
		assert.equal(orbitedPlanet(), "Bajor");
	});

	it("faces along a station's docking bay once docked, clears the bay before turning to leave, and glides into it to dock", async () => {
		const station = findSystem("Bajor")!.stations!.find(item => item.name === "Deep Space 9")!;
		assert.equal(ship.heading, bayHeading(station));
		const bajor = findSystem("Bajor")!;
		await run("orbit Bajor");
		assert.deepEqual(currentCourse()!.start, baySpot(bajor, station, clearing));
		assert.equal(currentCourse()!.clears, unberthing * 1000);
		assert.ok(Math.abs(currentCourse()!.moves - currentCourse()!.departs - (unberthing + turnFor(bayHeading(station), ship.heading)) * 1000) < 1e-3);
		assert.equal(currentCourse()!.berths, 0);
		arrive();
		await run("dock at Deep Space 9");
		assert.deepEqual(currentCourse()!.end, baySpot(bajor, station, lineUp));
		assert.equal(currentCourse()!.clears, 0);
		assert.equal(currentCourse()!.berths, berthing * 1000);
		assert.ok(currentCourse()!.arrives - currentCourse()!.moves >= (5 + berthing) * 1000);
		mock.timers.tick(ends(legOf(currentCourse()!)) * 1000 - Date.now() + 1);
		assert.equal(dockedStation(), null);
		arrive();
		assert.equal(dockedStation(), "Deep Space 9");
		assert.deepEqual(whereNow().local, baySpot(bajor, station, berthAt));
		assert.equal(ship.heading, bayHeading(station));
	});

	it("refuses to turn while docked, or to leave another station, and undocks facing along the bay, turning from there", async () => {
		const station = findSystem("Bajor")!.stations!.find(item => item.name === "Deep Space 9")!;
		assert.equal((await run("turn around")).reply, "Unable to comply. We are docked at Deep Space 9.");
		assert.equal((await run("leave Earth Spacedock")).reply, "Unable to comply. We are docked at Deep Space 9.");
		assert.equal((await run("leave Deep Space 9")).reply, "Docking clamps released. We are clear of Deep Space 9.");
		assert.deepEqual(whereNow().local, baySpot(findSystem("Bajor")!, station, clearing));
		assert.equal(ship.heading, bayHeading(station));
		assert.equal((await run("turn around")).reply, "Coming about.");
		assert.ok(Math.abs(shortest(ship.heading - bayHeading(station) - Math.PI)) < 1e-9);
	});

	it("stops part way at impulse, and sets off again from there", async () => {
		const bajor = findSystem("Bajor")!;
		const from = whereNow().local!;
		const to = spot(bajor, "Bajor IX");
		await run("set course for Bajor IX, full impulse, engage");
		mock.timers.tick(currentCourse()!.moves - currentCourse()!.departs + (currentCourse()!.arrives - currentCourse()!.moves) / 2);
		await run("all stop");
		assert.equal(whereNow().system, "Bajor");
		assert.ok(distance(whereNow().local!, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }) < 1e-6);
		await run("set course for Bajor IX, full impulse, engage");
		assert.equal(ship.heading, towards(whereNow().local!, to));
		arrive();
		assert.equal(orbitedPlanet(), "Bajor IX");
	});

	it("hops at warp within a system, dropping out short of the planet and going on at full impulse", async () => {
		const bajor = findSystem("Bajor")!;
		const from = whereNow().local!;
		const to = spot(bajor, "Bajor");
		assert.equal((await run("go to bajor, warp 2, engage")).reply, "Breaking orbit. Moving to Bajor at warp 2.");
		assert.equal(ship.heading, towards(from, to));
		jump();
		assert.equal(whereNow().system, "Bajor");
		assert.equal((await run("where are we")).reply, "We are at warp 2, en route to Bajor.");
		arrive();
		assert.equal(whereNow().system, "Bajor");
		assert.equal((ship.at.state === "edge"), false);
		assert.ok(Math.abs(distance(whereNow().local!, to) - Math.min(1, distance(from, to) / 2)) < 1e-9);
		assert.equal(currentCourse()?.planet, "Bajor");
		assert.equal(currentCourse()?.warp, 0);
		arrive();
		assert.equal(orbitedPlanet(), "Bajor");
	});

	it("goes somewhere near at full impulse when no speed is given", async () => {
		assert.equal((await run("dock at Deep Space 9")).reply, "Breaking orbit. Moving to Deep Space 9 at full impulse.");
		arrive();
		assert.equal(dockedStation(), "Deep Space 9");
	});

	it("changes speed at impulse at once, going on from where it is, having cleared the docking bay", async () => {
		const bajor = findSystem("Bajor")!;
		const from = baySpot(bajor, bajor.stations!.find(item => item.name === dockedStation())!, clearing);
		const to = spot(bajor, "Bajor IX");
		await run("set course for Bajor IX, full impulse, engage");
		mock.timers.tick(currentCourse()!.moves - currentCourse()!.departs + (currentCourse()!.arrives - currentCourse()!.moves) / 2);
		assert.equal((await run("half impulse")).reply, "Moving to Bajor IX at half impulse.");
		assert.equal(currentCourse()?.impulse, 0.5);
		assert.ok(distance(currentCourse()!.start!, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }) < 1e-6);
		arrive();
		assert.equal(orbitedPlanet(), "Bajor IX");
	});

	it("stays where it is when stopped before jumping to warp", async () => {
		const from = whereNow().local;
		await run("set course for Earth and engage");
		mock.timers.tick(500);
		assert.equal((await run("all stop")).reply, "All stop. We are in the Bajor system.");
		assert.deepEqual(whereNow().local, from);
	});

	it("changes speed at warp at once, and stops in deep space", async () => {
		await run("set course for Earth and engage");
		jump();
		mock.timers.tick(1000);
		assert.match((await run("warp 9")).reply, /^Engaging at warp 9\. Distance [\d.]+ light years\./);
		assert.equal(currentCourse()?.warp, 9);
		assert.equal(currentCourse()!.jumps, null);
		mock.timers.tick(1000);
		assert.match((await run("all stop")).reply, /^All stop\. We are in deep space, [\d.]+ light years from /);
		assert.equal(whereNow().system, null);
		assert.equal(whereNow().local, null);
	});

	it("docks on arrival at a station in another system when told to dock there", async () => {
		assert.match((await run("dock at Earth Spacedock")).reply, /^Course laid in for Earth Spacedock, /);
		await run("engage");
		arrive();
		assert.equal(currentCourse()?.station, "Earth Spacedock");
		assert.equal(currentCourse()!.short, false);
		arrive();
		assert.equal(dockedStation(), "Earth Spacedock");
	});

	it("refuses an unknown place and a warp factor beyond the maximum", async () => {
		assert.equal((await run("set course for Atlantis")).reply, "Unable to locate atlantis on the star charts.");
		assert.equal((await run("warp 10")).reply, "Unable to comply. Maximum warp is 9.6.");
	});

	it("takes a place by another name it is said or heard as", () => {
		assert.equal(findPlace("marse")?.planet?.name, "Mars");
		assert.equal(findPlace("vlucan")?.planet?.name, "Vulcan");
		assert.equal(findPlace("forty eridani")?.system.name, "Vulcan");
	});
});

describe("wormholes", () => {
	it("goes through a wormhole, emerging from its other mouth", async () => {
		assert.match((await run("set course for the Bajoran wormhole and engage")).reply, /Estimated arrival at the Bajoran wormhole in /);
		arrive();
		assert.equal(currentCourse()?.wormhole, "Bajoran wormhole");
		assert.equal(currentCourse()?.warp, 0);
		arrive();
		assert.equal(currentTransit()?.wormhole, "Bajoran wormhole");
		assert.equal(whereNow().system, null);
		assert.equal((await run("where are we")).reply, "We are inside the Bajoran wormhole, bound for the Idran system.");
		assert.equal((await run("set course for Earth")).reply, "Unable to comply. We are inside the Bajoran wormhole.");
		assert.equal((await run("all stop")).reply, "Unable to comply. We are inside the Bajoran wormhole.");
		const passage = currentTransit()!,
				leg = { warp: passage.warp, departs: passage.enters / 1000, moves: passage.enters / 1000, jumps: passage.enters / 1000, arrives: passage.emerges / 1000, drawn: false, initial: 0, clears: 0, berths: 0 },
				span = distance(passage.start, passage.end),
				before = (seconds: number) => way(leg, span, passage.emerges / 1000 - seconds);
		assert.ok(Math.abs((before(0.0005) - before(0.0015)) * span / 0.001 - 0.3) < 0.01);
		mock.timers.tick(10000);
		const idran = findSystem("Idran")!,
				mouth = wormholeSpot(idran, idran.wormholes![0]);
		assert.equal(currentTransit(), null);
		assert.equal(whereNow().system, "Idran");
		assert.deepEqual(ship.position, { x: idran.x, y: idran.y });
		assert.deepEqual(whereNow().local, passage.end);
		assert.ok(Math.abs(distance(passage.end, mouth) - 0.25) < 1e-9);
		assert.ok(distance(passage.start, mouth) > 1000);
	});

	it("refuses a course the long way round, naming the wormhole to take", async () => {
		assert.match((await run("set course for Earth")).reply, /^Unable to comply\. Earth is [\d.]+ light years away\. The way there is through the Bajoran wormhole, in the Idran system\.$/);
		assert.equal(ship.helm.destination, null);
	});

	it("takes the nearest mouth when asked for the wormhole", async () => {
		assert.equal((await run("set course for the wormhole and engage")).reply, "Moving to the Bajoran wormhole at full impulse.");
		arrive();
		mock.timers.tick(10000);
		assert.equal(whereNow().system, "Bajor");
	});

	it("hides places until they are found", async () => {
		assert.equal(findPlace("Grid 986"), null);
		assert.equal((await run("set course for the transwarp conduit")).reply, "Unable to locate transwarp conduit on the star charts.");
		assert.ok(!chart().systems.some(system => system.name === "Grid 986"));
		assert.ok(!chart().systems.find(system => system.name === "Corvus")!.wormholes.length);
		discover("Corvus conduit");
		assert.deepEqual(chart().systems.find(system => system.name === "Corvus")!.wormholes, [{ name: "Corvus conduit", to: "an uncharted system" }]);
		await run("set course for the transwarp conduit and engage");
		arrive();
		arrive();
		mock.timers.tick(15000);
		assert.equal(whereNow().system, "Grid 986");
		assert.equal(findPlace("Grid 986")?.system.name, "Grid 986");
		assert.deepEqual(chart().systems.find(system => system.name === "Corvus")!.wormholes, [{ name: "Corvus conduit", to: "the Grid 986 system" }]);
	});
});

describe("approaching", () => {
	it("routes the ways of saying it", () => {
		assert.equal(route("move closer"), "approach");
		assert.equal(route("take us closer to the wormhole"), "approach");
		assert.equal(route("approach the anomaly at half impulse"), "approach");
		assert.equal(route("take us to Mars"), "set_course");
	});

	it("enters orbit of a planet it approaches", async () => {
		assert.match((await run("approach Grid 986 II")).reply, /^Moving to Grid 986 II at /);
		while (currentCourse()) {
			arrive();
		}
		assert.equal(orbitedPlanet(), "Grid 986 II");
	});

	it("holds position short of a wormhole it approaches, without entering it", async () => {
		const grid = findSystem("Grid 986")!;
		assert.equal((await run("move closer to the conduit")).reply, "Breaking orbit. Approaching the Corvus conduit at full impulse.");
		arrive();
		assert.equal(currentTransit(), null);
		assert.equal(orbitedPlanet(), null);
		assert.ok(Math.abs(distance(whereNow().local!, wormholeSpot(grid, grid.wormholes![0])) - 0.25) < 1e-9);
		assert.equal((await run("move closer to the conduit")).reply, "We are holding position near the Corvus conduit.");
	});

	it("approaches a sensor contact, by name or as the one in the system", async () => {
		const grid = findSystem("Grid 986")!;
		addContact("energy signature", ["anomaly"], "Grid 986", "Grid 986 I");
		assert.equal((await run("move closer")).reply, "Approaching the energy signature at full impulse.");
		assert.equal(shipValues().approaching, "energy signature");
		arrive();
		assert.ok(Math.abs(distance(whereNow().local!, spot(grid, "Grid 986 I")) - 0.25) < 1e-9);
		assert.equal((await run("set course for the anomaly")).reply, "We are holding position near the energy signature.");
		loseContact(null);
		assert.equal((await run("move closer")).reply, "Please specify what to approach.");
	});

	it("detects a hidden wormhole as a signature, which the viewer sees as the wormhole, and is drawn in from its speed only once it comes within its pull, which the helm can't stop", async () => {
		const corvus = findSystem("Corvus")!,
				mouth = wormholeSpot(corvus, corvus.wormholes![0]);
		await run("go through the conduit");
		while (currentCourse()) {
			arrive();
		}
		mock.timers.tick(currentTransit()!.emerges - Date.now() + 1);
		await run("orbit Corvus II");
		while (currentCourse()) {
			arrive();
		}
		forget(["Corvus conduit"]);
		setReadings({ Corvus: "The warp trail ends here." });
		mock.timers.tick(1000);
		assert.equal(orbitedPlanet(), "Corvus II");
		assert.equal(findContact("Corvus", "energy signature")?.name, "anomaly");
		const layout = seen().systems.find(system => system.name === "Corvus")!;
		assert.deepEqual(layout.wormholes.map(wormhole => [wormhole.name, wormhole.look]), [["Corvus conduit", "vortex"]]);
		assert.deepEqual(layout.contacts, []);
		assert.match((await run("scan")).reply, /\. Sensors detect an anomaly, with an unusual energy signature and gravimetric readings fluctuating wildly\. The warp trail ends here\.$/);
		assert.equal((await run("approach the anomaly")).reply, "Breaking orbit. Approaching the anomaly at full impulse.");
		while (!shipValues().pulled) {
			mock.timers.tick(250);
		}
		assert.ok(distance(whereNow().local ?? mouth, mouth) <= 1);
		assert.equal(shipValues().pulled, "Corvus conduit");
		assert.equal(location(), "We are being drawn into the anomaly.");
		assert.equal(state.condition, "yellow");
		assert.ok(currentCourse()!.initial > 0);
		assert.equal(currentCourse()!.moves, currentCourse()!.departs);
		assert.equal((await run("all stop")).reply, "Unable to comply. The graviton pull is too strong.");
		assert.equal((await run("set course for Earth and engage")).reply, "Unable to comply. The graviton pull is too strong.");
		const course = currentCourse()!,
				leg = legOf(course),
				left = (seconds: number) => 1 - along(leg, course.arrives / 1000 - seconds);
		assert.equal(course.wormhole, "Corvus conduit");
		assert.equal(course.impulse, 0.15);
		assert.ok(course.arrives - course.moves >= 10000);
		assert.ok(left(0.5) - left(0) > (left(1) - left(0.5)) * 1.1);
		assert.ok(left(1) - left(0.5) > (left(1.5) - left(1)) * 1.1);
		arrive();
		assert.equal(currentTransit()?.wormhole, "Corvus conduit");
		assert.equal(shipValues().transit, "Corvus conduit");
		assert.equal(location(), "We are inside the anomaly, bound for the Grid 986 system.");
		mock.timers.tick(currentTransit()!.emerges - Date.now() + 1);
		assert.equal(whereNow().system, "Grid 986");
		assert.equal(findContact("Corvus", "anomaly"), null);
		setReadings({});
		setCondition("normal");
		await run("go through the conduit");
		while (currentCourse()) {
			arrive();
		}
	});

	it("comes out of a wormhole clear of the far mouth's pull, facing into the system, and is drawn in by a charted wormhole's pull", async () => {
		const corvus = findSystem("Corvus")!,
				conduit = corvus.wormholes![0],
				mouth = wormholeSpot(corvus, conduit);
		mock.timers.tick(currentTransit()!.emerges - Date.now() + 1);
		assert.equal(whereNow().system, "Corvus");
		assert.ok(distance(whereNow().local!, mouth) > conduit.pull!);
		assert.ok(distance(whereNow().local!, spot(corvus, "Corvus II")) < distance(mouth, spot(corvus, "Corvus II")));
		mock.timers.tick(1000);
		assert.equal(shipValues().pulled, "");
		assert.equal((await run("approach the conduit")).reply, "Approaching the Corvus conduit at full impulse.");
		while (!shipValues().pulled) {
			mock.timers.tick(250);
		}
		assert.ok(distance(whereNow().local ?? mouth, mouth) <= conduit.pull!);
		arrive();
		mock.timers.tick(currentTransit()!.emerges - Date.now() + 1);
		assert.equal(whereNow().system, "Grid 986");
		setCondition("normal");
		await run("go through the conduit");
		while (currentCourse()) {
			arrive();
		}
	});
});

describe("planets by kind", () => {
	it("goes to the nearest planet in the system, or the nearest of a class, however the class is put", async () => {
		mock.timers.tick(20000);
		const corvus = findSystem("Corvus")!;
		assert.equal(whereNow().system, "Corvus");
		const nearest = corvus.planets.toSorted((a, b) => distance(whereNow().local!, spot(corvus, a.name)) - distance(whereNow().local!, spot(corvus, b.name)))[0];
		assert.equal((await run("set a course for the planet")).reply, `Course laid in for ${nearest.name}.`);
		assert.match((await run("set course for the class K planet and engage")).reply, /^Moving to Corvus II at /);
		while (currentCourse()) {
			arrive();
		}
		assert.equal(orbitedPlanet(), "Corvus II");
		assert.match((await run("orbit the class B planet")).reply, /^Breaking orbit\. Moving to Corvus I at /);
		assert.equal((await run("set course for the class M planet")).reply, "Unable to locate class m planet on the star charts.");
		assert.equal((await run("set course for the K class planet")).reply, "Course laid in for Corvus II.");
	});
});

describe("passing through", () => {
	it("routes the ways of saying it, leaving orbit to the manoeuvres and courses to the helm", () => {
		assert.equal(route("go through the wormhole"), "go_through");
		assert.equal(route("take us into the Bajoran wormhole"), "go_through");
		assert.equal(route("enter the conduit"), "go_through");
		assert.equal(route("go into orbit"), "orbit");
		assert.equal(route("enter standard orbit"), "orbit");
		assert.equal(route("take us into orbit of Mars"), "orbit");
	});

	it("refuses to pass through a star, a planet or a sensor contact", async () => {
		assert.equal((await run("fly into the sun")).reply, "Unable to comply. The ship would not survive passing through the star.");
		assert.equal((await run("go through Corvus II")).reply, "Unable to comply. We cannot pass through Corvus II.");
		addContact("energy signature", ["anomaly"], "Corvus", "Corvus I");
		assert.equal((await run("go through the anomaly")).reply, "Unable to comply. We cannot pass through the energy signature.");
		loseContact(null);
	});

	it("goes through a wormhole in the system at once, going to yellow alert as it is drawn in", async () => {
		setCondition("normal");
		assert.match((await run("go through the conduit")).reply, /the Corvus conduit at /);
		while (currentCourse()?.warp) {
			arrive();
		}
		mock.timers.tick(drawnFrom(legOf(currentCourse()!)) * 1000 - Date.now() - 10);
		assert.equal(state.condition, "normal");
		mock.timers.tick(20);
		assert.equal(state.condition, "yellow");
		arrive();
		assert.equal(state.condition, "yellow");
		setCondition("normal");
		assert.equal(currentTransit()?.wormhole, "Corvus conduit");
		mock.timers.tick(currentTransit()!.emerges - Date.now() + 1);
		assert.equal(whereNow().system, "Grid 986");
	});
});

describe("turning", () => {
	// how far the ship's heading is from the way to a spot in its system, in radians either side
	function off(target: Position): number {
		return Math.abs(shortest(towards(whereNow().local!, target) - ship.heading));
	}

	it("routes the ways of saying it, leaving the star chart and the viewer to their own commands", () => {
		assert.equal(route("turn to port"), "turn");
		assert.equal(route("rotate 45 degrees to starboard"), "turn");
		assert.equal(route("come about"), "turn");
		assert.equal(route("bring us about"), "turn");
		assert.equal(route("turn to face the star"), "face");
		assert.equal(route("show the planets on screen"), "show_on_viewer");
		assert.equal(route("show star chart"), "star_chart_open");
		assert.equal(route("put it on screen"), "viewer_on");
	});

	it("turns where it is, to port, to starboard and about", async () => {
		const heading = ship.heading;
		assert.equal((await run("turn to port")).reply, "Turning 90 degrees to port.");
		assert.ok(Math.abs(shortest(ship.heading - heading - Math.PI / 2)) < 1e-9);
		assert.equal((await run("rotate 45 degrees to starboard")).reply, "Turning 45 degrees to starboard.");
		assert.ok(Math.abs(shortest(ship.heading - heading - Math.PI / 4)) < 1e-9);
		assert.equal((await run("come about")).reply, "Coming about.");
		assert.ok(Math.abs(shortest(ship.heading - heading + Math.PI * 3 / 4)) < 1e-9);
	});

	it("turns to show the planets, a planet or the star, but not what is in another system", async () => {
		const grid = findSystem("Grid 986")!,
				shown = (await run("show the planets on screen")).reply;
		assert.match(shown, /^On screen: Grid 986 (?:I|II) and Grid 986 (?:I|II)\.$/);
		assert.ok(grid.planets.every(planet => off(spot(grid, planet.name)) <= 0.6));
		assert.equal(ship.viewer, true);
		assert.equal((await run("turn to face Grid 986 I")).reply, "On screen: Grid 986 I.");
		assert.ok(off(spot(grid, "Grid 986 I")) < 1e-9);
		assert.equal((await run("show me the star")).reply, "On screen: the star.");
		assert.ok(off({ x: 0, y: 0 }) < 1e-9);
		assert.equal((await run("show Mars on screen")).reply, "Unable to comply. Mars is not in this system.");
	});

	it("doesn't turn while under way", async () => {
		await run("set course for Grid 986 I and engage");
		assert.equal((await run("turn to port")).reply, "Unable to comply. We are under way to Grid 986 I.");
		while (currentCourse()) {
			arrive();
		}
	});
});

describe("the chat model's view of the ship", () => {
	it("is told where the ship is, what is ahead and what is around it", async () => {
		await run("show me the star");
		const state = navigationState();
		assert.match(state, /^We are in standard orbit of Grid 986 I, in the Grid 986 system\./);
		assert.match(state, /Ahead of the ship, on the main viewer: the star\b/);
		assert.match(state, /The nearest other planet is Grid 986 II\./);
		assert.match(state, /Shields are (?:raised|lowered)\.$/);
	});
});

describe("warning beacons", () => {
	it("leaves one beacon beside a wormhole's mouth in the system it was placed in, towards the ship, until the wormhole is forgotten", () => {
		const corvus = findSystem("Corvus")!,
				conduit = corvus.wormholes![0],
				mouth = wormholeSpot(corvus, conduit),
				charted = known(conduit);
		placeBeacon(corvus, conduit, { x: mouth.x - 2, y: mouth.y });
		placeBeacon(corvus, conduit, { x: mouth.x - 2, y: mouth.y });
		assert.equal(beaconsIn(corvus).length, 1);
		assert.ok(distance(beaconsIn(corvus)[0], { x: mouth.x - 0.3, y: mouth.y }) < 1e-9);
		assert.deepEqual(beaconsIn(findSystem("Grid 986")!), []);
		forget(["Corvus conduit"]);
		assert.deepEqual(beaconsIn(corvus), []);
		if (charted) {
			discover("Corvus conduit");
		}
	});
});
