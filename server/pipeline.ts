import type { ServerResponse } from "node:http";
import { isCodeAttempt } from "./auth.ts";
import { state, setMode } from "./events.ts";
import { answer, authorise, awaitingCode, type Event as AnswerEvent, type Turn } from "./llm.ts";
import { destructCommand, refuse } from "./destruct.ts";
import { appendMemory } from "./memory.ts";
import { quickCommand } from "./quick.ts";
import { simulationCommand } from "./simulation.ts";
import { stardate } from "./prompt.ts";
import { voice } from "./speech.ts";
import { sentenceBreak } from "./spoken.ts";

export type Event =
	| { type: "action"; text: string; direct: boolean }
	| { type: "secret" }
	| { type: "model" }
	| { type: "sentence"; text: string }
	| { type: "audio"; wav: string }
	| { type: "error"; text: string }
	| { type: "done"; reply: string };

// remove Markdown formatting so the reply reads cleanly when spoken
function plain(text: string): string {
	return text
		.replace(/\*\*|__|`/g, "")
		.replace(/^\s*#+\s*/gm, "")
		.replace(/^\s*[-*]\s+/gm, "")
		.trim();
}

// take complete sentences off the front of the buffer
function sentences(buffer: string): { complete: string[]; rest: string } {
	const parts = buffer.split(sentenceBreak);
	return { complete: parts.slice(0, -1), rest: parts.at(-1)! };
}

// record an exchange in the day's log
function log(question: string, reply: string): Promise<string> {
	const now = new Date();
	const time = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
	return appendMemory(`data/logs/${now.toISOString().slice(0, 10)}.md`, `- ${time} Crew: ${question.replace(/\s+/g, " ")} / Computer: ${reply}`);
}

// personal log dictation: each utterance is recorded as said, until the user ends the log
async function* dictate(utterance: string): AsyncGenerator<AnswerEvent> {
	const text = utterance.replace(/^\s*(?:hey\s+)?computer\b[\s,.:;!?]*/i, "").trim();
	if (/^(?:end|stop|close|finish|terminate)\b.*\b(?:log|recording|entry|dictation)\b/i.test(text)) {
		setMode("command");
		yield { type: "text", text: "Personal log closed." };
	} else if (text) {
		const now = new Date();
		const file = `data/logs/personal/${now.toISOString().slice(0, 10)}.md`;
		await appendMemory(file, `- **Stardate ${stardate(now)}, ${now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}** ${text}\n`);
		yield { type: "action", text: `append_memory ${file}`, direct: true };
	}
}

// pick what handles the user's words: the self-destruct command, an authorisation code, the personal log, a quick command, or the language model;
// self-destruct comes first as it can carry its code with it, and codes before the rest so they never reach the personal log or the model;
// while the self-destruct sequence runs, everything else is refused
export function handler(history: Turn[], question: string): AsyncGenerator<AnswerEvent> {
	const destruct = destructCommand(question);
	const quick = quickCommand(question);
	const simulation = simulationCommand(question);
	if (destruct) {
		return destruct();
	} else if (isCodeAttempt(question) || awaitingCode()) {
		return authorise(question);
	} else if (state.destruct !== null) {
		return refuse();
	} else if (state.mode === "dictation") {
		return dictate(question);
	} else if (simulation) {
		return simulation();
	} else if (quick) {
		return quick();
	} else {
		return answer(history, question);
	}
}

// stream an answer as newline-delimited JSON: sentences as they complete, then their audio, in order
export async function respond(res: ServerResponse, history: Turn[], question: string, speak: boolean): Promise<void> {
	res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-cache" });
	const send = (event: Event) => res.write(JSON.stringify(event) + "\n");
	const spoken: string[] = [];
	let audio = Promise.resolve();
	let failure: Error | null = null;
	let buffer = "";
	let logAs = "";

	// queue a sentence: show it now, and voice it once the sentence before it is voiced, as Piper works one at a time
	const say = (raw: string) => {
		const text = plain(raw);
		if (/[\p{L}\p{N}]/u.test(text)) {
			spoken.push(text);
			send({ type: "sentence", text });
			if (speak) {
				audio = audio
					.then(async () => {
						if (!failure && !res.destroyed) {
							send({ type: "audio", wav: (await voice(text)).toString("base64") });
						}
					})
					.catch((error: Error) => {
						failure = error;
					});
			}
		}
	};

	try {
		for await (const event of handler(history, question)) {

			// the browser cancelled the command and hung up: stop working on it
			if (res.destroyed) {
				break;
			} else if (event.type === "action" || event.type === "secret" || event.type === "model") {
				send(event);
			} else if (event.type === "log") {
				logAs = event.question;
			} else {
				const split = sentences(buffer + event.text);
				split.complete.forEach(say);
				buffer = split.rest;
			}
		}
		say(buffer);
		await audio;
		if (failure) {
			throw failure;
		} else {
			const reply = spoken.join(" ") || (logAs ? "Acknowledged." : "");
			send({ type: "done", reply });
			if (logAs) {
				await log(logAs, reply);
			}
		}
	} catch (error) {
		console.error(error);
		send({ type: "error", text: (error as Error).message });
	}

	// let any voicing already under way finish writing before closing
	await audio;
	res.end();
}
