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
	["stand down", "stand_down"],
	["cancel red alert", "stand_down"],
	["What does red alert mean?", "ask"],
	["How do you make wine?", "ask"],
	["How do we get to Vulcan?", "distance"],
	["How do you feel?", "model"],
	["Why are the shields down?", "model"],
	["status report", "ship_status"],
	["systems report", "ship_status"],
	["run a diagnostic", "status_report"],
	["computer status", "status_report"],
	["What's the weather like?", "weather"],
	["what's the weather like in Paris tomorrow", "weather"],
	["Will it rain at the weekend?", "model"],
	["Where is Commander Riker?", "locate_crew"],
	["who is on the bridge", "locate_crew"],
	["Who is Commander Riker?", "ask"],
	["play the prodigy", "play_music"],
	["shuffle drum and bass", "play_music"],
	["Play destination unknown on shuffle.", "play_music"],
	["set a course for Vulcan", "set_course"],
	["Set course for the Vulcan system, warp 6, engage.", "set_course"],
	["warp 6", "set_speed"],
	["maximum warp, engage", "set_speed"],
	["engage", "engage"],
	["half impulse", "set_speed"],
	["all stop", "all_stop"],
	["set course for Atlantis", "set_course"],
	["standard orbit", "orbit"],
	["enter orbit around Mars", "orbit"],
	["break orbit", "break_orbit"],
	["dock at Deep Space 9", "dock"],
	["undock", "undock"],
	["leave spacedock", "undock"],
	["depart Deep Space 9", "undock"],
	["undock from the station", "undock"],
	["where are we", "position_report"],
	["how far is Vulcan", "distance"],
	["how long to get to Bajor at warp 9", "distance"],
	["nearest starbase", "nearest_starbase"],
	["scan system", "sensor_scan"],
	["tell me about Andoria", "about_place"],
	["describe Andoria", "about_place"],
	["tell me about the ship", "about_ship"],
	["describe our vessel", "about_ship"],
	["where is the ship", "position_report"],
	["can we fire", "weapons_status"],
	["can we go to warp", "helm_status"],
	["can we go to Vulcan", "distance"],
	["can we raise the shields", "ship_status"],
	["could we go to warp", "helm_status"],
	["could we fire", "weapons_status"],
	["are the shields up", "ship_status"],
	["is it going to rain", "weather"],
	["eta", "arrival_time"],
	["shields up", "raise_shields"],
	["lower shields", "lower_shields"],
	["damage report", "damage_report"],
	["seal deck 3", "seal_breach"],
	["fire phasers", "fire"],
	["fire photon torpedoes at them", "fire"],
	["hail them", "hail_vessel"],
	["open hailing frequencies", "hail_vessel"],
	["rotate shield harmonics", "rotate_harmonics"],
	["remodulate phasers", "remodulate_weapons"],
	["on screen", "viewer_on"],
	["magnify factor four", "magnify"],
	["zoom out", "zoom_out"],
	["viewer off", "viewer_off"],
	["show the star chart", "star_chart_open"],
	["show viewscreen", "viewer_on"],
	["show me the main viewer", "viewer_on"],
	["close star chart", "star_chart_close"],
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
	["What is the capital of France?", "ask"],
	["Remember that my favourite drink is Earl Grey.", "write_memory"],
	["set a timer for five minutes", "set_timer"],
	["pause", "pause_music"],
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
		assert.equal(route("pause"), "pause_music");
		assert.equal(route("next track"), "next_track");
		assert.equal(route("turn the music off"), "stop_music");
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

	it("describes the ship: when it was built, its decks, its maximum warp and its captain", async () => {
		assert.match((await run("tell me about the ship")).reply, new RegExp(`^The .+ was built on stardate [\\d.]+\\. It has 1 deck, and a maximum speed of warp ${config.ship.maxWarp}\\. It has no captain\\.$`));
		config.crew.push({ name: "Jean-Luc Picard", rank: "Captain", bio: "", quarters: "riker", schedule: [] });
		assert.match((await run("describe our vessel")).reply, /\. Its captain is Captain Jean-Luc Picard\.$/);
		config.crew.pop();
	});

	it("says whether the ship can set off, without setting off", async () => {
		assert.match((await run("can we go to warp")).reply, new RegExp(`^Affirmative\. We can go to warp ${config.ship.maxWarp}, once released from Earth Spacedock\.$`));
		assert.equal(ship.docked, "Earth Spacedock");
		assert.match((await run("can we go to Vulcan")).reply, /^Vulcan is [\d.]+ light years away/);
		assert.equal(ship.course, null);
	});

	it("finds the crew", async () => {
		assert.equal((await run("where is Riker")).reply, "Commander Riker is on the bridge.");
	});

	it("logs a command as said and names it", async () => {
		const { events } = await run("shields up");
		assert.deepEqual(events.slice(0, 2), [{ type: "log", question: "shields up" }, { type: "action", text: "raise_shields", confirm: "executed" }]);
	});

	it("answers a hail on screen, once, doing what was to be done once it was answered", async () => {
		let answered = 0;
		receive("Admiral Picard", "Report to Starbase 11.", "admiral", null, () => answered++);
		assert.equal((await run("any messages")).reply, "1 transmission waiting, from Admiral Picard.");
		assert.equal(route("on screen"), "answer_hail");
		assert.equal((await run("on screen")).reply, "On screen.");
		assert.equal(answered, 1);
		assert.equal(route("on screen"), "viewer_on");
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
