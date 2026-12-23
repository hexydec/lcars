// how the ship moves, the same on the computer core and the main viewer: how long it takes to turn, how it gathers speed and jumps to
// warp, building up to warp speed, how it speeds up and slows down at impulse, and how it slows from warp as it drops out

// a leg of a journey, timed in seconds on one clock: at a warp factor, or at impulse when that is 0, when it was set and the ship
// begins to turn, when it begins to move, when it jumps to warp, if it does rather than being at warp already, and when it arrives
export type Leg = { warp: number; departs: number; moves: number; jumps: number | null; arrives: number };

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

// how many times as fast as full impulse the ship goes at a warp factor: four times at warp 1, the speed of light, rising with the
// warp factor to the power of ten thirds
export function timesImpulse(warp: number): number {
	return 4 * warp ** (10 / 3);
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

// how far along a leg at impulse the ship is a share of the way through its time: speeding up steadily, cruising, then slowing
// steadily to a stop, or there at once when it takes no time
function cruise(q: number, seconds: number): number {
	const r = Math.min(ramp, seconds / 4) / seconds;
	const top = 1 / (1 - r);
	if (seconds > 0) {
		return q < r ? top * q * q / (2 * r) : q > 1 - r ? 1 - top * (1 - q) * (1 - q) / (2 * r) : top * (q - r / 2);
	}
	return q;
}

// when the ship begins to cover the leg: as it jumps to warp, or as it begins to move at impulse or already at warp
function starts(leg: Leg): number {
	return leg.jumps ?? leg.moves;
}

// how far along a leg at warp the ship is at a moment, from 0 to 1, and how fast it is going then, in shares of the leg each second:
// when it jumps, building up from impulse to warp speed over its first second or so, so what is near rushes away, rather than being at
// warp already; steady at warp; then shedding speed at a steady rate down to impulse as it drops out, which takes longer the faster it
// was going, so what it is bound for comes into view and grows over its last few seconds; on a short leg it builds up and sheds speed
// faster; or it is there at once when the leg takes no time
function warping(leg: Leg, time: number): { done: number; speed: number } {
	const seconds = leg.arrives - starts(leg);
	const gone = through(time, starts(leg), leg.arrives) * seconds;
	const ratio = timesImpulse(leg.warp);
	const falls = Math.log(ratio);
	const rise = leg.jumps === null ? 0 : Math.min(rising, seconds / 4);
	const brake = Math.min(shedding * falls, seconds / 2);
	const steady = seconds - rise - brake;
	const kept = (1 - 1 / ratio) / falls;
	const top = 1 / ((rise + brake) * kept + steady);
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
	const seconds = leg.arrives - starts(leg);
	const q = through(time, starts(leg), leg.arrives);
	return leg.warp ? warping(leg, time).done : cruise(q, seconds);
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

// a leg on a clock in seconds reading now, from one timed in milliseconds from the moment it was sent
export function timed(timing: Leg, now: number): Leg {
	return {
		warp: timing.warp,
		departs: now + timing.departs / 1000,
		moves: now + timing.moves / 1000,
		jumps: timing.jumps === null ? null : now + timing.jumps / 1000,
		arrives: now + timing.arrives / 1000
	};
}
