import { replies } from "./command.ts";
import config from "./config.ts";
import { handOver } from "./entities.ts";
import { trekArticles, wikipediaArticles, type Article } from "./info.ts";
import { appendMemory } from "./memory.ts";
import { cosine, embed, recallLines } from "./search.ts";
import { bare } from "./words.ts";

// finding out about something asked: what the memory banks recall of it, then Memory Alpha, the Star Trek wiki, then Wikipedia, each
// answered by the lines or sentences nearest the question as they were written, or nothing when none answers it; for a command that
// can't find what it was asked for, and for questions no command takes

// say why a source couldn't be searched, and go on as if it had nothing
function failed(source: string): (error: Error) => null {
	return error => {
		console.error(`Looking in ${source} failed: ${error.message}`);
		return null;
	};
}

// an answer to a question from the lines the memory banks recall for it, or null when they hold none
function fromMemory(query: string): Promise<string | null> {
	return recallLines(query).then(recalled => recalled.length ? recalled.map(line => /[.!?]$/.test(line) ? line : `${line}.`).join(" ") : null);
}

// whether an article is named what was asked about, as "Latinum" is for "latinum", leaving out a leading "the" and punctuation, and a
// qualifier such as "(android)" too when asked
function named(title: string, subject: string, qualified: boolean = false): boolean {
	const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/^(?:the|a|an) /, "");
	return plain(qualified ? title.replace(/\s*\(.*\)$/, "") : title) === plain(subject);
}

// sentences that speak of Star Trek as made up or acted
const outOfUniverse = /\b(?:fictional|franchise|played by|portrayed by|actor|actress)\b/i;

// a Wikipedia article about Star Trek without its sentences that speak of it as made up or acted, so they aren't read out;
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

// an answer to a question about a subject from a wiki's articles that best match it, in the sentences nearest the question, or null when
// there are none or none is near enough
function fromWiki(find: (query: string) => Promise<Article[]>, question: string, subject: string): Promise<string | null> {
	return find(subject)
		.then(articles => nearest(question, subject, articles))
		.then(chosen => chosen?.text ?? null);
}

// an answer to a question about a subject, from the memory banks, then the Star Trek universe in Memory Alpha, then the real world in
// Wikipedia, or null when none has one or can be reached
export function findOut(question: string, subject: string): Promise<string | null> {
	return fromMemory(question)
		.catch(failed("the memory banks"))
		.then(found => found ?? (subject ? fromWiki(trekArticles, question, subject).catch(failed("Memory Alpha")) : null))
		.then(found => found ?? (subject ? fromWiki(query => wikipediaArticles(query).then(articles => articles.map(inUniverse)), question, subject).catch(failed("Wikipedia")) : null));
}

// the words of a question before what it asks about, such as "what is the" or "tell me about"
const asking = /^(?:(?:what|who|where|when|which|how)(?: (?:is|are|was|were|does|do|did|much|many|old|big|far|long|tall))?|tell me(?: about)?|do you know(?: about)?|whats|whos|wheres|explain|define|describe)(?: (?:the|a|an))?\b/;

// what a question asks about, as the words after those asking it, or "" when nothing follows them
export function subjectOf(text: string): string {
	return bare(text).replace(asking, "").trim();
}

// looking up what a command couldn't find, as a place that isn't on the star chart: the subject is what the command found, or else the
// words after those asking the question, then it is searched for
handOver("look_up", (said, entities) => findOut(said.text, Object.values(entities).find(Boolean) ?? subjectOf(said.text)));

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
		act: ({ subject }) => reply => (subject ? fromMemory(subject) : Promise.resolve(null)).then(found => {
			reply.push(found ?? (subject ? `Nothing about ${subject} is on record.` : "Please specify what to search for."));
		})
	}
});
