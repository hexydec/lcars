// how the ship moves, the same on the computer core and the main viewer: how long it takes to turn, how it gathers speed and jumps to
// warp, building up to warp speed, how it speeds up and slows down at impulse, and how it slows from warp as it drops out

// a leg of a journey, timed in seconds on one clock: at a warp factor, or at impulse when that is 0, when it was set and the ship
// begins to turn, when it begins to move, when it jumps to warp, if it does rather than being at warp already, when it arrives,
// whether it ends being drawn into a wormhole's mouth, how fast it is going as it begins at impulse, in shares of the leg each second,
// 0 from rest, how long it spends clearing a station's docking bay before it turns, and gliding into one at the end, in seconds
export type Leg = { warp: number; departs: number; moves: number; jumps: number | null; arrives: number; drawn: boolean; initial: number; clears: number; berths: number };

// how long the ship takes to glide into a station's docking bay once it has lined up behind it, and to clear the bay leaving it, in
// seconds
export const berthing = 16;
export const unberthing = 8;

// how long the quickest turn and a full about turn take, and how long the ship gathers speed before jumping to warp, in seconds
const quickest = 0.8;
const aboutTurn = 3;
export const gatherFor = 1.4;

// how far the ship goes gathering speed for warp, in a system's units after so many seconds squared
const gathering = 0.2;

// how long the ship takes at most to speed up to impulse and to slow from it, and to build up to warp speed as it jumps, and how long
// it takes to shed most of its speed as it drops out of warp, a factor of e, in seconds
const ramp = 1.5;
const rising = 1.5;
const shedding = 0.8;

// how long the ship takes to be drawn into a wormhole's mouth at the end of a leg at impulse, in seconds, long enough for the computer
// to warn of it before the ship enters, how many times faster it is going at the end than as it began, sucked in, and the least time a
// leg into a wormhole's mouth takes, so from close by the ship drifts in as the mouth grows rather than it rushing up
const drawnFor = 6;
const drawnSpeeds = 6;
const drawnLeast = 7;

// how many times its starting speed the ship goes on average as it is drawn in
const drawnGains = (drawnSpeeds - 1) / Math.log(drawnSpeeds);

// how long a leg into a wormhole's mouth takes, in seconds, from how long it would take at its speed throughout: shorter for speeding
// up at the end, but never less than the least
export function drawnTime(plain: number): number {
	return Math.max(drawnLeast, plain - drawnFor * (drawnGains - 1));
}

// how many times the speed of light the ship goes at a warp factor: the warp factor to the power of ten thirds
export function timesLight(warp: number): number {
	return warp ** (10 / 3);
}

// how many times as fast as full impulse the ship goes at a warp factor: four times at warp 1, the speed of light
export function timesImpulse(warp: number): number {
	return 4 * timesLight(warp);
}

// an angle as the shortest turn, between minus and plus half a circle
export function shortest(angle: number): number {
	return Math.atan2(Math.sin(angle), Math.cos(angle));
}

// how long a turn from one heading to another takes, in seconds: none when the heading is the same, and the further, the longer
export function turnFor(from: number, to: number): number {
	const turn = Math.abs(shortest(to - from));
	return turn < 1e-6 ? 0 : quickest + (aboutTurn - quickest) * turn / Math.PI;
}

// how far the ship has gone along its heading gathering speed for warp, a number of seconds after it began
export function gathered(seconds: number): number {
	return gathering * Math.max(0, seconds) ** 2;
}

// how far through a stretch of time a moment is, from 0 before it to 1 after
export function through(time: number, start: number, end: number): number {
	return end > start ? Math.min(1, Math.max(0, (time - start) / (end - start))) : time >= end ? 1 : 0;
}

// how far along a leg at impulse the ship is at a moment, from 0 to 1: changing speed steadily from how fast it began to its cruising
// speed, cruising, then slowing steadily to a stop, or drawn into a wormhole's mouth, speeding up by the same share each second for its
// last few seconds; or there at once when it takes no time
function cruise(leg: Leg, time: number): number {
	const { seconds, rise, brake } = phases(leg),
			gone = through(time, starts(leg), ends(leg)) * seconds,
			grows = Math.log(drawnSpeeds),
			steady = seconds - rise - brake,
			lead = rise * leg.initial / 2,
			top = (1 - lead) / (rise / 2 + steady + brake * (leg.drawn ? drawnGains : 0.5)),
			slowed = gone - rise - steady;
	if (seconds > 0 && gone < rise) {
		return leg.initial * gone + (top - leg.initial) * gone * gone / (2 * rise);
	} else if (seconds > 0 && slowed > 0 && leg.drawn) {
		return lead + top * (rise / 2 + steady + brake / grows * (Math.exp(slowed * grows / brake) - 1));
	} else if (seconds > 0 && slowed > 0) {
		return 1 - top * (brake - slowed) ** 2 / (2 * brake);
	} else if (seconds > 0) {
		return lead + top * (gone - rise / 2);
	}
	return through(time, starts(leg), ends(leg));
}

// when the ship begins to cover the leg: as it jumps to warp, or as it begins to move at impulse or already at warp
function starts(leg: Leg): number {
	return leg.jumps ?? leg.moves;
}

// when the ship has covered the leg: as it arrives, or as it begins to glide into a docking bay
export function ends(leg: Leg): number {
	return leg.arrives - leg.berths;
}

// the shape of a leg at impulse: how long it takes, how long it changes speed for as it begins, and how long it slows to a stop or is
// drawn into a wormhole's mouth at the end, in seconds
function phases(leg: Leg): { seconds: number; rise: number; brake: number } {
	const seconds = ends(leg) - starts(leg),
			rise = Math.min(ramp, seconds / 4);
	return { seconds, rise, brake: leg.drawn ? Math.min(drawnFor, seconds - rise) : rise };
}

// when the ship begins to be drawn into a wormhole's mouth at the end of a leg at impulse
export function drawnFrom(leg: Leg): number {
	return ends(leg) - phases(leg).brake;
}

// the shape of a leg at warp: how long it takes, how many times it slows by as it drops out, as a power of e, how long it builds up
// to warp speed, holds it and sheds it, in seconds, the share of its top speed it keeps on average as it builds up or sheds speed, and
// its top speed, in shares of the leg each second
function profile(leg: Leg): { seconds: number; falls: number; rise: number; steady: number; brake: number; kept: number; top: number } {
	const seconds = leg.arrives - starts(leg),
			ratio = timesImpulse(leg.warp),
			falls = Math.log(ratio),
			rise = leg.jumps === null ? 0 : Math.min(rising, seconds / 4),
			brake = Math.min(shedding * falls, seconds / 2),
			steady = seconds - rise - brake,
			kept = (1 - 1 / ratio) / falls;
	return { seconds, falls, rise, steady, brake, kept, top: 1 / ((rise + brake) * kept + steady) };
}

// how far along a leg at warp the ship is at a moment, from 0 to 1, and how fast it is going then, in shares of the leg each second:
// when it jumps, building up from impulse to warp speed over its first second or so, so what is near rushes away, rather than being at
// warp already; steady at warp; then shedding speed at a steady rate down to impulse as it drops out, which takes longer the faster it
// was going, so what it is bound for comes into view and grows over its last few seconds; on a short leg it builds up and sheds speed
// faster; or it is there at once when the leg takes no time
function warping(leg: Leg, time: number): { done: number; speed: number } {
	const { seconds, falls, rise, steady, brake, kept, top } = profile(leg);
	const gone = through(time, starts(leg), leg.arrives) * seconds;
	const ratio = timesImpulse(leg.warp);
	const slowed = gone - rise - steady;
	if (seconds > 0 && gone < rise) {
		const speed = Math.exp((gone - rise) * falls / rise);
		return { done: top * rise / falls * (speed - 1 / ratio), speed: top * speed };
	} else if (seconds > 0 && slowed > 0) {
		const speed = Math.exp(-slowed * falls / brake);
		return { done: top * (rise * kept + steady + brake / falls * (1 - speed)), speed: top * speed };
	} else if (seconds > 0) {
		return { done: top * (rise * kept + gone - rise), speed: top };
	}
	return { done: through(time, starts(leg), leg.arrives), speed: 0 };
}

// how far along its leg the ship is at a moment, from 0 to 1: at warp building up to warp speed, steadily, then slowing to drop out, and
// at impulse speeding up, cruising and slowing down
export function along(leg: Leg, time: number): number {
	return leg.warp ? warping(leg, time).done : cruise(leg, time);
}

// how much of a leg's way, its span in units, the ship goes gathering speed before it jumps to warp, as a share of it
function gatheredOn(leg: Leg, span: number): number {
	return leg.jumps === null ? 0 : Math.min(1, gathered(leg.jumps - leg.moves) / span);
}

// how far along a leg's way, its span in units, the ship is at a moment, from 0 to 1: gathering speed along it until it jumps to warp,
// then the rest of the way at warp, or at impulse or already at warp, the whole way
export function way(leg: Leg, span: number, time: number): number {
	const gather = gatheredOn(leg, span);
	if (leg.jumps !== null && time < leg.jumps) {
		return Math.min(1, gathered(time - leg.moves) / span);
	}
	return gather + (1 - gather) * along(leg, time);
}

// how fast the ship covers a leg's way, its span in units, at warp at a moment, in units each second
export function warpingOn(leg: Leg, span: number, time: number): number {
	return (1 - gatheredOn(leg, span)) * span * warping(leg, time).speed;
}

// whether the ship is at warp at a moment of a leg: on a leg at warp, once it has jumped, or from the start when it was at warp already
export function atWarp(leg: Leg, time: number): boolean {
	return leg.warp > 0 && (leg.jumps === null || time >= leg.jumps);
}

// how long a leg at warp is, in units, for its top speed to be a speed in units each second, so it drops out at full impulse
export function reach(leg: Leg, speed: number): number {
	return speed / profile(leg).top;
}

// a leg on a clock in seconds reading now, from one timed in milliseconds from the moment it was sent
export function timed(timing: Leg, now: number): Leg {
	return {
		warp: timing.warp,
		departs: now + timing.departs / 1000,
		moves: now + timing.moves / 1000,
		jumps: timing.jumps === null ? null : now + timing.jumps / 1000,
		arrives: now + timing.arrives / 1000,
		drawn: timing.drawn,
		initial: timing.initial,
		clears: timing.clears / 1000,
		berths: timing.berths / 1000
	};
}
