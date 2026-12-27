import { authorised } from "./authorise.ts";
import { hear, type Confirm, type Event, type Turn } from "./command.ts";
import { recognised } from "./commands.ts";
import config from "./config.ts";
import { appendMemory } from "./memory.ts";
import { replyStarted, voice } from "./speech.ts";
import { sentenceBreak } from "./spoken.ts";

// what the interface is given as the reply comes: the actions taken, notice that the code is wanted or that the model is working,
// the tone confirming or refusing the request, the sentences of the reply and their audio as WAV, and the whole reply at the end
export type Reply =
	| { type: "action"; text: string }
	| { type: "secret" }
	| { type: "model" }
	| { type: "confirm"; sound: Exclude<Confirm, null> | "denied" }
	| { type: "sentence"; text: string }
	| { type: "audio"; wav: ArrayBuffer }
	| { type: "error"; text: string }
	| { type: "done"; reply: string };

// replies that refuse or reject a request
const refusal = /^(?:Unable to comply|Authorisation (?:code rejected|failed)|Unable to locate|No place called|There is no|That information is not available)/;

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

// carry out what was said, restricted commands waiting for the authorisation code
export async function* handler(history: Turn[], question: string): AsyncGenerator<Event> {
	const said = hear(question, history),
			{ name, run } = await recognised(said);
	yield* config.auth.commands.includes(name) ? authorised(said.code, said.text, run) : run();
}

// an answer as it comes: sentences as they complete, then their audio, in order, until the interface stops asking for it, as when the
// command is cancelled
export async function* respond(history: Turn[], question: string, speak: boolean, signal: AbortSignal): AsyncGenerator<Reply> {
	const replied = replyStarted();
	const waiting: Reply[] = [];
	let wake: (() => void) | null = null;
	const send = (event: Reply) => {
		waiting.push(event);
		wake?.();
	};
	const spoken: string[] = [];
	let audio = Promise.resolve();
	let failure: Error | null = null;
	let buffer = "";
	let logAs = "";

	// how the first action taken is confirmed, once the reply shows the request was not refused
	let tone: Confirm = null;

	// queue a sentence: show it now, and voice it once the sentence before it is voiced, as Piper works one at a time;
	// the first is preceded by the tone refusing the request, or confirming the action taken
	const say = (raw: string) => {
		const text = plain(raw);
		const sound = refusal.test(text) ? "denied" : tone;
		if (/[\p{L}\p{N}]/u.test(text)) {
			if (!spoken.length && sound) {
				send({ type: "confirm", sound });
			}
			spoken.push(text);
			send({ type: "sentence", text });
			if (speak) {
				audio = audio
					.then(async () => {
						if (!failure && !signal.aborted) {
							send({ type: "audio", wav: await voice(text) });
						}
					})
					.catch((error: Error) => {
						failure = error;
					});
			}
		}
	};

	// carry out the command, its events waiting to be given while the reply is voiced
	let finished = false;
	const carryOut = async () => {
		try {
			for await (const event of handler(history, question)) {

				// the interface cancelled the command: stop working on it
				if (signal.aborted) {
					break;
				} else if (event.type === "action") {
					tone ??= event.confirm;
					send({ type: "action", text: event.text });
				} else if (event.type === "secret" || event.type === "model") {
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

		// let any voicing already under way finish before ending, then voice what is waiting to be said later
		await audio;
		replied();
		finished = true;
		wake?.();
	};
	const work = carryOut();

	// give each event as it comes, until the work is done and nothing is left waiting, or at once on cancelling, the work left to end alone
	signal.addEventListener("abort", () => wake?.(), { once: true });
	while (!signal.aborted && (!finished || waiting.length)) {
		if (waiting.length) {
			yield waiting.shift()!;
		} else {
			await new Promise<void>(resolve => wake = resolve);
			wake = null;
		}
	}
	if (!signal.aborted) {
		await work;
	}
}
