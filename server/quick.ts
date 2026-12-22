import { locked } from "./auth.ts";
import config from "./config.ts";
import { isCrew, locate } from "./crew.ts";
import { setCondition, setShields, type Condition } from "./events.ts";
import { findPlace, forecast, home } from "./info.ts";
import { withhold, type Event } from "./llm.ts";
import { controlMusic, musicPlayer, playMusic } from "./music.ts";
import { statusReport } from "./status.ts";

type Command = {
	tool: string;
	run: () => string | Promise<string>;
};

// the longest a quick command can be, as longer requests need the model to understand them
const maxWords = 6;
const questions = /^(?:what|why|how|when|who|where|which|is|are|was|do|does|did|can|could|should|would|will|tell|explain)\b/;

// music player words, checked in order: the action wanted, and the words showing it is about the music
const musicActions: [RegExp, string][] = [
	[/\bpause\b/, "pause"],
	[/\b(?:resume|unpause|continue|carry on|restart)\b|^play$/, "resume"],
	[/\b(?:next|skip|forward)\b/, "next"],
	[/\b(?:previous|back|last)\b/, "previous"],
	[/\b(?:stop|end|off|halt|silence|kill)\b/, "stop"]
];
const musicWords = /\b(?:music|audio|song|track|playing|playback|tune)\b/;

const colours: Record<string, Condition> = { red: "red", yellow: "yellow", blue: "blue" };

// the only words a quick weather request may hold before any place, so that anything more specific, such as "will it rain at the weekend", goes to the model
const weatherWords = new Set(["what", "whats", "s", "is", "how", "weather", "forecast", "today", "todays", "tomorrow", "tomorrows", "now", "currently", "current", "like", "going", "to", "be", "for", "it", "gonna", "will", "tell", "me", "give", "outside", "out", "there"]);

// a weather request with an optional place after "in", and an optional day at the end
const weatherPattern = /^(.*?)(?: in ((?:(?!today\b|tomorrow\b|now\b)\S+ ?)+?))?(?: (today|tomorrow|now))?$/u;

// a play request, with an optional shuffle at the end
const playPattern = /^(play|shuffle|put on)\s+(?:me\s+)?(.+?)(\s+(?:on shuffle|shuffled|at random|in random order|randomly))?$/i;

// the words of a command alone: no wake word, politeness or punctuation
export function bare(text: string): string {
	return text.toLowerCase()
		.replace(/^\W*(?:hey\s+)?computer\b/, "")
		.replace(/['’]/g, "")
		.replace(/[^\p{L}\p{N}\s]/gu, " ")
		.replace(/\b(?:please|the|a|this|that)\b/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

// alert commands, such as "red alert", "go to yellow alert" or "stand down red alert": standing down is checked first, as it can name the alert too
function alertCommand(words: string): Command | null {
	const colour = /\b(red|yellow|blue) alert\b/.exec(words)?.[1];
	if (/\b(?:stand down|all clear|condition green)\b/.test(words) || (/\balert\b/.test(words) && /\b(?:cancel|stop|end|off|disengage|clear|deactivate|belay)\b/.test(words))) {
		return { tool: "set_alert", run: () => setCondition("normal") };
	} else if (colour) {
		return { tool: "set_alert", run: () => setCondition(colours[colour]) };
	}
	return null;
}

// music commands: only while music is queued, and either naming the music or a single word such as "pause"
function musicCommand(words: string): Command | null {
	const action = musicActions.find(([pattern]) => pattern.test(words))?.[1];
	if (action && musicPlayer().queue.length > 0 && (musicWords.test(words) || !words.includes(" "))) {
		return { tool: "music_control", run: () => controlMusic(action) };
	}
	return null;
}

// simple weather requests: now and today, or tomorrow, at home or in a named place, such as "what's the weather like in Paris tomorrow"
function weatherCommand(words: string): Command | null {
	const [, request = "", place = "", when = ""] = weatherPattern.exec(words) ?? [];
	if (/\b(?:weather|forecast)\b/.test(request) && request.split(" ").every(word => weatherWords.has(word))) {
		return {
			tool: "get_weather",
			run: async () => {
				const found = place ? await findPlace(place) : home;
				if (found) {
					const weather = await forecast(found);
					return /\btomorrows?\b/.test(`${request} ${when}`) ? weather.tomorrow : `${weather.now} ${weather.today}`;
				}
				return `Unable to locate ${place}.`;
			}
		};
	}
	return null;
}

// a status report: "status report", "system status", "systems report", "report status", and "systems data", as "status" is often heard
function statusCommand(words: string): Command | null {
	if (/^(?:(?:full|system|systems|computer|ship|ships) )?status(?: report)?$|^(?:system|systems|ship|ships) (?:report|data)$|^report status$/.test(words)) {
		return { tool: "status_report", run: () => statusReport() };
	}
	return null;
}

// where crew members are: "where is the captain", "who is on the bridge", "where is everyone";
// "who is" asks after a place, as "who is the captain" asks who they are, which the model answers
function crewCommand(words: string): Command | null {
	const [, asked = "", query = ""] = /^(where|who)(?: is| are|s) (.+)$/.exec(words) ?? [];
	const found = query && (asked === "where" || !isCrew(query)) ? locate(query) : null;
	if (found) {
		return { tool: "locate_crew", run: () => found };
	}
	return null;
}

// shields: "raise shields", "shields up", "lower the shields", "drop shields"
function shieldsCommand(words: string): Command | null {
	const raise = /^(?:raise|activate|energise|energize|engage) shields$|^shields (?:up|on)$/.test(words);
	const lower = /^(?:lower|drop|deactivate|disengage) shields$|^shields (?:down|off)$/.test(words);
	if (raise || lower) {
		return { tool: "shields", run: () => setShields(raise) };
	}
	return null;
}

// play music: "play the prodigy", "shuffle drum and bass", "play some music", "play destination unknown on shuffle"
function playCommand(question: string): Command | null {
	const text = question
		.replace(/^\W*(?:hey\s+)?computer\b\W*/i, "")
		.replace(/\bplease\b/gi, "")
		.replace(/[.!?,]+$/, "")
		.replace(/\s+/g, " ")
		.trim();
	const match = playPattern.exec(text);
	if (match) {
		const shuffle = match[1].toLowerCase() === "shuffle" || match[3] !== undefined;
		return { tool: "play_music", run: () => playMusic(match[2], shuffle) };
	}
	return null;
}

// short commands carried out without the language model, as they are quicker and a small model can claim to do them without doing them
export function quickCommand(question: string): (() => AsyncGenerator<Event>) | null {
	const words = bare(question);
	const short = words.split(" ").length <= maxWords && !questions.test(words);
	const command = weatherCommand(words) ?? crewCommand(words) ?? playCommand(question) ?? (short ? alertCommand(words) ?? shieldsCommand(words) ?? statusCommand(words) ?? musicCommand(words) : null);
	if (command) {
		const run = async function* (): AsyncGenerator<Event> {
			yield { type: "log", question };
			yield { type: "action", text: command.tool, direct: true };
			yield { type: "text", text: await command.run() };
		};

		// restricted commands wait for the authorisation code, unless access is locked
		return async function* () {
			if (!config.auth.tools.includes(command.tool)) {
				yield* run();
			} else if (locked()) {
				yield { type: "log", question };
				yield { type: "text", text: "Authorisation failed. Restricted access is locked." };
			} else {
				yield* withhold(question, run);
			}
		};
	}
	return null;
}
