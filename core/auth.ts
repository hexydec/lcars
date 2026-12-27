
import config from "./config.ts";

export type Outcome = "granted" | "rejected" | "locked";

const numbers: Record<string, number> = {
	zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
	ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
	twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90
};

// words said before the code itself, such as "computer, authorisation code ..."
const preamble = new Set(["computer", "command", "authorisation", "authorization", "authorise", "authorize", "code", "my", "is"]);

// the value of a number word or a run of digits
function number(word: string): number | null {
	return Object.hasOwn(numbers, word) ? numbers[word] : /^\d+$/.test(word) ? Number(word) : null;
}

// how much can still be added to a number: 300 takes up to 99 more, 380 or eighty up to 9, anything else none
function room(value: number): number {
	return value >= 100 && value % 100 === 0 ? 99 : value >= 20 && value % 10 === 0 ? 9 : 0;
}

// words speech recognition gives for "eight" when it follows another number, as in "three a six"
const misheardEight = new Set(["a", "ate"]);

// turn runs of spoken numbers into digits, in words, digits or a mix of both:
// "four eight two", "four eighty two", "four hundred and eighty two" and "4 hundred and 82" all give 482,
// as do the mishearings "four a two" and "four hundred and eight two", where the "-ty" was lost
function digits(words: string[]): string[] {
	const output: string[] = [];
	let current: number | null = null;
	let open = 0;
	const close = () => {
		if (current !== null) {
			output.push(String(current));
			current = null;
		}
	};
	for (const [i, word] of words.entries()) {
		const heard: number | null = number(word) ?? (current !== null && misheardEight.has(word) ? 8 : null);
		const next = number(words[i + 1] ?? "");

		// a single digit straight after "hundred" and before another single digit is a tens word that lost its "-ty"
		const value: number | null = heard !== null && open === 99 && heard >= 2 && heard < 10 && next !== null && next < 10 ? heard * 10 : heard;
		if (word === "hundred" && current !== null) {
			current *= 100;
			open = 99;
		} else if (word === "and" && current !== null && open) {
			continue;
		} else if (value !== null) {
			if (current !== null && value <= open) {
				current += value;
				open = open === 99 ? room(value) : 0;
			} else {
				close();
				current = value;
				open = room(value);
			}
		} else {
			close();
			output.push(word);
		}
	}
	close();
	return output;
}

// reduce a spoken or typed code to its words in lower case, with numbers as digits, so punctuation and number words do not matter
export function normalise(text: string): string[] {
	const words = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
	while (words.length && preamble.has(words[0])) {
		words.shift();
	}
	return digits(words);
}

// the codes to try for what was said: all of it, and without its first word, which speech recognition may mishear or drop when it is a name
export function candidates(text: string): string[] {
	const words = normalise(text);
	return [words.join(""), words.slice(1).join("")];
}

let lockedUntil = 0;
let failures = 0;

export function locked(): boolean {
	return Date.now() < lockedUntil;
}

// the SHA-256 hash of some text, in hexadecimal, as the accepted codes are stored
export function hash(text: string): Promise<string> {
	return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(digest => [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join(""));
}

// check an authorisation code against the stored hash, refusing while locked and locking access after too many failures
export function check(text: string): Promise<Outcome> {
	return Promise.all(candidates(text).map(hash)).then(hashes => {
		if (locked()) {
			return "locked";
		} else if (hashes.some(found => config.auth.codeHashes.includes(found))) {
			failures = 0;
			return "granted";
		} else if (++failures >= config.auth.attempts) {
			failures = 0;
			lockedUntil = Date.now() + config.auth.lockoutMinutes * 60000;
			return "locked";
		} else {
			return "rejected";
		}
	});
}
