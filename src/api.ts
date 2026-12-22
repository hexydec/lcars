export type Turn = {
	role: "user" | "assistant";
	content: string;
};

export type AnswerEvent =
	| { type: "action"; text: string; direct: boolean }
	| { type: "secret" }
	| { type: "model" }
	| { type: "sentence"; text: string }
	| { type: "audio"; wav: string }
	| { type: "error"; text: string }
	| { type: "done"; reply: string };

export type Condition = "normal" | "yellow" | "red" | "blue";
export type Mode = "command" | "dictation";

export type Track = {
	path: string;
	title: string;
	album: string;
	artist: string;
};

export type Player = {
	queue: Track[];
	index: number;
	status: "playing" | "paused" | "stopped";
};

export type PushEvent =
	| { type: "condition"; condition: Condition }
	| { type: "mode"; mode: Mode }
	| { type: "alert"; kind: "timer" | "reminder"; text: string; wav: string | null }
	| { type: "music"; player: Player }
	| { type: "destruct"; remaining: number | null; detonated: boolean }
	| { type: "shields"; raised: boolean }
	| { type: "simulation"; title: string | null; values: Record<string, number | boolean | string>; screen: Screen | null }
	| { type: "speech"; text: string; wav: string; sound: string | null; voice: string | null; clip: string | null };

// what the main viewer shows in a simulation: its scene's layers, such as "stars+planet", and magnification
export type Screen = { scene: string; magnify: number };

export type MemoryNode = {
	name: string;
	path: string;
	type: "dir" | "file";
	protected: boolean;
	children?: MemoryNode[];
};

export async function request(url: string, init?: RequestInit): Promise<Response> {
	const response = await fetch(url, init);
	if (response.ok) {
		return response;
	}
	throw new Error((await response.json()).error);
}

// ask a question, yielding each event of the streamed answer as it arrives
export async function* ask(question: string, history: Turn[], speak: boolean, signal: AbortSignal): AsyncGenerator<AnswerEvent> {
	const response = await request("/api/ask", {
		method: "POST",
		signal,
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ question, history, speak })
	});
	let buffer = "";
	for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
		buffer += chunk;
		const lines = buffer.split("\n");
		buffer = lines.pop()!;
		for (const line of lines) {
			yield JSON.parse(line);
		}
	}
}

// tell the computer core the user cancelled, dropping any request waiting for authorisation
export async function cancelRequest(): Promise<void> {
	await request("/api/cancel", { method: "POST" });
}

export async function memoryTree(): Promise<MemoryNode[]> {
	return (await request("/api/memory/tree")).json();
}

export async function memoryFile(path: string): Promise<string> {
	return (await request("/api/memory/file?path=" + encodeURIComponent(path))).text();
}

// receive events pushed by the computer core, reconnecting automatically when it restarts
export function listen(onEvent: (event: PushEvent) => void): void {
	new EventSource("/api/events").addEventListener("message", message => onEvent(JSON.parse(message.data)));
}

// send a command to the music player: a search to play, a queue position, or an action such as pause
export async function music(command: { query: string; shuffle: boolean } | { index: number } | { action: string }): Promise<string> {
	return (await (await request("/api/music", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(command)
	})).json()).result;
}
