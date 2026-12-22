import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import config from "./config.ts";
import { subscribe } from "./events.ts";
import type { Turn } from "./command.ts";
import { warm } from "./llm.ts";
import { isClassifiedPath, readMemory, tree } from "./memory.ts";
import { controlMusic, playIndex, playMusic, serveTrack } from "./music.ts";
import { respond } from "./pipeline.ts";
import { clearMessages, playMessage } from "./comms.ts";
import { clip, prepareMissions } from "./mission.ts";
import { phrase, prepareVoice } from "./speech.ts";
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

	// comms: play a message, or clear them all
	} else if (key === "POST /api/comms/play") {
		const data = await body(req);
		if (typeof data.id === "number" && playMessage(data.id)) {
			json(res, 200, {});
		} else {
			json(res, 404, { error: "No such message" });
		}
	} else if (key === "POST /api/comms/clear") {
		clearMessages();
		json(res, 200, {});

	// the star chart
	} else if (key === "GET /api/starmap") {
		json(res, 200, chart());

	// memory browser
	} else if (key === "GET /api/memory/tree") {
		json(res, 200, await tree());
	} else if (key === "GET /api/memory/file" && isClassifiedPath(url.searchParams.get("path") ?? "")) {
		json(res, 403, { error: "Classified files cannot be opened in the memory browser" });
	} else if (key === "GET /api/memory/file") {
		send(res, 200, "text/markdown; charset=utf-8", await readMemory(url.searchParams.get("path") ?? ""));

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

// warm the LLM server's cache with the system prompt, reporting rather than crashing when it is not running
function prepare(): void {
	const start = Date.now();
	warm()
		.then(warmed => {
			if (warmed) {
				console.log(`LLM warmed with the system prompt (${((Date.now() - start) / 1000).toFixed(1)}s)`);
			}
		})
		.catch((error: Error) => console.error(`Warm-up failed: ${error.message}`));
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
