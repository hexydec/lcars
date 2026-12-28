import { editDistance } from "../core/words.ts";

// real words near "computer" that are not a mishearing of it
const nearMisses = new Set(["compute", "computed", "computes", "commute", "commuted", "commutes", "compiler", "compilers", "completer"]);

// whether a word, or two run together, is the wake word or a mishearing of it, such as "computers", "commuter" or "compute her"
function isWake(word: string): boolean {
	return word === "computer" || (word.length >= 6 && !nearMisses.has(word) && editDistance(word, "computer") <= 2);
}

// the command after the first wake word said anywhere in a phrase, as when it follows other talk, "" for the wake word alone, or null
// when it was not said
export function wake(transcript: string): string | null {
	const words = [...transcript.matchAll(/[\p{L}']+/gu)].map(match => ({ word: match[0].toLowerCase().replace(/'/g, ""), end: match.index + match[0].length }));
	for (let i = 0; i < words.length; i++) {
		const end = isWake(words[i].word) ? words[i].end
			: i + 1 < words.length && isWake(words[i].word + words[i + 1].word) ? words[i + 1].end
			: null;
		if (end !== null) {
			return transcript.slice(end).replace(/^[\s,.:;!?-]+/, "").trim();
		}
	}
	return null;
}

// the command after a wake word at the start, as typed or said once the computer is already listening, "" for the wake word alone, or
// null when it does not start with one, so "computer" later in the command is kept
export function leadingWake(transcript: string): string | null {
	const match = /^\s*(?:hey\s+)?computer\b[\s,.:;!?]*(.*)$/is.exec(transcript);
	return match ? match[1].trim() : null;
}

const codePattern = /\bauthori[sz](?:ation|e)\b.*$/is;

// whether the user is giving an authorisation code, on its own or with a command, as in "initiate self-destruct, authorisation Picard four seven alpha"
export function hasCode(text: string): boolean {
	return codePattern.test(text);
}

// what was said with the code hidden
export function maskCode(text: string): string {
	return text.replace(codePattern, "authorisation ••••••••");
}
