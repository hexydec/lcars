import { calculate } from "../../server/calculate.ts";
import { addDays, reply, use, voice, type Scenario, type Turn } from "./build.ts";
import { between, chance, fill, pick, sample, weighted } from "./random.ts";
import { otherPlaces, people, type World } from "./world.ts";

// requests answered from a tool's result: weather, news, daylight, the sea, the calendar, calculations and Wikipedia

const compass = ["north", "north east", "east", "south east", "south", "south west", "west", "north west"];
const dry = ["clear sky", "mainly clear", "partly cloudy", "overcast", "fog"];
const wet = ["light drizzle", "drizzle", "light rain", "rain", "heavy rain", "light showers", "showers", "thunderstorms"];
const wintry = ["light snow", "snow", "snow showers", "freezing fog", "freezing drizzle"];

type Day = { conditions: string; high: number; low: number; rain: number };
type Forecast = { place: string; conditions: string; temperature: number; feels: number; wind: number; from: string; today: Day; tomorrow: Day };

function day(month: number): Day {
	const winter = month < 2 || month > 9;
	const conditions = winter && chance(0.15) ? pick(wintry) : chance(0.45) ? pick(wet) : pick(dry);
	const high = winter ? between(-2, 11) : between(11, 29);
	const rain = wet.includes(conditions) || wintry.includes(conditions) ? between(45, 100) : between(0, 30);
	return { conditions, high, low: high - between(3, 9), rain };
}

function forecast(place: string, month: number): Forecast {
	const today = day(month);
	const temperature = between(today.low, today.high);
	return { place, conditions: today.conditions, temperature, feels: temperature - between(0, 4), wind: between(2, 45), from: pick(compass), today, tomorrow: day(month) };
}

// the weather as the get_weather tool gives it
function weatherText(f: Forecast): string {
	const line = (d: Day, name: string) => `${name} in ${f.place}: ${d.conditions}, high ${d.high} degrees, low ${d.low} degrees, ${d.rain} percent chance of rain.`;
	return [
		`${f.place} now: ${f.conditions}, ${f.temperature} degrees Celsius, feels like ${f.feels}, wind ${f.wind} kilometres per hour from the ${f.from}.`,
		line(f.today, "Today"),
		line(f.tomorrow, "Tomorrow")
	].join("\n");
}

type WeatherQuestion = { say: string[]; answer: (f: Forecast) => string };

const weatherQuestions: WeatherQuestion[] = [
	{
		say: ["what's the weather like", "how's the weather looking", "what's it like outside", "weather report please", "give me the weather", "what's the weather doing today", "tell me the weather"],
		answer: f => `Currently ${f.conditions} in ${f.place}, ${f.temperature} degrees Celsius. Today's high is ${f.today.high} degrees, with a ${f.today.rain} percent chance of rain.`
	},
	{
		say: ["what's the weather tomorrow", "what's the forecast for tomorrow", "what will the weather be like tomorrow", "how does tomorrow look weather wise", "tomorrow's weather please"],
		answer: f => `Tomorrow in ${f.place}: ${f.tomorrow.conditions}, high ${f.tomorrow.high} degrees, low ${f.tomorrow.low} degrees, with a ${f.tomorrow.rain} percent chance of rain.`
	},
	{
		say: ["will it rain today", "is it going to rain", "do i need an umbrella", "should i take a coat", "any rain on the way today", "is rain forecast today"],
		answer: f => `${f.today.rain >= 50 ? "Rain is likely" : "Rain is unlikely"}. There is a ${f.today.rain} percent chance of rain today.`
	},
	{
		say: ["will it rain tomorrow", "is it going to rain tomorrow", "will i need an umbrella tomorrow", "any rain forecast for tomorrow"],
		answer: f => `${f.tomorrow.rain >= 50 ? "Rain is likely" : "Rain is unlikely"} tomorrow. There is a ${f.tomorrow.rain} percent chance.`
	},
	{
		say: ["how warm is it outside", "what's the temperature", "how cold is it out there", "what's the temperature outside right now", "is it cold out"],
		answer: f => `${f.temperature} degrees Celsius, feeling like ${f.feels}.`
	},
	{
		say: ["how windy is it", "what's the wind like", "is it windy out", "which way is the wind blowing"],
		answer: f => `Wind ${f.wind} kilometres per hour from the ${f.from}.`
	},
	{
		say: ["will it be cold tonight", "how cold will it get tonight", "what's the low tonight", "is there going to be a frost tonight"],
		answer: f => `Tonight's low is ${f.today.low} degrees Celsius.`
	},
	{
		say: ["what's the high today", "how hot will it get today", "what's the maximum temperature today"],
		answer: f => `Today's high is ${f.today.high} degrees Celsius.`
	}
];

export function weather(world: World): Scenario {
	const elsewhere = chance(0.35) ? pick(otherPlaces) : "";
	const question = pick(weatherQuestions);
	const f = forecast(elsewhere || world.place, world.now.getMonth());
	const said = pick(question.say);
	const words = elsewhere ? `${said} in ${elsewhere}` : said;
	const answer = question.answer(f);
	return {
		category: "weather",
		say: voice(words),
		steps: [use("get_weather", elsewhere ? { place: elsewhere } : {}, weatherText(f)), reply(answer)],
		heard: answer
	};
}

// a follow-up to a weather question: "and tomorrow?" or "what about in Paris?", with the question before it in the history
export function weatherFollowUp(world: World): { history: Turn[]; scenario: Scenario } {
	const first = weather(world);
	const firstPlace = (first.steps[0] as { calls: { arguments: Record<string, string> }[] }).calls[0].arguments.place ?? "";
	const other = pick(otherPlaces.filter(place => place !== firstPlace));
	const toOther = chance(0.5);
	const place = toOther ? other : firstPlace;
	const f = forecast(place || world.place, world.now.getMonth());
	const said = toOther ? pick([`what about in ${other}`, `and in ${other}`, `how about ${other}`, `and ${other}?`]) : pick(["and tomorrow", "what about tomorrow", "and tomorrow?", "how about tomorrow"]);
	const answer = toOther ? weatherQuestions[0].answer(f) : weatherQuestions[1].answer(f);
	return {
		history: [{ role: "user", content: first.say }, { role: "assistant", content: first.heard }],
		scenario: {
			category: "weather follow-up",
			say: voice(said),
			steps: [use("get_weather", place ? { place } : {}, weatherText(f)), reply(answer)],
			heard: answer
		}
	};
}

export function weatherUnknownPlace(): Scenario {
	const place = pick(["Blorptown", "Zentharia", "Qualor Two", "Wolf 359", "Risa", "Narnia", "Atlantis", "Gotham", "Middle Earth", "Kronos"]);
	return {
		category: "weather error",
		say: voice(pick([`what's the weather in ${place}`, `weather for ${place}`, `will it rain in ${place} today`])),
		steps: [use("get_weather", { place }, `No place called ${place} was found.`), reply(`Unable to comply. No place called ${place} was found.`)],
		heard: `Unable to comply. No place called ${place} was found.`
	};
}

const headlinePool = [
	"Storm warnings issued for coastal areas", "Interest rates held for a third month", "New rail line opens ahead of schedule", "Scientists map deep ocean trench in record detail",
	"Museum returns artefacts to their country of origin", "Heatwave expected to break records this weekend", "City council approves new cycle lanes", "Telescope captures image of distant galaxy cluster",
	"Football club appoints new manager", "Firms report rise in remote working", "Lost painting found in attic sells at auction", "Wind farm to power half a million homes",
	"Hospital waiting lists fall for the first time in a year", "Rare bird spotted on remote island", "Film festival announces opening night line-up", "Researchers develop faster charging battery",
	"Water company fined over river pollution", "Bridge closed for urgent repairs", "Census shows population growth in northern towns", "Satellite launch delayed by high winds",
	"Teachers agree new pay deal", "Ancient shipwreck discovered off the coast", "Supermarket prices rise for second month", "New species of frog identified in rainforest",
	"Airport expansion plans rejected", "Chess prodigy wins national title", "Flood defences completed after three years", "Space agency confirms crewed mission date"
];
const techPool = [
	"Chip maker unveils faster processor", "Security flaw found in popular routers", "Smartphone sales slow for second year", "Open source project reaches ten thousand contributors",
	"New programming language tops developer survey", "Electric car range passes 800 kilometres", "Quantum computer breaks error correction record", "Streaming service raises prices",
	"Social network fined over data handling", "Browser adds on-device translation", "Robot vacuum maker recalls charging docks", "Undersea cable to link three continents"
];

export function headlines(world: World): Scenario {
	const technology = world.feeds.includes("technology") && chance(0.3);
	const missing = !technology && chance(0.1) ? pick(["sport", "science", "business", "weather", "celebrity"].filter(feed => !world.feeds.includes(feed))) : "";
	if (missing) {
		const result = `Unknown feed ${missing}. Available feeds: ${world.feeds.join(", ")}`;
		const text = `Unable to comply. There is no ${missing} feed. Available feeds are ${world.feeds.slice(0, -1).join(", ")}${world.feeds.length > 1 ? " and " : ""}${world.feeds.at(-1)}.`;
		return {
			category: "headlines error",
			say: voice(pick([`what's the ${missing} news`, `read me the ${missing} headlines`, `any ${missing} news`])),
			steps: [use("get_headlines", { feed: missing }, result), reply(text)],
			heard: text
		};
	}
	const titles = sample(technology ? techPool : headlinePool, 5);
	const text = `${pick(["Latest headlines.", "The latest headlines.", "Headlines."])} ${titles.map(title => `${title}.`).join(" ")}`;
	return {
		category: "headlines",
		say: voice(technology
			? pick(["what's the tech news", "read me the technology headlines", "any technology news", "what's happening in tech", "give me the tech headlines"])
			: pick(["what's the news", "read me the headlines", "what's happening in the world", "any news today", "give me the headlines", "what are the top stories", "news please", "catch me up on the news"])),
		steps: [use("get_headlines", technology ? { feed: "technology" } : {}, titles.map((title, i) => `${i + 1}. ${title}`).join("\n")), reply(text)],
		heard: text
	};
}

const moons = ["new moon", "waxing crescent", "first quarter", "waxing gibbous", "full moon", "waning gibbous", "last quarter", "waning crescent"];

function hhmm(minutes: number): string {
	return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function daylight(world: World): Scenario {
	const summer = Math.abs(world.now.getMonth() - 5.5);
	const rise = 240 + Math.round(summer * 40) + between(-10, 10);
	const set = 1290 - Math.round(summer * 45) + between(-10, 10);
	const days = [0, 1].map(offset => ({ rise: rise + offset * between(-2, 2), set: set + offset * between(-2, 2), uv: Math.max(0, 8 - Math.round(summer * 1.3) + between(-1, 1)) }));
	const length = (d: typeof days[number]) => `${Math.floor((d.set - d.rise) / 60)} hours ${(d.set - d.rise) % 60} minutes`;
	const phase = pick(moons);
	const lit = phase === "full moon" ? between(96, 100) : phase === "new moon" ? between(0, 4) : phase.includes("quarter") ? between(45, 55) : phase.includes("gibbous") ? between(60, 94) : between(6, 40);
	const result = [
		`Today in ${world.place}: sunrise ${hhmm(days[0].rise)}, sunset ${hhmm(days[0].set)}, ${length(days[0])} of daylight, UV index up to ${days[0].uv}.`,
		`Tomorrow in ${world.place}: sunrise ${hhmm(days[1].rise)}, sunset ${hhmm(days[1].set)}, ${length(days[1])} of daylight, UV index up to ${days[1].uv}.`,
		`Moon: ${phase}, ${lit} percent illuminated.`
	].join("\n");
	const [said, answer] = weighted<[string[], string]>([
		[3, [["what time is sunset", "when does the sun go down", "when's sunset today", "what time does it get dark"], `Sunset today is at ${hhmm(days[0].set)}.`]],
		[2, [["what time is sunrise tomorrow", "when does the sun come up tomorrow", "when's sunrise tomorrow"], `Sunrise tomorrow is at ${hhmm(days[1].rise)}.`]],
		[2, [["what time did the sun rise today", "when was sunrise today"], `Sunrise today was at ${hhmm(days[0].rise)}.`]],
		[2, [["how much daylight is there today", "how long is the day today", "how many hours of daylight today"], `${length(days[0]).replace(/^./, c => c.toUpperCase())} of daylight today, from ${hhmm(days[0].rise)} to ${hhmm(days[0].set)}.`]],
		[2, [["what's the uv index", "do i need sun cream today", "how strong is the sun today"], `The UV index today reaches ${days[0].uv}.`]],
		[3, [["what phase is the moon", "is it a full moon", "what's the moon doing tonight", "how full is the moon"], `The moon is ${phase === "full moon" || phase === "new moon" ? `${phase.startsWith("full") ? "full" : "new"}` : `a ${phase}`}, ${lit} percent illuminated.`]]
	]);
	return { category: "daylight", say: voice(pick(said)), steps: [use("get_daylight", {}, result), reply(answer)], heard: answer };
}

export function sea(world: World): Scenario {
	const water = between(7, 21);
	const waves = (between(2, 30) / 10).toFixed(1);
	const period = between(4, 14);
	const from = pick(compass);
	const start = between(0, 359);
	const first = chance(0.5) ? "high" : "low";
	const named = [0, 1, 2, 3].map(i => {
		const minutes = world.now.getHours() * 60 + start + i * 372;
		return { kind: i % 2 === 0 ? first : first === "high" ? "low" : "high", at: minutes % 1440, tomorrow: minutes >= 1440 };
	});
	const result = `Sea off ${world.place}: water temperature ${water} degrees Celsius. Waves ${waves} metres every ${period} seconds from the ${from}. Next ${named.map(tide => `${tide.kind} tide at ${hhmm(tide.at)}${tide.tomorrow ? " tomorrow" : ""}`).join(", ")} (approximate).`;
	const high = named.find(tide => tide.kind === "high")!;
	const low = named.find(tide => tide.kind === "low")!;
	const [said, answer] = weighted<[string[], string]>([
		[3, [["how warm is the sea", "what's the sea temperature", "is the sea warm enough for a swim", "how cold is the water"], `The sea is ${water} degrees Celsius.`]],
		[3, [["when's high tide", "what time is high tide", "when is the next high tide"], `The next high tide is at ${hhmm(high.at)}${high.tomorrow ? " tomorrow" : ""}, approximately.`]],
		[2, [["when's low tide", "what time is low tide", "when is the tide out"], `The next low tide is at ${hhmm(low.at)}${low.tomorrow ? " tomorrow" : ""}, approximately.`]],
		[2, [["how big are the waves", "what's the surf like", "is the sea rough today"], `Waves ${waves} metres every ${period} seconds, from the ${from}.`]]
	]);
	return { category: "sea", say: voice(pick(said)), steps: [use("get_sea", {}, result), reply(answer)], heard: answer };
}

const eventNames = ["Dentist", "Team meeting", "Lunch with {p}", "Yoga", "Car service", "Project review", "Haircut", "Video call with {p}", "Book club", "Five-a-side football", "Piano lesson", "Parents' evening", "Doctor's appointment", "Dinner with {p}", "Gym session", "Budget meeting", "Coffee with {p}", "Swimming", "Planning session", "Optician"];
const locations = ["", "", "", "Room 2", "Town Hall", "Online", "The Crown", "Leisure centre", "High Street", "Conference room B"];

type Event = { start: Date; end: Date; allDay: boolean; summary: string; location: string };

// up to a few appointments a day, from today
function events(world: World, days: number, most: number): Event[] {
	const list: Event[] = [];
	for (let offset = 0; offset < days; offset++) {
		for (let i = between(0, most); i > 0; i--) {
			const start = addDays(world.now, offset);
			const allDay = chance(0.1);
			start.setHours(allDay ? 0 : between(8, 19), allDay ? 0 : pick([0, 15, 30, 45]), 0, 0);
			const end = new Date(start.getTime() + (allDay ? 86400000 : pick([30, 45, 60, 90, 120]) * 60000));
			list.push({ start, end, allDay, summary: fill(pick(eventNames), { p: pick(people) }), location: pick(locations) });
		}
	}
	return list.sort((a, b) => a.start.getTime() - b.start.getTime());
}

function eventLine(event: Event): string {
	const when = event.allDay ? "all day" : `${event.start.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} to ${event.end.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
	return `${event.start.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}, ${when}: ${event.summary}${event.location ? ` (${event.location})` : ""}`;
}

function spokenEvent(event: Event, withDay: boolean): string {
	const day = withDay ? `${event.start.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}, ` : "";
	return event.allDay ? `${day}${event.summary}, all day` : `${day}${event.summary} at ${event.start.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

export function calendar(world: World): Scenario {
	if (chance(0.06)) {
		const text = "Unable to comply. No calendar is configured.";
		return {
			category: "calendar error",
			say: voice(pick(["what's on today", "check my calendar", "what appointments do i have"])),
			steps: [use("get_calendar", { days: "1" }, "No calendar is configured. The user must add their published Outlook calendar link to config.local.json."), reply(text)],
			heard: text
		};
	}
	const [said, days, filter] = weighted<[string[], number, "today" | "tomorrow" | "all"]>([
		[3, [["what's on today", "do i have anything on today", "what's my schedule today", "any appointments today", "what have i got today", "am i busy today", "check my calendar for today"], 1, "today"]],
		[2, [["what's on tomorrow", "what have i got tomorrow", "anything in the diary for tomorrow", "what's my schedule tomorrow", "am i busy tomorrow"], 2, "tomorrow"]],
		[2, [["what's on this week", "what's coming up", "what's in my calendar this week", "what appointments do i have this week", "anything on in the next few days"], 7, "all"]]
	]);
	const all = events(world, days, days === 7 ? 2 : 3);
	const tomorrow = addDays(world.now, 1).getDate();
	const chosen = filter === "today" ? all.filter(event => event.start.getDate() === world.now.getDate()) : filter === "tomorrow" ? all.filter(event => event.start.getDate() === tomorrow) : all;
	const when = filter === "all" ? `in the next ${days} days` : filter;
	const listed = chosen.slice(0, 6).map(event => spokenEvent(event, filter === "all"));
	const items = `${listed.slice(0, -1).join("; ")}${listed.length > 1 ? "; and " : ""}${listed.at(-1)}.`;
	const count = `You have ${chosen.length} appointment${chosen.length === 1 ? "" : "s"} ${when}`;
	const text = !chosen.length
		? `No appointments ${when}.`
		: chosen.length > listed.length
			? `${count}. The first ${listed.length} are: ${items}`
			: `${count}: ${items}`;
	return {
		category: "calendar",
		say: voice(pick(said)),
		steps: [use("get_calendar", { days: String(days) }, all.map(eventLine).join("\n") || `No appointments in the next ${days} days.`), reply(text)],
		heard: text
	};
}

// a specific appointment: "when is my dentist appointment", looked up a month ahead
export function findAppointment(world: World): Scenario {
	const all = events(world, 31, 1);
	const kind = pick(["Dentist", "Haircut", "Car service", "Optician", "Doctor's appointment", "Piano lesson"]);
	const present = chance(0.7);
	const target: Event | null = present ? (() => {
		const start = addDays(world.now, between(1, 30));
		start.setHours(between(8, 17), pick([0, 30]), 0, 0);
		return { start, end: new Date(start.getTime() + 3600000), allDay: false, summary: kind, location: pick(locations) };
	})() : null;
	const list = (target ? [...all.filter(event => event.summary !== kind), target] : all.filter(event => event.summary !== kind)).sort((a, b) => a.start.getTime() - b.start.getTime());
	const noun = kind.toLowerCase().replace("doctor's appointment", "doctor's");
	const text = target ? `Your ${kind === "Doctor's appointment" ? "doctor's appointment" : `${noun} appointment`} is on ${spokenEvent(target, true).replace(`${kind} at`, "at")}.` : `There is no ${noun} appointment in the next 31 days.`;
	return {
		category: "calendar find",
		say: voice(pick([`when is my ${noun} appointment`, `when's the ${noun}`, `have i got a ${noun} appointment coming up`, `when am i booked in at the ${noun}`])),
		steps: [use("get_calendar", { days: "31" }, list.map(eventLine).join("\n")), reply(text)],
		heard: text
	};
}

// unit names as the model writes them for the tool, and as they are spoken
const conversions: [string, string, string, string, number[]][] = [
	["miles", "km", "miles", "kilometres", [1, 3, 5, 10, 13.1, 26.2, 50, 100]],
	["km", "miles", "kilometres", "miles", [1, 5, 10, 21, 42, 100]],
	["f", "c", "degrees Fahrenheit", "degrees Celsius", [32, 50, 68, 98.6, 100, 212]],
	["c", "f", "degrees Celsius", "degrees Fahrenheit", [-10, 0, 18, 21, 37, 100]],
	["kg", "stone", "kilograms", "stone", [50, 63, 70, 85, 100]],
	["stone", "kg", "stone", "kilograms", [9, 11, 12, 14, 16]],
	["lb", "kg", "pounds", "kilograms", [1, 5, 10, 150, 200]],
	["g", "oz", "grams", "ounces", [100, 250, 500]],
	["litres", "pints", "litres", "pints", [1, 2, 5]],
	["gallons", "litres", "gallons", "litres", [1, 3, 10, 15]],
	["feet", "metres", "feet", "metres", [6, 10, 100, 1000, 29029]],
	["inches", "cm", "inches", "centimetres", [1, 6, 12, 32]],
	["mph", "km/h", "miles per hour", "kilometres per hour", [30, 60, 70, 100]],
	["pc", "ly", "parsecs", "light years", [1, 5, 10]],
	["au", "km", "astronomical units", "kilometres", [1, 5]],
	["kwh", "kj", "kilowatt hours", "kilojoules", [1, 10]],
	["cups", "ml", "cups", "millilitres", [1, 2, 3]]
];

function round(value: number): string {
	const rounded = Math.abs(value) >= 1000 ? Math.round(value) : Number(value.toPrecision(4));
	return rounded.toLocaleString("en-GB", { maximumFractionDigits: 3 });
}

const arithmetic: (() => [string, string])[] = [
	() => { const a = between(2, 99); const b = between(2, 99); return [pick([`what's ${a} times ${b}`, `${a} multiplied by ${b}`, `multiply ${a} by ${b}`, `${a} x ${b}`]), `${a} * ${b}`]; },
	() => { const b = between(2, 25); const a = b * between(2, 40); return [pick([`what's ${a} divided by ${b}`, `${a} divided by ${b}`, `divide ${a} by ${b}`]), `${a} / ${b}`]; },
	() => { const a = between(10, 9999); const b = between(10, 9999); return [pick([`what's ${a} plus ${b}`, `add ${a} and ${b}`, `${a} add ${b}`, `what is ${a} + ${b}`]), `${a} + ${b}`]; },
	() => { const a = between(100, 9999); const b = between(1, 99); return [pick([`what's ${a} minus ${b}`, `take ${b} away from ${a}`, `${a} subtract ${b}`]), `${a} - ${b}`]; },
	() => { const p = pick([5, 10, 12.5, 15, 17.5, 20, 25, 33, 40, 75]); const n = between(10, 500); return [pick([`what's ${p} percent of ${n}`, `${p}% of ${n}`, `work out ${p} percent of ${n}`]), `${p}% * ${n}`]; },
	() => { const n = pick([2, 3, 10, 50, 144, 200, 1000]); return [pick([`what's the square root of ${n}`, `square root of ${n}`]), `sqrt(${n})`]; },
	() => { const a = between(2, 9); const b = between(2, 12); return [pick([`what's ${a} to the power of ${b}`, `${a} to the ${b}`, `raise ${a} to the power ${b}`]), `${a} ^ ${b}`]; },
	() => { const n = between(3, 12); return [pick([`what's ${n} factorial`, `${n} factorial`]), `${n}!`]; },
	() => { const a = (between(10, 999) / 10); const b = (between(10, 999) / 100); return [pick([`what's ${a} plus ${b}`, `add ${a} to ${b}`]), `${a} + ${b}`]; },
	() => { const bill = between(20, 150); const tip = pick([10, 12.5, 15, 20]); return [pick([`what's a ${tip} percent tip on ${bill} pounds`, `how much is a ${tip} percent tip on ${bill}`]), `${tip}% * ${bill}`]; },
	() => { const a = between(2, 20); const b = between(2, 20); const c = between(2, 9); return [pick([`what's ${a} plus ${b} all times ${c}`, `${a} plus ${b} then multiplied by ${c}`]), `(${a} + ${b}) * ${c}`]; },
	() => { const angle = pick([30, 45, 60, 90]); return [pick([`what's the sine of ${angle} degrees`, `sin ${angle}`]), `sin(${angle})`]; }
];

export function calculation(): Scenario {
	const conversion = chance(0.45);
	if (conversion) {
		const [from, to, fromName, toName, amounts] = pick(conversions);
		const amount = pick(amounts);
		const expression = `${amount} ${from} to ${to}`;
		const result = calculate(expression);
		const value = Number(result.split(" = ")[1].split(" ")[0]);
		const text = `${amount.toLocaleString("en-GB")} ${fromName} is ${round(value)} ${toName}.`;
		return {
			category: "convert",
			say: voice(pick([
				`how many ${toName} is ${amount} ${fromName}`, `convert ${amount} ${fromName} to ${toName}`, `what's ${amount} ${fromName} in ${toName}`,
				`${amount} ${fromName} in ${toName}`, `how much is ${amount} ${fromName} in ${toName}`
			])),
			steps: [use("calculate", { expression }, result), reply(text)],
			heard: text
		};
	}
	const [said, expression] = pick(arithmetic)();
	const result = calculate(expression);
	const value = Number(result.split(" = ").at(-1));
	const text = fill(pick(["{v}.", "The answer is {v}.", "{v}.", "Result: {v}."]), { v: round(value) });
	return { category: "calculate", say: voice(said), steps: [use("calculate", { expression }, result), reply(text)], heard: text };
}

// Wikipedia subjects: the search, the opening of the article, and how a general and a specific question are answered
type Subject = { query: string; title: string; extract: string; general: string[]; answer: string; specific?: [string[], string, string[]] };

const subjects: Subject[] = [
	{ query: "Paris", title: "Paris", extract: "Paris is the capital and largest city of France. With an estimated population of just over two million residents, it is the centre of the Île-de-France region.", general: ["tell me about paris", "what is paris"], answer: "Paris is the capital and largest city of France, with a population of just over two million.", specific: [["how many people live in paris", "what's the population of paris"], "Paris has a population of just over two million.", ["how many people live there", "what's its population", "and how many people live there"]] },
	{ query: "Mount Everest", title: "Mount Everest", extract: "Mount Everest is Earth's highest mountain above sea level, located in the Mahalangur Himal sub-range of the Himalayas. Its elevation of 8,849 metres was most recently established in 2020 by Chinese and Nepali authorities.", general: ["tell me about mount everest", "what is mount everest"], answer: "Mount Everest is Earth's highest mountain above sea level, in the Himalayas, at 8,849 metres.", specific: [["how tall is mount everest", "how high is everest"], "Mount Everest is 8,849 metres high.", ["how tall is it", "how high is it", "and how high is it"]] },
	{ query: "Isaac Newton", title: "Isaac Newton", extract: "Sir Isaac Newton was an English polymath active as a mathematician, physicist, astronomer, alchemist, theologian and author. He was a key figure in the Scientific Revolution. His book Philosophiae Naturalis Principia Mathematica, first published in 1687, established classical mechanics.", general: ["who was isaac newton", "tell me about isaac newton"], answer: "Sir Isaac Newton was an English mathematician, physicist and astronomer, and a key figure in the Scientific Revolution.", specific: [["when was the principia published", "when did newton publish the principia"], "Newton's Principia was first published in 1687.", ["when did he publish the principia", "when was his principia published"]] },
	{ query: "Marie Curie", title: "Marie Curie", extract: "Marie Curie was a Polish and naturalised-French physicist and chemist who conducted pioneering research on radioactivity. She was the first woman to win a Nobel Prize, the first person to win a Nobel Prize twice, and the only person to win a Nobel Prize in two scientific fields.", general: ["who was marie curie", "tell me about marie curie"], answer: "Marie Curie was a Polish and naturalised-French physicist and chemist who pioneered research on radioactivity. She was the first woman to win a Nobel Prize, and the only person to win in two scientific fields." },
	{ query: "Moon", title: "Moon", extract: "The Moon is Earth's only natural satellite. It orbits at an average distance of 384,400 kilometres, about 30 times Earth's diameter.", general: ["tell me about the moon", "what is the moon"], answer: "The Moon is Earth's only natural satellite, orbiting at an average distance of 384,400 kilometres.", specific: [["how far away is the moon", "how far is the moon from earth"], "The Moon is on average 384,400 kilometres from Earth.", ["how far away is it", "and how far is it from earth"]] },
	{ query: "Speed of light", title: "Speed of light", extract: "The speed of light in vacuum, commonly denoted c, is a universal physical constant exactly equal to 299,792,458 metres per second.", general: ["what is the speed of light", "how fast is light"], answer: "The speed of light in a vacuum is exactly 299,792,458 metres per second." },
	{ query: "Jupiter", title: "Jupiter", extract: "Jupiter is the fifth planet from the Sun and the largest in the Solar System. It is a gas giant with a mass more than two and a half times that of all the other planets in the Solar System combined.", general: ["tell me about jupiter", "what is jupiter"], answer: "Jupiter is the fifth planet from the Sun and the largest in the Solar System, a gas giant." },
	{ query: "Mars", title: "Mars", extract: "Mars is the fourth planet from the Sun. It is also known as the Red Planet, because of its orange-red appearance.", general: ["tell me about mars", "what is mars", "why is mars called the red planet"], answer: "Mars is the fourth planet from the Sun, known as the Red Planet because of its orange-red appearance." },
	{ query: "Leonardo da Vinci", title: "Leonardo da Vinci", extract: "Leonardo da Vinci was an Italian polymath of the High Renaissance who was active as a painter, draughtsman, engineer, scientist, theorist, sculptor and architect.", general: ["who was leonardo da vinci", "tell me about leonardo da vinci"], answer: "Leonardo da Vinci was an Italian polymath of the High Renaissance: a painter, engineer, scientist, sculptor and architect." },
	{ query: "Ada Lovelace", title: "Ada Lovelace", extract: "Ada King, Countess of Lovelace, was an English mathematician and writer chiefly known for work on Charles Babbage's proposed mechanical general-purpose computer, the Analytical Engine. She was the first to recognise that the machine had applications beyond pure calculation.", general: ["who was ada lovelace", "tell me about ada lovelace"], answer: "Ada Lovelace was an English mathematician known for her work on Charles Babbage's Analytical Engine. She was the first to recognise that it had uses beyond pure calculation." },
	{ query: "Albert Einstein", title: "Albert Einstein", extract: "Albert Einstein was a German-born theoretical physicist best known for developing the theory of relativity. He received the 1921 Nobel Prize in Physics for his services to theoretical physics, and especially for his discovery of the law of the photoelectric effect.", general: ["who was albert einstein", "tell me about einstein"], answer: "Albert Einstein was a German-born theoretical physicist, best known for the theory of relativity.", specific: [["when did einstein win the nobel prize", "what did einstein get the nobel prize for"], "Einstein received the 1921 Nobel Prize in Physics, especially for his discovery of the law of the photoelectric effect.", ["when did he win the nobel prize", "what did he get the nobel prize for"]] },
	{ query: "Star Trek: The Next Generation", title: "Star Trek: The Next Generation", extract: "Star Trek: The Next Generation is an American science fiction television series created by Gene Roddenberry. It originally aired from September 28, 1987, to May 23, 1994, spanning 178 episodes over seven seasons.", general: ["tell me about star trek the next generation", "what is the next generation"], answer: "Star Trek: The Next Generation is an American science fiction series created by Gene Roddenberry. It aired from 1987 to 1994, with 178 episodes over seven seasons.", specific: [["how many episodes of the next generation are there", "how many seasons did the next generation run"], "The Next Generation ran for seven seasons, with 178 episodes.", ["how many episodes were there", "how many seasons did it run", "and how long did it run"]] },
	{ query: "Gene Roddenberry", title: "Gene Roddenberry", extract: "Gene Roddenberry was an American television screenwriter and producer. He created the original Star Trek television series.", general: ["who was gene roddenberry", "who created star trek"], answer: "Gene Roddenberry was an American screenwriter and producer who created the original Star Trek series." },
	{ query: "Patrick Stewart", title: "Patrick Stewart", extract: "Sir Patrick Stewart is an English actor. He is known for his role as Captain Jean-Luc Picard in Star Trek: The Next Generation and its successors.", general: ["who is patrick stewart", "tell me about patrick stewart"], answer: "Sir Patrick Stewart is an English actor, known for playing Captain Jean-Luc Picard in Star Trek: The Next Generation." },
	{ query: "Zefram Cochrane", title: "Zefram Cochrane", extract: "Zefram Cochrane is a fictional character in the Star Trek franchise. He is depicted as the inventor of warp drive, and his first warp flight leads to first contact with the Vulcans.", general: ["who was zefram cochrane", "who invented warp drive"], answer: "Zefram Cochrane is a fictional character in Star Trek, the inventor of warp drive, whose first warp flight led to first contact with the Vulcans." },
	{ query: "Black hole", title: "Black hole", extract: "A black hole is a region of spacetime where gravity is so strong that nothing, not even light, can escape it.", general: ["what is a black hole", "explain black holes"], answer: "A black hole is a region of spacetime where gravity is so strong that nothing, not even light, can escape." },
	{ query: "Photosynthesis", title: "Photosynthesis", extract: "Photosynthesis is a biological process by which photosynthetic organisms, such as most plants, algae and cyanobacteria, convert light energy into chemical energy.", general: ["what is photosynthesis", "how does photosynthesis work"], answer: "Photosynthesis is the process by which plants, algae and cyanobacteria convert light energy into chemical energy." },
	{ query: "Eiffel Tower", title: "Eiffel Tower", extract: "The Eiffel Tower is a wrought-iron lattice tower on the Champ de Mars in Paris, France. It is named after the engineer Gustave Eiffel, whose company designed and built the tower from 1887 to 1889. It is 330 metres tall.", general: ["tell me about the eiffel tower", "what is the eiffel tower"], answer: "The Eiffel Tower is a wrought-iron lattice tower in Paris, built from 1887 to 1889 by Gustave Eiffel's company.", specific: [["how tall is the eiffel tower", "how high is the eiffel tower"], "The Eiffel Tower is 330 metres tall.", ["how tall is it", "how high is it", "and how tall is it"]] },
	{ query: "River Thames", title: "River Thames", extract: "The River Thames is a river that flows through southern England, including London. At 346 kilometres, it is the longest river entirely in England.", general: ["tell me about the river thames", "what is the thames"], answer: "The River Thames flows through southern England, including London, and at 346 kilometres is the longest river entirely in England.", specific: [["how long is the thames", "how long is the river thames"], "The River Thames is 346 kilometres long.", ["how long is it", "and how long is it"]] },
	{ query: "Big Ben", title: "Big Ben", extract: "Big Ben is the nickname for the Great Bell of the Great Clock of Westminster, and is often used to refer to the clock tower itself.", general: ["what is big ben", "tell me about big ben"], answer: "Big Ben is the nickname for the Great Bell of the Great Clock of Westminster, and often for the clock tower itself." },
	{ query: "DNA", title: "DNA", extract: "Deoxyribonucleic acid, or DNA, is a polymer composed of two polynucleotide chains that coil around each other to form a double helix. It carries genetic instructions for the development, functioning, growth and reproduction of all known organisms.", general: ["what is dna", "explain dna"], answer: "DNA, deoxyribonucleic acid, is a double helix of two polynucleotide chains that carries the genetic instructions of all known organisms." },
	{ query: "Charles Darwin", title: "Charles Darwin", extract: "Charles Darwin was an English naturalist, geologist and biologist, widely known for his contributions to evolutionary biology. His proposition that all species of life have descended from a common ancestor is now generally accepted.", general: ["who was charles darwin", "tell me about darwin"], answer: "Charles Darwin was an English naturalist, known for his contributions to evolutionary biology, including that all species descend from a common ancestor." },
	{ query: "Saturn", title: "Saturn", extract: "Saturn is the sixth planet from the Sun and the second largest in the Solar System, after Jupiter. It is a gas giant, best known for its prominent ring system.", general: ["tell me about saturn", "what is saturn"], answer: "Saturn is the sixth planet from the Sun and the second largest, a gas giant best known for its rings." },
	{ query: "Alan Turing", title: "Alan Turing", extract: "Alan Turing was an English mathematician, computer scientist, logician, cryptanalyst, philosopher and theoretical biologist. He was highly influential in the development of theoretical computer science, formalising the concepts of algorithm and computation with the Turing machine.", general: ["who was alan turing", "tell me about alan turing"], answer: "Alan Turing was an English mathematician and computer scientist, highly influential in theoretical computer science through the Turing machine." },
	{ query: "Stonehenge", title: "Stonehenge", extract: "Stonehenge is a prehistoric megalithic structure on Salisbury Plain in Wiltshire, England. It consists of an outer ring of vertical sarsen standing stones topped by connecting horizontal lintel stones.", general: ["what is stonehenge", "tell me about stonehenge", "where is stonehenge"], answer: "Stonehenge is a prehistoric stone monument on Salisbury Plain in Wiltshire, England, with a ring of standing stones topped by lintels." },
	{ query: "Sun", title: "Sun", extract: "The Sun is the star at the centre of the Solar System. It is a massive, nearly perfect sphere of hot plasma, heated to incandescence by nuclear fusion reactions in its core.", general: ["tell me about the sun", "what is the sun"], answer: "The Sun is the star at the centre of the Solar System, a sphere of hot plasma heated by nuclear fusion in its core." },
	{ query: "Neil Armstrong", title: "Neil Armstrong", extract: "Neil Armstrong was an American astronaut and aeronautical engineer who in 1969 became the first person to walk on the Moon.", general: ["who was neil armstrong", "who was the first person on the moon", "who first walked on the moon"], answer: "Neil Armstrong was an American astronaut who in 1969 became the first person to walk on the Moon." },
	{ query: "Antarctica", title: "Antarctica", extract: "Antarctica is Earth's southernmost and least-populated continent. It contains the geographic South Pole.", general: ["tell me about antarctica", "what is antarctica"], answer: "Antarctica is Earth's southernmost and least-populated continent, and contains the geographic South Pole." },
	{ query: "Earl Grey tea", title: "Earl Grey tea", extract: "Earl Grey tea is a tea blend which has been flavoured with oil of bergamot.", general: ["what is earl grey tea", "what's in earl grey"], answer: "Earl Grey is a tea blend flavoured with oil of bergamot." },
	{ query: "Leonard Nimoy", title: "Leonard Nimoy", extract: "Leonard Nimoy was an American actor and director, famed for playing Spock in the Star Trek franchise.", general: ["who was leonard nimoy", "who played spock"], answer: "Leonard Nimoy was an American actor and director, famous for playing Spock in Star Trek." },
	{ query: "Klingon language", title: "Klingon language", extract: "The Klingon language is the constructed language spoken by the Klingons in the Star Trek universe. It was created by Marc Okrand.", general: ["what is the klingon language", "who created klingon"], answer: "Klingon is the constructed language of the Klingons in Star Trek, created by Marc Okrand." },
	{ query: "Mount Kilimanjaro", title: "Mount Kilimanjaro", extract: "Mount Kilimanjaro is a dormant volcano in Tanzania. It is the highest mountain in Africa, rising 5,895 metres above sea level.", general: ["tell me about kilimanjaro", "what is mount kilimanjaro"], answer: "Mount Kilimanjaro is a dormant volcano in Tanzania, the highest mountain in Africa.", specific: [["how tall is kilimanjaro", "how high is mount kilimanjaro"], "Mount Kilimanjaro rises 5,895 metres above sea level.", ["how tall is it", "how high is it"]] },
	{ query: "The Beatles", title: "The Beatles", extract: "The Beatles were an English rock band formed in Liverpool in 1960. The core line-up comprised John Lennon, Paul McCartney, George Harrison and Ringo Starr.", general: ["who were the beatles", "tell me about the beatles"], answer: "The Beatles were an English rock band formed in Liverpool in 1960: John Lennon, Paul McCartney, George Harrison and Ringo Starr.", specific: [["who was in the beatles", "who were the members of the beatles"], "The Beatles were John Lennon, Paul McCartney, George Harrison and Ringo Starr.", ["who was in the band", "who were the members", "and who was in it"]] },
	{ query: "Pluto", title: "Pluto", extract: "Pluto is a dwarf planet in the Kuiper belt, a ring of bodies beyond the orbit of Neptune. It was the first and the largest Kuiper belt object to be discovered.", general: ["tell me about pluto", "is pluto a planet"], answer: "Pluto is a dwarf planet in the Kuiper belt, beyond the orbit of Neptune." },
	{ query: "Octopus", title: "Octopus", extract: "An octopus is a soft-bodied, eight-limbed mollusc of the order Octopoda.", general: ["what is an octopus", "how many legs does an octopus have"], answer: "An octopus is a soft-bodied, eight-limbed mollusc." },
	{ query: "Edinburgh Castle", title: "Edinburgh Castle", extract: "Edinburgh Castle is a historic castle in Edinburgh, Scotland. It stands on Castle Rock, which has been occupied by humans since at least the Iron Age.", general: ["tell me about edinburgh castle", "what is edinburgh castle"], answer: "Edinburgh Castle is a historic castle in Edinburgh, standing on Castle Rock, occupied since at least the Iron Age." },
	{ query: "Great Wall of China", title: "Great Wall of China", extract: "The Great Wall of China is a series of fortifications in China. They were built across the historical northern borders of ancient Chinese states and Imperial China as protection against various nomadic groups from the Eurasian Steppe.", general: ["tell me about the great wall of china", "what is the great wall of china"], answer: "The Great Wall of China is a series of fortifications built across China's historical northern borders as protection against nomadic groups." },
	{ query: "Pacific Ocean", title: "Pacific Ocean", extract: "The Pacific Ocean is the largest and deepest of Earth's five oceanic divisions.", general: ["what's the biggest ocean", "tell me about the pacific ocean"], answer: "The Pacific Ocean is the largest and deepest of Earth's five oceans." }
];

// titles with several meanings: the search, the opening of the disambiguation page, and the question back
const ambiguous: [string, string, string][] = [
	["Mercury", "Mercury may refer to: Mercury (planet), the planet closest to the Sun; Mercury (element), a chemical element; Mercury (mythology), a Roman god.", "Mercury could mean the planet, the chemical element or the Roman god. Which do you mean?"],
	["Java", "Java may refer to: Java, an island of Indonesia; Java (programming language), a programming language; Java coffee, coffee from the island.", "Java could mean the island of Indonesia, the programming language or the coffee. Which do you mean?"],
	["Jaguar", "Jaguar may refer to: Jaguar, a large cat native to the Americas; Jaguar Cars, a British car maker.", "Jaguar could mean the large cat or the British car maker. Which do you mean?"],
	["Phoenix", "Phoenix may refer to: Phoenix (mythology), a mythical bird; Phoenix, Arizona, a city in the United States; Phoenix (spacecraft), a lander sent to Mars.", "Phoenix could mean the mythical bird, the city in Arizona or the Mars lander. Which do you mean?"],
	["Orion", "Orion may refer to: Orion (constellation), a constellation on the celestial equator; Orion (mythology), a hunter in Greek mythology; Orion (spacecraft), a NASA crew capsule.", "Orion could mean the constellation, the hunter of Greek mythology or the NASA spacecraft. Which do you mean?"]
];

function wikiResult(subject: Subject): string {
	return `Wikipedia, ${subject.title}: ${subject.extract}`;
}

export function wikipedia(): Scenario {
	const kind = weighted<"general" | "specific" | "ambiguous" | "missing">([[7, "general"], [3, "specific"], [1, "ambiguous"], [1, "missing"]]);
	if (kind === "ambiguous") {
		const [query, extract, text] = pick(ambiguous);
		return {
			category: "wikipedia ambiguous",
			say: voice(pick([`tell me about ${query.toLowerCase()}`, `what is ${query.toLowerCase()}`, `look up ${query.toLowerCase()}`])),
			steps: [use("wikipedia", { query }, `Wikipedia, ${query}: ${extract} (This title has several meanings; ask the user which one they mean.)`), reply(text)],
			heard: text
		};
	}
	if (kind === "missing") {
		const query = pick(["the zorbulon crisis", "captain flumph", "the glimmerstone treaty", "planet vorlax", "the quantum biscuit theory", "sir reginald thistlewood"]);
		const text = `There is no Wikipedia article matching ${query}.`;
		return {
			category: "wikipedia missing",
			say: voice(pick([`tell me about ${query}`, `who was ${query}`, `look up ${query}`])),
			steps: [use("wikipedia", { query }, `Wikipedia has no article matching ${query}.`), reply(text)],
			heard: text
		};
	}
	const subject = pick(kind === "specific" ? subjects.filter(item => item.specific) : subjects);
	const [questions, answer] = kind === "specific" ? subject.specific! : [subject.general, subject.answer];
	const said = chance(0.15) ? pick([`look up ${subject.query.toLowerCase()} on wikipedia`, `search wikipedia for ${subject.query.toLowerCase()}`, `what does wikipedia say about ${subject.query.toLowerCase()}`]) : pick(questions);
	return {
		category: "wikipedia",
		say: voice(said),
		steps: [use("wikipedia", { query: subject.query }, wikiResult(subject)), reply(answer)],
		heard: answer
	};
}

// a follow-up about the subject before: "how tall is it", with the general question before it in the history
export function wikipediaFollowUp(): { history: Turn[]; scenario: Scenario } {
	const subject = pick(subjects.filter(item => item.specific));
	const [, answer, followUps] = subject.specific!;
	return {
		history: [{ role: "user", content: voice(pick(subject.general)) }, { role: "assistant", content: subject.answer }],
		scenario: {
			category: "wikipedia follow-up",
			say: voice(pick(followUps)),
			steps: [use("wikipedia", { query: subject.query }, wikiResult(subject)), reply(answer)],
			heard: answer
		}
	};
}

// an outside service that fails: the tool reports the error and the computer says it cannot comply
export function serviceDown(): Scenario {
	const subject = pick(subjects);
	const [said, tool, args, host, what] = pick<[string, string, Record<string, string>, string, string]>([
		["what's the weather like", "get_weather", {}, "api.open-meteo.com", "The weather service is not responding."],
		["what's the news", "get_headlines", {}, "feeds.bbci.co.uk", "The news feed is not responding."],
		[pick(subject.general), "wikipedia", { query: subject.query }, "en.wikipedia.org", "Wikipedia is not responding."],
		["when is high tide", "get_sea", {}, "marine-api.open-meteo.com", "The marine forecast is not responding."],
		["what time is sunset", "get_daylight", {}, "api.open-meteo.com", "The daylight service is not responding."]
	]);
	const status = pick(["500", "502", "503", "504"]);
	const text = `Unable to comply. ${what}`;
	return { category: "service error", say: voice(said), steps: [use(tool, args, `Error: ${host} returned ${status}`), reply(text)], heard: text };
}
