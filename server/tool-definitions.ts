// the tools the language model can call, as it is told about them: a description, the parameters and which are required;
// the home place and the news feeds are passed in, so the training data can vary them without the private settings
type Parameter = {
	type: "string";
	description: string;
};

export type Schema = {
	description: string;
	parameters: Record<string, Parameter>;
	required: string[];
};

export type Definition = {
	type: "function";
	function: {
		name: string;
		description: string;
		parameters: {
			type: "object";
			properties: Record<string, Parameter>;
			required: string[];
		};
	};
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

export function schemas(place: string, feeds: string[]): Record<string, Schema> {
	return {
		list_memory: {
			description: "List the folders and Markdown files in the memory banks, recursively. Read-only areas are marked.",
			parameters: {
				path: { type: "string", description: "Folder relative to the memory root, empty for everything" }
			},
			required: []
		},
		read_memory: {
			description: "Read a Markdown file from the memory banks.",
			parameters: { path: pathParameter },
			required: ["path"]
		},
		write_memory: {
			description: "Create a new Markdown file in the memory banks. Fails if the file already exists. Parent folders are created. Protected areas are refused.",
			parameters: {
				path: writablePathParameter,
				content: { type: "string", description: "The full Markdown content of the new file" }
			},
			required: ["path", "content"]
		},
		edit_memory: {
			description: "Correct or update a file by replacing one exact passage with new text. Use this to change a fact that is already stored. Protected areas are refused.",
			parameters: {
				path: writablePathParameter,
				find: { type: "string", description: "The exact existing text to replace, copied from the file" },
				replace: { type: "string", description: "The new text" }
			},
			required: ["path", "find", "replace"]
		},
		append_memory: {
			description: "Add a new fact to the end of a file in the memory banks, creating it if needed. Use this to remember new information. Protected areas are refused.",
			parameters: {
				path: writablePathParameter,
				content: { type: "string", description: "The Markdown to append" }
			},
			required: ["path", "content"]
		},
		search_memory: {
			description: "Search all memory by meaning: finds the lines most related to the query even when worded differently. Returns path:line: text, best match first.",
			parameters: {
				query: { type: "string", description: "A question or phrase describing what to find, e.g. favourite drink" }
			},
			required: ["query"]
		},
		get_weather: {
			description: `Get the current weather and the forecast for today and tomorrow, in ${place} or another place. Use this for any question about the weather, temperature, rain or wind.`,
			parameters: {
				place: { type: "string", description: `A town or city, only when the user names one. Leave empty for ${place}` }
			},
			required: []
		},
		get_headlines: {
			description: "Get the latest news headlines. Use this for any question about the news or current events.",
			parameters: {
				feed: { type: "string", description: `Which feed to read: ${feeds.join(" or ")}. Defaults to ${feeds[0]}` }
			},
			required: []
		},
		get_daylight: {
			description: `Get sunrise, sunset, hours of daylight and the UV index for today and tomorrow in ${place}, and the phase of the moon.`,
			parameters: {},
			required: []
		},
		get_sea: {
			description: `Get the sea temperature, waves and the next high and low tides off ${place}.`,
			parameters: {},
			required: []
		},
		get_calendar: {
			description: "Get the user's appointments and meetings from their calendar, starting today.",
			parameters: {
				days: { type: "string", description: "How many days to include, from 1 for today only. Defaults to 7" }
			},
			required: []
		},
		calculate: {
			description: "Work out arithmetic exactly, or convert units. Supports + - * / ^, % (percent), ! (factorial), brackets, sqrt, sin, cos, tan (degrees), log, ln, round, pi. Convert by writing e.g. 5 miles to km, or 100 f to c.",
			parameters: {
				expression: { type: "string", description: "The expression, e.g. (12.5 + 3) * 4, 15% * 80, or 3 stone to kg" }
			},
			required: ["expression"]
		},
		wikipedia: {
			description: "Look up a real person, place, event or thing on Wikipedia and get the opening of its article.",
			parameters: {
				query: { type: "string", description: "The subject to look up, e.g. Zefram Cochrane or Paris" }
			},
			required: ["query"]
		},
		set_timer: {
			description: "Set a timer for a duration, or a reminder for a time of day. Give either duration or time.",
			parameters: {
				duration: { type: "string", description: "For a timer: how long, e.g. 5 minutes or 1 hour 30 minutes" },
				time: { type: "string", description: "For a reminder: when, as HH:MM, tomorrow HH:MM, or YYYY-MM-DD HH:MM" },
				label: { type: "string", description: "What it is for, e.g. tea or call the doctor" }
			},
			required: []
		},
		list_timers: {
			description: "List the timers and reminders that are set, with the time remaining.",
			parameters: {},
			required: []
		},
		cancel_timer: {
			description: "Cancel a timer or reminder by its label, or all of them.",
			parameters: {
				label: { type: "string", description: "The label of the timer or reminder, or all" }
			},
			required: ["label"]
		},
		status_report: {
			description: "Run a diagnostic of the computer's own systems: processor, memory, storage, uptime, language models, voice, memory banks and timers. Not for the ship's status, which is given with every request.",
			parameters: {},
			required: []
		},
		locate_crew: {
			description: "Find where crew members are now, from the crew schedule: one person by name or rank, everyone, or who is in a place such as engineering.",
			parameters: {
				query: { type: "string", description: "A crew member's name or rank, a place on the ship, or empty for everyone" }
			},
			required: []
		},
		start_personal_log: {
			description: "Begin recording a personal log. Everything the user says next is recorded word for word until they say end log.",
			parameters: {},
			required: []
		},
		search_music: {
			description: "Search the music library by artist, album or song title.",
			parameters: {
				query: { type: "string", description: "Words from the artist, album or title, e.g. prodigy or destination unknown" }
			},
			required: ["query"]
		},
		play_music: {
			description: "Play music from the library: a song, or every track by an artist or on an album, in order or shuffled.",
			parameters: {
				query: { type: "string", description: "Words from the artist, album or title, e.g. the prodigy or afternoon delight" },
				shuffle: { type: "string", description: "yes to shuffle the tracks" }
			},
			required: ["query"]
		},
		music_control: {
			description: "Control the music player: pause, resume, stop, next, previous, or status to say what is playing.",
			parameters: {
				action: { type: "string", description: "pause, resume, stop, next, previous or status" }
			},
			required: ["action"]
		},
		set_alert: {
			description: "Set the ship's alert condition: red alert, yellow alert, blue alert, or normal to stand down.",
			parameters: {
				level: { type: "string", description: "red, yellow, blue or normal" }
			},
			required: ["level"]
		},
		helm: {
			description: "Give the helm an order: anything that moves, stops or turns the ship, or shows something around it on the main viewer. The reply says what the ship did.",
			parameters: {
				order: { type: "string", description: "course: set a course for the target, engaging if engage is yes, holding position near a station; speed: change speed, engaging if engage is yes; engage: go on the course laid in; stop: all stop; approach: move closer to the target, or the sensor contact when none is given; through: go through the target, such as a wormhole; orbit: enter orbit of the target, or of the planet here; break_orbit; dock: dock at the target, or the nearest station; undock: leave the station the ship is docked at, as for leave Spacedock; turn: turn by degrees; face: turn to face the target; show: put the target on the main viewer, turning the ship to it" },
				target: { type: "string", description: "What the order is for, by name: a system, planet, station, wormhole or sensor contact, e.g. Vulcan, Deep Space 9, the Bajoran wormhole, the nearest starbase, the planet, the class M planet, the star, or planets for as many as fit on the main viewer" },
				speed: { type: "string", description: "e.g. warp 6, maximum warp, full impulse or half impulse. Leave empty for the helm to choose" },
				engage: { type: "string", description: "yes to set off at once" },
				degrees: { type: "string", description: "For turn: how far, positive to port and negative to starboard, 180 to come about" }
			},
			required: ["order"]
		},
		star_chart: {
			description: "Look up a system, planet, station or wormhole on the star charts: where it is, what is there, how far away it is and how long it would take to get there.",
			parameters: {
				place: { type: "string", description: "The place by name, e.g. Vulcan, Deep Space 9 or the nearest starbase" }
			},
			required: ["place"]
		}
	};
}

// tool definitions in the shape the OpenAI-compatible server expects
export function definitionsFor(place: string, feeds: string[]): Definition[] {
	return Object.entries(schemas(place, feeds)).map(([name, schema]) => ({
		type: "function",
		function: {
			name,
			description: schema.description,
			parameters: {
				type: "object",
				properties: schema.parameters,
				required: schema.required
			}
		}
	}));
}
