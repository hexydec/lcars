import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { counting } from "../core/destruct.ts";
import { asking, state } from "../core/state.ts";
import { code } from "./setup.ts";
import { route, run } from "./helpers.ts";

// whether the code, or any word of it, shows anywhere in what the computer sends back
function leaks(events: unknown[]): boolean {
	const sent = JSON.stringify(events).toLowerCase();
	return code.toLowerCase().split(" ").some(word => sent.includes(word));
}

describe("authorisation", () => {
	it("holds a restricted command until the code is given, then carries it out", async () => {
		const held = await run("red alert");
		assert.equal(held.reply, "Authorisation required.");
		assert.ok(held.events.some(event => event.type === "secret"));
		assert.equal(state.condition, "normal");
		assert.equal(route("anything at all"), "authorisation");

		const granted = await run(code);
		assert.equal(granted.reply, "Authorisation accepted. Red alert.");
		assert.equal(state.condition, "red");
		assert.equal(asking(), null);
		assert.ok(!leaks([...held.events, ...granted.events]));
		await run(`stand down authorisation ${code}`);
	});

	it("carries out a restricted command at once with the code given with it", async () => {
		const { reply, events } = await run(`yellow alert, authorisation ${code}`);
		assert.equal(reply, "Yellow alert.");
		assert.deepEqual(events[0], { type: "log", question: "yellow alert" });
		assert.ok(!leaks(events));
		await run(`stand down authorisation ${code}`);
	});

	it("asks again after a wrong code, and can be cancelled", async () => {
		await run("red alert");
		assert.equal((await run("Kirk one two three")).reply, "Authorisation code rejected.");
		assert.equal(route("anything at all"), "authorisation");
		assert.equal((await run("cancel")).reply, "Authorisation cancelled.");
		assert.equal(asking(), null);
		assert.equal(state.condition, "normal");
	});

	it("stops waiting for the code after a minute", async () => {
		await run("red alert");
		mock.timers.tick(61000);
		assert.equal(asking(), null);
		assert.equal(route("What is the capital of France?"), "ask");
	});

	it("says so when a code is given with nothing waiting for it", async () => {
		assert.equal((await run(`authorisation ${code}`)).reply, "No request is awaiting authorisation.");
	});

	it("never sends the code given with an unrestricted command on", async () => {
		const { events } = await run(`shields up, authorisation ${code}`);
		assert.ok(!leaks(events));
		await run("lower shields");
	});

	it("starts and cancels the self-destruct sequence only with the code", async () => {
		assert.equal((await run("initiate self-destruct")).reply, "Authorisation required.");
		assert.match((await run(code)).reply, /^Authorisation accepted\. Warning: self-destruct sequence has been initiated\./);
		assert.ok(counting());
		assert.equal((await run("red alert")).reply, "Unable to comply. Self-destruct sequence in progress.");
		assert.equal((await run(`authorisation ${code}, cancel self-destruct`)).reply, "Self-destruct sequence has been terminated.");
		assert.ok(!counting());
	});

	it("locks restricted commands after too many wrong codes", async () => {
		await run("red alert");
		await run("Kirk one");
		await run("Kirk two");
		assert.equal((await run("Kirk three")).reply, "Authorisation failed. Restricted access is locked.");
		assert.equal((await run(`red alert, authorisation ${code}`)).reply, "Authorisation failed. Restricted access is locked.");
		assert.equal((await run("red alert")).reply, "Authorisation failed. Restricted access is locked.");
	});
});
