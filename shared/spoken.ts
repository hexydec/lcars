// how things are said, the same by the computer core and on screen

const units = new Intl.ListFormat("en-GB", { type: "unit", style: "long" });

// an amount of a unit of time, as in "3 days"
function amount(count: number, unit: "day" | "hour" | "minute" | "second"): string {
	return new Intl.NumberFormat("en-GB", { style: "unit", unit, unitDisplay: "long" }).format(count);
}

// ship time, as days and hours, hours and minutes for shorter journeys, or seconds under a minute, leaving out parts that are none, as
// in "3 days, 16 hours"
export function shipTime(hours: number): string {
	const wholeHours = Math.round(hours);
	const minutes = Math.round(hours * 60);
	const parts: [number, "day" | "hour" | "minute" | "second"][] = wholeHours >= 24
		? [[Math.floor(wholeHours / 24), "day"], [wholeHours % 24, "hour"]]
		: hours * 3600 >= 59.5 ? [[Math.floor(minutes / 60), "hour"], [minutes % 60, "minute"]]
		: [[Math.max(1, Math.round(hours * 3600)), "second"]];
	return units.format(parts.filter(([count]) => count > 0).map(([count, unit]) => amount(count, unit)));
}

// a length of time as said, to the nearest second, in hours, minutes and seconds, leaving out parts that are none, as in "4 minutes 55
// seconds"
export function spokenDuration(seconds: number): string {
	const whole = Math.round(seconds),
			parts: [number, "hour" | "minute" | "second"][] = [[Math.floor(whole / 3600), "hour"], [Math.floor(whole % 3600 / 60), "minute"], [whole % 60, "second"]];
	return parts.filter(([count]) => count > 0).map(([count, unit]) => amount(count, unit)).join(" ") || amount(0, "second");
}

// a fraction of full impulse as said
export function impulseName(fraction: number): string {
	return fraction === 1 ? "full impulse" : fraction === 0.5 ? "half impulse" : "one quarter impulse";
}

// a speed as shown, and said at the start of a sentence: a warp factor, as in "Warp 9.2", or a fraction of full impulse when that is 0,
// as in "Half impulse"
export function speedName(warp: number, impulse: number): string {
	const name = warp ? `warp ${warp}` : impulseName(impulse);
	return name[0].toUpperCase() + name.slice(1);
}

// a list as said, choosing one of its items or all of them: "Vulcan, T'Khut or Starbase 12"
export function spokenList(items: string[], type: "conjunction" | "disjunction"): string {
	return new Intl.ListFormat("en-GB", { type }).format(items);
}
