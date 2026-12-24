import { changeAlert } from "./alert.ts";
import { calculate } from "./calculate.ts";
import { locate } from "./crew.ts";
import config from "./config.ts";
import { setMode, type Condition } from "./state.ts";
import { getCalendar, getDaylight, getHeadlines, getSea, getWeather, wikipedia } from "./info.ts";
import { appendMemory, editMemory, listMemory, readMemory, writeMemory } from "./memory.ts";
import { controlMusic, playMusic, searchMusic } from "./music.ts";
import { searchMemory } from "./search.ts";
import { about, allStop, approachPlace, breakOrbit, dock, face, goThrough, helm, lookUp, orbit, setCourse, show, speedOf, turnBy, undock } from "./ship/navigation.ts";
import { update } from "./ship/view.ts";
import { statusReport } from "./status.ts";
import { cancelTimer, listTimers, setTimer } from "./timers.ts";
import { definitionsFor, schemas } from "./tool-definitions.ts";
import { bare } from "./words.ts";

const conditions: Record<string, Condition> = { red: "red", yellow: "yellow", blue: "blue", normal: "normal", green: "normal", off: "normal", cancel: "normal" };

// the set_alert tool: change the ship's alert condition
function setAlert(level: string): Promise<string> {
	const condition = conditions[level.trim().toLowerCase()];
	if (condition) {
		return Promise.resolve(changeAlert(condition));
	}
	throw new Error(`Unknown alert level ${level}. Use red, yellow, blue or normal`);
}

// the helm tool: carry out an order with the same navigation as the spoken orders, then show the ship as it now is
function steer(args: Record<string, string>): Promise<string> {
	const reply: string[] = [],
			target = bare(args.target ?? ""),
			speed = args.speed ? speedOf(bare(args.speed)) : null,
			engage = /^(?:yes|true)$/i.test(args.engage ?? ""),
			degrees = Number(args.degrees),
			orders: Record<string, () => void> = {
				course: () => setCourse(target, speed, engage, reply),
				speed: () => helm(null, speed, engage, reply),
				engage: () => helm(null, speed, true, reply),
				stop: () => allStop(reply),
				approach: () => approachPlace(target || null, speed, reply),
				through: () => goThrough(target, speed, engage, reply),
				orbit: () => orbit(target || null, reply),
				break_orbit: () => breakOrbit(reply),
				dock: () => dock(target || null, reply),
				undock: () => undock(target || null, reply),
				turn: () => turnBy(degrees, reply),
				face: () => face(target, reply),
				show: () => show(target, reply)
			},
			name = args.order.trim().toLowerCase();

	// an order it doesn't know, or one without what it needs, is sent back to the model
	if (!Object.hasOwn(orders, name)) {
		throw new Error(`Unknown order ${args.order}. Use ${Object.keys(orders).join(", ")}`);
	} else if (["course", "through", "face", "show"].includes(name) && !target) {
		throw new Error(`The ${name} order needs a target`);
	} else if (name === "turn" && (!Number.isFinite(degrees) || !degrees)) {
		throw new Error("The turn order needs degrees, positive to port or negative to starboard");
	} else {
		orders[name]();
		update();
		return Promise.resolve(reply.join(" "));
	}
}

// the star_chart tool: what the charts say about a place
function chartLookup(name: string): Promise<string> {
	const place = lookUp(bare(name));
	return Promise.resolve(place ? about(place) : `${name} is not on the star charts.`);
}

// how each tool is carried out, and whether its result is the whole reply, spoken as it is without asking the model to word it
type Runner = {
	run: (args: Record<string, string>) => Promise<string>;
	direct?: boolean;
};

const runners: Record<string, Runner> = {
	list_memory: {
		run: args => listMemory(args.path ?? "")
	},
	read_memory: {
		run: args => readMemory(args.path)
	},
	write_memory: {
		run: args => writeMemory(args.path, args.content)
	},
	edit_memory: {
		run: args => editMemory(args.path, args.find, args.replace)
	},
	append_memory: {
		run: args => appendMemory(args.path, args.content)
	},
	search_memory: {
		run: args => searchMemory(args.query)
	},
	get_weather: {
		run: args => getWeather(args.place ?? "")
	},
	get_headlines: {
		run: args => getHeadlines(args.feed || Object.keys(config.news.feeds)[0], config.news.count)
	},
	get_daylight: {
		run: () => getDaylight()
	},
	get_sea: {
		run: () => getSea()
	},
	get_calendar: {
		run: args => getCalendar(Math.min(Math.max(Math.round(Number(args.days) || config.calendar.days), 1), 31))
	},
	calculate: {
		run: args => Promise.resolve(calculate(args.expression))
	},
	wikipedia: {
		run: args => wikipedia(args.query)
	},
	set_timer: {
		run: args => setTimer(args),
		direct: true
	},
	list_timers: {
		run: () => listTimers()
	},
	cancel_timer: {
		run: args => cancelTimer(args.label),
		direct: true
	},
	status_report: {
		direct: true,
		run: () => statusReport()
	},
	locate_crew: {
		direct: true,
		run: ({ query = "" }) => Promise.resolve(locate(query) ?? `No crew member or place called ${query} is aboard.`)
	},
	start_personal_log: {
		run: () => {
			setMode("dictation");
			return Promise.resolve("Recording.");
		},
		direct: true
	},
	search_music: {
		run: args => searchMusic(args.query)
	},
	play_music: {
		run: args => playMusic(args.query, /^(yes|true)$/i.test(args.shuffle ?? "")),
		direct: true
	},
	music_control: {
		run: args => Promise.resolve(controlMusic(args.action)),
		direct: true
	},
	set_alert: {
		run: args => setAlert(args.level),
		direct: true
	},
	helm: {
		run: steer,
		direct: true
	},
	star_chart: {
		run: args => chartLookup(args.place)
	}
};

const tools = schemas(config.weather.place, Object.keys(config.news.feeds));

// tool definitions in the shape the OpenAI-compatible server expects
export const definitions = definitionsFor(config.weather.place, Object.keys(config.news.feeds));

export function isDirect(name: string): boolean {
	return Object.hasOwn(runners, name) && runners[name].direct === true;
}

// whether a tool writes to the memory banks
export function changesMemory(name: string): boolean {
	return ["write_memory", "append_memory", "edit_memory"].includes(name);
}

// run a tool call from the model, returning the result or the error as text for the model to read
export async function runTool(name: string, args: Record<string, unknown>): Promise<string> {
	const tool = Object.hasOwn(runners, name) ? { ...tools[name], ...runners[name] } : null;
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
