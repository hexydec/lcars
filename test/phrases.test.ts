import assert from "node:assert/strict";
import { describe, it } from "node:test";
import tree from "../commands.json" with { type: "json" };
import { handlers } from "../core/commands.ts";
import { subscribe } from "../core/events.ts";
import { findPlace } from "../core/starmap.ts";
import { route, run } from "./helpers.ts";

// a node of the phrase tree, as commands.json writes it
type Node = { keywords: string[]; command?: string | string[]; next?: Node[] };

// the panels the interface is told to show while something is said, with what each points out, by listening while it is carried out
function panels(text: string): Promise<unknown[]> {
	const shown: unknown[] = [],
			closing = subscribe(event => {
				shown.push(...event.type === "panel" ? [event] : []);
			});
	return run(text).then(() => {
		closing();
		return shown;
	});
}

// the names put right while something is said, by listening while it is carried out
function respellings(text: string): Promise<unknown[]> {
	const heard: unknown[] = [],
			closing = subscribe(event => {
				heard.push(...event.type === "respelled" ? [event] : []);
			});
	return run(text).then(() => {
		closing();
		return heard;
	});
}

// every command a tree reaches, from its nodes down
function reached(nodes: Node[]): string[] {
	return nodes.flatMap(node => [...[node.command ?? []].flat(), ...reached(node.next ?? [])]);
}

describe("the phrase tree", () => {
	it("has a handler for every command it reaches, and a node for anything else in every mode", () => {
		const modes = Object.values(tree.modes) as Node[][];
		assert.deepEqual(modes.flatMap(reached).map(name => name.replace(/^\{(\w+)\}$/, "$1")).filter(name => !handlers[name]), []);
		assert.ok(modes.every(nodes => nodes.some(node => node.keywords.includes("*"))));
	});

	it("passes over the fluff around a command, unless a keyword takes the words", () => {
		assert.equal(route("computer, raise the shields now"), "raise_shields");
		assert.equal(route("can you raise the shields please"), "raise_shields");
		assert.equal(route("go ahead and raise shields"), "raise_shields");
		assert.equal(route("lower the shields, thank you"), "lower_shields");
		assert.equal(route("computer status"), "status_report");
		assert.equal(route("what now"), "mission_hints");
	});

	it("goes down the branch the next words choose", () => {
		assert.equal(route("go to warp 5"), "set_speed");
		assert.equal(route("go to red alert"), "set_alert");
		assert.equal(route("go to Vulcan"), "set_course");
		assert.equal(route("engage"), "engage");
		assert.equal(route("engage shields"), "raise_shields");
		assert.equal(route("take us closer"), "approach");
		assert.equal(route("take us out of orbit"), "break_orbit");
	});

	it("tells a crew member from a place, and leaves other questions to the look-up", () => {
		assert.equal(route("where is Commander Riker"), "locate_crew");
		assert.equal(route("where is Riker"), "locate_crew");
		assert.equal(route("where is Andoria"), "locate_place");
		assert.equal(route("who is on the bridge"), "locate_crew");
		assert.equal(route("who is Commander Riker?"), "ask");
		assert.equal(route("what is Andoria"), "about_place");
		assert.equal(route("what is the capital of France?"), "ask");
	});

	it("says where a place is from the ship, and the system it is in", async () => {
		assert.equal((await run("where is Vulcan")).reply, "Vulcan is 16.4 light years from our current location.");
		assert.equal((await run("where is the Bajoran wormhole")).reply, "The Bajoran wormhole is 52.3 light years from our current location, in the Bajor system.");
		assert.equal((await run("where is Spacedock")).reply, "Earth Spacedock is in this system.");
	});

	it("shows a place on the star chart, and crew on the ship's plan, when asked where they are", async () => {
		assert.deepEqual(await panels("where is the Bajoran wormhole"), [{ type: "panel", panel: "chart", focus: { system: "Bajor", place: "Bajoran wormhole" } }]);
		assert.deepEqual(await panels("where is Riker"), [{ type: "panel", panel: "ship", focus: { rooms: [{ id: "bridge", people: ["Commander Riker"] }] } }]);
		assert.deepEqual(await panels("where is Narnia"), []);
	});

	it("shows a place on the star chart when asked about it, how far it is, or to see it there", async () => {
		const vulcan = [{ type: "panel", panel: "chart", focus: { system: "Vulcan", place: "Vulcan" } }];
		assert.deepEqual(await panels("tell me about Vulcan"), vulcan);
		assert.deepEqual(await panels("how far is Vulcan"), vulcan);
		assert.deepEqual(await panels("show me Vulcan on the star chart"), vulcan);
		assert.deepEqual(await panels("scan the Vulcan system"), [{ type: "panel", panel: "chart", focus: { system: "Vulcan", place: null } }]);
	});

	it("finds a place whose name was misheard, saying how it is spelt, but not by a short name", async () => {
		assert.equal(findPlace("baijor")?.planet?.name, "Bajor");
		assert.deepEqual(await respellings("tell me about baijor"), [{ type: "respelled", heard: "baijor", name: "Bajor" }]);
		assert.deepEqual(await respellings("tell me about Bajor"), []);
		assert.equal(findPlace("cars"), null);
	});

	it("sets a course for the place last asked about when none is named", async () => {
		await run("tell me about Bajor");
		assert.match((await run("lay in a course")).reply, /^Course laid in for Bajor/);
		await run("where is Vulcan");
		assert.match((await run("take us there")).reply, /^Course laid in for Vulcan/);
	});

	it("answers within the branch it has taken when what follows can't be done", async () => {
		assert.equal((await run("where is Narnia")).reply, "Unable to locate narnia.");
		assert.equal((await run("set the table")).reply, "Set what?");
		assert.equal((await run("scan the gamma quadrant")).reply, "Unable to locate gamma quadrant.");
	});
});

describe("timers", () => {
	it("sets, lists and cancels timers and reminders from how they are said", async () => {
		assert.equal((await run("cancel the timer")).reply, "No timers or reminders are set.");
		assert.equal((await run("set a timer")).reply, "Please specify a duration.");
		assert.equal((await run("set a timer for 5 minutes called pasta")).reply, "Timer set for 5 minutes.");
		assert.equal((await run("set a 10 minute timer")).reply, "Timer set for 10 minutes.");
		assert.equal((await run("set a timer for five minutes")).reply, "Timer set for 5 minutes.");
		assert.equal((await run("remind me in 1 hour and 30 minutes to check the oven")).reply, "Timer set for 1 hour 30 minutes.");
		assert.match((await run("remind me to call home at 3 pm")).reply, /^Reminder set for .*15:00\.$/);
		assert.match((await run("set an alarm for 7 30")).reply, /^Reminder set for .*07:30\.$/);
		assert.match((await run("wake me at 7 tomorrow")).reply, /^Reminder set for .*07:00\.$/);

		const list = (await run("what timers are set")).reply;
		assert.match(list, /Timer pasta: 5 minutes remaining\./);
		assert.match(list, /Timer check oven: 1 hour 30 minutes remaining\./);
		assert.match(list, /Reminder call home: /);
		assert.match(list, /Reminder wake up: /);

		assert.match((await run("cancel the timer")).reply, /^Which one\? /);
		assert.equal((await run("cancel the timer for pasta")).reply, "Timer cancelled.");
		assert.equal((await run("cancel all timers")).reply, "6 timers and reminders cancelled.");
	});

});
