import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it, mock } from "node:test";
import "./setup.ts";
import config from "../server/config.ts";
import { run } from "./helpers.ts";

// a stand-in for the embedding model: each word counted in one of a fixed number of places, so sentences sharing words lie close
function vector(text: string): number[] {
	return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).reduce((counts, word) => {
		const place = [...word].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 512, 7);
		counts[place]++;
		return counts;
	}, Array<number>(512).fill(0));
}

// what the stand-in language models answer, by the job each is given: extracting a command's parts, sorting what was said, answering
// from a source and talking, and what was asked of them
const answers: { extract: object; sort: object; answer: object; chat: string } = { extract: {}, sort: { kind: "chat", subject: "" }, answer: { reply: "" }, chat: "" };
let asked: string[] = [];

// what Memory Alpha's stand-in finds, nothing unless a test gives it a page, what Wikipedia's finds, an article on what was searched for
// unless a test gives one, and the sources the stand-in model was asked to answer from
let trek: Found = {},
		wiki: Found | null = null,
		sources: string[] = [];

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

// the job a language model was given, from its system prompt
function job(system: string): keyof typeof answers {
	return system.startsWith("Extract") ? "extract" : system.startsWith("Sort") ? "sort" : system.includes("Answer the question from the source") ? "answer" : "chat";
}

// the embedding model, the language models, Memory Alpha and Wikipedia, each answered by its stand-in
mock.method(globalThis, "fetch", (url: string, init: { body: string }) => {
	const body = init?.body ? JSON.parse(init.body) : {},
			wanted = body.messages ? job(body.messages[0].content) : null;
	if (wanted) {
		asked.push(wanted);
		sources.push(...wanted === "answer" ? [body.messages.at(-1).content] : []);
	}
	return Promise.resolve(url.endsWith("/api/embed")
		? new Response(JSON.stringify({ embeddings: (body.input as string[]).map(vector) }))
		: body.stream
			? new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: answers.chat } }] })}\n\ndata: [DONE]\n\n`)
			: wanted
				? new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answers[wanted]) } }] }))
				: url.includes("memory-alpha")
					? new Response(JSON.stringify(trek))
				: url.includes("generator=search") || url.includes("titles=")
					? new Response(JSON.stringify(wiki ?? page(searched(url), `${searched(url)} is a dog. He lives in the garden.`)))
				: url.includes("list=search")
					? new Response(JSON.stringify({ query: { search: [{ title: "Remy" }] } }))
					: new Response(JSON.stringify({ type: "standard", extract: "Remy is a dog. He lives in the garden." })));
});

// a sentence near enough to the question to be summarised, for the stand-in embedding model, whose scores are lower than the real one's
config.search.articleScore = 0.3;

// the core directives the chat prompt is made with
mkdirSync(path.join(config.memory.root, "core"), { recursive: true });
writeFileSync(path.join(config.memory.root, "core", "index.md"), "Serve the crew.\n");

describe("finding what a command needs", () => {
	it("has the small model find the parts of a command recognised by its examples", async () => {
		answers.extract = { destination: "earth", speed: "", engage: "" };
		assert.match((await run("i want to go to earth")).reply, /^Course laid in for Earth/);
	});

	it("throws away a part the small model made up", async () => {
		answers.extract = { destination: "vulcan", speed: "", engage: "" };
		assert.equal((await run("i want to go to earth")).reply, "Please specify a destination.");
	});

	it("keeps a part the small model spelt a letter apart from what was said, as it was said", async () => {
		answers.extract = { destination: "Vulkan", speed: "", engage: "" };
		assert.match((await run("i want to go to vulcan")).reply, /^Course laid in for (?:the )?Vulcan/);
	});

	it("doesn't ask the small model when the phrase tree found enough", async () => {
		asked = [];
		assert.match((await run("set course for Vulcan")).reply, /^Course laid in for (?:the )?Vulcan/);
		assert.deepEqual(asked, []);
	});

	it("chooses among a branch's own commands by their examples where the tree stopped in it", async () => {
		assert.equal((await run("activate deflectors")).reply, "Shields raised.");
		assert.equal((await run("activate the frobnicator")).reply, "Unable to comply. I do not know how to start frobnicator.");
	});
});

describe("handing over and looking up", () => {
	it("looks up a place that isn't on the star chart, and summarises what it finds", async () => {
		answers.extract = { place: "remy" };
		answers.answer = { reply: "Remy is a dog, usually in the garden." };
		assert.equal((await run("where is Remy")).reply, "Remy is a dog, usually in the garden.");
	});

	it("says it can't find it when the look-up doesn't answer the question", async () => {
		answers.answer = { reply: "" };
		assert.equal((await run("where is Remy")).reply, "Unable to locate remy.");
	});

	it("looks up a question of fact no command takes", async () => {
		answers.sort = { kind: "fact", subject: "remy" };
		answers.answer = { reply: "Remy is a dog." };
		assert.equal((await run("tell me who remy is")).reply, "Remy is a dog.");
	});

	it("looks in Memory Alpha before Wikipedia, without its episode citations", async () => {
		trek = page("Remy", "Remy is a Starfleet dog. (TNG: \"Dogs\") He served aboard the Arundel.");
		sources = [];
		answers.sort = { kind: "fact", subject: "remy" };
		answers.answer = { reply: "Remy was a Starfleet dog." };
		assert.equal((await run("tell me who remy is")).reply, "Remy was a Starfleet dog.");
		assert.equal(sources.length, 1);
		assert.match(sources[0], /Memory Alpha, Remy:\nRemy is a Starfleet dog\. He served aboard the Arundel\.$/);
		trek = {};
	});

	it("answers a question about something a command does, rather than doing it", async () => {
		answers.answer = { reply: "The field holds the hull together." };
		for (const question of ["what is structural integrity", "what are shield harmonics", "what does red alert mean", "explain the shield harmonics"]) {
			const { reply, events } = await run(question);
			assert.equal(reply, "The field holds the hull together.", question);
			assert.ok(!events.some(event => event.type === "action"), question);
		}
	});

	it("never answers from an article that isn't about what was asked", async () => {
		trek = page("Tribble", "The tribble was a small furry species.");
		wiki = page("France", "France is a country in Europe.");
		sources = [];
		answers.sort = { kind: "fact", subject: "zefram cochrane" };
		answers.answer = { reply: "Zefram Cochrane was a small furry species." };
		assert.equal((await run("who was Zefram Cochrane")).reply, "That information is not available.");
		assert.deepEqual(sources, []);
		trek = {};
		wiki = null;
	});

	it("summarises the sentences nearest the question, wherever they are in the article", async () => {
		trek = page("Zorvan", "Zorvan was a planet. It had two moons. Its oceans were green. Many birds lived there. The capital of Zorvan was Kell.");
		sources = [];
		answers.answer = { reply: "The capital of Zorvan was Kell." };
		assert.equal((await run("what is the capital of Zorvan")).reply, "The capital of Zorvan was Kell.");
		assert.match(sources[0], /Memory Alpha, Zorvan:\nZorvan was a planet\. It had two moons\. The capital of Zorvan was Kell\.$/);
		trek = {};
	});

	it("reads the best match that isn't a disambiguation page", async () => {
		trek = { query: { pages: {
			1: { title: "Khan", index: 1, pageprops: { disambiguation: "", fandomdescription: "Khan may refer to: Khan Noonien Singh, Genghis Khan." } },
			2: { title: "Khan Noonien Singh", index: 2, pageprops: { fandomdescription: "Khan Noonien Singh was an Augment who ruled a quarter of Earth." } }
		} } };
		sources = [];
		answers.answer = { reply: "Khan Noonien Singh was an Augment." };
		assert.equal((await run("who was Khan")).reply, "Khan Noonien Singh was an Augment.");
		assert.match(sources[0], /Memory Alpha, Khan Noonien Singh:/);
		trek = {};
	});

	it("reads the article named what was asked about, before one named so only with its qualifier, and not one about the shows", async () => {
		trek = { query: { pages: {
			1: { title: "Star Trek: Worf", index: 1, pageprops: { displaytitle: "<i>Star Trek: Worf</i>", fandomdescription: "Star Trek: Worf is a series about Worf the Klingon." } },
			2: { title: "Worf (Colonel)", index: 2, pageprops: { fandomdescription: "Colonel Worf was a Klingon attorney." } },
			3: { title: "Worf", index: 3, pageprops: { fandomdescription: "Worf was a Klingon Starfleet officer." } }
		} } };
		sources = [];
		answers.answer = { reply: "Worf was a Klingon Starfleet officer." };
		assert.equal((await run("who was Worf")).reply, "Worf was a Klingon Starfleet officer.");
		assert.match(sources[0], /Memory Alpha, Worf:\nWorf was a Klingon Starfleet officer\.$/);
		trek = {};
	});

	it("leaves out of a Wikipedia article about Star Trek what speaks of it as made up, but keeps any other article whole", async () => {
		wiki = page("Jean-Luc Picard", "Jean-Luc Picard is a fictional character in the Star Trek franchise. Jean-Luc Picard commanded the USS Enterprise.");
		sources = [];
		answers.answer = { reply: "Jean-Luc Picard commanded the USS Enterprise." };
		await run("who is Jean-Luc Picard");
		assert.match(sources[0], /Wikipedia, Jean-Luc Picard:\nJean-Luc Picard commanded the USS Enterprise\.$/);
		wiki = page("Patrick Stewart", "Patrick Stewart is an English actor.");
		sources = [];
		await run("who is Patrick Stewart");
		assert.match(sources[0], /Wikipedia, Patrick Stewart:\nPatrick Stewart is an English actor\.$/);
		wiki = null;
	});

	it("goes on to Wikipedia when nothing in the Memory Alpha article is near the question", async () => {
		trek = page("France", "France was a European region. It had many kings.");
		wiki = page("List of capitals of France", "The capital of France is Paris.");
		sources = [];
		answers.answer = { reply: "The capital of France is Paris." };
		assert.equal((await run("what is the capital of France")).reply, "The capital of France is Paris.");
		assert.equal(sources.length, 1);
		assert.match(sources[0], /^Question: what is the capital of France\n\nWikipedia, List of capitals of France:\nThe capital of France is Paris\.$/);
		trek = {};
		wiki = null;
	});

	it("says a question of fact nothing answers isn't available, rather than guessing", async () => {
		answers.answer = { reply: "" };
		answers.chat = "Shile harmonics are a kind of subspace frequency.";
		assert.equal((await run("what are shile dharmonics")).reply, "That information is not available.");
	});

	it("says who it is without the model, and talks about itself rather than looking itself up", async () => {
		asked = [];
		assert.equal((await run("who are you")).reply, `I am the computer of the ${config.ship.name}.`);
		assert.equal((await run("what is your name")).reply, `I am the computer of the ${config.ship.name}.`);
		assert.deepEqual(asked, []);
		answers.chat = "I am operating within normal parameters.";
		assert.equal((await run("what is your status")).reply, "I am operating within normal parameters.");
	});

	it("talks through anything else", async () => {
		answers.sort = { kind: "chat", subject: "" };
		answers.chat = "Roses are red.";
		const { reply, events } = await run("write me a poem");
		assert.equal(reply, "Roses are red.");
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
		assert.match(readFileSync(path.join(config.memory.root, config.memory.notes), "utf8"), /the user said: my favourite drink is tea\n$/);
	});
});
