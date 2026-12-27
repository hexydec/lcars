import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { forSpeech } from "../core/spoken.ts";

describe("speech", () => {
	it("respells words from the pronunciation list", () => {
		assert.equal(forSpeech("Set course for Qo'noS."), "Set course for Kronos.");
	});

	it("reads Roman numerals as numbers", () => {
		assert.equal(forSpeech("Moving to Rigel IV at warp 1."), "Moving to Rigel 4 at warp 1.");
		assert.equal(forSpeech("Bajor VIII, Rigel XII and Beta Penthe III."), "Bay zhore 8, Rigel 12 and Beta Penthee 3.");
		assert.equal(forSpeech("Rigel V and Rigel X."), "Rigel 5 and Rigel 10.");
	});

	it("leaves I alone", () => {
		assert.equal(forSpeech("Can I help? Then I will."), "Can I help? Then I will.");
	});

	it("respells only whole words, capitals and all", () => {
		assert.equal(forSpeech("An X-ray of vi, xiv and IVs."), "An X-ray of vi, xiv and IVs.");
	});

	it("says decimal points, then each digit after them", () => {
		assert.equal(forSpeech("Engaging at warp 9.2."), "Engaging at warp 9 point 2.");
		assert.equal(forSpeech("Stardate 41153.75, 2.5 km away."), "Stardate 41153 point 7 5, 2 point 5 kilometres away.");
	});

	it("puts the text on one line", () => {
		assert.equal(forSpeech("Course laid in.\n\nEngage  when ready."), "Course laid in. Engage when ready.");
	});
});
