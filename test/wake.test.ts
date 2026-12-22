import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasCode, maskCode, wake } from "../src/wake.ts";

describe("the wake word", () => {
	it("gives the command said after it", () => {
		assert.equal(wake("Computer, red alert"), "red alert");
		assert.equal(wake("hey computer what time is it"), "what time is it");
	});

	it("gives nothing for the wake word alone", () => {
		assert.equal(wake("Computer."), "");
	});

	it("is not heard inside other words or later in a sentence", () => {
		assert.equal(wake("computers are everywhere"), null);
		assert.equal(wake("ask the computer"), null);
		assert.equal(wake("red alert"), null);
	});
});

describe("codes", () => {
	it("finds and hides a code given with a command", () => {
		assert.ok(hasCode("initiate self-destruct, authorisation Picard four seven alpha"));
		assert.equal(maskCode("initiate self-destruct, authorisation Picard four seven alpha"), "initiate self-destruct, authorisation ••••••••");
		assert.ok(!hasCode("red alert"));
	});
});
