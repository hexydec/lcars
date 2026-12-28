import type { Act } from "../command.ts";
import config from "../config.ts";
import { broadcast, type Panel } from "../events.ts";
import { shipTime } from "../../shared/spoken.ts";
import { shipSaid } from "../plan.ts";
import { distance, findPlace, findSystem, nearest, nearestStarbase, systemName, type Place } from "../starmap.ts";
import { digits, numberWords } from "../words.ts";
import { sensorScan } from "./contacts.ts";
import { offlineList } from "./damage.ts";
import { journeyHours, lightYears } from "./measures.ts";
import { currentCourse, destinationName, here, online, ship, weaponsReady, type Speed } from "./model.ts";
import { about, allStop, approachPlace, breakOrbit, contactHere, dock, face, findable, goThrough, helm, helmReady, howFar, journey, lastMentioned, location, lookUp, mention, orbit, setCourse, show, speedOf, turnBy, undock, warpFactor, whereIs, whereNow } from "./navigation.ts";
import { fireAt, hailVessel, remodulateWeapons, rotateHarmonics } from "./programs.ts";
import { damaged, damageReport, decks, repairsTo, restartShip, shipStatus } from "./systems.ts";
import { shipReplies } from "./view.ts";

// the ship's commands as the phrase tree reaches them: each only works out what was asked for from the words after its keywords, and
// leaves doing it to navigation, the ship's systems and the vessels' programs

// the ways a speed is given, "warp 6", "maximum warp" or "half impulse", and the words for setting off at the end of an order
const speeds = "(?:maximum|max) (?:warp|speed)|warp(?: factor)? (?:maximum|max)|warp(?: factor)? (?:\\d|one|two|three|four|five|six|seven|eight|nine|ten)[\\w ]*?|(?:full |half |one quarter |quarter )?impulse";
const engaging = / (?:and )?(?:engage|make it so|punch it|go)$/;

// a target as said, or none for the nearest vessel when it is put as "them" or "it"
const pronoun = /^(?:them|it|him|her|vessel|ship|enemy|target|will)$/;

// what an order is for, at what speed, as said, and whether to set off, from the words after its keywords, as in "for Vulcan at warp 6, engage"
function order(rest: string): { target: string; speed: string; engage: string } {
	const engage = engaging.exec(` ${rest}`),
			given = new RegExp(`^(.*?)(?:(?:^| )(?:(?:at|ahead) )?(${speeds}))?$`).exec(` ${rest}`.replace(engaging, "").trim())!;
	return { target: given[1].replace(/^(?:back )?(?:(?:for|to|towards|toward|into orbit of) )?/, ""), speed: given[2] ?? "", engage: engage ? engage[0].replace(/^ (?:and )?/, "") : "" };
}

// a speed as said, as "warp 6" or "full impulse", or null when what was said isn't one
function speedFrom(text: string): Speed | null {
	return /\b(?:warp|impulse)\b/.test(text) ? speedOf(text) : null;
}

// whether a place, sensor contact or vessel named is somewhere the ship knows of, or none was named
function known(name: string): boolean {
	return !name || findable(name);
}

// a magnification factor as said, as "factor four" or "by 3 times", null when none was given, or NaN when it isn't a number
function factorOf(text: string): number | null {
	const factor = text.replace(/^(?:by )?(?:factor )?/, "").replace(/ ?times$/, "");
	return factor ? Number(digits(factor)) : null;
}

// set the main viewer's magnification, as a factor, kept between normal and the most the config allows
function zoom(factor: number, reply: string[]): void {
	ship.viewer = true;
	ship.magnify = Math.min(config.ship.maxMagnify, Math.max(1, Math.round(factor * 10) / 10));
	reply.push(ship.magnify === 1 ? "Normal view." : `Magnification factor ${ship.magnify}.`);
}

// point out a place asked about on the star chart, its system selected with the place in it marked, and keep it as the place a course
// is set for when none is named
function pointOut(place: Place): void {
	mention(place);
	broadcast({ type: "panel", panel: "chart", focus: { system: place.system.name, place: place.wormhole?.name ?? place.station?.name ?? place.planet?.name ?? null } });
}

// change what the interface shows
function panel(shown: Panel, said: string): Act {
	return reply => {
		broadcast({ type: "panel", panel: shown, focus: null });
		reply.push(said);
	};
}

export const shipHandlers = shipReplies({

	// a course for somewhere, "set course for Vulcan, warp 6, engage", "take us back to Earth", or a speed and setting off alone; one for
	// "it" or "there", or with nothing more said, is for the place last asked about, as "tell me about Bajor" then "lay in a course"
	set_course: {
		parse: ({ rest }) => {
			const given = order(rest),
					referred = /^(?:it|there)$/.test(given.target) || (!given.target && !given.speed && !given.engage);
			return { destination: referred ? lastMentioned() : given.target, speed: given.speed, engage: given.engage };
		},
		ready: ({ destination, speed, engage }) => destination ? findable(destination) : Boolean(speedFrom(speed) || engage),
		act: ({ destination, speed, engage }) => reply => {
			if (destination) {
				setCourse(destination, speedFrom(speed), Boolean(engage), reply);
			} else if (speedFrom(speed) || engage) {
				helm(null, speedFrom(speed), Boolean(engage), reply);
			} else {
				reply.push("Please specify a destination.");
			}
		}
	},

	// a speed, with the keywords that led here, as "warp" in "warp 6", "set speed to warp 6", "go to maximum warp, engage"
	set_speed: {
		parse: ({ path, rest }) => {
			const said = ` ${[...path, rest].join(" ")}`,
					engage = engaging.exec(said),
					speed = new RegExp(`(?:^| )(${speeds})$`).exec(said.replace(engaging, "").trim());
			return { speed: speed?.[1] ?? "", engage: engage ? engage[0].replace(/^ (?:and )?/, "") : "" };
		},
		ready: ({ speed }) => speedFrom(speed) !== null,
		act: ({ speed, engage }) => reply => {
			if (speedFrom(speed)) {
				helm(null, speedFrom(speed), Boolean(engage), reply);
			} else {
				reply.push("Please specify a speed.");
			}
		}
	},

	engage: () => reply => helm(null, null, true, reply),

	all_stop: () => allStop,

	// approaching something, or the sensor contact in the system: "approach Mars at half impulse", "take us closer to the wormhole"
	approach: {
		parse: ({ rest }) => {
			const given = /^(?:(?:to|towards|toward|on) )?(.*?)(?:(?:^| )(?:at )?((?:full |half |one quarter |quarter )?impulse))?$/.exec(rest)!;
			return { target: given[1], speed: given[2] ?? "" };
		},
		ready: ({ target }) => known(target),
		act: ({ target, speed }) => reply => approachPlace(target || null, speedFrom(speed), reply)
	},

	// going through a wormhole or into a system, named after the keywords or as found for "enter"
	go_through: {
		parse: ({ rest, named }) => {
			const given = order(rest);
			return { wormhole: named.wormhole ?? named.system ?? given.target, speed: given.speed, engage: given.engage };
		},
		ready: ({ wormhole }) => Boolean(wormhole),
		act: ({ wormhole, speed, engage }) => reply => {
			if (wormhole) {
				goThrough(wormhole, speedFrom(speed), Boolean(engage), reply);
			} else {
				reply.push("Please specify what to go through.");
			}
		}
	},

	// turning where the ship is, "turn 45 degrees to port", "come about"; to port is anticlockwise, and a turn by degrees alone is to
	// starboard
	turn: {
		parse: ({ path, rest }) => {
			const said = [...path, rest].join(" "),
					side = /\b(port|left|starboard|right)\b/.exec(said);
			return { direction: /\b(?:about|around)\b|reverse heading/.test(said) ? "about" : side?.[1] ?? "", angle: said.split(" ").map(word => numberWords[word] ?? word).find(word => /^\d+(?:\.\d+)?$/.test(word)) ?? "" };
		},
		ready: ({ direction, angle }) => Boolean(direction || angle),
		act: ({ direction, angle }) => reply => {
			const degrees = /\d+(?:\.\d+)?/.exec(angle.split(" ").map(word => numberWords[word] ?? word).join(" "))?.[0];
			if (/\b(?:about|around)\b/.test(direction)) {
				turnBy(180, reply);
			} else if (degrees !== undefined || direction) {
				turnBy((/port|left/.test(direction) ? 1 : -1) * Number(degrees ?? 90), reply);
			} else {
				reply.push("Turn which way?");
			}
		}
	},

	face: {
		parse: ({ rest }) => ({ target: rest }),
		ready: ({ target }) => Boolean(target),
		act: ({ target }) => reply => {
			if (target) {
				face(target, reply);
			} else {
				reply.push("Please specify what to face.");
			}
		}
	},

	// something around the ship on the main viewer, "show Mars", "put the planets on screen"
	show_on_viewer: {
		parse: ({ rest }) => ({ target: rest.replace(/ ?\bon (?:main )?(?:screen|viewer|viewscreen)$/, "") }),
		ready: ({ target }) => Boolean(target),
		act: ({ target }) => reply => {
			if (target) {
				show(target, reply);
			} else {
				reply.push("Please specify what to show.");
			}
		}
	},

	orbit: {
		parse: ({ rest }) => ({ planet: rest.replace(/^(?:(?:around|of|over) )?/, "") }),
		ready: ({ planet }) => known(planet),
		act: ({ planet }) => reply => orbit(planet || null, reply)
	},

	break_orbit: () => breakOrbit,

	dock: {
		parse: ({ rest }) => ({ station: rest.replace(/^(?:(?:at|with) )?/, "") }),
		ready: ({ station }) => known(station),
		act: ({ station }) => reply => dock(station || null, reply)
	},

	// leaving a station, "undock", "leave Spacedock", "undock from the station", the station named only when it is one
	undock: {
		parse: ({ rest }) => {
			const target = rest.replace(/^(?:from )?/, "");
			return { station: /^(?:dock|docking bay|bay|station|starbase|space ?dock)?$/.test(target) ? "" : target };
		},
		ready: ({ station }) => known(station),
		act: ({ station }) => reply => undock(station || null, reply)
	},

	position_report: () => reply => {
		reply.push(location());
	},

	arrival_time: () => reply => {
		const course = currentCourse(),
				left = course ? distance(here(), findSystem(course.system)!) : 0;
		reply.push(!course ? "We are not under way." : course.warp && course.origin !== course.system ? `Arrival at ${destinationName(course)} in ${shipTime(journeyHours(left, course.warp))}.` : `Arrival at ${destinationName(course)} in a few moments.`);
	},

	// how far somewhere is, and how long it would take, "how far is Vulcan", "how long to get to Bajor at warp 9"
	distance: {
		parse: ({ rest }) => {
			const given = /^(?:(?:is|away is|to|are we from|from) )?(.+?)(?: (?:at )?(maximum warp|max warp|warp(?: factor)? [\w ]+?))?$/.exec(rest);
			return { place: given?.[1] ?? "", speed: given?.[2] ?? "" };
		},
		ready: ({ place }) => Boolean(place) && lookUp(place) !== null,
		act: ({ place, speed }) => reply => {
			const found = place ? lookUp(place) : null;
			if (found) {
				pointOut(found);
				reply.push(howFar(found, warpFactor(speed)));
			} else if (place) {
				reply.push(`Unable to locate ${place}.`);
			} else {
				reply.push("Please specify where.");
			}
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
				now = whereNow().system,
				found = nearest(position, 6).filter(system => system.name !== now).slice(0, 5);
		reply.push(`Nearest systems: ${found.map(system => `${system.name}, ${lightYears(distance(position, system))}`).join("; ")}.`);
	},

	// a sensor scan of the system the ship is in, or one named, "scan", "what planets are in Bajor"; a sensor contact named is scanned with
	// the system it is in
	sensor_scan: {
		parse: ({ rest }) => ({ target: rest.replace(/^(?:(?:in|of) )?/, "").replace(/^(?:system|this system|here|there|area|sector)$/, "") }),
		ready: ({ target }) => !target || findPlace(target) !== null || contactHere(target) !== null,
		act: ({ target }) => reply => {
			const now = whereNow().system,
					place = target ? findPlace(target) : null,
					contact = target && !place ? contactHere(target) : null,
					system = place ? place.system : now ? findSystem(now) : null;
			if (!online("sensors")) {
				reply.push(`Unable to comply. ${offlineList(["sensors"])}`);
			} else if (target && !place && !contact) {
				reply.push(`Unable to locate ${target}.`);
			} else if (system) {
				if (place && system.name !== now) {
					pointOut(place);
				}
				reply.push(sensorScan(system, system.name === now));
			} else {
				reply.push(ship.at.state === "underway" ? "We are at warp. There are no planets within sensor range." : "We are in deep space. There are no planets within sensor range.");
			}
		}
	},

	// where a place is, how far away and in which system, shown on the star chart, or that a sensor contact is here, "where is Vulcan"
	locate_place: {
		parse: ({ rest, named }) => ({ place: named.place ?? rest }),
		ready: ({ place }) => Boolean(place) && findable(place),
		act: ({ place: target }) => reply => {
			const place = target ? lookUp(target) : null,
					contact = target && !place ? contactHere(target) : null;
			if (place) {
				pointOut(place);
				reply.push(whereIs(place));
			} else if (contact) {
				reply.push(`Sensors detect ${contact.description} in this system.`);
			} else if (target) {
				reply.push(`Unable to locate ${target}.`);
			} else {
				reply.push("Please specify a place.");
			}
		}
	},

	// what is known of a place, or that a sensor contact is here, "tell me about Andoria", "what is Andoria"
	about_place: {
		parse: ({ rest, named }) => ({ place: named.place ?? rest.replace(/^about /, "") }),
		ready: ({ place }) => Boolean(place) && findable(place),
		act: ({ place: target }) => reply => {
			const place = target ? lookUp(target) : null,
					contact = target && !place ? contactHere(target) : null;
			if (place) {
				pointOut(place);
				reply.push(about(place));
			} else if (contact) {
				reply.push(`Sensors detect ${contact.description} in this system.`);
			} else if (target) {
				reply.push(`Unable to locate ${target}.`);
			} else {
				reply.push("Please specify a place.");
			}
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

	// who the computer is, "who are you"
	identify: () => reply => {
		reply.push(`I am the computer of the ${config.ship.name}.`);
	},

	about_ship: () => reply => {
		reply.push(shipSaid());
	},

	damage_report: () => reply => {
		reply.push(damageReport());
	},

	// sealing a breached deck, "seal deck 3", or every breach when no deck is named
	seal_breach: {
		parse: ({ rest }) => ({ deck: /\bdeck (\w+)/.exec(rest)?.[1] ?? "" }),
		ready: ({ deck }) => !deck || /^all\b/.test(deck) || /\d/.test(digits(deck)),
		act: ({ deck: given }) => reply => {
			const deck = given && !/^all\b/.test(given) ? Number(/\d+/.exec(digits(given))?.[0]) : null;
			if (deck !== null && Number.isNaN(deck)) {
				reply.push(`Unable to locate deck ${given}.`);
			} else if (deck !== null && ship.breaches.includes(deck)) {
				ship.breaches = ship.breaches.filter(item => item !== deck);
				reply.push(`Deck ${deck} sealed. Emergency force fields are holding.`);
			} else if (deck !== null) {
				reply.push(`There is no hull breach on deck ${deck}.`);
			} else {
				reply.push(ship.breaches.length ? `${decks(ship.breaches)[0].toUpperCase()}${decks(ship.breaches).slice(1)} sealed. Emergency force fields are holding.` : "There are no hull breaches.");
				ship.breaches = [];
			}
		}
	},

	send_repairs: () => reply => {
		if (ship.breaches.length) {
			reply.push(`Repair crews cannot work while the hull is open. Seal ${decks(ship.breaches)} first.`);
		} else if (!damaged()) {
			reply.push("There is no damage to repair.");
		} else if (ship.repairs.state !== "none") {
			reply.push(`Repair crews are already at work. Hull integrity at ${Math.round(ship.hull)} percent.`);
		} else {
			repairsTo({ state: "crews", restoring: 0 });
			reply.push("Repair crews dispatched. I will tell you when repairs are complete.");
		}
	},

	// whether the ship could set off, "can we go to warp"
	helm_status: () => reply => {
		reply.push(helmReady());
	},

	weapons_status: () => reply => {
		reply.push(weaponsReady() ? "Phasers and photon torpedoes are ready." : "Weapons are offline.");
	},

	// firing on a vessel, "fire phasers at the Borg cube", "fire photon torpedoes", "attack them", the nearest when none is named
	fire: {
		parse: ({ rest }) => {
			const shot = /^(?:(phasers?|(?:photon |quantum )?torpedo(?:e?s)?|all weapons) ?)?(?:(?:at|on) ?)?(.*?)(?: ?at will)?$/.exec(rest)!;
			return { weapon: shot[1] ?? "", target: shot[2] };
		},
		ready: () => true,
		act: ({ weapon, target }) => reply => fireAt(target && !pronoun.test(target) ? target : null, /torpedo/.test(weapon) ? "torpedo" : "phaser", reply)
	},

	// hailing a vessel, "hail the courier", the nearest when none is named
	hail_vessel: {
		parse: ({ rest }) => ({ vessel: rest }),
		ready: () => true,
		act: ({ vessel }) => reply => hailVessel(vessel && !pronoun.test(vessel) ? vessel : null, reply)
	},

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
	magnify: {
		parse: ({ rest }) => ({ factor: rest }),
		ready: ({ factor }) => !Number.isNaN(factorOf(factor)),
		act: ({ factor }) => reply => {
			const given = factorOf(factor);
			if (given === null) {
				zoom(ship.magnify * 2, reply);
			} else if (Number.isNaN(given)) {
				reply.push("Please specify a magnification factor.");
			} else {
				zoom(given, reply);
			}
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
