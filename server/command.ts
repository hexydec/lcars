import { bare } from "./words.ts";

export type Turn = {
	role: "user" | "assistant";
	content: string;
};

// how an action is confirmed before the reply: the beep of a command carried out, the self-destruct klaxon, or nothing
export type Confirm = "executed" | "klaxon" | null;

// what carrying out a command gives, in order: what to log it as, the actions taken and the words of the reply,
// with notice when the reply asks for the authorisation code or comes from the language model
export type Event =
	| { type: "log"; question: string }
	| { type: "action"; text: string; confirm: Confirm }
	| { type: "text"; text: string }
	| { type: "secret" }
	| { type: "model" };

// what was said: the command as given and as bare words, the code given after "authorisation", or null when the word was not said,
// and the conversation so far; the code is kept apart, so it is never logged, matched as a command or sent to the language model
export type Said = { text: string; words: string; code: string | null; history: Turn[] };

// carrying out a command, as it streams its events
export type Run = () => AsyncGenerator<Event>;

// a command: its name, shown with the reply and listed in the config when it needs the authorisation code,
// and what it does with what was said, or null when what was said is not for it
export type Command = { name: string; match: (said: Said) => Run | null };

// a reply in words, added to by a command as it is carried out
export type Act = (reply: string[]) => void | Promise<void>;

// a command as the phrase tree reached it: what was said, the words each keyword along the way matched, what follows them, and the
// words each placeholder matched by its name, such as the place in "where is Vulcan"
export type Heard = { said: Said; path: string[]; rest: string; named: Record<string, string> };

// carrying out a command the phrase tree reached
export type Handler = (heard: Heard) => Run;

const codeWord = /\bauthori[sz](?:ation|e)\b/i;

// hear a command, splitting off any authorisation code
export function hear(input: string, history: Turn[] = []): Said {
	const at = input.search(codeWord);
	const text = (at < 0 ? input : input.slice(0, at)).replace(/[\s,.;:]+$/, "").trim();
	const code = at < 0 ? null : input.slice(at).replace(codeWord, "").trim();
	return { text, words: bare(text), code, history };
}

// a reply in words carried out: logged as what was said, shown by the command's name, with the reply spoken
function spoken(name: string, said: Said, act: Act): Run {
	return async function* () {
		const reply: string[] = [];
		yield { type: "log", question: said.text };
		yield { type: "action", text: name, confirm: "executed" };
		await act(reply);
		yield { type: "text", text: reply.join(" ") || "Acknowledged." };
	};
}

// a command that replies in words: logged as what was said, shown by its name, with the reply spoken
export function command(name: string, match: (said: Said) => Act | null): Command {
	return {
		name,
		match: said => {
			const act = match(said);
			return act && spoken(name, said, act);
		}
	};
}

// commands the phrase tree reaches that reply in words, by name, each logged as what was said, shown by its name, with the reply spoken
export function replies(acts: Record<string, (heard: Heard) => Act>): Record<string, Handler> {
	return Object.fromEntries(Object.entries(acts).map(([name, act]) => [name, (heard: Heard) => spoken(name, heard.said, act(heard))]));
}

// a reply given without logging or naming a command, such as a refusal
export function say(text: string): Run {
	return async function* () {
		yield { type: "text", text };
	};
}
