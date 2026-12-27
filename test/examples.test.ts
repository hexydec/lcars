import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { vector } from "./setup.ts";
import { hear } from "../core/command.ts";
import { recognise, recognised } from "../core/commands.ts";
import { provideEmbedder } from "../core/models.ts";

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

	it("leaves it to the model when what was said can't be embedded", async () => {
		provideEmbedder(() => Promise.reject(new Error("The embedding model is not loaded")));
		assert.equal(await named("computer, protect the ship please"), "model");
		provideEmbedder(texts => Promise.resolve(texts.map(vector)));
	});
});
