import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { command } from "../core/command.ts";
import { counting } from "../core/destruct.ts";
import { subscribe, type Broadcast } from "../core/events.ts";
import { currentCourse, ship } from "../core/ship/model.ts";
import { enterWormhole, whereNow } from "../core/ship/navigation.ts";
import { damageReport, loseShip, restartShip } from "../core/ship/systems.ts";
import { findSystem } from "../core/starmap.ts";
import { ask, asking, release, state } from "../core/state.ts";
import { code } from "./setup.ts";
import { run } from "./helpers.ts";

// the recording events the interface is sent while something runs
function recordings(work: () => Promise<void>): Promise<Broadcast[]> {
	const sent: Broadcast[] = [],
			stop = subscribe(event => sent.push(event));
	return work().then(() => {
		stop();
		return sent.filter(event => event.type === "recording");
	});
}

describe("questions", () => {
	it("ends a message being recorded when its time runs out, telling the interface", async () => {
		const sent = await recordings(() => {
			ask({ state: "recording", to: "Starfleet Command", answer: command("transmission", () => null) }, 10);
			mock.timers.tick(10);
			return Promise.resolve();
		});
		assert.equal(asking(), null);
		assert.deepEqual(sent, [{ type: "recording", to: "Starfleet Command", sent: false }, { type: "recording", to: null, sent: false }]);
	});

	it("ends a message being recorded unanswered when another question is asked", async () => {
		const sent = await recordings(async () => {
			ask({ state: "recording", to: "Starfleet Command", answer: command("transmission", () => null) }, 60000);
			await run("red alert");
		});
		assert.equal(state.question.state, "code");
		assert.deepEqual(sent.at(-1), { type: "recording", to: null, sent: false });
		release();
	});
});

describe("self-destruct", () => {
	it("starts one countdown when it is initiated again while the code is awaited", async () => {
		assert.equal((await run("initiate self-destruct")).reply, "Authorisation required.");
		assert.match((await run(`initiate self-destruct, authorisation ${code}`)).reply, /^Warning: self-destruct sequence has been initiated\./);
		assert.equal((await run(code)).reply, "Authorisation accepted. Self-destruct sequence is already in progress.");
		assert.equal((await run(`cancel self-destruct, authorisation ${code}`)).reply, "Self-destruct sequence has been terminated.");
		assert.ok(!counting());
	});

	it("stops counting down when the ship is lost, and the next ship's computer takes commands", async () => {
		await run(`initiate self-destruct, authorisation ${code}`);
		await run("begin personal log");
		assert.ok(counting());
		loseShip("captured");
		assert.ok(!counting());
		assert.equal(state.mode, "command");
		restartShip();
	});
});

describe("repairs", () => {
	it("says repairs are waiting while a breach is open, and takes them up again once it is sealed", async () => {
		await run("set course for Mars, full impulse, engage");
		await run("all stop");
		ship.hull = 90;
		await run("send repair crews");
		ship.breaches = [2];
		mock.timers.tick(1000);
		assert.match(damageReport(), /Repairs will resume once the breaches are sealed\.$/);
		await run("seal deck 2");
		assert.match(damageReport(), /Repair crews are at work\.$/);
		restartShip();
	});

	it("hands repairs to a starbase's crews when docked, who seal the breaches the ship's crews were waiting on", async () => {
		ship.hull = 90;
		ship.breaches = [2];
		ship.repairs = { state: "crews", restoring: 0 };
		mock.timers.tick(1000);
		assert.equal(ship.repairs.state, "starbase");
		assert.deepEqual(ship.breaches, []);
		assert.ok(ship.hull > 90);
		restartShip();
	});
});

describe("whereabouts", () => {
	it("stays in its system on a warp hop within it, so a new speed at impulse takes effect", async () => {
		await run("set course for Jupiter, warp 2, engage");
		mock.timers.tick(currentCourse()!.jumps! - Date.now() + 1);
		assert.equal(whereNow().system, "Sol");
		assert.equal((await run("full impulse")).reply, "Moving to Jupiter at full impulse.");
		await run("all stop");
	});

	it("is no longer inside a wormhole once lost in it", () => {
		const bajor = findSystem("Bajor")!;
		enterWormhole(bajor, bajor.wormholes![0]);
		assert.equal(ship.at.state, "transit");
		loseShip("destroyed");
		assert.equal(ship.at.state, "space");
		restartShip();
		assert.equal(ship.at.state, "docked");
	});
});
