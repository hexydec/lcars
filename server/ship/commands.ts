import type { Act } from "../command.ts";
import config from "../config.ts";
import { broadcast, type Panel } from "../events.ts";
import { shipTime } from "../../shared/spoken.ts";
import { describeSystem, distance, findPlace, findSystem, mainPlanet, nearest, nearestStarbase, systemName } from "../starmap.ts";
import { digits } from "../words.ts";
import { journeyHours, lightYears } from "./measures.ts";
import { destinationName, here, ship, weaponsReady, type Destination, type Speed } from "./model.ts";
import { depart, destinationOf, goWords, halt, helm, howFar, journey, location, lookUp, speedFor, towards } from "./navigation.ts";
import { damageReport, decks } from "./systems.ts";
import { shipCommand } from "./view.ts";

// the warp factor asked for: "maximum warp", "warp 9.2", "warp nine point two", or cruising speed when none is given
function warpFactor(text: string): number {
	const given = /\d+(?:\.\d+)?/.exec(digits(text));
	return /\bmax/.test(text) ? config.ship.maxWarp : given ? Number(given[0]) : config.ship.cruisingWarp;
}

// a speed as asked for: "full impulse", "half impulse", "one quarter impulse", "maximum warp", "warp 9.2" or "warp nine point two"
function speedOf(text: string): Speed {
	return /impulse/.test(text) ? { impulse: /half/.test(text) ? 0.5 : /quarter/.test(text) ? 0.25 : 1 } : { warp: warpFactor(text) };
}

// helm orders, together or one at a time: a course, "set a course for Vulcan" or "take us to Earth", a speed, "warp 6", "maximum warp" or "half impulse",
// and "engage"; the words that could mean something else only count when the place is on the chart
const speeds = "(?:maximum|max) (?:warp|speed)|warp(?: factor)? (?:maximum|max)|warp(?: factor)? (?:\\d|one|two|three|four|five|six|seven|eight|nine|ten)[\\w ]*?|(?:full |half |one quarter |quarter )?impulse";
const engage = "(?: ?(?:and )?(engage|make it so|punch it|go))?";
const order = new RegExp(`^(?:(${goWords})${towards} (.+?))?(?: ?(?:at |ahead )?(${speeds}))?${engage}$`);

// a speed on its own, however it is put: "maximum warp", "set speed to warp 6", "go to maximum warp", "increase to warp 8", "ahead half impulse"
const speedOrder = new RegExp(`^(?:(?:set |change )?(?:our )?speed(?: to)? |(?:go|take us|bring us|increase|accelerate|reduce|slow|decrease|come)(?: speed)? to |ahead |at )?(${speeds})${engage}$`);

const helmOrders = shipCommand("helm", ({ words }) => {
	const speed = speedOrder.exec(words);
	const given = speed ? null : order.exec(words);
	const place = given?.[2] ? lookUp(given[2]) : null;
	const certain = given?.[1] && /course|heading|^(?:lay in|plot|take us|bring us|get us|head|navigate)/.test(given[1]);
	if (speed) {
		return reply => helm(null, speedOf(speed[1]), speed[2] !== undefined, reply);
	} else if (given && place) {
		return reply => helm(destinationOf(place), given[3] ? speedOf(given[3]) : null, given[4] !== undefined, reply);
	} else if (given?.[2] && certain) {
		return reply => {
			reply.push(`Unable to locate ${given[2]} on the star charts.`);
		};
	} else if (given && !given[2] && (given[3] || given[4])) {
		return reply => helm(null, given[3] ? speedOf(given[3]) : null, given[4] !== undefined, reply);
	} else if (/^(?:all stop|full stop|stop engines|stop ship|drop out of warp|come out of warp|disengage warp(?: drive)?|drop to impulse)$/.test(words)) {
		return reply => {
			if (ship.course) {
				halt();
				reply.push(`All stop. ${location()}`);
			} else {
				reply.push("We are not moving.");
			}
		};
	}
	return null;
});

// orbiting or docking within the system is done at once, at the speed the helm chooses; elsewhere it lays in a course for the helm
function manoeuvre(destination: Destination, reply: string[]): void {
	if (destination.system === ship.system) {
		depart(destination, speedFor(destination, null), reply);
	} else {
		helm(destination, null, false, reply);
	}
}

// orbiting and docking: "standard orbit", "enter orbit around Mars", "break orbit", "dock at Deep Space 9", "undock"
const manoeuvres = shipCommand("manoeuvre", ({ words }) => {
	const orbit = /^(?:(?:enter|assume|establish|take us into|put us in|move into) )?(?:standard )?orbit(?: (?:around|of|over))?(?: (.+))?$/.exec(words);
	const dock = /^(?:dock|request docking|request permission to dock|docking request|take us in to dock)(?: (?:at|with) (.+))?$/.exec(words);
	if (orbit) {
		const named = orbit[1] ? findPlace(orbit[1]) : null;
		return reply => {
			const system = ship.system ? findSystem(ship.system) : null;
			const planet = named?.planet ?? (named ? mainPlanet(named.system) : system ? mainPlanet(system) : null);
			if (orbit[1] && !named) {
				reply.push(`Unable to locate ${orbit[1]} on the star charts.`);
			} else if (ship.course?.warp && !named) {
				reply.push("Unable to comply. We are at warp.");
			} else if (!planet) {
				reply.push("There is no planet here to orbit.");
			} else {
				manoeuvre({ system: named?.system.name ?? system!.name, planet: planet.name, station: null }, reply);
			}
		};
	} else if (/^(?:break|leave) orbit$/.test(words)) {
		return reply => {
			if (ship.docked) {
				reply.push(`We are docked at ${ship.docked}.`);
			} else if (ship.orbit) {
				reply.push(`Breaking orbit of ${ship.orbit}.`);
				ship.orbit = null;
			} else {
				reply.push("We are not in orbit.");
			}
		};
	} else if (dock) {
		const named = dock[1] ? lookUp(dock[1]) : null;
		return reply => {
			const system = ship.system ? findSystem(ship.system) : null;
			const station = named?.station ?? (named ? named.system.stations?.[0] : system?.stations?.[0]) ?? null;
			if (dock[1] && !named) {
				reply.push(`Unable to locate ${dock[1]} on the star charts.`);
			} else if (ship.course?.warp && !named) {
				reply.push("Unable to comply. We are at warp.");
			} else if (!station) {
				const base = nearestStarbase(here());
				reply.push(`There is nowhere to dock here. The nearest starbase is ${base.station!.name}, ${lightYears(distance(here(), base.system))} away.`);
			} else {
				manoeuvre({ system: named?.system.name ?? system!.name, planet: null, station: station.name }, reply);
			}
		};
	} else if (/^(?:undock|release docking clamps|disengage docking clamps|leave dock|clear moorings)$/.test(words)) {
		return reply => {
			if (ship.docked) {
				reply.push(`Docking clamps released. We are clear of ${ship.docked}.`);
				ship.docked = null;
			} else {
				reply.push("We are not docked.");
			}
		};
	}
	return null;
});

// questions about where the ship is and what is around it: position, arrival time, distances, the nearest starbase, planets, and places
const charts = shipCommand("charts", ({ words }) => {
	const far = /^(?:how far (?:is|away is|to|are we from)|distance (?:to|from)|how long (?:would it take to get to|would it take to reach|to get to|to reach|to)) (.+?)(?: (?:at )?(maximum warp|max warp|warp(?: factor)? [\w ]+?))?$/.exec(words);
	const farPlace = far ? lookUp(far[1]) : null;
	const scan = /^(?:scan system|list planets|planets|what planets are (?:here|there)|what is in system|whats in system|(?:long range )?scan|what planets are in (.+)|which planets are in (.+)|list planets in (.+)|planets in (.+))$/.exec(words);
	const scanned = scan ? scan.slice(1).find(Boolean) : undefined;
	const about = /^(?:tell me about|what do you know about|describe|information on|info on|what is|whats) (.+)$/.exec(words);
	const aboutPlace = about ? findPlace(about[1]) : null;
	if (/^(?:where are we|where is ship|wheres ship|whats our (?:position|location)|what is our (?:position|location)|(?:our |current )?(?:position|location)|position report|navigation report|report position)$/.test(words)) {
		return reply => {
			reply.push(location());
		};
	} else if (/^(?:eta|estimated time of arrival|how long (?:until|till|before) (?:we )?(?:arrive|arrival|get there)|when (?:will|do) we (?:arrive|get there)|time to (?:arrival|destination)|are we there yet)$/.test(words)) {
		return reply => {
			const course = ship.course;
			const left = course ? distance(here(), findSystem(course.system)!) : 0;
			reply.push(!course ? "We are not under way." : course.warp ? `Arrival at ${destinationName(course)} in ${shipTime(journeyHours(left, course.warp))}.` : `Arrival at ${destinationName(course)} in a few moments.`);
		};
	} else if (far && farPlace) {
		return reply => {
			reply.push(howFar(farPlace, warpFactor(far[2] ?? "")));
		};
	} else if (/^(?:where is |wheres |what is |whats )?(?:nearest|closest) starbase$/.test(words)) {
		return reply => {
			const base = nearestStarbase(here());
			const span = distance(here(), base.system);
			const where = base.station!.name === base.system.name ? "" : ` in ${systemName(base.system)},`;
			reply.push(span < 0.05 ? `We are at ${base.station!.name}.` : `The nearest starbase is ${base.station!.name},${where} ${lightYears(span)} away. ${journey(span, config.ship.cruisingWarp)}`);
		};
	} else if (/^(?:(?:what|which) (?:star )?systems are (?:nearby|near us|close by)|nearby systems|list nearby systems|whats nearby|what is nearby)$/.test(words)) {
		return reply => {
			const position = here();
			const found = nearest(position, 6).filter(system => system.name !== ship.system).slice(0, 5);
			reply.push(`Nearest systems: ${found.map(system => `${system.name}, ${lightYears(distance(position, system))}`).join("; ")}.`);
		};
	} else if (scan && (!scanned || findPlace(scanned))) {
		return reply => {
			const system = scanned ? findPlace(scanned)!.system : ship.system ? findSystem(ship.system) : null;
			reply.push(system ? describeSystem(system) : ship.course ? "We are at warp. There are no planets within sensor range." : "We are in deep space. There are no planets within sensor range.");
		};
	} else if (aboutPlace) {
		return reply => {
			const known = aboutPlace.system;
			const lead = aboutPlace.planet && aboutPlace.planet.name !== known.name ? `${aboutPlace.planet.name} is in ${systemName(known)}. ` : aboutPlace.station && aboutPlace.station.name !== known.name ? `${aboutPlace.station.name} is in ${systemName(known)}. ` : "";
			reply.push(`${lead}${known.description} ${describeSystem(known)} ${howFar(aboutPlace, config.ship.cruisingWarp)}`);
		};
	}
	return null;
});

// shields, damage and repairs: "shields up", "damage report", "seal deck 3", "send repair crews"
const systems = shipCommand("ship_systems", ({ words }) => {
	const seal = /^(?:seal|seal off|force field on|seal breach on) (?:all (?:breaches|decks|breached decks|hull breaches)|breaches|hull breaches|all|deck (\w+))$/.exec(words);
	const deck = seal?.[1] ? Number(digits(seal[1])) : null;
	const raise = /^(?:raise|activate|energise|energize|engage) shields$|^shields (?:up|on)$/.test(words);
	if (raise || /^(?:lower|drop|deactivate|disengage) shields$|^shields (?:down|off)$/.test(words)) {
		return reply => {
			reply.push(raise === ship.shields ? `Shields are already ${raise ? "raised" : "lowered"}.` : raise ? "Shields raised." : "Shields lowered.");
			ship.shields = raise;
		};
	} else if (/^(?:damage report|report damage|hull (?:integrity|status)|status of hull|how is hull|hull report)$/.test(words)) {
		return reply => {
			reply.push(damageReport());
		};
	} else if (seal && deck !== null) {
		return reply => {
			if (ship.breaches.includes(deck)) {
				ship.breaches = ship.breaches.filter(item => item !== deck);
				reply.push(`Deck ${deck} sealed. Emergency force fields are holding.`);
			} else {
				reply.push(`There is no hull breach on deck ${deck}.`);
			}
		};
	} else if (seal) {
		return reply => {
			reply.push(ship.breaches.length ? `${decks(ship.breaches)[0].toUpperCase()}${decks(ship.breaches).slice(1)} sealed. Emergency force fields are holding.` : "There are no hull breaches.");
			ship.breaches = [];
		};
	} else if (/^(?:send (?:repair crews|repair teams|damage control teams|damage control)(?: to .+)?|(?:begin|start|commence|effect|initiate) repairs|repair (?:ship|hull|damage))$/.test(words)) {
		return reply => {
			if (ship.breaches.length) {
				reply.push(`Repair crews cannot work while the hull is open. Seal ${decks(ship.breaches)} first.`);
			} else if (ship.hull >= 100) {
				reply.push("There is no damage to repair.");
			} else if (ship.repairing) {
				reply.push(`Repair crews are already at work. Hull integrity at ${Math.round(ship.hull)} percent.`);
			} else {
				ship.repairing = true;
				reply.push("Repair crews dispatched. I will tell you when repairs are complete.");
			}
		};
	} else if (/^(?:weapons (?:status|report)|status of weapons|are weapons (?:ready|online|available)|arm weapons|ready weapons)$/.test(words)) {
		return reply => {
			reply.push(weaponsReady() ? "Phasers and photon torpedoes are ready." : "Weapons are offline.");
		};
	} else if (/^(?:fire|open fire|return fire|fire (?:phasers|torpedoes|photon torpedoes|all weapons|at will))$/.test(words)) {
		return reply => {
			reply.push(weaponsReady() ? "There is no target." : "Unable to comply. Weapons are offline.");
		};
	}
	return null;
});

// set the main viewer's magnification, as a factor, kept between normal and the most the config allows
function zoom(factor: number, reply: string[]): void {
	ship.viewer = true;
	ship.magnify = Math.min(config.ship.maxMagnify, Math.max(1, Math.round(factor * 10) / 10));
	reply.push(ship.magnify === 1 ? "Normal view." : `Magnification factor ${ship.magnify}.`);
}

// the main viewer on and off, and magnified, as a factor such as "magnify factor four", or doubled or halved when none is given
const viewer = shipCommand("viewscreen", ({ words }) => {
	const magnify = /^(?:magnify|magnification|zoom in|enhance|increase magnification)(?: by)?(?: factor)?(?: (\w+(?: point \w+)?))?(?: times)?$/.exec(words);
	const given = magnify?.[1] ? Number(digits(magnify[1])) : null;
	if (/^(?:(?:put (?:it |them |us )?)?on (?:screen|viewer|main viewer)|onscreen|(?:main )?(?:viewer|viewscreen|screen) on|(?:activate|show) (?:main )?(?:viewer|viewscreen|screen)|show (?:me|us)(?: (?:it|view))?)$/.test(words)) {
		return reply => {
			ship.viewer = true;
			reply.push("On screen.");
		};
	} else if (/^(?:off screen|offscreen|(?:main )?(?:viewer|viewscreen|screen) off|(?:close|clear|deactivate|hide) (?:main )?(?:viewer|viewscreen|screen))$/.test(words)) {
		return reply => {
			ship.viewer = false;
			reply.push("Viewer off.");
		};
	} else if (/^(?:normal view|reset (?:view|magnification)|magnification off|cancel magnification)$/.test(words)) {
		return reply => zoom(1, reply);
	} else if (/^(?:zoom out|reduce magnification|decrease magnification)$/.test(words)) {
		return reply => zoom(ship.magnify / 2, reply);
	} else if (magnify && given === null) {
		return reply => zoom(ship.magnify * 2, reply);
	} else if (magnify && !Number.isNaN(given)) {
		return reply => zoom(given!, reply);
	}
	return null;
});

// change what the interface shows
function panel(shown: Panel, said: string): Act {
	return reply => {
		broadcast({ type: "panel", panel: shown });
		reply.push(said);
	};
}

// the interface: the star chart, and the main viewer filling the screen
const display = shipCommand("display", ({ words }) => {
	if (/^(?:show|display|open|bring up|show me|show us)(?: star)? (?:chart|charts|map)$|^(?:starchart|star chart|star map)$/.test(words)) {
		return panel("chart", "Star chart.");
	} else if (/^(?:(?:main )?(?:viewer|viewscreen|screen) full ?screen|full ?screen(?: viewer| viewscreen)?|maximi[sz]e (?:main )?(?:viewer|viewscreen))$/.test(words)) {
		return reply => {
			ship.viewer = true;
			panel("viewscreen", "On screen.")(reply);
		};
	} else if (/^(?:close|hide|clear) (?:star )?(?:chart|map)$|^(?:restore|minimi[sz]e) (?:main )?(?:viewer|viewscreen)$/.test(words)) {
		return panel("log", "Acknowledged.");
	}
	return null;
});

// the ship's own commands, in order: helm orders, orbiting and docking, the charts, its systems, the main viewer and the displays
export const shipCommands = [helmOrders, manoeuvres, charts, systems, viewer, display];
