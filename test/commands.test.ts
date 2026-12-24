import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { hear } from "../server/command.ts";
import { receive } from "../server/comms.ts";
import config from "../server/config.ts";
import { musicPlayer } from "../server/music.ts";
import { ship } from "../server/ship/model.ts";
import { release, setMode, state } from "../server/state.ts";
import { route, run } from "./helpers.ts";

// what each command recognises, and what it must leave for the language model
const routes: [string, string][] = [
	["red alert", "set_alert"],
	["Go to yellow alert.", "set_alert"],
	["condition blue", "set_alert"],
	["stand down", "set_alert"],
	["cancel red alert", "set_alert"],
	["What does red alert mean?", "model"],
	["status report", "ship_systems"],
	["systems report", "ship_systems"],
	["run a diagnostic", "status_report"],
	["computer status", "status_report"],
	["What's the weather like?", "get_weather"],
	["what's the weather like in Paris tomorrow", "get_weather"],
	["Will it rain at the weekend?", "model"],
	["Where is Commander Riker?", "locate_crew"],
	["who is on the bridge", "locate_crew"],
	["Who is Commander Riker?", "model"],
	["play the prodigy", "play_music"],
	["shuffle drum and bass", "play_music"],
	["Play destination unknown on shuffle.", "play_music"],
	["set a course for Vulcan", "helm"],
	["Set course for the Vulcan system, warp 6, engage.", "helm"],
	["warp 6", "helm"],
	["maximum warp, engage", "helm"],
	["engage", "helm"],
	["half impulse", "helm"],
	["all stop", "helm"],
	["set course for Atlantis", "helm"],
	["standard orbit", "manoeuvre"],
	["enter orbit around Mars", "manoeuvre"],
	["break orbit", "manoeuvre"],
	["dock at Deep Space 9", "manoeuvre"],
	["undock", "manoeuvre"],
	["leave spacedock", "manoeuvre"],
	["depart Deep Space 9", "manoeuvre"],
	["undock from the station", "manoeuvre"],
	["where are we", "charts"],
	["how far is Vulcan", "charts"],
	["how long to get to Bajor at warp 9", "charts"],
	["nearest starbase", "charts"],
	["scan system", "charts"],
	["tell me about Andoria", "charts"],
	["eta", "charts"],
	["shields up", "ship_systems"],
	["lower shields", "ship_systems"],
	["damage report", "ship_systems"],
	["seal deck 3", "ship_systems"],
	["fire phasers", "ship_systems"],
	["on screen", "viewscreen"],
	["magnify factor four", "viewscreen"],
	["zoom out", "viewscreen"],
	["viewer off", "viewscreen"],
	["show the star chart", "display"],
	["show viewscreen", "viewscreen"],
	["show me the main viewer", "viewscreen"],
	["close star chart", "display"],
	["any messages", "check_messages"],
	["replay last message", "replay_message"],
	["show missions", "list_missions"],
	["clear messages", "clear_messages"],
	["begin mission ion storm", "begin_mission"],
	["list missions", "list_missions"],
	["abort mission", "abort_mission"],
	["initiate self-destruct sequence", "self_destruct"],
	["cancel auto destruct", "self_destruct"],
	["authorisation Picard four seven alpha", "authorisation"],
	["command authorisation Picard four seven alpha", "authorisation"],
	["What is the capital of France?", "model"],
	["Remember that my favourite drink is Earl Grey.", "model"],
	["set a timer for five minutes", "model"],
	["pause", "model"],
	["the weather was lovely yesterday", "model"]
];

describe("hearing a command", () => {
	it("keeps the code apart from the command", () => {
		assert.deepEqual(hear("Status report, authorisation Picard four seven alpha."), { text: "Status report", words: "status report", code: "Picard four seven alpha.", history: [] });
	});

	it("has no code when none is given", () => {
		assert.equal(hear("red alert").code, null);
	});

	it("reduces a command to its bare words", () => {
		assert.equal(hear("Please, show me the star chart!").words, "show me star chart");
	});

	it("takes a command as given, with no wake word needed", () => {
		assert.equal(hear("red alert").words, "red alert");
	});
});

// the ways a course is set, as said and as speech recognition hears them
const courses = [
	"set a course for Vulcan",
	"setting a course for Vulcan",
	"plot a course for Vulcan",
	"plot a course to Vulcan",
	"plotting a course for Vulcan",
	"chart a course for Vulcan",
	"charting a course to Vulcan",
	"lay in a course for Vulcan",
	"laying a course for Vulcan",
	"laying in a course for Vulcan",
	"lay a course for Vulcan",
	"change course for Vulcan",
	"alter course to Vulcan",
	"set our course for Vulcan",
	"set a heading for Vulcan",
	"course for Vulcan",
	"Plot a course for the Vulcan system, please."
];

describe("routing", () => {
	for (const [said, command] of routes) {
		it(`"${said}" goes to ${command}`, () => {
			assert.equal(route(said), command);
		});
	}

	for (const said of courses) {
		it(`"${said}" lays in a course for Vulcan`, async () => {
			assert.match((await run(said)).reply, /^Course laid in for (?:the )?Vulcan(?: system)?, [\d.]+ light years away\.$/);
		});
	}

	it("controls the music only while some is queued", () => {
		musicPlayer().queue.push({ path: "a.mp3", title: "Firestarter", album: "", artist: "The Prodigy" });
		assert.equal(route("pause"), "music_control");
		assert.equal(route("next track"), "music_control");
		assert.equal(route("turn the music off"), "music_control");
		assert.equal(route("pause the war in heaven"), "model");
		musicPlayer().queue.length = 0;
	});
});

describe("modes", () => {
	afterEach(() => {
		setMode("command");
		state.destruct = null;
		release();
	});

	it("takes everything down while recording a personal log, until it is closed", () => {
		setMode("dictation");
		assert.equal(route("Captain's log, we have arrived at Vulcan."), "personal_log");
		assert.equal(route("red alert"), "personal_log");
		assert.equal(route("end log"), "end_log");
		assert.equal(route("initiate self-destruct"), "self_destruct");
	});

	it("refuses everything but the self-destruct command and codes while the countdown runs", () => {
		state.destruct = Date.now() + 60000;
		assert.equal(route("red alert"), "lockdown");
		assert.equal(route("What is the capital of France?"), "lockdown");
		assert.equal(route("cancel self-destruct"), "self_destruct");
		assert.equal(route("authorisation Picard four seven alpha"), "authorisation");
	});

	it("closes the personal log", async () => {
		setMode("dictation");
		assert.equal((await run("stop recording the log")).reply, "Personal log closed.");
		assert.equal(state.mode, "command");
	});
});

describe("replies", () => {
	it("raises an alert with the code given with it, raising the shields, and stands down, leaving them up", async () => {
		await run("lower shields");
		assert.equal((await run("red alert, authorisation Picard four seven alpha")).reply, "Red alert.");
		assert.equal(state.condition, "red");
		assert.equal(ship.shields, true);
		assert.equal((await run("yellow alert, authorisation Picard four seven alpha")).reply, "Yellow alert.");
		assert.equal((await run("stand down, authorisation Picard four seven alpha")).reply, "Standing down.");
		assert.equal((await run("raise shields")).reply, "Shields are already raised.");
		await run("lower shields");
	});

	it("gives the ship's status", async () => {
		assert.match((await run("status report")).reply, /^Condition green\. We are docked at Earth Spacedock, in the Sol system\.(?: A course is laid in for .+, not yet engaged\.)? Shields are (?:raised|lowered)\. Weapons are ready\. Hull integrity at 100 percent\. All systems are operational\.$/);
	});

	it("finds the crew", async () => {
		assert.equal((await run("where is Riker")).reply, "Commander Riker is on the bridge.");
	});

	it("logs a command as said and names it", async () => {
		const { events } = await run("shields up");
		assert.deepEqual(events.slice(0, 2), [{ type: "log", question: "shields up" }, { type: "action", text: "ship_systems", confirm: "executed" }]);
	});

	it("answers a hail on screen, once, doing what was to be done once it was answered", async () => {
		let answered = 0;
		receive("Admiral Picard", "Report to Starbase 11.", "admiral", () => answered++);
		assert.equal((await run("any messages")).reply, "1 transmission waiting, from Admiral Picard.");
		assert.equal(route("on screen"), "answer_hail");
		assert.equal((await run("on screen")).reply, "On screen.");
		assert.equal(answered, 1);
		assert.equal(route("on screen"), "viewscreen");
		assert.equal((await run("replay last message")).reply, "Message from Admiral Picard.");
		assert.equal(answered, 1);
	});

	it("gives the weather and puts it on the viewer", async () => {
		const forecast = {
			current: { temperature_2m: 11.6, apparent_temperature: 9.2, weather_code: 61, wind_speed_10m: 14.4, wind_direction_10m: 225 },
			daily: { weather_code: [61, 3], temperature_2m_max: [12.4, 10], temperature_2m_min: [7.5, 6], precipitation_probability_max: [80, 20] }
		};
		mock.method(globalThis, "fetch", () => Promise.resolve(new Response(JSON.stringify(forecast))));
		ship.viewer = false;
		assert.equal((await run("what's the weather like")).reply, `${config.weather.place} now: light rain, 12 degrees Celsius, feels like 9, wind 14 kilometres per hour from the south west. Today in ${config.weather.place}: light rain, high 12 degrees, low 8 degrees, 80 percent chance of rain.`);
		assert.equal(ship.viewer, true);
		mock.restoreAll();
	});
});
