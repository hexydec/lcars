import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import config from "./config.ts";
import { subscribe } from "./events.ts";
import { embedExamples } from "./examples.ts";
import type { Turn } from "./command.ts";
import { warm } from "./llm.ts";
import { controlMusic, playIndex, playMusic, serveTrack } from "./music.ts";
import { respond } from "./pipeline.ts";
import { clip, missionList, prepareMissions } from "./mission.ts";
import { plan } from "./plan.ts";
import { phrase, prepareVoice } from "./speech.ts";
import { isSettings, listModels, readSettings, saveSettings } from "./setup.ts";
import { release } from "./state.ts";
import { chart } from "./starmap.ts";

const dist = path.resolve(import.meta.dirname, "..", "dist");

const types: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript",
	".css": "text/css",
	".woff2": "font/woff2",
	".woff": "font/woff",
	".mp3": "audio/mpeg",
	".wav": "audio/wav",
	".svg": "image/svg+xml"
};

// read and parse a JSON request body
async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
	const chunks: Buffer[] = [];
	for await (const chunk of req) {
		chunks.push(chunk);
	}
	return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

// check the conversation history sent by the browser
function isHistory(value: unknown): value is Turn[] {
	return Array.isArray(value) && value.every(turn => (turn.role === "user" || turn.role === "assistant") && typeof turn.content === "string");
}

function send(res: ServerResponse, status: number, type: string, content: string | Buffer): void {
	res.writeHead(status, { "Content-Type": type });
	res.end(content);
}

function json(res: ServerResponse, status: number, data: unknown): void {
	send(res, status, "application/json", JSON.stringify(data));
}

// serve the built front end
async function serveStatic(res: ServerResponse, pathname: string): Promise<void> {
	const file = path.join(dist, pathname === "/" ? "index.html" : pathname);
	if (file.startsWith(dist + path.sep)) {
		send(res, 200, types[path.extname(file)] ?? "application/octet-stream", await readFile(file));
	} else {
		send(res, 404, "text/plain", "Not found");
	}
}

// route a request
async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
	const url = new URL(req.url ?? "/", "http://localhost");
	const key = `${req.method} ${url.pathname}`;

	// answer a question, streaming the reply and its speech
	if (key === "POST /api/ask") {
		const data = await body(req);
		if (typeof data.question === "string" && data.question.trim() !== "" && isHistory(data.history) && typeof data.speak === "boolean") {
			await respond(res, data.history.slice(-config.historyLength), data.question, data.speak);
			prepare();
		} else {
			json(res, 400, { error: "Expected question, history and speak" });
		}

	// the user cancelled: drop any request waiting for authorisation
	} else if (key === "POST /api/cancel") {
		release();
		json(res, 200, {});

	// fixed phrases in the computer's voice
	} else if (key === "GET /api/phrase") {
		const wav = phrase(url.searchParams.get("name") ?? "");
		if (wav) {
			send(res, 200, "audio/wav", await wav);
		} else {
			send(res, 404, "text/plain", "Not found");
		}

	// audio clips played in missions
	} else if (key === "GET /api/mission/clip") {
		const name = url.searchParams.get("name") ?? "";
		const audio = await clip(name);
		if (audio) {
			send(res, 200, name.endsWith(".mp3") ? "audio/mpeg" : name.endsWith(".ogg") ? "audio/ogg" : "audio/wav", audio);
		} else {
			send(res, 404, "text/plain", "Not found");
		}

	// the missions there are, for the missions panel
	} else if (key === "GET /api/missions") {
		json(res, 200, await missionList());

	// the star chart, and the ship's decks for its schematic
	} else if (key === "GET /api/starmap") {
		json(res, 200, chart());
	} else if (key === "GET /api/plan") {
		json(res, 200, plan());

	// music: the audio files, and the player's own buttons and search
	} else if (key === "GET /api/music/file") {
		await serveTrack(req, res, url.searchParams.get("path") ?? "");
	} else if (key === "POST /api/music") {
		const data = await body(req);
		if (typeof data.query === "string") {
			json(res, 200, { result: await playMusic(data.query, data.shuffle === true) });
		} else if (typeof data.index === "number") {
			json(res, 200, { result: playIndex(data.index) });
		} else if (typeof data.action === "string") {
			json(res, 200, { result: controlMusic(data.action) });
		} else {
			json(res, 400, { error: "Expected query, index or action" });
		}

	// setup: the saved settings and the models to choose from, and saving them to config.local.json
	} else if (key === "GET /api/setup") {
		const [settings, models] = await Promise.all([readSettings(), listModels()]);
		json(res, 200, { settings, models });
	} else if (key === "POST /api/setup") {
		const data = await body(req);
		if (isSettings(data)) {
			const error = await saveSettings(data);
			json(res, error ? 400 : 200, error ? { error } : {});
		} else {
			json(res, 400, { error: "Expected model, ship, crew and music" });
		}

	// pushed events: timers, reminders, alert condition, personal log mode and the music player
	} else if (key === "GET /api/events") {
		subscribe(res);

	// front end
	} else if (req.method === "GET") {
		await serveStatic(res, decodeURIComponent(url.pathname));
	} else {
		send(res, 404, "text/plain", "Not found");
	}
}

// warm the LLM server's cache with the chat prompt, reporting rather than crashing when it is not running
function prepare(): void {
	const start = Date.now();
	warm()
		.then(warmed => {
			if (warmed) {
				console.log(`LLM warmed with the chat prompt (${((Date.now() - start) / 1000).toFixed(1)}s)`);
			}
		})
		.catch((error: Error) => console.error(`Warm-up failed: ${error.message}`));

	// embed the commands' examples, so the first command the phrase tree doesn't know is recognised as quickly as the rest
	embedExamples()
		.then(index => console.log(`Command examples embedded (${Object.keys(index.vectors).length})`))
		.catch((error: Error) => console.error(`Embedding the command examples failed: ${error.message}`));
}

createServer((req, res) => {
	route(req, res).catch((error: Error) => {
		console.error(error);
		json(res, 500, { error: error.message });
	});
}).listen(config.port, "127.0.0.1", () => {
	console.log(`Computer core online at http://127.0.0.1:${config.port}`);
	prepare();
	prepareVoice().then(prepareMissions).catch((error: Error) => console.error(`Voicing stock phrases failed: ${error.message}`));
});
