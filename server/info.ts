import ical, { type ParameterValue } from "node-ical";
import type { Day, Icon, Part, Readings } from "../shared/weather.ts";
import { command } from "./command.ts";
import config from "./config.ts";
import { broadcast } from "./events.ts";
import { setViewer } from "./ship/view.ts";

type Forecast = {
	current: {
		temperature_2m: number;
		apparent_temperature: number;
		weather_code: number;
		wind_speed_10m: number;
		wind_direction_10m: number;
	};
	daily: {
		weather_code: number[];
		temperature_2m_max: number[];
		temperature_2m_min: number[];
		precipitation_probability_max: number[];
	};
};

// WMO weather codes as spoken descriptions, with the icon each is shown with
const conditions: Record<number, [string, Icon]> = {
	0: ["clear sky", "clear"], 1: ["mainly clear", "partly"], 2: ["partly cloudy", "partly"], 3: ["overcast", "cloudy"],
	45: ["fog", "fog"], 48: ["freezing fog", "fog"],
	51: ["light drizzle", "drizzle"], 53: ["drizzle", "drizzle"], 55: ["heavy drizzle", "drizzle"], 56: ["freezing drizzle", "drizzle"], 57: ["heavy freezing drizzle", "drizzle"],
	61: ["light rain", "rain"], 63: ["rain", "rain"], 65: ["heavy rain", "rain"], 66: ["freezing rain", "rain"], 67: ["heavy freezing rain", "rain"],
	71: ["light snow", "snow"], 73: ["snow", "snow"], 75: ["heavy snow", "snow"], 77: ["snow grains", "snow"],
	80: ["light showers", "rain"], 81: ["showers", "rain"], 82: ["violent showers", "rain"], 85: ["snow showers", "snow"], 86: ["heavy snow showers", "snow"],
	95: ["thunderstorms", "thunder"], 96: ["thunderstorms with hail", "thunder"], 99: ["thunderstorms with heavy hail", "thunder"]
};

// the conditions a weather code describes, and their icon
function describe(code: number): { condition: string; icon: Icon } {
	const [condition, icon] = conditions[code] ?? ["unknown conditions", "cloudy"];
	return { condition, icon };
}

const compass = ["north", "north east", "east", "south east", "south", "south west", "west", "north west"];

// fetch from an outside service, giving up after a few seconds so the computer is not left waiting
async function fetchText(url: string): Promise<string> {
	const response = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { "User-Agent": config.userAgent } });
	if (response.ok) {
		return response.text();
	}
	throw new Error(`${new URL(url).host} returned ${response.status}`);
}

export type Place = {
	name: string;
	latitude: number;
	longitude: number;
};

// the configured home location
export const home: Place = { name: config.weather.place, latitude: config.weather.latitude, longitude: config.weather.longitude };

// look up a place by name, the most populous match first
export async function findPlace(name: string): Promise<Place | null> {
	const { results }: { results?: Place[] } = JSON.parse(await fetchText(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=${encodeURIComponent(name)}`));
	return results?.[0] ?? null;
}

// current conditions and the forecast for today and tomorrow at a place
export async function readings({ name: place, latitude, longitude }: Place = home): Promise<Readings> {
	const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&timezone=auto&forecast_days=2`
		+ "&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m"
		+ "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max";
	const { current, daily }: Forecast = JSON.parse(await fetchText(url));
	const day = (i: number): Day => ({
		...describe(daily.weather_code[i]),
		high: Math.round(daily.temperature_2m_max[i]),
		low: Math.round(daily.temperature_2m_min[i]),
		rain: daily.precipitation_probability_max[i]
	});
	return {
		place,
		now: {
			...describe(current.weather_code),
			temperature: Math.round(current.temperature_2m),
			feels: Math.round(current.apparent_temperature),
			wind: Math.round(current.wind_speed_10m),
			from: compass[Math.round(current.wind_direction_10m / 45) % 8]
		},
		today: day(0),
		tomorrow: day(1)
	};
}

// the parts of the weather at a place as spoken sentences, in the order they are read, put up on the main viewer to be shown as
// they are read
export async function forecast(place: Place, parts: Part[]): Promise<string[]> {
	const found = await readings(place),
			{ now } = found,
			day = ({ condition, high, low, rain }: Day, name: string) => `${name} in ${found.place}: ${condition}, high ${high} degrees, low ${low} degrees, ${rain} percent chance of rain.`,
			sentences: Record<Part, string> = {
				now: `${found.place} now: ${now.condition}, ${now.temperature} degrees Celsius, feels like ${now.feels}, wind ${now.wind} kilometres per hour from the ${now.from}.`,
				today: day(found.today, "Today"),
				tomorrow: day(found.tomorrow, "Tomorrow")
			};
	setViewer(true);
	broadcast({ type: "weather", readings: found, parts });
	broadcast({ type: "panel", panel: "viewscreen" });
	return parts.map(part => sentences[part]);
}

// the get_weather tool: everything, one line each, for home or a named place
export async function getWeather(name: string = ""): Promise<string> {
	const place = name ? await findPlace(name) : home;
	if (place) {
		return (await forecast(place, ["now", "today", "tomorrow"])).join("\n");
	}
	return `No place called ${name} was found.`;
}

// decode the entities and CDATA wrappers RSS titles use
function decode(text: string): string {
	return text
		.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1")
		.replace(/&#(\d+);/g, (match, code) => String.fromCharCode(Number(code)))
		.replace(/&quot;/g, "\"")
		.replace(/&apos;|&#39;/g, "'")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&amp;/g, "&")
		.trim();
}

// the latest headlines from one of the configured RSS feeds
export async function getHeadlines(feed: string, count: number): Promise<string> {
	const feeds: Record<string, string> = config.news.feeds;
	if (Object.hasOwn(feeds, feed)) {
		const xml = await fetchText(feeds[feed]);
		const titles = [...xml.matchAll(/<item\b[\s\S]*?<title>([\s\S]*?)<\/title>/g)].map(match => decode(match[1]));
		return titles.slice(0, count).map((title, i) => `${i + 1}. ${title}`).join("\n") || "The feed has no headlines.";
	}
	return `Unknown feed ${feed}. Available feeds: ${Object.keys(feeds).join(", ")}`;
}

type Daylight = {
	daily: {
		sunrise: string[];
		sunset: string[];
		daylight_duration: number[];
		uv_index_max: number[];
	};
};

type Marine = {
	current: {
		time: string;
		sea_surface_temperature: number | null;
		wave_height: number | null;
		wave_direction: number | null;
		wave_period: number | null;
	};
	hourly: {
		time: string[];
		sea_level_height_msl: (number | null)[];
	};
};

// the clock time of a local ISO date and time, such as 08:10
function clock(iso: string): string {
	return iso.slice(11, 16);
}

function duration(seconds: number): string {
	const total = Math.round(seconds / 60);
	const hours = Math.floor(total / 60);
	const minutes = total % 60;
	return `${hours} hours ${minutes} minutes`;
}

// the moon's phase from its age in the 29.53 day cycle since a known new moon
export function moonPhase(date: Date = new Date()): string {
	const month = 29.530588853;
	const age = ((date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000 % month + month) % month;
	const names = ["new moon", "waxing crescent", "first quarter", "waxing gibbous", "full moon", "waning gibbous", "last quarter", "waning crescent"];
	const illumination = Math.round((1 - Math.cos(2 * Math.PI * age / month)) / 2 * 100);
	return `${names[Math.round(age / month * 8) % 8]}, ${illumination} percent illuminated`;
}

// sunrise, sunset, length of day and UV for today and tomorrow, and the moon
export async function getDaylight(): Promise<string> {
	const { latitude, longitude, place } = config.weather;
	const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&timezone=auto&forecast_days=2`
		+ "&daily=sunrise,sunset,daylight_duration,uv_index_max";
	const { daily }: Daylight = JSON.parse(await fetchText(url));
	const day = (i: number, name: string) => `${name} in ${place}: sunrise ${clock(daily.sunrise[i])}, sunset ${clock(daily.sunset[i])}, ${duration(daily.daylight_duration[i])} of daylight, UV index up to ${Math.round(daily.uv_index_max[i])}.`;
	return [day(0, "Today"), day(1, "Tomorrow"), `Moon: ${moonPhase()}.`].join("\n");
}

// high and low tides from the hourly sea level, timed between the hours by fitting a curve through each turning point
function tides(times: string[], levels: (number | null)[], after: string): string[] {
	const found: string[] = [];
	for (let i = 1; i < levels.length - 1; i++) {
		const [before, level, next] = [levels[i - 1], levels[i], levels[i + 1]];
		if (before !== null && level !== null && next !== null && times[i] >= after) {
			const high = level > before && level >= next;
			const low = level < before && level <= next;
			if (high || low) {
				const offset = (before - next) / (2 * (before - 2 * level + next));
				const time = new Date(Date.parse(times[i] + "Z") + offset * 3600000).toISOString();
				found.push(`${high ? "high" : "low"} tide at ${clock(time)}${times[i].slice(0, 10) === after.slice(0, 10) ? "" : " tomorrow"}`);
			}
		}
	}
	return found.slice(0, 4);
}

// sea temperature, waves and the next tides off the configured place
export async function getSea(): Promise<string> {
	const { latitude, longitude, place } = config.weather;
	const url = `https://marine-api.open-meteo.com/v1/marine?latitude=${latitude}&longitude=${longitude}&timezone=auto&forecast_days=2`
		+ "&current=sea_surface_temperature,wave_height,wave_direction,wave_period&hourly=sea_level_height_msl";
	const { current, hourly }: Marine = JSON.parse(await fetchText(url));
	const lines = [`Sea off ${place}:`];
	if (current.sea_surface_temperature !== null) {
		lines.push(`water temperature ${Math.round(current.sea_surface_temperature)} degrees Celsius.`);
	}
	if (current.wave_height !== null && current.wave_period !== null && current.wave_direction !== null) {
		lines.push(`Waves ${current.wave_height.toFixed(1)} metres every ${Math.round(current.wave_period)} seconds from the ${compass[Math.round(current.wave_direction / 45) % 8]}.`);
	}
	const next = tides(hourly.time, hourly.sea_level_height_msl, current.time);
	if (next.length) {
		lines.push(`Next ${next.join(", ")} (approximate).`);
	}
	return lines.join(" ");
}

// the opening sentences of the Wikipedia article that best matches a query
export async function wikipedia(query: string): Promise<string> {
	const search = `${config.wikipedia.url}/w/api.php?action=query&list=search&srlimit=1&srprop=&format=json&srsearch=${encodeURIComponent(query)}`;
	const { query: result }: { query: { search: { title: string }[] } } = JSON.parse(await fetchText(search));
	if (result.search.length) {
		const title = result.search[0].title;
		const summary: { type: string; extract: string } = JSON.parse(await fetchText(`${config.wikipedia.url}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`));
		const sentences = summary.extract.replace(/:?\n+/g, ". ").match(/[^.!?]+[.!?]+(?:\s|$)/g) ?? [summary.extract];
		const note = summary.type === "disambiguation" ? " (This title has several meanings; ask the user which one they mean.)" : "";
		return `Wikipedia, ${title}: ${sentences.slice(0, config.wikipedia.sentences).join("").trim()}${note}`;
	}
	return `Wikipedia has no article matching ${query}.`;
}

function text(value: ParameterValue | undefined): string {
	return typeof value === "string" ? value : value?.val ?? "";
}

const dayFormat: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" };
const timeFormat: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };

// appointments from the published calendar, from today for a number of days
export async function getCalendar(days: number): Promise<string> {
	if (config.calendar.url) {
		const from = new Date();
		from.setHours(0, 0, 0, 0);
		const to = new Date(from.getTime() + days * 86400000 - 1);
		const calendar = ical.sync.parseICS(await fetchText(config.calendar.url));
		const instances = Object.values(calendar)
			.filter(item => item?.type === "VEVENT" && item.status !== "CANCELLED")
			.flatMap(item => ical.expandRecurringEvent(item as Parameters<typeof ical.expandRecurringEvent>[0], { from, to, expandOngoing: true }))
			.sort((a, b) => a.start.getTime() - b.start.getTime());
		const lines = instances.slice(0, 25).map(instance => {
			const when = instance.isFullDay
				? "all day"
				: `${instance.start.toLocaleTimeString("en-GB", timeFormat)} to ${instance.end.toLocaleTimeString("en-GB", timeFormat)}`;
			const location = text(instance.event.location);
			return `${instance.start.toLocaleDateString("en-GB", dayFormat)}, ${when}: ${text(instance.summary)}${location ? ` (${location})` : ""}`;
		});
		return lines.join("\n") || `No appointments in the next ${days} days.`;
	}
	return "No calendar is configured. The user must add their published Outlook calendar link to config.local.json.";
}

// the only words a quick weather request may hold before any place, so that anything more specific, such as "will it rain at the weekend",
// goes to the language model
const weatherWords = new Set(["what", "whats", "s", "is", "how", "weather", "forecast", "today", "todays", "tomorrow", "tomorrows", "now", "currently", "current", "like", "going", "to", "be", "for", "it", "gonna", "will", "tell", "me", "give", "outside", "out", "there"]);

// a weather request with an optional place after "in", and an optional day at the end
const weatherPattern = /^(.*?)(?: in ((?:(?!today\b|tomorrow\b|now\b)\S+ ?)+?))?(?: (today|tomorrow|now))?$/u;

// simple weather requests: now and today, or tomorrow, at home or in a named place, such as "what's the weather like in Paris tomorrow"
export const weather = command("get_weather", said => {
	const [, request = "", place = "", when = ""] = weatherPattern.exec(said.words) ?? [];
	if (/\b(?:weather|forecast)\b/.test(request) && request.split(" ").every(word => weatherWords.has(word))) {
		return async reply => {
			const found = place ? await findPlace(place) : home;
			if (found) {
				reply.push(...await forecast(found, /\btomorrows?\b/.test(`${request} ${when}`) ? ["tomorrow"] : ["now", "today"]));
			} else {
				reply.push(`Unable to locate ${place}.`);
			}
		};
	}
	return null;
});
