import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { normalise } from "../../server/auth.ts";
import type { Example } from "./build.ts";

// a check that no private detail reached the training data: the private settings in config.local.json, the words listed in
// training/private-terms.txt, and the authorisation code, found by hashing every run of words as the server hashes a code;
// a hit is reported by its number only, so the private term is never printed

type LocalConfig = {
	auth: { codeHashes: string[] };
	weather: { place: string; latitude: number; longitude: number };
	calendar: { url: string };
	music: { root: string };
	piper: { pronounce: Record<string, string> };
};

const root = path.resolve(import.meta.dirname, "..", "..");

function terms(): string[] {
	const local = JSON.parse(readFileSync(path.join(root, "config.local.json"), "utf8")) as LocalConfig;
	const listed = readFileSync(path.join(root, "training", "private-terms.txt"), "utf8").split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith("#"));
	return [
		local.weather.place,
		local.weather.latitude.toFixed(3),
		local.weather.longitude.toFixed(3),
		local.calendar.url,
		local.music.root,
		...Object.entries(local.piper.pronounce).flat(),
		...listed
	].filter((term, i, all) => term.length > 2 && all.indexOf(term) === i);
}

function codeHashes(): Set<string> {
	const local = JSON.parse(readFileSync(path.join(root, "config.local.json"), "utf8")) as LocalConfig;
	return new Set(local.auth.codeHashes);
}

function pattern(term: string): RegExp {
	return new RegExp(`(?<![a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`, "i");
}

// whether any run of up to ten words hashes to the authorisation code
function holdsCode(text: string, hashes: Set<string>): boolean {
	const words = normalise(text);
	for (let start = 0; start < words.length; start++) {
		for (let end = start + 1; end <= Math.min(words.length, start + 10); end++) {
			if (hashes.has(createHash("sha256").update(words.slice(start, end).join("")).digest("hex"))) {
				return true;
			}
		}
	}
	return false;
}

// the problems found, as lines that name the example and the term's number but never the term
export function privacyProblems(examples: Example[]): string[] {
	const patterns = terms().map(pattern);
	const hashes = codeHashes();
	const problems: string[] = [];

	// each distinct line is hashed once, as most lines repeat across the examples
	const checked = new Map<string, boolean>();
	const lineHoldsCode = (line: string) => {
		if (!checked.has(line)) {
			checked.set(line, holdsCode(line, hashes));
		}
		return checked.get(line)!;
	};
	examples.forEach((example, i) => {
		const text = JSON.stringify(example);
		patterns.forEach((term, n) => {
			if (term.test(text)) {
				problems.push(`Example ${i} (${example.category}) holds private term ${n + 1}`);
			}
		});
		if (example.messages.some(message => message.content.split("\n").some(lineHoldsCode))) {
			problems.push(`Example ${i} (${example.category}) holds the authorisation code`);
		}
	});
	return problems;
}
