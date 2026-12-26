import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import "./setup.ts";
import { opening, respond, stockReplies, type Talk } from "../server/talk.ts";

// a stand-in for the embedding model: each word counted in one of a fixed number of places, so sentences sharing words lie close
function vector(text: string): number[] {
	return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).reduce((counts, word) => {
		const place = [...word].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 512, 7);
		counts[place]++;
		return counts;
	}, Array<number>(512).fill(0));
}

// the embedding model answered by its stand-in
mock.method(globalThis, "fetch", (url: string, init: { body: string }) => Promise.resolve(new Response(JSON.stringify({ embeddings: (JSON.parse(init.body).input as string[]).map(vector) }))));

const talk: Talk = {
	from: "First Speaker Anoth",
	patience: 2,
	delays: { calm: [5, 5], angry: [2, 2] },
	courtesies: ["please", "thank you", "sorry"],
	discourteous: ["Mind your manners.", "Leave, rude one."],
	apologies: ["we are sorry"],
	neutral: ["what do you call your star"],
	offences: { threat: { phrases: ["our weapons could destroy you"], replies: ["Do not threaten us.", "Leave, and take your weapons."] } },
	requests: [
		{ ask: "Why have you come?", met: ["we came to meet your people"], thanks: "Welcome." },
		{ ask: "Will you help our sick?", met: ["our doctors will help your sick"], thanks: "Thank you." }
	],
	unanswered: "That is no answer.",
	forgiven: "We forgive you.",
	waiting: ["We wait for your apology."]
};

describe("talking with someone a mission brings in", () => {
	it("thanks the meeting of a request, and asks the next, until all are met and they agree", async () => {
		const first = await respond(talk, "we came to meet your people", "Please, we came to meet your people.", opening);
		assert.deepEqual(first, { reply: "Welcome. Will you help our sick?", standing: { outrage: 0, offended: false, met: 1 }, ended: null, delay: 5 });
		assert.deepEqual(await respond(talk, "our doctors will help your sick", "Please let our doctors help your sick.", first.standing), { reply: "Thank you.", standing: { outrage: 0, offended: false, met: 2 }, ended: "agreed", delay: 5 });
	});

	it("asks again for what is not an answer, and for a later request before its turn", async () => {
		assert.equal((await respond(talk, "what is your star called", "Please, what is your star called?", opening)).reply, "That is no answer. Why have you come?");
		assert.equal((await respond(talk, "our doctors will help your sick", "Please let our doctors help your sick.", opening)).reply, "That is no answer. Why have you come?");
	});

	it("takes offence at what is said without a courtesy, whatever it says, then waits for an apology before asking again", async () => {
		const rude = await respond(talk, "we came to meet your people", "We came to meet your people.", opening);
		assert.deepEqual(rude, { reply: "Mind your manners.", standing: { outrage: 1, offended: true, met: 0 }, ended: null, delay: 2 });
		assert.equal((await respond(talk, "we came to meet your people", "Please, we came to meet your people.", rude.standing)).reply, "We wait for your apology.");
		assert.deepEqual(await respond(talk, "we are sorry", "We are sorry.", rude.standing), { reply: "We forgive you. Why have you come?", standing: { outrage: 1, offended: false, met: 0 }, ended: null, delay: 5 });
	});

	it("replies to each offence by its kind, angrier with each, and ends the talks once offended too often", async () => {
		const threat = await respond(talk, "our weapons could destroy you", "Please note our weapons could destroy you.", opening);
		assert.equal(threat.reply, "Do not threaten us.");
		assert.deepEqual(await respond(talk, "our weapons could destroy you", "Please note our weapons could destroy you.", threat.standing), { reply: "Leave, and take your weapons.", standing: { outrage: 2, offended: true, met: 0 }, ended: "refused", delay: 2 });
	});

	it("gives every reply it can make to be voiced ahead of time", () => {
		const all = stockReplies(talk);
		["Mind your manners.", "Do not threaten us.", "We wait for your apology.", "We forgive you. Will you help our sick?", "That is no answer. Why have you come?", "Welcome. Will you help our sick?", "Thank you."].forEach(line => assert.ok(all.includes(line), line));
	});
});
