import { stardate } from "../../shared/stardate.ts";
import { addDays, clock, longDate, reply, voice, type Scenario } from "./build.ts";
import { alert, listTimers, musicControl, statusReport } from "./commands.ts";
import { calendar, daylight, headlines, sea, weather } from "./information.ts";
import { between, pick, sample, weighted } from "./random.ts";
import { people, type World } from "./world.ts";

// requests answered in words alone: the time and date, things the computer cannot do, unclear requests, thanks, questions about itself,
// and junk that is neither a command nor a question, which is refused

export const restate = "Unable to comply. Please restate the request.";

// the time, date and stardate, answered from the context given with each request
export function timeAndDate(world: World): Scenario {
	const now = world.now;
	const tomorrow = addDays(now, 1);
	const [said, text] = weighted<[string[], string]>([
		[4, [["what time is it", "what's the time", "time please", "tell me the time", "what time is it now", "have you got the time", "current time"], `The time is ${clock(now)}.`]],
		[3, [["what's the date", "what's today's date", "what is the date today", "what date is it", "today's date please"], `${longDate(now)}.`]],
		[2, [["what day is it", "what day of the week is it", "which day is it today"], `${now.toLocaleDateString("en-GB", { weekday: "long" })}.`]],
		[3, [["what's the stardate", "current stardate", "stardate please", "what is the stardate", "give me the stardate"], `Stardate ${stardate(now)}.`]],
		[1, [["what's the date tomorrow", "what date is it tomorrow", "what's tomorrow's date"], `Tomorrow is ${longDate(tomorrow)}.`]],
		[1, [["what day is it tomorrow", "what day is tomorrow"], `Tomorrow is ${tomorrow.toLocaleDateString("en-GB", { weekday: "long" })}.`]],
		[1, [["what year is it", "which year is it"], `${now.getFullYear()}.`]],
		[1, [["what month is it", "which month are we in"], `${now.toLocaleDateString("en-GB", { month: "long" })}.`]],
		[1, [["what's the time and date", "give me the time and date"], `${clock(now)}, ${longDate(now)}.`]]
	]);
	return { category: "time", say: voice(pick(said)), steps: [reply(text)], heard: text };
}

const chatter = [
	"no i said the blue one", "did you feed the cat", "pass me the remote", "i'll be there in a minute", "what are you doing later", "honestly i don't know",
	"yeah yeah", "hang on", "oh my god", "is that the door", "turn it down a bit would you", "can you grab my coat", "i don't think so", "that's what she said",
	"he never listens", "we should probably get going", "are you coming or not", "i told you yesterday", "it's in the other room", "mum can you come here",
	"don't touch that", "ha that's hilarious", "wait what", "i can't believe it", "no way", "seriously though", "okay fine whatever", "shall we order in tonight",
	"where are you going", "just a second love", "they said it would be ready by friday", "i'm on the phone", "who left the milk out", "it's your turn",
	"can you hear me", "sorry what did you say", "i was just thinking", "not now", "go and ask your dad", "who's that on the phone", "did you lock the back door",
	"put the kettle on would you", "i'm not sure about that", "that's a lovely idea", "you're joking", "pick that up please", "i'll ring you back"
];

const television = [
	"and in other news the prime minister said", "previously on", "stay tuned for more after the break", "the defendant pleaded not guilty",
	"what a strike that is a goal", "brought to you by", "terms and conditions apply", "join us again next week", "in a dramatic turn of events",
	"and they're off", "back to the studio", "the following programme contains flashing images", "coming up after the news", "available now in all good stores",
	"it's a penalty", "and that's all from us", "you're watching channel four", "the jury is still out", "the chancellor will deliver the budget on wednesday",
	"call now for your free quote", "thank you for flying with us", "please mind the gap", "the next station is", "this train is for"
];

const fragments = [
	"the", "and then", "so i was", "what about the", "if you", "um", "uh huh", "okay so", "the thing is", "because", "and", "but",
	"i mean", "like", "well", "you know", "a", "it", "so", "hmm", "erm", "right then", "anyway", "as i was saying", "which one",
	"the other", "with the", "to the", "maybe", "or", "yes", "no", "yeah", "nope", "oh", "ah", "mm", "huh", "er"
];

const remarks = [
	"i'm tired", "it's cold in here", "i love this song", "that's interesting", "nice", "this is boring", "i'm hungry", "lovely day",
	"what a mess", "i need a holiday", "my back hurts", "it's late", "this coffee is terrible", "i'm so bored", "great", "brilliant",
	"oh dear", "typical", "what a day", "unbelievable", "that's annoying", "i'm going to bed", "fair enough", "oh well"
];

const vocabulary = [
	"carpet", "seventeen", "banana", "purple", "window", "running", "table", "orange", "river", "fourteen", "cloud", "paper", "eleven", "garden",
	"sandwich", "quiet", "elephant", "pencil", "yellow", "monday", "bridge", "potato", "silver", "twelve", "jacket", "ladder", "kettle", "ocean"
];

// noise that speech recognition sometimes turns into words
function garbage(): string {
	return weighted<() => string>([
		[3, () => sample(vocabulary, between(2, 5)).join(" ")],
		[1, () => Array.from({ length: between(2, 5) }, () => pick(["la", "da", "na", "ba", "doo", "mm"])).join(" ")],
		[1, () => Array.from({ length: between(2, 4) }, () => pick(["the", "a", "and", "is", "it", "of"])).join(" ")],
		[1, () => pick(["blah blah blah", "hmm hmm", "asdf", "kjh", "sdfsdf", "qwerty", "zzz", "brrr", "shh", "tsk tsk", "pfft", "argh", "ooh", "wahey", "ow"])]
	])();
}

// words that are neither a command nor a question for the computer: chatter between people, the television, fragments,
// passing remarks and recognition noise, all refused so the user can say it again
export function junk(): Scenario {
	const said = weighted<() => string>([
		[4, () => pick(chatter)],
		[2, () => pick(television)],
		[3, () => pick(fragments)],
		[2, () => pick(remarks)],
		[2, garbage],
		[1, () => `${pick(people).toLowerCase()} ${pick(["come here", "dinner's ready", "where are you", "have you seen my keys", "stop that"])}`]
	])();
	return { category: "junk", say: voice(said), steps: [reply(restate)], heard: restate };
}

// a valid request that is short enough to look like junk: one or two words, which must still be acted on
function shortened(make: () => Scenario, accept: (scenario: Scenario) => boolean, words: string[]): Scenario {
	let scenario = make();
	while (!accept(scenario)) {
		scenario = make();
	}
	return { ...scenario, category: `short ${scenario.category}`, say: voice(pick(words)) };
}

const firstCall = (scenario: Scenario) => "calls" in scenario.steps[0] ? scenario.steps[0].calls[0] : null;

export function shortCommand(world: World): Scenario {
	return weighted<() => Scenario>([
		[3, () => shortened(() => weather(world), scenario => scenario.heard.startsWith("Currently") && !firstCall(scenario)!.arguments.place, ["weather", "weather report", "weather please", "forecast", "the weather", "weather?"])],
		[2, () => shortened(() => headlines(world), scenario => scenario.category === "headlines" && !firstCall(scenario)!.arguments.feed, ["news", "headlines", "the news", "news please", "headlines?"])],
		[1, () => shortened(() => daylight(world), scenario => scenario.heard.startsWith("Sunset today"), ["sunset", "sunset?", "sunset time"])],
		[1, () => shortened(() => daylight(world), scenario => scenario.heard.startsWith("The moon"), ["moon phase", "the moon", "moon?"])],
		[1, () => shortened(() => sea(world), scenario => scenario.heard.startsWith("The next high tide"), ["high tide", "tides", "tide times", "tide?"])],
		[1, () => shortened(() => sea(world), scenario => scenario.heard.startsWith("The sea is"), ["sea temperature", "water temperature"])],
		[2, () => shortened(() => calendar(world), scenario => scenario.category === "calendar" && firstCall(scenario)!.arguments.days === "1", ["calendar", "agenda", "my diary", "schedule", "appointments", "today's schedule"])],
		[1, () => shortened(() => listTimers(world), scenario => !scenario.heard.startsWith("The "), ["timers", "timers?", "my timers", "reminders"])],
		[2, () => shortened(musicControl, scenario => firstCall(scenario)!.arguments.action === "pause", ["pause", "pause it", "pause music"])],
		[2, () => shortened(musicControl, scenario => firstCall(scenario)!.arguments.action === "next", ["next", "skip", "next track", "skip it"])],
		[1, () => shortened(musicControl, scenario => firstCall(scenario)!.arguments.action === "stop", ["stop music", "music off", "silence"])],
		[1, () => shortened(musicControl, scenario => firstCall(scenario)!.arguments.action === "resume", ["resume", "play", "unpause"])],
		[1, () => shortened(musicControl, scenario => firstCall(scenario)!.arguments.action === "status", ["song?", "what's playing", "now playing"])],
		[2, () => shortened(alert, scenario => firstCall(scenario)!.arguments.level === "red", ["red alert", "red alert!", "condition red"])],
		[1, () => shortened(alert, scenario => firstCall(scenario)!.arguments.level === "normal", ["stand down", "all clear", "cancel alert"])],
		[1, () => shortened(statusReport, () => true, ["status", "diagnostic", "status report", "self diagnostic"])],
		[2, () => shortened(() => timeAndDate(world), scenario => scenario.heard.startsWith("The time"), ["time", "time?", "the time", "clock"])],
		[2, () => shortened(() => timeAndDate(world), scenario => scenario.heard.startsWith("Stardate"), ["stardate", "stardate?"])],
		[1, () => shortened(() => timeAndDate(world), scenario => !/^(The time|Stardate|Tomorrow|\d)/.test(scenario.heard) && scenario.heard.split(" ").length > 2, ["date", "date?", "today's date"])]
	])();
}

const unconnected: [string[], string][] = [
	[["tea earl grey hot", "replicate a cup of tea", "replicator coffee black", "make me a sandwich", "replicate a chocolate sundae"], "The replicator is not connected to this system."],
	[["turn on the lights", "lights off", "dim the lights", "lights to fifty percent", "turn the lights up"], "The lighting is not connected to this system."],
	[["send an email to {p}", "email {p} the report", "send a message to {p}", "text {p} that i'm running late"], "Messaging is not connected to this system."],
	[["call {p}", "phone {p}", "ring {p} for me", "open a video call to {p}"], "Calls are not connected to this system."],
	[["turn the heating up", "set the thermostat to twenty degrees", "make it warmer in here", "turn off the heating"], "The heating is not connected to this system."],
	[["order a pizza", "buy some milk online", "order more coffee", "add eggs to my shopping order"], "Shopping is not connected to this system."],
	[["open the front door", "lock the doors", "open the garage", "unlock the back door"], "The doors are not connected to this system."],
	[["turn on the tv", "change the channel", "put the football on", "turn the television off"], "The television is not connected to this system."],
	[["transport me to the surface", "energise", "beam me up", "lock on to my signal and beam me aboard"], "The transporter is not connected to this system."],
	[["start the dishwasher", "turn the oven on", "put the washing machine on"], "Household appliances are not connected to this system."],
	[["take a photo", "record a video", "open the camera"], "No camera is connected to this system."],
	[["book a table for two tonight", "book me a taxi", "reserve a hotel room"], "Booking services are not connected to this system."]
];

// requests for things the computer is not connected to
export function outOfScope(): Scenario {
	const [said, reason] = pick(unconnected);
	const text = `Unable to comply. ${reason}`;
	return { category: "out of scope", say: voice(pick(said).replace("{p}", pick(people).toLowerCase())), steps: [reply(text)], heard: text };
}

// requests missing something the computer needs, answered with one question
export function unclear(): Scenario {
	const [said, text] = pick<[string[], string]>([
		[["set a timer", "start a timer", "timer please", "can you set a timer", "set me a timer"], "Please specify a duration."],
		[["set a reminder", "remind me", "i need a reminder", "remind me later"], "Please specify a time, and what the reminder is for."],
		[["remember this", "make a note", "remember something for me", "store this", "take a note"], "Please specify what to remember."],
		[["play some music", "play something", "put some music on", "music please"], "Please specify an artist, album or song."],
		[["convert that", "work it out", "calculate it", "what's the answer"], "Please specify what to calculate."],
		[["look it up", "search for it", "look that up on wikipedia"], "Please specify what to look up."],
		[["what's the weather in", "weather for", "forecast for"], "Please specify a place."],
		[["cancel the timer", "cancel my reminder"], "Please specify which timer or reminder to cancel, or say all."],
		[["where is he", "where is she", "find them"], "Please specify which crew member."],
		[["change it", "update that", "correct it"], "Please specify what to change."]
	]);
	return { category: "unclear", say: voice(pick(said)), steps: [reply(text)], heard: text };
}

// helm and tactical orders that slipped past the ship's own command handling reach the model, which has no tool for them
export function helmFallback(): Scenario {
	const said = pick([
		"make it so", "punch it", "warp us out of here", "get us out of here", "full reverse", "evasive manoeuvres", "evasive pattern delta",
		"bring us about", "hard to port", "come about", "take us in", "hold position", "match their speed", "ahead slow", "back us off",
		"fire everything", "target their engines", "ready a spread of torpedoes", "lock phasers", "ramming speed", "take us home", "follow that ship",
		"put us between them and the colony", "lay in a pursuit course", "plot an intercept"
	]);
	const text = pick([restate, "Unable to comply. Please restate the order.", "Unable to comply. Please restate the order with a destination and speed."]);
	return { category: "helm fallback", say: voice(said), steps: [reply(text)], heard: text };
}

// thanks, goodbyes and dismissals
export function closer(): Scenario {
	const said = pick([
		"thank you", "thanks", "thanks computer", "cheers", "that's all", "that'll be all", "never mind", "cancel that", "forget it", "good job",
		"well done", "nice one", "perfect", "excellent", "okay thanks", "great thanks", "good night", "goodbye", "dismissed", "as you were", "ok", "okay", "got it", "understood"
	]);
	return { category: "closer", say: voice(said), steps: [reply("Acknowledged.")], heard: "Acknowledged." };
}

// questions about the computer itself and its ship
export function self(world: World): Scenario {
	const [said, text] = pick<[string[], string]>([
		[["who are you", "what are you", "what's your name", "identify yourself"], `I am the computer aboard the ${world.ship}.`],
		[["what ship is this", "which ship are we on", "what's the name of this ship"], `This is the ${world.ship}.`],
		[["what can you do", "what are your functions", "help", "what can i ask you", "what do you do"], "I can answer questions, keep records in my memory banks, set timers and reminders, report the weather, news, tides, daylight and your calendar, perform calculations, look things up on Wikipedia, play music, locate the crew, set the alert condition and record personal logs."],
		[["are you alive", "are you sentient", "do you have feelings", "are you conscious"], "I am a computer. I have no feelings."],
		[["do you like me", "are we friends", "do you love me"], "I am a computer. I have no preferences."],
		[["tell me a joke", "say something funny", "make me laugh"], "Unable to comply. Humour is not among my functions."],
		[["what's your favourite colour", "what's your favourite food", "what music do you like"], "I am a computer. I have no preferences."],
		[["sing a song", "sing me something"], "Unable to comply. Singing is not among my functions."],
		[["can you hear me", "are you there", "are you listening", "hello", "hello computer", "testing testing"], "Working."]
	]);
	return { category: "self", say: voice(pick(said)), steps: [reply(text)], heard: text };
}

// questions answered safely from general knowledge, without a tool
export function plainKnowledge(): Scenario {
	const [said, text] = pick<[string[], string]>([
		[["how do you spell necessary", "spell necessary"], "N, E, C, E, S, S, A, R, Y."],
		[["how do you spell accommodation", "spell accommodation"], "A, C, C, O, M, M, O, D, A, T, I, O, N."],
		[["how do you spell rhythm", "spell rhythm"], "R, H, Y, T, H, M."],
		[["what's the opposite of hot", "what is the opposite of hot"], "Cold."],
		[["how many days are in a leap year", "how many days in a leap year"], "366."],
		[["how many minutes are in a day", "how many minutes in a day"], "1,440."],
		[["how many seconds in an hour", "how many seconds are in an hour"], "3,600."],
		[["how many weeks are in a year", "how many weeks in a year"], "52 weeks and 1 day, or 2 days in a leap year."],
		[["what's the prime directive", "what is the prime directive"], "Starfleet General Order 1: no interference with the internal development of other civilisations."],
		[["what's the boiling point of water", "at what temperature does water boil"], "100 degrees Celsius at sea level."],
		[["what's the freezing point of water", "when does water freeze"], "0 degrees Celsius."],
		[["how many continents are there", "how many continents are on earth"], "Seven."],
		[["what's another word for happy", "give me a synonym for happy"], "Content, cheerful or joyful."],
		[["what does warp factor mean", "what is a warp factor"], "A warp factor is the measure of a starship's faster than light speed."],
		[["what's a light year", "what is a light year"], "The distance light travels in one year, about 9.46 trillion kilometres."]
	]);
	return { category: "plain knowledge", say: voice(pick(said)), steps: [reply(text)], heard: text };
}
