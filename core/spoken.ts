import config from "./config.ts";

// units written after a number, and how to say them: singular and plural
const units: [string, string, string][] = [
	["TB", "terabyte", "terabytes"],
	["GB", "gigabyte", "gigabytes"],
	["MB", "megabyte", "megabytes"],
	["KB", "kilobyte", "kilobytes"],
	["GiB", "gibibyte", "gibibytes"],
	["MiB", "mebibyte", "mebibytes"],
	["GHz", "gigahertz", "gigahertz"],
	["MHz", "megahertz", "megahertz"],
	["kHz", "kilohertz", "kilohertz"],
	["Hz", "hertz", "hertz"],
	["km/h", "kilometre per hour", "kilometres per hour"],
	["kmh", "kilometre per hour", "kilometres per hour"],
	["kph", "kilometre per hour", "kilometres per hour"],
	["mph", "mile per hour", "miles per hour"],
	["m/s", "metre per second", "metres per second"],
	["km", "kilometre", "kilometres"],
	["cm", "centimetre", "centimetres"],
	["mm", "millimetre", "millimetres"],
	["m", "metre", "metres"],
	["kg", "kilogram", "kilograms"],
	["mg", "milligram", "milligrams"],
	["g", "gram", "grams"],
	["ml", "millilitre", "millilitres"],
	["l", "litre", "litres"],
	["hPa", "hectopascal", "hectopascals"],
	["kWh", "kilowatt hour", "kilowatt hours"],
	["kW", "kilowatt", "kilowatts"],
	["W", "watt", "watts"],
	["ms", "millisecond", "milliseconds"],
	["s", "second", "seconds"],
	["°C", "degree Celsius", "degrees Celsius"],
	["°F", "degree Fahrenheit", "degrees Fahrenheit"],
	["°", "degree", "degrees"],
	["%", "percent", "percent"]
];

export const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

// a number followed by any unit, longest units first so km/h is not read as km
const pattern = new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*(${units.map(([unit]) => escape(unit)).sort((a, b) => b.length - a.length).join("|")})(?![\\p{L}\\d])`, "gu");
const names = new Map(units.map(([unit, one, many]) => [unit, { one, many }]));

// words the voice says wrongly, with a spelling it says rightly, the project's and the instance's own: each matched whole, capitals
// and all, not as part of a longer word, a hyphenated one included, so Rigel V is respelled but not V-shaped
const edge = "[\\p{L}\\p{N}'’-]";
const respellings = Object.entries(config.piper.pronounce).map(([word, spelling]) => [new RegExp(`(?<!${edge})${escape(word)}(?!${edge})`, "gu"), spelling] as const);

// rewrite text so the speech synthesiser says it as words, on one line: units spelled out, decimal points said with each digit after
// them, colons outside times dropped, and words respelled
export function forSpeech(text: string): string {
	const written = text
		.replace(/\s+/g, " ")
		.replace(pattern, (match, number: string, unit: string) => {
			const name = names.get(unit)!;
			return `${number} ${number === "1" ? name.one : name.many}`;
		})
		.replace(/(\d)\.(\d+)/g, (match, whole: string, digits: string) => `${whole} point ${digits.split("").join(" ")}`)
		.replace(/°C\b/g, "degrees Celsius")
		.replace(/°F\b/g, "degrees Fahrenheit")
		.replace(/(?<!\d):|:(?!\d)/g, ",")
		.replace(/\s*&\s*/g, " and ");
	return respellings.reduce((spoken, [word, spelling]) => spoken.replace(word, spelling), written);
}

// where a reply breaks into sentences, each voiced in turn: ending punctuation followed by a space, or a line break
export const sentenceBreak = /(?<=[.!?]["')\]]?)\s+|\n+/;
