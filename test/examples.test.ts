import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import "./setup.ts";
import { hear } from "../server/command.ts";
import { recognise, recognised } from "../server/commands.ts";

// a stand-in for the embedding model: each word counted in one of a fixed number of places, so sentences sharing words lie close
function vector(text: string): number[] {
	return text.split(" ").filter(Boolean).reduce((counts, word) => {
		const place = [...word].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 512, 7);
		counts[place]++;
		return counts;
	}, Array<number>(512).fill(0));
}

// the embedding model's answers, from the stand-in, or a failure when it is not running
let running = true;
mock.method(globalThis, "fetch", (_url: string, init: { body: string }) => running
	? Promise.resolve(new Response(JSON.stringify({ embeddings: (JSON.parse(init.body).input as string[]).map(vector) })))
	: Promise.reject(new Error("connection refused")));

// the name of the command something said is recognised as, by the phrase tree or by its examples
function named(text: string): Promise<string> {
	return recognised(hear(text)).then(found => found.name);
}

describe("recognising commands by their examples", () => {
	it("leaves what the phrase tree recognises to the tree", async () => {
		assert.equal(await named("raise the shields"), "raise_shields");
	});

	it("recognises a command the tree doesn't know from its nearest example, passing over the fluff", async () => {
		assert.equal(recognise(hear("computer, protect the ship please")).name, "model");
		assert.equal(await named("computer, protect the ship please"), "raise_shields");
		assert.equal(await named("could you cut the engines now"), "all_stop");
	});

	it("leaves to the look-up a question no example is near enough", async () => {
		assert.equal(await named("what is the capital of france"), "ask");
	});

	it("recognises a command that needs parts of what was said, for them to be found in the whole sentence", async () => {
		assert.equal(recognise(hear("i want to go to earth")).name, "model");
		assert.equal(await named("i want to go to earth"), "set_course");
	});

	it("leaves it to the model when the examples can't be embedded", async () => {
		running = false;
		assert.equal(await named("computer, protect the ship please"), "model");
		running = true;
	});
});
