import config from "../config.ts";
import type { Position } from "../starmap.ts";

// the ship time a journey takes at a warp factor, in hours, as the cube of the warp factor's power of ten thirds times light speed
export function journeyHours(lightYears: number, warp: number): number {
	return lightYears / warp ** (10 / 3) * 24 * 365.25;
}

// light years to one decimal place, as said
export function lightYears(amount: number): string {
	const rounded = Math.round(amount * 10) / 10;
	return `${rounded} light year${rounded === 1 ? "" : "s"}`;
}

// how fast the ship goes within a system at a fraction of full impulse, in the system's units each real second
export function impulseSpeed(impulse: number): number {
	return config.ship.impulseSpeed * impulse;
}

// how fast the ship goes at a warp factor, in a system's units each real second: warp 1 is the speed of light, four times full
// impulse, and speed rises with the warp factor to the power of ten thirds
export function warpSpeed(warp: number): number {
	return config.ship.impulseSpeed * 4 * warp ** (10 / 3);
}

// where something is in space, in a system's units: a place on the chart, in light years, such as a system or the ship in deep space,
// and somewhere from there, such as a planet in the system; a light year is as many units as the ship covers ground as fast between
// systems as within one at the same warp factor
export function inSpace(chart: Position, at: Position = { x: 0, y: 0 }): Position {
	const scale = warpSpeed(1) * 365.25 * config.ship.secondsPerDay;
	return { x: chart.x * scale + at.x, y: chart.y * scale + at.y };
}
