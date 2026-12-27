import { authorised } from "./authorise.ts";
import { channel } from "./channel.ts";
import { hear, type Confirm, type Event, type Turn } from "./command.ts";
import { recognised } from "./commands.ts";
import config from "./config.ts";
import { appendMemory } from "./memory.ts";
import { replyStarted, sayable, voice } from "./speech.ts";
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

// a reply as it is given: carrying out the command, its sentences shown and voiced as they come; waiting for the last of them to be
// voiced; then given whole, failed with the reason, or cancelled by the interface
type Answer =
	| { state: "producing" }
	| { state: "voicing" }
	| { state: "done"; reply: string }
	| { state: "failed"; error: Error }
	| { state: "aborted" };

// the reply's voice: each sentence voiced after the one before it, the last of them given; silent, as when it isn't wanted; or failed,
// with the reason, the sentences after it shown unvoiced
type Voicing = { state: "speaking"; last: Promise<unknown> } | { state: "silent" } | { state: "failed"; error: Error };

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

// an answer as it comes: sentences as they complete, then their audio, in order, until the interface cancels the command, when it
// stops at once, the voicing under way left to finish alone
export async function* respond(history: Turn[], question: string, speak: boolean, signal: AbortSignal): AsyncGenerator<Reply> {
	const replied = replyStarted(),
			replies = channel<Reply>(),
			spoken: string[] = [];
	let answer: Answer = { state: "producing" },
			voicing: Voicing = speak ? { state: "speaking", last: Promise.resolve() } : { state: "silent" },
			buffer = "",
			logAs = "",
			tone: Confirm = null;

	// the voicing under way, finished
	const voiced = () => voicing.state === "speaking" ? voicing.last : Promise.resolve();

	// the one place the reply's voice changes: a sentence voiced once the one before it is, as Piper works one at a time, unless the
	// reply is cancelled, falling silent when the voice fails
	const speakNext = (text: string) => {
		if (voicing.state === "speaking") {
			voicing = {
				state: "speaking",
				last: voicing.last
					.then(() => answer.state === "aborted" || voicing.state === "failed" ? null : voice(text).then(wav => replies.push({ type: "audio", wav })))
					.catch((error: Error) => {
						voicing = { state: "failed", error };
					})
			};
		}
	};

	// show a sentence now and voice it, the first preceded by the tone refusing the request, or confirming the action taken
	const deliver = (raw: string) => {
		const text = plain(raw),
				sound = refusal.test(text) ? "denied" : tone;
		if (sayable.test(text)) {
			if (!spoken.length && sound) {
				replies.push({ type: "confirm", sound });
			}
			spoken.push(text);
			replies.push({ type: "sentence", text });
			speakNext(text);
		}
	};

	// end once the voicing under way finishes, letting the lines held back for the reply be voiced
	const end = () => voiced().then(() => {
		replied();
		replies.close();
	});

	// the one place the reply moves on, until it is done, failed or cancelled: once the command is carried out the rest of the reply
	// is said, and once it is voiced it is given whole and logged, telling the interface of a voice that failed; a failure gives its
	// reason, and cancelling stops giving anything at once
	const change = (next: Answer): void => {
		if (answer.state === "producing" || answer.state === "voicing") {
			answer = next;
			if (next.state === "voicing") {
				deliver(buffer);
				voiced().then(() => change({ state: "done", reply: spoken.join(" ") || (logAs ? "Acknowledged." : "") }));
			} else if (next.state === "done") {
				replies.push({ type: "done", reply: next.reply });
				if (voicing.state === "failed") {
					replies.push({ type: "error", text: voicing.error.message });
				}
				(logAs ? log(logAs, next.reply) : Promise.resolve("")).catch((error: Error) => {
					console.error(error);
					replies.push({ type: "error", text: error.message });
				}).then(end);
			} else if (next.state === "failed") {
				console.error(next.error);
				replies.push({ type: "error", text: next.error.message });
				end();
			} else if (next.state === "aborted") {
				replies.close();
				end();
			}
		}
	};

	// carry out the command, its events given as they come, until the interface cancels it
	const carryOut = async () => {
		for await (const event of handler(history, question)) {
			if (answer.state === "aborted") {
				break;
			} else if (event.type === "action") {
				tone ??= event.confirm;
				replies.push({ type: "action", text: event.text });
			} else if (event.type === "secret" || event.type === "model") {
				replies.push(event);
			} else if (event.type === "log") {
				logAs = event.question;
			} else {
				const split = sentences(buffer + event.text);
				split.complete.forEach(deliver);
				buffer = split.rest;
			}
		}
	};
	signal.addEventListener("abort", () => change({ state: "aborted" }), { once: true });
	carryOut().then(() => change({ state: "voicing" }), (error: Error) => change({ state: "failed", error }));

	// give each event as it comes, until the reply ends, or nothing more once it is cancelled
	for await (const reply of replies.items) {
		if (!signal.aborted) {
			yield reply;
		}
	}
}
