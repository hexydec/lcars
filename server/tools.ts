import { calculate } from "./calculate.ts";
import { locate } from "./crew.ts";
import config from "./config.ts";
import { setCondition, setMode, type Condition } from "./events.ts";
import { getCalendar, getDaylight, getHeadlines, getSea, getWeather, wikipedia } from "./info.ts";
import { appendMemory, editMemory, listMemory, readMemory, writeMemory } from "./memory.ts";
import { controlMusic, playMusic, searchMusic } from "./music.ts";
import { searchMemory } from "./search.ts";
import { statusReport } from "./status.ts";
import { cancelTimer, listTimers, setTimer } from "./timers.ts";

const conditions: Record<string, Condition> = { red: "red", yellow: "yellow", blue: "blue", normal: "normal", green: "normal", off: "normal", cancel: "normal" };

// the set_alert tool: change the ship's alert condition
function setAlert(level: string): Promise<string> {
	const condition = conditions[level.trim().toLowerCase()];
	if (condition) {
		return Promise.resolve(setCondition(condition));
	}
	throw new Error(`Unknown alert level ${level}. Use red, yellow, blue or normal`);
}

type Parameter = {
	type: "string";
	description: string;
};

type Tool = {
	description: string;
	parameters: Record<string, Parameter>;
	required: string[];
	run: (args: Record<string, string>) => Promise<string>;

	// the result is the whole reply, spoken as it is without asking the model to word it
	direct?: boolean;
};

const pathParameter: Parameter = {
	type: "string",
	description: "Path relative to the memory root, e.g. data/personal/preferences.md or core/ship/specifications.md"
};

// writes only ever go to data/, as core/ is read-only
const writablePathParameter: Parameter = {
	type: "string",
	description: "Path of the file to change, which must start with data/, e.g. data/personal/preferences.md or data/crew/riker.md"
};

const tools: Record<string, Tool> = {
	list_memory: {
		description: "List the folders and Markdown files in the memory banks, recursively. Read-only areas are marked.",
		parameters: {
			path: { type: "string", description: "Folder relative to the memory root, empty for everything" }
		},
		required: [],
		run: args => listMemory(args.path ?? "")
	},
	read_memory: {
		description: "Read a Markdown file from the memory banks.",
		parameters: { path: pathParameter },
		required: ["path"],
		run: args => readMemory(args.path)
	},
	write_memory: {
		description: "Create a new Markdown file in the memory banks. Fails if the file already exists. Parent folders are created. Protected areas are refused.",
		parameters: {
			path: writablePathParameter,
			content: { type: "string", description: "The full Markdown content of the new file" }
		},
		required: ["path", "content"],
		run: args => writeMemory(args.path, args.content)
	},
	edit_memory: {
		description: "Correct or update a file by replacing one exact passage with new text. Use this to change a fact that is already stored. Protected areas are refused.",
		parameters: {
			path: writablePathParameter,
			find: { type: "string", description: "The exact existing text to replace, copied from the file" },
			replace: { type: "string", description: "The new text" }
		},
		required: ["path", "find", "replace"],
		run: args => editMemory(args.path, args.find, args.replace)
	},
	append_memory: {
		description: "Add a new fact to the end of a file in the memory banks, creating it if needed. Use this to remember new information. Protected areas are refused.",
		parameters: {
			path: writablePathParameter,
			content: { type: "string", description: "The Markdown to append" }
		},
		required: ["path", "content"],
		run: args => appendMemory(args.path, args.content)
	},
	search_memory: {
		description: "Search all memory by meaning: finds the lines most related to the query even when worded differently. Returns path:line: text, best match first.",
		parameters: {
			query: { type: "string", description: "A question or phrase describing what to find, e.g. favourite drink" }
		},
		required: ["query"],
		run: args => searchMemory(args.query)
	},
	get_weather: {
		description: `Get the current weather and the forecast for today and tomorrow, in ${config.weather.place} or another place. Use this for any question about the weather, temperature, rain or wind.`,
		parameters: {
			place: { type: "string", description: `A town or city, only when the user names one. Leave empty for ${config.weather.place}` }
		},
		required: [],
		run: args => getWeather(args.place ?? "")
	},
	get_headlines: {
		description: "Get the latest news headlines. Use this for any question about the news or current events.",
		parameters: {
			feed: { type: "string", description: `Which feed to read: ${Object.keys(config.news.feeds).join(" or ")}. Defaults to ${Object.keys(config.news.feeds)[0]}` }
		},
		required: [],
		run: args => getHeadlines(args.feed || Object.keys(config.news.feeds)[0], config.news.count)
	},
	get_daylight: {
		description: `Get sunrise, sunset, hours of daylight and the UV index for today and tomorrow in ${config.weather.place}, and the phase of the moon.`,
		parameters: {},
		required: [],
		run: () => getDaylight()
	},
	get_sea: {
		description: `Get the sea temperature, waves and the next high and low tides off ${config.weather.place}.`,
		parameters: {},
		required: [],
		run: () => getSea()
	},
	get_calendar: {
		description: "Get the user's appointments and meetings from their calendar, starting today.",
		parameters: {
			days: { type: "string", description: "How many days to include, from 1 for today only. Defaults to 7" }
		},
		required: [],
		run: args => getCalendar(Math.min(Math.max(Math.round(Number(args.days) || config.calendar.days), 1), 31))
	},
	calculate: {
		description: "Work out arithmetic exactly, or convert units. Supports + - * / ^, % (percent), ! (factorial), brackets, sqrt, sin, cos, tan (degrees), log, ln, round, pi. Convert by writing e.g. 5 miles to km, or 100 f to c.",
		parameters: {
			expression: { type: "string", description: "The expression, e.g. (12.5 + 3) * 4, 15% * 80, or 3 stone to kg" }
		},
		required: ["expression"],
		run: args => Promise.resolve(calculate(args.expression))
	},
	wikipedia: {
		description: "Look up a real person, place, event or thing on Wikipedia and get the opening of its article.",
		parameters: {
			query: { type: "string", description: "The subject to look up, e.g. Zefram Cochrane or Paris" }
		},
		required: ["query"],
		run: args => wikipedia(args.query)
	},
	set_timer: {
		description: "Set a timer for a duration, or a reminder for a time of day. Give either duration or time.",
		parameters: {
			duration: { type: "string", description: "For a timer: how long, e.g. 5 minutes or 1 hour 30 minutes" },
			time: { type: "string", description: "For a reminder: when, as HH:MM, tomorrow HH:MM, or YYYY-MM-DD HH:MM" },
			label: { type: "string", description: "What it is for, e.g. tea or call the doctor" }
		},
		required: [],
		run: args => setTimer(args),
		direct: true
	},
	list_timers: {
		description: "List the timers and reminders that are set, with the time remaining.",
		parameters: {},
		required: [],
		run: () => listTimers()
	},
	cancel_timer: {
		description: "Cancel a timer or reminder by its label, or all of them.",
		parameters: {
			label: { type: "string", description: "The label of the timer or reminder, or all" }
		},
		required: ["label"],
		run: args => cancelTimer(args.label),
		direct: true
	},
	status_report: {
		description: "Report the condition of the computer's own systems: processor, memory, storage, uptime, language models, voice, memory banks and timers.",
		parameters: {},
		required: [],
		direct: true,
		run: () => statusReport()
	},
	locate_crew: {
		description: "Find where crew members are now, from the crew schedule: one person by name or rank, everyone, or who is in a place such as engineering.",
		parameters: {
			query: { type: "string", description: "A crew member's name or rank, a place on the ship, or empty for everyone" }
		},
		required: [],
		direct: true,
		run: ({ query = "" }) => Promise.resolve(locate(query) ?? `No crew member or place called ${query} is on the crew schedule.`)
	},
	start_personal_log: {
		description: "Begin recording a personal log. Everything the user says next is recorded word for word until they say end log.",
		parameters: {},
		required: [],
		run: () => {
			setMode("dictation");
			return Promise.resolve("Recording.");
		},
		direct: true
	},
	search_music: {
		description: "Search the music library by artist, album or song title.",
		parameters: {
			query: { type: "string", description: "Words from the artist, album or title, e.g. prodigy or destination unknown" }
		},
		required: ["query"],
		run: args => searchMusic(args.query)
	},
	play_music: {
		description: "Play music from the library: a song, or every track by an artist or on an album, in order or shuffled.",
		parameters: {
			query: { type: "string", description: "Words from the artist, album or title, e.g. the prodigy or afternoon delight" },
			shuffle: { type: "string", description: "yes to shuffle the tracks" }
		},
		required: ["query"],
		run: args => playMusic(args.query, /^(yes|true)$/i.test(args.shuffle ?? "")),
		direct: true
	},
	music_control: {
		description: "Control the music player: pause, resume, stop, next, previous, or status to say what is playing.",
		parameters: {
			action: { type: "string", description: "pause, resume, stop, next, previous or status" }
		},
		required: ["action"],
		run: args => Promise.resolve(controlMusic(args.action)),
		direct: true
	},
	set_alert: {
		description: "Set the ship's alert condition: red alert, yellow alert, blue alert, or normal to stand down.",
		parameters: {
			level: { type: "string", description: "red, yellow, blue or normal" }
		},
		required: ["level"],
		run: args => setAlert(args.level),
		direct: true
	}
};

// tool definitions in the shape Ollama expects
export const definitions = Object.entries(tools).map(([name, tool]) => ({
	type: "function",
	function: {
		name,
		description: tool.description,
		parameters: {
			type: "object",
			properties: tool.parameters,
			required: tool.required
		}
	}
}));

export function isDirect(name: string): boolean {
	return Object.hasOwn(tools, name) && tools[name].direct === true;
}

// run a tool call from the model, returning the result or the error as text for the model to read
export async function runTool(name: string, args: Record<string, unknown>): Promise<string> {
	const tool = Object.hasOwn(tools, name) ? tools[name] : null;
	const missing = tool ? tool.required.filter(key => typeof args[key] !== "string") : [];
	if (!tool) {
		return `Error: unknown tool ${name}`;
	} else if (missing.length) {
		return `Error: missing string argument ${missing.join(", ")}`;
	} else {
		const strings = Object.fromEntries(Object.entries(args).map(([key, value]) => [key, String(value)]));
		try {
			return await tool.run(strings);
		} catch (error) {
			return `Error: ${(error as Error).message}`;
		}
	}
}
