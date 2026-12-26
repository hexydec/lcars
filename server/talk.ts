import { cosine, embed } from "./search.ts";

// talking with someone a mission brings in, such as a people met for the first time, who reply only with stock lines: what is said
// without a courtesy offends them, and otherwise it is sorted by the nearest of the mission's example phrases, by embedding, as an
// apology, an offence of some kind, meeting one of their requests, or none of these; each offence angers them more, with a stock line
// for its kind at their outrage, and they hear nothing more until they are given an apology; while calm, they make their requests in
// turn, until all are met and they agree, or they are offended too often and end the talks

// someone a mission talks with: who replies, and in what voice, how many offences they take before ending the talks, the courtesies one
// of which must be said, as words or phrases, their replies to what is said without one, by their outrage, phrases that apologise, that
// are none of these things, and that offend them, by the kind of offence, with their replies to each, by their outrage; their requests,
// in turn; their replies when something is not an answer, when an apology is accepted, both before their request again, and while
// they wait for one, by their outrage; and the fewest and most seconds their replies take, while calm and while offended
export type Talk = {
	from: string;
	voice?: string;
	patience: number;
	delays: { calm: [number, number]; angry: [number, number] };
	courtesies: string[];
	discourteous: string[];
	apologies: string[];
	neutral: string[];
	offences: Record<string, { phrases: string[]; replies: string[] }>;
	requests: Request[];
	unanswered: string;
	forgiven: string;
	waiting: string[];
};

// something they ask for: what they ask, phrases that meet it, and their thanks once it is
type Request = { ask: string; met: string[]; thanks: string };

// how the talks stand: how many times they have been offended, whether they wait for an apology, and how many of their requests are met
export type Standing = { outrage: number; offended: boolean; met: number };

// how the talks stand before anything is said
export const opening: Standing = { outrage: 0, offended: false, met: 0 };

// how what was said is taken
type Taken = { kind: "discourteous" } | { kind: "apology" } | { kind: "offence"; offence: string } | { kind: "request"; request: number } | { kind: "neutral" };

// the example phrases embedded so far, as a mission's don't change
const known = new Map<string, number[]>();

// whether one of the courtesies was said, in the words as they were said, as the simplified words leave out "please"
function courteous(talk: Talk, heard: string): boolean {
	return new RegExp(`\\b(?:${talk.courtesies.join("|")})\\b`, "i").test(heard);
}

// how what was said is taken: as the example phrase nearest it, embedded with any phrases not yet known
function triage(talk: Talk, said: string): Promise<Taken> {
	const phrases: { taken: Taken; text: string }[] = [
				...talk.apologies.map(text => ({ taken: { kind: "apology" } as const, text })),
				...talk.neutral.map(text => ({ taken: { kind: "neutral" } as const, text })),
				...Object.entries(talk.offences).flatMap(([offence, given]) => given.phrases.map(text => ({ taken: { kind: "offence", offence } as const, text }))),
				...talk.requests.flatMap((request, i) => request.met.map(text => ({ taken: { kind: "request", request: i } as const, text })))
			],
			missing = phrases.map(item => item.text).filter(text => !known.has(text));
	return embed([said, ...missing]).then(([target, ...vectors]) => {
		missing.forEach((text, i) => known.set(text, vectors[i]));
		const scores = phrases.map(item => cosine(target, known.get(item.text)!));
		return phrases[scores.indexOf(Math.max(...scores))].taken;
	});
}

// lines said one after the other
function join(...lines: string[]): string {
	return lines.filter(Boolean).join(" ");
}

// a stock line for their outrage, the last for any outrage beyond the lines given
function atOutrage(lines: string[], outrage: number): string {
	return lines[Math.min(outrage, lines.length) - 1];
}

// their reply to how what was said was taken, and how the talks stand after it
function reply(talk: Talk, taken: Taken, standing: Standing): { reply: string; standing: Standing } {
	const ask = talk.requests[standing.met]?.ask ?? "";
	if (taken.kind === "discourteous" || taken.kind === "offence") {
		const outrage = standing.outrage + 1;
		return { reply: atOutrage(taken.kind === "offence" ? talk.offences[taken.offence].replies : talk.discourteous, outrage), standing: { ...standing, outrage, offended: true } };
	} else if (standing.offended) {
		return taken.kind === "apology"
			? { reply: join(talk.forgiven, ask), standing: { ...standing, offended: false } }
			: { reply: atOutrage(talk.waiting, standing.outrage), standing };
	} else if (taken.kind === "request" && taken.request === standing.met) {
		return { reply: join(talk.requests[standing.met].thanks, talk.requests[standing.met + 1]?.ask ?? ""), standing: { ...standing, met: standing.met + 1 } };
	} else {
		return { reply: join(talk.unanswered, ask), standing };
	}
}

// their reply to what was said, in the simplified words, judged on its courtesy by the words as they were said, how the talks stand
// after it, whether they have ended: agreed once every request is met, or refused once they have been offended too often, and how many
// seconds it takes to come, by whether they are offended
export function respond(talk: Talk, said: string, heard: string, standing: Standing): Promise<{ reply: string; standing: Standing; ended: "agreed" | "refused" | null; delay: number }> {
	return (courteous(talk, heard) ? triage(talk, said) : Promise.resolve<Taken>({ kind: "discourteous" })).then(taken => {
		const found = reply(talk, taken, standing),
				[least, most] = talk.delays[found.standing.offended ? "angry" : "calm"];
		return { ...found, ended: found.standing.met === talk.requests.length ? "agreed" : found.standing.outrage >= talk.patience ? "refused" : null, delay: least + Math.random() * (most - least) };
	});
}

// every reply they can give, to voice ahead of time
export function stockReplies(talk: Talk): string[] {
	return [
		...talk.discourteous,
		...Object.values(talk.offences).flatMap(offence => offence.replies),
		...talk.waiting,
		...talk.requests.flatMap((request, i) => [join(talk.forgiven, request.ask), join(talk.unanswered, request.ask), join(request.thanks, talk.requests[i + 1]?.ask ?? "")])
	];
}
