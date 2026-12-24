import type { Act } from "../command.ts";
import config from "../config.ts";
import { broadcast, type Panel } from "../events.ts";
import { shipTime } from "../../shared/spoken.ts";
import { distance, findPlace, findSystem, nearest, nearestStarbase, systemName } from "../starmap.ts";
import { digits } from "../words.ts";
import { sensorScan } from "./contacts.ts";
import { journeyHours, lightYears } from "./measures.ts";
import { destinationName, here, ship, weaponsReady } from "./model.ts";
import { about, allStop, approachPlace, breakOrbit, dock, face, findable, goThrough, goWords, helm, howFar, journey, location, lookUp, orbit, setCourse, show, speedOf, towards, turnBy, undock, warpFactor } from "./navigation.ts";
import { damageReport, decks, shipStatus } from "./systems.ts";
import { shipCommand } from "./view.ts";

// the commands here only work out what was asked for, and leave doing it to navigation, which the language model's helm tool
// also uses

// helm orders, together or one at a time: a course, "set a course for Vulcan" or "take us to Earth", a speed, "warp 6", "maximum warp" or "half impulse",
// and "engage"; a course for a sensor contact approaches it; the words that could mean something else only count when the place is on
// the chart
const speeds = "(?:maximum|max) (?:warp|speed)|warp(?: factor)? (?:maximum|max)|warp(?: factor)? (?:\\d|one|two|three|four|five|six|seven|eight|nine|ten)[\\w ]*?|(?:full |half |one quarter |quarter )?impulse";
const engage = "(?: ?(?:and )?(engage|make it so|punch it|go))?";
const order = new RegExp(`^(?:(${goWords})${towards} (.+?))?(?: ?(?:at |ahead )?(${speeds}))?${engage}$`);

// a speed on its own, however it is put: "maximum warp", "set speed to warp 6", "go to maximum warp", "increase to warp 8", "ahead half impulse"
const speedOrder = new RegExp(`^(?:(?:set |change )?(?:our )?speed(?: to)? |(?:go|take us|bring us|increase|accelerate|reduce|slow|decrease|come)(?: speed)? to |ahead |at )?(${speeds})${engage}$`);

const helmOrders = shipCommand("helm", ({ words }) => {
	const speed = speedOrder.exec(words),
			given = speed ? null : order.exec(words),
			certain = given?.[1] && /course|heading|^(?:lay in|plot|take us|bring us|get us|head|navigate)/.test(given[1]);
	if (speed) {
		return reply => helm(null, speedOf(speed[1]), speed[2] !== undefined, reply);
	} else if (given?.[2] && (certain || findable(given[2]))) {
		return reply => setCourse(given[2], given[3] ? speedOf(given[3]) : null, given[4] !== undefined, reply);
	} else if (given && !given[2] && (given[3] || given[4])) {
		return reply => helm(null, given[3] ? speedOf(given[3]) : null, given[4] !== undefined, reply);
	} else if (/^(?:all stop|full stop|stop engines|stop ship|drop out of warp|come out of warp|disengage warp(?: drive)?|drop to impulse)$/.test(words)) {
		return allStop;
	}
	return null;
});

// going through something, or into it: "go through the wormhole", "take us into the Bajoran wormhole", "enter the conduit"
const through = new RegExp(`^(?:(?:go|take us|bring us|get us|head|fly|travel|proceed|move|navigate|steer|pass) (?:through|into)|enter) (.+?)(?: (?:at )?(${speeds}))?${engage}$`);

// going through a wormhole goes into its mouth, and into a system is a course there; a star would destroy the ship, and a planet,
// station or sensor contact can't be passed through; anything else, such as "enter orbit", is for the other orders
const passage = shipCommand("passage", ({ words }) => {
	const given = through.exec(words);
	return given && (/(?:^| )(?:star|sun)$/.test(given[1]) || findable(given[1])) ? reply => goThrough(given[1], given[2] ? speedOf(given[2]) : null, given[3] !== undefined, reply) : null;
});

// approaching something, or the sensor contact in the system: "move closer", "take us closer to the wormhole", "approach Mars at half
// impulse"; it comes before the helm's orders, so "take us closer" is not taken as a course for somewhere called "closer"
const approaching = shipCommand("approach", ({ words }) => {
	const closer = /^(?:(?:(?:take|bring|move|get) us|move|go|get|come) closer(?: (?:to|towards|toward) (.+?))?|(?:approach|close (?:in )?on|move (?:in )?(?:towards|toward)|investigate) (.+?)|move in|close in)(?: (?:at )?((?:full |half |one quarter |quarter )?impulse))?$/.exec(words);
	return closer && (reply => approachPlace(closer[1] ?? closer[2] ?? null, closer[3] ? speedOf(closer[3]) : null, reply));
});

// turning the ship where it is: "turn to port", "rotate 45 degrees to starboard", "come about", "turn to face Mars"; to port is
// anticlockwise, and a turn by degrees alone is to starboard
const turning = shipCommand("turn", ({ words }) => {
	const side = /^(?:(?:turn|rotate|swing|yaw|come|bear)(?: us)?(?: hard)?(?: to)? (port|left|starboard|right)(?: (\S+) degrees)?|(?:turn|rotate|swing|yaw)(?: us)? (\S+) degrees(?: to)?(?: (port|left|starboard|right))?)$/.exec(words),
			degrees = side ? Number(digits(side[2] ?? side[3] ?? "90")) : NaN,
			port = side ? /port|left/.test(side[1] ?? side[4] ?? "starboard") : false,
			facing = /^(?:(?:turn|rotate|swing)(?: us)? (?:to face|towards|toward|to)|face|point us (?:at|towards|toward)) (.+)$/.exec(words);
	if (side && !Number.isNaN(degrees)) {
		return reply => turnBy(port ? degrees : -degrees, reply);
	} else if (/^(?:come about|bring us about|bring (?:us|ship) around|turn (?:us |ship )?around|reverse heading|about face|about turn)$/.test(words)) {
		return reply => turnBy(180, reply);
	} else if (facing) {
		return reply => face(facing[1], reply);
	}
	return null;
});

// showing something around the ship on the main viewer, turning to bring it into view: "show the planets on screen", "put Mars on
// screen", "show me the star"; anything that isn't there to see, such as "show the star chart", is for the other commands
const showing = shipCommand("show", ({ words }) => {
	const shown = /^(?:show(?: me| us)?|put|display|bring up|view) (.+?)(?: on (?:screen|viewer|viewscreen|main viewer|main viewscreen))?$/.exec(words),
			seen = shown && (/(?:^| )(?:star|sun|planets)$/.test(shown[1]) || findable(shown[1]));
	return seen ? reply => show(shown![1], reply) : null;
});

// orbiting and docking: "standard orbit", "enter orbit around Mars", "break orbit", "dock at Deep Space 9", "undock", and leaving a
// station, "leave Spacedock", "depart Deep Space 9" or "undock from the station", only when what is left is a station
const manoeuvres = shipCommand("manoeuvre", ({ words }) => {
	const entered = /^(?:(?:enter|assume|establish|take us into|bring us into|get us into|put us in|move into|go into) )?(?:standard )?orbit(?: (?:around|of|over))?(?: (.+))?$/.exec(words),
			docking = /^(?:dock|request docking|request permission to dock|docking request|take us in to dock)(?: (?:at|with) (.+))?$/.exec(words),
			leaving = /^(?:undock|leave|depart|exit|pull out of|back out of)(?: from)? (?:the )?(.+)$/.exec(words),
			generic = leaving !== null && /^(?:dock|docking bay|bay|station|starbase|space ?dock)$/.test(leaving[1]),
			station = leaving !== null && !generic && Boolean(lookUp(leaving[1])?.station);
	if (entered) {
		return reply => orbit(entered[1] ?? null, reply);
	} else if (/^(?:break|leave) orbit$/.test(words)) {
		return breakOrbit;
	} else if (docking) {
		return reply => dock(docking[1] ?? null, reply);
	} else if (/^(?:undock|release docking clamps|disengage docking clamps|leave dock|clear moorings)$/.test(words)) {
		return reply => undock(null, reply);
	} else if (generic || station) {
		return reply => undock(station ? leaving![1] : null, reply);
	}
	return null;
});

// questions about where the ship is and what is around it: position, arrival time, distances, the nearest starbase, planets, and places
const charts = shipCommand("charts", ({ words }) => {
	const far = /^(?:how far (?:is|away is|to|are we from)|distance (?:to|from)|how long (?:would it take to get to|would it take to reach|to get to|to reach|to)) (.+?)(?: (?:at )?(maximum warp|max warp|warp(?: factor)? [\w ]+?))?$/.exec(words);
	const farPlace = far ? lookUp(far[1]) : null;
	const scan = /^(?:scan system|list planets|planets|what planets are (?:here|there)|what is in system|whats in system|(?:long range )?scan|what planets are in (.+)|which planets are in (.+)|list planets in (.+)|planets in (.+))$/.exec(words);
	const scanned = scan ? scan.slice(1).find(Boolean) : undefined;
	const asked = /^(?:tell me about|what do you know about|describe|information on|info on|what is|whats) (.+)$/.exec(words);
	const aboutPlace = asked ? lookUp(asked[1]) : null;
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
			reply.push(system ? sensorScan(system, system.name === ship.system) : ship.course ? "We are at warp. There are no planets within sensor range." : "We are in deep space. There are no planets within sensor range.");
		};
	} else if (aboutPlace) {
		return reply => {
			reply.push(about(aboutPlace));
		};
	}
	return null;
});

// the ship's status, shields, damage and repairs: "status report", "shields up", "damage report", "seal deck 3", "send repair crews";
// "systems data" is how "status" is often heard
const systems = shipCommand("ship_systems", ({ words }) => {
	const seal = /^(?:seal|seal off|force field on|seal breach on) (?:all (?:breaches|decks|breached decks|hull breaches)|breaches|hull breaches|all|deck (\w+))$/.exec(words);
	const deck = seal?.[1] ? Number(digits(seal[1])) : null;
	const raise = /^(?:raise|activate|energise|energize|engage) shields$|^shields (?:up|on)$/.test(words);
	if (raise || /^(?:lower|drop|deactivate|disengage) shields$|^shields (?:down|off)$/.test(words)) {
		return reply => {
			reply.push(raise === ship.shields ? `Shields are already ${raise ? "raised" : "lowered"}.` : raise ? "Shields raised." : "Shields lowered.");
			ship.shields = raise;
		};
	} else if (/^(?:(?:full|ship|ships) )?status(?: report)?$|^(?:system|systems|ship|ships) (?:status|report|data)$|^report status$|^status of ship$/.test(words)) {
		return reply => {
			reply.push(shipStatus());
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

// the main viewer on, in place of any panel, and off, and magnified, as a factor such as "magnify factor four", or doubled or halved
// when none is given
const viewer = shipCommand("viewscreen", ({ words }) => {
	const magnify = /^(?:magnify|magnification|zoom in|enhance|increase magnification)(?: by)?(?: factor)?(?: (\w+(?: point \w+)?))?(?: times)?$/.exec(words);
	const given = magnify?.[1] ? Number(digits(magnify[1])) : null;
	if (/^(?:(?:put (?:it |them |us )?)?on (?:screen|viewer|main viewer)|onscreen|(?:main )?(?:viewer|viewscreen|screen) on|(?:activate|show|open|display|bring up) (?:main )?(?:viewer|viewscreen|screen)|show (?:me|us)(?: (?:it|view|(?:main )?(?:viewer|viewscreen)))?)$/.test(words)) {
		return reply => {
			ship.viewer = true;
			panel("viewscreen", "On screen.")(reply);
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

// the interface: the star chart, shown and closed
const display = shipCommand("display", ({ words }) => {
	if (/^(?:show|display|open|bring up|show me|show us)(?: star)? (?:chart|charts|map)$|^(?:starchart|star chart|star map)$/.test(words)) {
		return panel("chart", "Star chart.");
	} else if (/^(?:close|hide|clear) (?:star )?(?:chart|map)$/.test(words)) {
		return panel("log", "Acknowledged.");
	}
	return null;
});

// the ship's own commands, in order: approaching, going through something, turning and showing what is around it, which come before
// the helm's orders so "bring us about" is not a course, helm orders, orbiting and docking, the charts, its systems, the main viewer
// and the displays
export const shipCommands = [approaching, passage, turning, showing, helmOrders, manoeuvres, charts, systems, viewer, display];
