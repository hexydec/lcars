import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import "./setup.ts";
import config from "../core/config.ts";
import { readMemory } from "../core/memory.ts";
import { run } from "./helpers.ts";

// what Memory Alpha's stand-in finds, nothing unless a test gives it a page, and what Wikipedia's finds, an article on what was searched
// for unless a test gives one
let trek: Found = {},
		wiki: Found | null = null;

// a wiki's answer to a search, or to a request for an article, its opening given as Memory Alpha's search gives it and as Wikipedia's
// extract
type Found = { query?: { pages: Record<string, { title: string; index: number; extract?: string; pageprops?: { disambiguation?: string; displaytitle?: string; fandomdescription?: string } }> } };

// a wiki's answer with the article it found
function page(title: string, extract: string): Found {
	return { query: { pages: { 1: { title, index: 1, extract, pageprops: { fandomdescription: extract } } } } };
}

// what a wiki was asked for: the words searched for, or the title of the article read
function searched(url: string): string {
	const params = new URL(url).searchParams;
	return params.get("gsrsearch") ?? params.get("titles")!;
}

// Memory Alpha and Wikipedia, each answered by its stand-in
mock.method(globalThis, "fetch", (url: string) => Promise.resolve(url.includes("memory-alpha")
	? new Response(JSON.stringify(trek))
	: url.includes("generator=search") || url.includes("titles=")
		? new Response(JSON.stringify(wiki ?? page(searched(url), `${searched(url)} is a dog. He lives in the garden.`)))
		: url.includes("list=search")
			? new Response(JSON.stringify({ query: { search: [{ title: "Remy" }] } }))
			: new Response(JSON.stringify({ type: "standard", extract: "Remy is a dog. He lives in the garden." }))));

// a sentence near enough to the question to be read out, for the stand-in embedding model, whose scores are lower than the real one's
config.search.articleScore = 0.3;

describe("finding what a command needs", () => {
	it("finds the parts of a command recognised by its examples in the whole sentence", async () => {
		assert.match((await run("i want to go to earth")).reply, /^Course laid in for Earth/);
	});

	it("takes the parts the phrase tree found", async () => {
		assert.match((await run("set course for Vulcan")).reply, /^Course laid in for (?:the )?Vulcan/);
	});

	it("chooses among a branch's own commands by their examples where the tree stopped in it", async () => {
		assert.equal((await run("activate deflectors")).reply, "Shields raised.");
		assert.equal((await run("activate the frobnicator")).reply, "Unable to comply. I do not know how to start frobnicator.");
	});
});

describe("handing over and looking up", () => {
	it("looks up a place that isn't on the star chart, reading out what it finds", async () => {
		assert.equal((await run("where is Remy")).reply, "remy is a dog. He lives in the garden.");
	});

	it("says it can't find it when the look-up finds nothing", async () => {
		wiki = {};
		assert.equal((await run("where is Remy")).reply, "Unable to locate remy.");
		wiki = null;
	});

	it("looks in Memory Alpha before Wikipedia, without its episode citations", async () => {
		trek = page("Remy", "Remy is a Starfleet dog. (TNG: \"Dogs\") He served aboard the Arundel.");
		assert.equal((await run("who is remy")).reply, "Remy is a Starfleet dog. He served aboard the Arundel.");
		trek = {};
	});

	it("answers a question about something a command does, rather than doing it", async () => {
		for (const question of ["what is structural integrity", "what are shield harmonics", "what does red alert mean", "explain the shield harmonics"]) {
			const { events } = await run(question);
			assert.ok(!events.some(event => event.type === "action"), question);
		}
	});

	it("never answers from an article that isn't about what was asked", async () => {
		trek = page("Tribble", "The tribble was a small furry species.");
		wiki = page("France", "France is a country in Europe.");
		assert.equal((await run("who was Zefram Cochrane")).reply, "That information is not available.");
		trek = {};
		wiki = null;
	});

	it("reads out the sentences nearest the question, in the order they were written", async () => {
		trek = page("Zorvan", "Zorvan was a planet. It had two moons. Its oceans were green. Many birds lived there. The capital of Zorvan was Kell.");
		assert.equal((await run("what is the capital of Zorvan")).reply, "Zorvan was a planet. It had two moons. The capital of Zorvan was Kell.");
		trek = {};
	});

	it("reads the best match that isn't a disambiguation page", async () => {
		trek = { query: { pages: {
			1: { title: "Khan", index: 1, pageprops: { disambiguation: "", fandomdescription: "Khan may refer to: Khan Noonien Singh, Genghis Khan." } },
			2: { title: "Khan Noonien Singh", index: 2, pageprops: { fandomdescription: "Khan Noonien Singh was an Augment who ruled a quarter of Earth." } }
		} } };
		assert.equal((await run("who was Khan")).reply, "Khan Noonien Singh was an Augment who ruled a quarter of Earth.");
		trek = {};
	});

	it("reads the article named what was asked about, before one named so only with its qualifier, and not one about the shows", async () => {
		trek = { query: { pages: {
			1: { title: "Star Trek: Worf", index: 1, pageprops: { displaytitle: "<i>Star Trek: Worf</i>", fandomdescription: "Star Trek: Worf is a series about Worf the Klingon." } },
			2: { title: "Worf (Colonel)", index: 2, pageprops: { fandomdescription: "Colonel Worf was a Klingon attorney." } },
			3: { title: "Worf", index: 3, pageprops: { fandomdescription: "Worf was a Klingon Starfleet officer." } }
		} } };
		assert.equal((await run("who was Worf")).reply, "Worf was a Klingon Starfleet officer.");
		trek = {};
	});

	it("leaves out of a Wikipedia article about Star Trek what speaks of it as made up, but keeps any other article whole", async () => {
		wiki = page("Jean-Luc Picard", "Jean-Luc Picard is a fictional character in the Star Trek franchise. Jean-Luc Picard commanded the USS Enterprise.");
		assert.equal((await run("who is Jean-Luc Picard")).reply, "Jean-Luc Picard commanded the USS Enterprise.");
		wiki = page("Patrick Stewart", "Patrick Stewart is an English actor.");
		assert.equal((await run("who is Patrick Stewart")).reply, "Patrick Stewart is an English actor.");
		wiki = null;
	});

	it("goes on to Wikipedia when nothing in the Memory Alpha article is near the question", async () => {
		trek = page("France", "France was a European region. It had many kings.");
		wiki = page("List of capitals of France", "The capital of France is Paris.");
		assert.equal((await run("what is the capital of France")).reply, "The capital of France is Paris.");
		trek = {};
		wiki = null;
	});

	it("says a question of fact nothing answers isn't available, rather than guessing", async () => {
		wiki = {};
		assert.equal((await run("what are shile dharmonics")).reply, "That information is not available.");
		wiki = null;
	});

	it("says who it is from the phrase tree", async () => {
		assert.equal((await run("who are you")).reply, `I am the computer of the ${config.ship.name}.`);
		assert.equal((await run("what is your name")).reply, `I am the computer of the ${config.ship.name}.`);
	});

	it("refuses anything else when the language model isn't loaded", async () => {
		const { reply, events } = await run("write me a poem");
		assert.equal(reply, "Unable to comply.");
		assert.ok(events.some(event => event.type === "model"));
	});
});

describe("commands that had the language model", () => {
	it("works out a sum said in words", async () => {
		assert.equal((await run("what is 12 times 7")).reply, "84.");
		assert.equal((await run("calculate nine point five plus two")).reply, "11.5.");
	});

	it("gives the time and stardate", async () => {
		assert.match((await run("what time is it")).reply, /^It is \d\d:\d\d on \w+, \d+ \w+ \d{4}, stardate [\d.]+\.$/);
	});

	it("takes a note for the memory banks", async () => {
		assert.equal((await run("remember my favourite drink is tea")).reply, "Noted.");
		assert.match(await readMemory(config.memory.notes), /the user said: my favourite drink is tea\n$/);
	});
});
