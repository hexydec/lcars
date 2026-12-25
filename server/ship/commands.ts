import type { Act } from "../command.ts";
import config from "../config.ts";
import { broadcast, type Panel } from "../events.ts";
import { shipTime } from "../../shared/spoken.ts";
import { distance, findPlace, findSystem, nearest, nearestStarbase, systemName } from "../starmap.ts";
import { digits, numberWords } from "../words.ts";
import { findContact, sensorScan } from "./contacts.ts";
import { offlineList } from "./damage.ts";
import { journeyHours, lightYears } from "./measures.ts";
import { destinationName, here, online, ship, weaponsReady, type Speed } from "./model.ts";
import { about, allStop, approachPlace, breakOrbit, dock, face, goThrough, helm, howFar, journey, location, lookUp, orbit, setCourse, show, speedOf, turnBy, undock, warpFactor, whereIs } from "./navigation.ts";
import { fireAt, hailVessel, remodulateWeapons, rotateHarmonics } from "./programs.ts";
import { damaged, damageReport, decks, restartShip, shipStatus } from "./systems.ts";
import { shipReplies } from "./view.ts";

// the ship's commands as the phrase tree reaches them: each only works out what was asked for from the words after its keywords, and
// leaves doing it to navigation, the ship's systems and the vessels' programs, which the language model's helm tool also uses

// the ways a speed is given, "warp 6", "maximum warp" or "half impulse", and the words for setting off at the end of an order
const speeds = "(?:maximum|max) (?:warp|speed)|warp(?: factor)? (?:maximum|max)|warp(?: factor)? (?:\\d|one|two|three|four|five|six|seven|eight|nine|ten)[\\w ]*?|(?:full |half |one quarter |quarter )?impulse";
const engaging = / (?:and )?(?:engage|make it so|punch it|go)$/;

// a target as said, or none for the nearest vessel when it is put as "them" or "it"
const pronoun = /^(?:them|it|him|her|vessel|ship|enemy|target|will)$/;

// what an order is for, at what speed, and whether to set off, from the words after its keywords, as in "for Vulcan at warp 6, engage"
function order(rest: string): { target: string; speed: Speed | null; engage: boolean } {
	const engage = engaging.test(` ${rest}`),
			given = new RegExp(`^(.*?)(?:(?:^| )(?:(?:at|ahead) )?(${speeds}))?$`).exec(` ${rest}`.replace(engaging, "").trim())!;
	return { target: given[1].replace(/^(?:back )?(?:(?:for|to|towards|toward|into orbit of) )?/, ""), speed: given[2] ? speedOf(given[2]) : null, engage };
}

// set the main viewer's magnification, as a factor, kept between normal and the most the config allows
function zoom(factor: number, reply: string[]): void {
	ship.viewer = true;
	ship.magnify = Math.min(config.ship.maxMagnify, Math.max(1, Math.round(factor * 10) / 10));
	reply.push(ship.magnify === 1 ? "Normal view." : `Magnification factor ${ship.magnify}.`);
}

// change what the interface shows
function panel(shown: Panel, said: string): Act {
	return reply => {
		broadcast({ type: "panel", panel: shown });
		reply.push(said);
	};
}

export const shipHandlers = shipReplies({

	// a course for somewhere, "set course for Vulcan, warp 6, engage", "take us back to Earth", or a speed and setting off alone
	set_course: ({ rest }) => reply => {
		const given = order(rest);
		if (given.target) {
			setCourse(given.target, given.speed, given.engage, reply);
		} else if (given.speed || given.engage) {
			helm(null, given.speed, given.engage, reply);
		} else {
			reply.push("Please specify a destination.");
		}
	},

	// a speed, with the keywords that led here, as "warp" in "warp 6", "set speed to warp 6", "go to maximum warp, engage"
	set_speed: ({ path, rest }) => reply => {
		const said = ` ${[...path, rest].join(" ")}`,
				speed = new RegExp(`(?:^| )(${speeds})$`).exec(said.replace(engaging, "").trim());
		if (speed) {
			helm(null, speedOf(speed[1]), engaging.test(said), reply);
		} else {
			reply.push("Please specify a speed.");
		}
	},

	engage: () => reply => helm(null, null, true, reply),

	all_stop: () => allStop,

	// approaching something, or the sensor contact in the system: "approach Mars at half impulse", "take us closer to the wormhole"
	approach: ({ rest }) => reply => {
		const given = /^(?:(?:to|towards|toward|on) )?(.*?)(?:(?:^| )(?:at )?((?:full |half |one quarter |quarter )?impulse))?$/.exec(rest)!;
		approachPlace(given[1] || null, given[2] ? speedOf(given[2]) : null, reply);
	},

	// going through a wormhole or into a system, named after the keywords or as found for "enter"
	go_through: ({ rest, named }) => reply => {
		const given = order(rest),
				target = named.wormhole ?? named.system ?? given.target;
		if (target) {
			goThrough(target, given.speed, given.engage, reply);
		} else {
			reply.push("Please specify what to go through.");
		}
	},

	// turning where the ship is, "turn 45 degrees to port", "come about"; to port is anticlockwise, and a turn by degrees alone is to
	// starboard
	turn: ({ path, rest }) => reply => {
		const said = [...path, rest].join(" "),
				number = said.split(" ").map(word => numberWords[word] ?? word).find(word => /^\d+(?:\.\d+)?$/.test(word)),
				side = /\b(port|left|starboard|right)\b/.exec(said);
		if (/\b(?:about|around)\b|reverse heading/.test(said)) {
			turnBy(180, reply);
		} else if (number !== undefined || side) {
			turnBy((side && /port|left/.test(side[1]) ? 1 : -1) * Number(number ?? 90), reply);
		} else {
			reply.push("Turn which way?");
		}
	},

	face: ({ rest }) => reply => {
		if (rest) {
			face(rest, reply);
		} else {
			reply.push("Please specify what to face.");
		}
	},

	// something around the ship on the main viewer, "show Mars", "put the planets on screen"
	show_on_viewer: ({ rest }) => reply => {
		const target = rest.replace(/ ?\bon (?:main )?(?:screen|viewer|viewscreen)$/, "");
		if (target) {
			show(target, reply);
		} else {
			reply.push("Please specify what to show.");
		}
	},

	orbit: ({ rest }) => reply => orbit(rest.replace(/^(?:(?:around|of|over) )?/, "") || null, reply),

	break_orbit: () => breakOrbit,

	dock: ({ rest }) => reply => dock(rest.replace(/^(?:(?:at|with) )?/, "") || null, reply),

	// leaving a station, "undock", "leave Spacedock", "undock from the station", the station named only when it is one
	undock: ({ rest }) => reply => {
		const target = rest.replace(/^(?:from )?/, "");
		undock(/^(?:dock|docking bay|bay|station|starbase|space ?dock)?$/.test(target) ? null : target, reply);
	},

	position_report: () => reply => {
		reply.push(location());
	},

	arrival_time: () => reply => {
		const course = ship.course,
				left = course ? distance(here(), findSystem(course.system)!) : 0;
		reply.push(!course ? "We are not under way." : course.warp ? `Arrival at ${destinationName(course)} in ${shipTime(journeyHours(left, course.warp))}.` : `Arrival at ${destinationName(course)} in a few moments.`);
	},

	// how far somewhere is, and how long it would take, "how far is Vulcan", "how long to get to Bajor at warp 9"
	distance: ({ rest }) => reply => {
		const given = /^(?:(?:is|away is|to|are we from|from) )?(.+?)(?: (?:at )?(maximum warp|max warp|warp(?: factor)? [\w ]+?))?$/.exec(rest),
				place = given ? lookUp(given[1]) : null;
		if (place) {
			reply.push(howFar(place, warpFactor(given![2] ?? "")));
		} else if (given) {
			reply.push(`Unable to locate ${given[1]}.`);
		} else {
			reply.push("Please specify where.");
		}
	},

	nearest_starbase: () => reply => {
		const base = nearestStarbase(here()),
				span = distance(here(), base.system),
				where = base.station!.name === base.system.name ? "" : ` in ${systemName(base.system)},`;
		reply.push(span < 0.05 ? `We are at ${base.station!.name}.` : `The nearest starbase is ${base.station!.name},${where} ${lightYears(span)} away. ${journey(span, config.ship.cruisingWarp)}`);
	},

	nearby_systems: () => reply => {
		const position = here(),
				found = nearest(position, 6).filter(system => system.name !== ship.system).slice(0, 5);
		reply.push(`Nearest systems: ${found.map(system => `${system.name}, ${lightYears(distance(position, system))}`).join("; ")}.`);
	},

	// a sensor scan of the system the ship is in, or one named, "scan", "what planets are in Bajor"; a sensor contact named is scanned with
	// the system it is in
	sensor_scan: ({ rest }) => reply => {
		const target = rest.replace(/^(?:(?:in|of) )?/, "").replace(/^(?:system|this system|here|there|area|sector)$/, ""),
				place = target ? findPlace(target) : null,
				contact = target && !place && ship.system ? findContact(ship.system, target) : null,
				system = place ? place.system : ship.system ? findSystem(ship.system) : null;
		if (!online("sensors")) {
			reply.push(`Unable to comply. ${offlineList(["sensors"])}`);
		} else if (target && !place && !contact) {
			reply.push(`Unable to locate ${target}.`);
		} else if (system) {
			reply.push(sensorScan(system, system.name === ship.system));
		} else {
			reply.push(ship.course ? "We are at warp. There are no planets within sensor range." : "We are in deep space. There are no planets within sensor range.");
		}
	},

	// where a place is, how far away and in which system, or that a sensor contact is here, "where is Vulcan"
	locate_place: ({ rest, named }) => reply => {
		const target = named.place ?? rest,
				place = target ? lookUp(target) : null,
				contact = target && !place && ship.system ? findContact(ship.system, target) : null;
		if (place) {
			reply.push(whereIs(place));
		} else if (contact) {
			reply.push(`Sensors detect ${contact.description} in this system.`);
		} else if (target) {
			reply.push(`Unable to locate ${target}.`);
		} else {
			reply.push("Please specify a place.");
		}
	},

	// what is known of a place, or that a sensor contact is here, "tell me about Andoria", "what is Andoria"
	about_place: ({ rest, named }) => reply => {
		const target = named.place ?? rest.replace(/^about /, ""),
				place = target ? lookUp(target) : null,
				contact = target && !place && ship.system ? findContact(ship.system, target) : null;
		if (place) {
			reply.push(about(place));
		} else if (contact) {
			reply.push(`Sensors detect ${contact.description} in this system.`);
		} else if (target) {
			reply.push(`Unable to locate ${target}.`);
		} else {
			reply.push("Please specify a place.");
		}
	},

	raise_shields: () => reply => {
		if (!online("shields")) {
			reply.push(`Unable to comply. ${offlineList(["shields"])}`);
		} else {
			reply.push(ship.shields ? "Shields are already raised." : "Shields raised.");
			ship.shields = true;
		}
	},

	lower_shields: () => reply => {
		reply.push(ship.shields ? "Shields lowered." : "Shields are already lowered.");
		ship.shields = false;
	},

	integrity_on: () => reply => {
		reply.push(!online("integrity") ? `Unable to comply. ${offlineList(["integrity"])}` : ship.integrity ? "The structural integrity field is already at maximum." : "Diverting power to the structural integrity field.");
		ship.integrity = online("integrity");
	},

	integrity_off: () => reply => {
		reply.push(ship.integrity ? "Structural integrity field at normal power." : "The structural integrity field is at normal power.");
		ship.integrity = false;
	},

	ship_status: () => reply => {
		reply.push(shipStatus());
	},

	damage_report: () => reply => {
		reply.push(damageReport());
	},

	// sealing a breached deck, "seal deck 3", or every breach when no deck is named
	seal_breach: ({ rest }) => reply => {
		const named = /\bdeck (\w+)/.exec(rest),
				deck = named ? Number(digits(named[1])) : null;
		if (deck !== null && Number.isNaN(deck)) {
			reply.push(`Unable to locate deck ${named![1]}.`);
		} else if (deck !== null && ship.breaches.includes(deck)) {
			ship.breaches = ship.breaches.filter(item => item !== deck);
			reply.push(`Deck ${deck} sealed. Emergency force fields are holding.`);
		} else if (deck !== null) {
			reply.push(`There is no hull breach on deck ${deck}.`);
		} else {
			reply.push(ship.breaches.length ? `${decks(ship.breaches)[0].toUpperCase()}${decks(ship.breaches).slice(1)} sealed. Emergency force fields are holding.` : "There are no hull breaches.");
			ship.breaches = [];
		}
	},

	send_repairs: () => reply => {
		if (ship.breaches.length) {
			reply.push(`Repair crews cannot work while the hull is open. Seal ${decks(ship.breaches)} first.`);
		} else if (!damaged()) {
			reply.push("There is no damage to repair.");
		} else if (ship.repairing) {
			reply.push(`Repair crews are already at work. Hull integrity at ${Math.round(ship.hull)} percent.`);
		} else {
			ship.repairing = true;
			reply.push("Repair crews dispatched. I will tell you when repairs are complete.");
		}
	},

	weapons_status: () => reply => {
		reply.push(weaponsReady() ? "Phasers and photon torpedoes are ready." : "Weapons are offline.");
	},

	// firing on a vessel, "fire phasers at the Borg cube", "fire photon torpedoes", "attack them", the nearest when none is named
	fire: ({ rest }) => reply => {
		const shot = /^(?:(phasers?|(?:photon |quantum )?torpedo(?:e?s)?|all weapons) ?)?(?:(?:at|on) ?)?(.*?)(?: ?at will)?$/.exec(rest)!,
				target = shot[2] && !pronoun.test(shot[2]) ? shot[2] : null;
		fireAt(target, /torpedo/.test(shot[1] ?? "") ? "torpedo" : "phaser", reply);
	},

	// hailing a vessel, "hail the courier", the nearest when none is named
	hail_vessel: ({ rest }) => reply => hailVessel(rest && !pronoun.test(rest) ? rest : null, reply),

	rotate_harmonics: () => rotateHarmonics,

	remodulate_weapons: () => remodulateWeapons,

	viewer_on: () => reply => {
		ship.viewer = true;
		panel("viewscreen", "On screen.")(reply);
	},

	viewer_off: () => reply => {
		ship.viewer = false;
		reply.push("Viewer off.");
	},

	// magnifying the main viewer by a factor, "magnify factor four", or doubling it when none is given
	magnify: ({ rest }) => reply => {
		const factor = rest.replace(/^(?:by )?(?:factor )?/, "").replace(/ ?times$/, ""),
				given = factor ? Number(digits(factor)) : null;
		if (given === null) {
			zoom(ship.magnify * 2, reply);
		} else if (Number.isNaN(given)) {
			reply.push("Please specify a magnification factor.");
		} else {
			zoom(given, reply);
		}
	},

	zoom_out: () => reply => zoom(ship.magnify / 2, reply),

	normal_view: () => reply => zoom(1, reply),

	star_chart_open: () => panel("chart", "Star chart."),

	star_chart_close: () => panel("log", "Acknowledged."),

	// once the ship is lost: taking command of a new one where the config says, and refusing anything else
	restart: () => reply => {
		restartShip();
		reply.push(`Starfleet has commissioned a new ship. The ${config.ship.name} is waiting for you at ${config.ship.start}.`);
	},

	lost_ship: () => reply => {
		reply.push(`Unable to comply. The ship has been ${ship.lost}. Say restart to take command of a new one.`);
	}
});
