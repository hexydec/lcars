import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "./setup.ts";
import { channel } from "../core/channel.ts";
import { load, type Model } from "../core/models.ts";
import { respond, type Reply } from "../core/pipeline.ts";

// what was asked answered without its voice, every event given
function answer(question: string, signal: AbortSignal = new AbortController().signal): Promise<Reply[]> {
	return Array.fromAsync(respond([], question, false, signal));
}

describe("channels", () => {
	it("gives what is pushed in order, ending once it is closed and emptied", async () => {
		const flow = channel<number>();
		flow.push(1);
		flow.push(2);
		const taken = Array.fromAsync(flow.items);
		await Promise.resolve();
		flow.push(3);
		flow.close();
		flow.push(4);
		assert.deepEqual(await taken, [1, 2, 3]);
	});
});

describe("loading models", () => {
	it("loads once while loading, and afresh after a failure", async () => {
		let model: Model<string> = { state: "unloaded" },
				tries = 0;
		const change = (next: Model<string>) => {
					model = next;
				},
				start = () => {
					tries++;
					return tries === 1 ? Promise.reject(new Error("No network")) : Promise.resolve("loaded");
				};
		await assert.rejects(load(model, change, start), /No network/);
		assert.equal(model.state, "failed");
		const [first, second] = [load(model, change, start), load(model, change, start)];
		assert.deepEqual(await Promise.all([first, second]), ["loaded", "loaded"]);
		assert.equal(tries, 2);
		assert.equal(model.state, "loaded");
	});
});

describe("replies", () => {
	it("gives the actions, the tone and the sentences, then the whole reply", async () => {
		const events = await answer("raise shields");
		assert.deepEqual(events.filter(event => event.type !== "action"), [{ type: "confirm", sound: "executed" }, { type: "sentence", text: "Shields raised." }, { type: "done", reply: "Shields raised." }]);
	});

	it("gives the whole reply when the voice fails, then the reason", async () => {
		const events = await Array.fromAsync(respond([], "what time is it", true, new AbortController().signal));
		assert.deepEqual(events.map(event => event.type).filter(type => type !== "action" && type !== "confirm"), ["sentence", "done", "error"]);
		assert.deepEqual(events.at(-1), { type: "error", text: "The computer voice is not loaded" });
	});

	it("stops giving anything at once when cancelled", async () => {
		const cancel = new AbortController(),
				replies = respond([], "raise shields", false, cancel.signal),
				first = await replies.next();
		cancel.abort();
		assert.equal(first.done, false);
		assert.deepEqual(await replies.next(), { done: true, value: undefined });
	});
});
