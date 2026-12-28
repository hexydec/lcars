import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasCode, leadingWake, maskCode, wake } from "../src/wake.ts";

describe("the wake word", () => {
	it("gives the command said after it", () => {
		assert.equal(wake("Computer, red alert"), "red alert");
		assert.equal(wake("hey computer what time is it"), "what time is it");
	});

	it("gives nothing for the wake word alone", () => {
		assert.equal(wake("Computer."), "");
		assert.equal(wake("ask the computer"), "");
	});

	it("is heard anywhere in a sentence, giving what follows the first", () => {
		assert.equal(wake("I said no. Computer, red alert"), "red alert");
		assert.equal(wake("okay computer, run a diagnostic on the main computer"), "run a diagnostic on the main computer");
	});

	it("is heard when misheard", () => {
		assert.equal(wake("Compute her, red alert"), "red alert");
		assert.equal(wake("Commuter, what time is it"), "what time is it");
		assert.equal(wake("Computers, raise shields"), "raise shields");
	});

	it("is not heard in other words", () => {
		assert.equal(wake("red alert"), null);
		assert.equal(wake("let me compute the total"), null);
		assert.equal(wake("the commute was long"), null);
	});

	it("is only taken from the start where it must lead", () => {
		assert.equal(leadingWake("Computer, red alert"), "red alert");
		assert.equal(leadingWake("tell me about the computer core"), null);
	});
});

describe("codes", () => {
	it("finds and hides a code given with a command", () => {
		assert.ok(hasCode("initiate self-destruct, authorisation Picard four seven alpha"));
		assert.equal(maskCode("initiate self-destruct, authorisation Picard four seven alpha"), "initiate self-destruct, authorisation ••••••••");
		assert.ok(!hasCode("red alert"));
	});
});
