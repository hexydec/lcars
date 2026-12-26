import { replies } from "./command.ts";
import config from "./config.ts";
import { handOver, heardIn, structured } from "./entities.ts";
import { trekArticles, wikipediaArticles, type Article } from "./info.ts";
import { appendMemory } from "./memory.ts";
import { cosine, embed, recall } from "./search.ts";

// finding out about something asked: what the memory banks recall of it, then Memory Alpha, the Star Trek wiki, then Wikipedia, each
// summarised by the language model into an answer, or nothing when none answers it; for a command that can't find what it was asked for, and for questions no command takes

// what the summary of a source gives: the reply answering the question, named so as "answer" draws a bare word from the model
const answerSchema = {
	type: "object",
	properties: { reply: { type: "string" } },
	required: ["reply"],
	additionalProperties: false
};

// worked examples of answering from a source, about made-up things so they can't be given as answers, as the small model copies an example
// written into its instructions
const examples: [string, object][] = [
	["Question: what was the capital of Zorvan\n\nZorvan:\nZorvan was a planet with two moons. The capital of Zorvan was Kell, on its northern coast.", { reply: "The capital of Zorvan was Kell." }],
	["Question: who was Tam Oren\n\nTam Oren:\nTam Oren was a Bajoran poet of the 22nd century. Her verses were read across the sector.", { reply: "Tam Oren was a Bajoran poet of the 22nd century." }]
];

// an answer to a question from a source, in a sentence or two, or null when there is none; the source is only ever what was found near
// the question, as the small model answers from whatever it is given
function summarise(question: string, source: string, text: string): Promise<string | null> {
	const system = "You are the computer of a Starfleet starship, and the Star Trek universe is your reality. Answer the question from the source text alone, in one or two plain sentences that say what was asked. Speak of Star Trek people, places and technology as real: leave out that they are fictional, and leave out actors, episodes and how it was made unless the question asks about them.";
	return structured<{ reply: string }>(config.llm.model, system, `Question: ${question}\n\n${source}:\n${text}`, answerSchema, examples)
		.then(found => found.reply.trim() || null);
}

// say why a source couldn't be searched, and go on as if it had nothing
function failed(source: string): (error: Error) => null {
	return error => {
		console.error(`Looking in ${source} failed: ${error.message}`);
		return null;
	};
}

// an answer to a question from what the memory banks recall for it, or for words of its own, or null when they hold none
function fromMemory(question: string, query: string = question): Promise<string | null> {
	return recall(query).then(recalled => recalled.length ? summarise(question, "Memory banks", recalled.join("\n\n")) : null);
}

// whether an article is named what was asked about, as "Latinum" is for "latinum", leaving out a leading "the" and punctuation, and a
// qualifier such as "(android)" too when asked
function named(title: string, subject: string, qualified: boolean = false): boolean {
	const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/^(?:the|a|an) /, "");
	return plain(qualified ? title.replace(/\s*\(.*\)$/, "") : title) === plain(subject);
}

// sentences that speak of Star Trek as made up or acted
const outOfUniverse = /\b(?:fictional|franchise|played by|portrayed by|actor|actress)\b/i;

// a Wikipedia article about Star Trek without its sentences that speak of it as made up or acted, so the small model can't repeat them;
// any other article whole, as an actor's is about acting
function inUniverse(article: Article): Article {
	return /\bstar trek\b/i.test(article.sentences.join(" ")) ? { title: article.title, sentences: article.sentences.filter(sentence => !outOfUniverse.test(sentence)) } : article;
}

// the article that answers the question best: the one named what was asked about, as its opening says what it is, before one named so
// only with its qualifier, as "Worf" is before "Worf (Colonel)", or else the one whose first sentence, saying what it is about, is nearest;
// only first sentences are compared, as each sentence embedded takes a tenth of a second
function choose(question: string, subject: string, articles: Article[]): Promise<{ article: Article; titled: boolean } | null> {
	const titled = articles.find(article => named(article.title, subject)) ?? articles.find(article => named(article.title, subject, true));
	return titled || articles.length < 2
		? Promise.resolve(titled ?? articles[0] ? { article: titled ?? articles[0], titled: Boolean(titled) } : null)
		: embed([question, ...articles.map(article => article.sentences[0])]).then(([target, ...vectors]) => {
			const scores = vectors.map(vector => cosine(target, vector));
			return { article: articles[scores.indexOf(Math.max(...scores))], titled: false };
		});
}

// the sentences nearest the question, in the order they were written, from the article that answers it best, when it is named what was
// asked about or its nearest sentence is near enough; or null when none is
function nearest(question: string, subject: string, articles: Article[]): Promise<{ title: string; text: string } | null> {
	return choose(question, subject, articles.filter(article => article.sentences.length)).then(chosen => chosen
		? embed([question, ...chosen.article.sentences]).then(([target, ...vectors]) => {
			const ranked = vectors.map((vector, i) => ({ i, score: cosine(target, vector) })).sort((a, b) => b.score - a.score);
			return chosen.titled || ranked[0].score >= config.search.articleScore
				? { title: chosen.article.title, text: ranked.slice(0, config.search.articleSentences).sort((a, b) => a.i - b.i).map(({ i }) => chosen.article.sentences[i]).join(" ") }
				: null;
		})
		: null);
}

// an answer to a question about a subject from a wiki's articles that best match it, summarised from the sentences nearest the question,
// or null when there are none or none is near enough
function fromWiki(source: string, find: (query: string) => Promise<Article[]>, question: string, subject: string): Promise<string | null> {
	return find(subject)
		.then(articles => nearest(question, subject, articles))
		.then(chosen => chosen ? summarise(question, `${source}, ${chosen.title}`, chosen.text) : null);
}

// an answer to a question about a subject, from the memory banks, then the Star Trek universe in Memory Alpha, then the real world in
// Wikipedia, or null when none has one or can be reached
export function findOut(question: string, subject: string): Promise<string | null> {
	return fromMemory(question)
		.catch(failed("the memory banks"))
		.then(found => found ?? (subject ? fromWiki("Memory Alpha", trekArticles, question, subject).catch(failed("Memory Alpha")) : null))
		.then(found => found ?? (subject ? fromWiki("Wikipedia", query => wikipediaArticles(query).then(articles => articles.map(inUniverse)), question, subject).catch(failed("Wikipedia")) : null));
}

// what a question asks about, in the words it was said in, found by the small model, or "" when it can't be
function subjectOf(text: string): Promise<string> {
	const system = "Give the subject the question asks about: the person, place or thing, copied in the words it was said in.",
			schema = { type: "object", properties: { subject: { type: "string" } }, required: ["subject"], additionalProperties: false };
	return structured<{ subject: unknown }>(config.llm.extractModel, system, text, schema)
		.then(found => heardIn(text, typeof found.subject === "string" ? found.subject : ""))
		.catch(failed("what was asked about"))
		.then(subject => subject ?? "");
}

// looking up what a command couldn't find, as a place that isn't on the star chart: the subject is what the command found, or else what
// the small model finds, then it is searched for and the answer summarised
handOver("look_up", (said, entities) => {
	const given = Object.values(entities).find(Boolean);
	return (given ? Promise.resolve(given) : subjectOf(said.text)).then(subject => findOut(said.text, subject));
});

// taking a note, "remember my favourite drink is tea", kept in the notes file for the memory banks to recall; and what the memory banks
// hold about something, "what do you remember about the captain"
export const memoryHandlers = replies({
	write_memory: {
		parse: ({ rest }) => ({ fact: rest }),
		ready: ({ fact }) => Boolean(fact),
		act: ({ fact }) => reply => {
			if (fact) {
				return appendMemory(config.memory.notes, `- ${new Date().toISOString().slice(0, 10)}, the user said: ${fact}`).then(() => {
					reply.push("Noted.");
				});
			} else {
				reply.push("Please specify what to remember.");
			}
		}
	},
	search_memory: {
		parse: ({ rest }) => ({ subject: rest.replace(/^(?:about|for|on) /, "") }),
		ready: ({ subject }) => Boolean(subject),
		act: ({ subject }) => reply => (subject ? fromMemory(`What is on record about ${subject}?`, subject) : Promise.resolve(null)).then(found => {
			reply.push(found ?? (subject ? `Nothing about ${subject} is on record.` : "Please specify what to search for."));
		})
	}
});
