import { replies } from "./command.ts";
import { numberWords } from "./words.ts";

type Unit = {
	dimension: string;
	factor: number;
};

// units by dimension, as multiples of the first unit listed for each
const unitTable: Record<string, [number, string[]][]> = {
	length: [
		[1, ["m", "metre", "meter"]], [0.001, ["mm", "millimetre", "millimeter"]], [0.01, ["cm", "centimetre", "centimeter"]],
		[1000, ["km", "kilometre", "kilometer"]], [0.0254, ["in", "inch", "inches"]], [0.3048, ["ft", "foot", "feet"]],
		[0.9144, ["yd", "yard"]], [1609.344, ["mi", "mile"]], [1852, ["nmi", "nautical mile"]],
		[149597870700, ["au", "astronomical unit"]], [9.4607304725808e15, ["ly", "light year", "lightyear"]], [3.0856775814913673e16, ["pc", "parsec"]]
	],
	mass: [
		[1, ["kg", "kilogram", "kilo"]], [0.000001, ["mg", "milligram"]], [0.001, ["g", "gram", "gramme"]], [1000, ["t", "tonne", "metric ton"]],
		[0.028349523125, ["oz", "ounce"]], [0.45359237, ["lb", "lbs", "pound"]], [6.35029318, ["st", "stone"]]
	],
	volume: [
		[1, ["l", "litre", "liter"]], [0.001, ["ml", "millilitre", "milliliter"]], [0.01, ["cl", "centilitre", "centiliter"]], [1000, ["m3", "cubic metre", "cubic meter"]],
		[4.54609, ["gal", "gallon", "imperial gallon", "uk gallon"]], [3.785411784, ["us gallon"]], [0.56826125, ["pt", "pint", "uk pint"]], [0.473176473, ["us pint"]],
		[0.0284130625, ["fl oz", "fluid ounce"]], [0.005, ["tsp", "teaspoon"]], [0.015, ["tbsp", "tablespoon"]], [0.25, ["cup"]]
	],
	speed: [
		[1, ["m/s", "metres per second", "meters per second"]], [1 / 3.6, ["km/h", "kph", "kmh", "kilometres per hour", "kilometers per hour"]],
		[0.44704, ["mph", "miles per hour"]], [1852 / 3600, ["kn", "knot"]], [299792458, ["c", "speed of light", "lightspeed"]]
	],
	time: [
		[1, ["s", "sec", "second"]], [0.001, ["ms", "millisecond"]], [60, ["min", "minute"]], [3600, ["h", "hr", "hour"]],
		[86400, ["day"]], [604800, ["week"]], [31557600, ["yr", "year"]]
	],
	area: [
		[1, ["m2", "square metre", "square meter", "sq m"]], [1000000, ["km2", "square kilometre", "square kilometer", "sq km"]],
		[10000, ["ha", "hectare"]], [4046.8564224, ["acre"]], [0.09290304, ["ft2", "square foot", "square feet", "sq ft"]],
		[2589988.110336, ["mi2", "square mile", "sq mi"]]
	],
	data: [
		[1, ["b", "byte"]], [0.125, ["bit"]], [1e3, ["kb", "kilobyte"]], [1e6, ["mb", "megabyte"]], [1e9, ["gb", "gigabyte"]], [1e12, ["tb", "terabyte"]],
		[1024, ["kib", "kibibyte"]], [1048576, ["mib", "mebibyte"]], [1073741824, ["gib", "gibibyte"]]
	],
	energy: [
		[1, ["j", "joule"]], [1000, ["kj", "kilojoule"]], [4.184, ["cal", "calorie"]], [4184, ["kcal", "kilocalorie"]], [3600000, ["kwh", "kilowatt hour"]]
	],
	pressure: [
		[1, ["pa", "pascal"]], [100, ["hpa", "mbar", "millibar", "hectopascal"]], [1000, ["kpa", "kilopascal"]], [100000, ["bar"]],
		[6894.757293168, ["psi"]], [101325, ["atm", "atmosphere"]]
	]
};

const temperatures = ["c", "celsius", "°c", "degrees celsius", "centigrade", "f", "fahrenheit", "°f", "degrees fahrenheit", "k", "kelvin"];

// every unit name and its plural, looked up in lower case
const units = new Map<string, Unit>();
for (const [dimension, entries] of Object.entries(unitTable)) {
	for (const [factor, names] of entries) {
		for (const name of names) {
			units.set(name, { dimension, factor });
			units.set(name.endsWith("s") || name.endsWith("h") ? name + "es" : name + "s", { dimension, factor });
		}
	}
}

const constants: Record<string, number> = { pi: Math.PI, e: Math.E };

// trigonometry works in degrees, as spoken questions use them
const radians = Math.PI / 180;
const functions: Record<string, (...args: number[]) => number> = {
	sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil,
	round: (x, places = 0) => Math.round(x * 10 ** places) / 10 ** places,
	sin: x => Math.sin(x * radians), cos: x => Math.cos(x * radians), tan: x => Math.tan(x * radians),
	asin: x => Math.asin(x) / radians, acos: x => Math.acos(x) / radians, atan: x => Math.atan(x) / radians,
	log: Math.log10, ln: Math.log, exp: Math.exp, min: Math.min, max: Math.max, mod: (a, b) => a % b
};

// split an expression into numbers, names and operators
function tokenise(expression: string): string[] {
	const text = expression.replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/×/g, "*").replace(/÷/g, "/").replace(/\*\*/g, "^");
	const tokens: string[] = [];
	const pattern = /\s*(\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+|[a-z_]+|[-+*/^%!(),])/giy;
	let match: RegExpExecArray | null;
	while (pattern.lastIndex < text.length && (match = pattern.exec(text))) {
		tokens.push(match[1].toLowerCase());
	}
	if (pattern.lastIndex < text.trimEnd().length) {
		throw new Error(`Cannot read the expression at "${text.slice(pattern.lastIndex).trim()}"`);
	}
	return tokens;
}

function factorial(n: number): number {
	if (Number.isInteger(n) && n >= 0 && n <= 170) {
		let result = 1;
		for (let i = 2; i <= n; i++) {
			result *= i;
		}
		return result;
	}
	throw new Error("Factorials need a whole number from 0 to 170");
}

// evaluate arithmetic with + - * / ^, postfix % and !, brackets, functions and constants
export function evaluate(expression: string): number {
	const tokens = tokenise(expression);
	let position = 0;
	const peek = () => tokens[position];
	const next = () => tokens[position++];
	const expect = (token: string) => {
		if (next() !== token) {
			throw new Error(`Expected "${token}" in the expression`);
		}
	};

	const parseExpression = (): number => {
		let value = parseTerm();
		while (peek() === "+" || peek() === "-") {
			value = next() === "+" ? value + parseTerm() : value - parseTerm();
		}
		return value;
	};
	const parseTerm = (): number => {
		let value = parseUnary();
		while (peek() === "*" || peek() === "/") {
			value = next() === "*" ? value * parseUnary() : value / parseUnary();
		}
		return value;
	};
	const parseUnary = (): number => {
		if (peek() === "-") {
			next();
			return -parseUnary();
		} else if (peek() === "+") {
			next();
			return parseUnary();
		} else {
			return parsePower();
		}
	};
	const parsePower = (): number => {
		const base = parsePostfix();
		if (peek() === "^") {
			next();
			return base ** parseUnary();
		}
		return base;
	};
	const parsePostfix = (): number => {
		let value = parsePrimary();
		while (peek() === "%" || peek() === "!") {
			value = next() === "%" ? value / 100 : factorial(value);
		}
		return value;
	};
	const parsePrimary = (): number => {
		const token = next();
		if (token === undefined) {
			throw new Error("The expression ended too soon");
		} else if (token === "(") {
			const value = parseExpression();
			expect(")");
			return value;
		} else if (/^[\d.]/.test(token)) {
			return Number(token);
		} else if (Object.hasOwn(functions, token)) {
			expect("(");
			const args = [parseExpression()];
			while (peek() === ",") {
				next();
				args.push(parseExpression());
			}
			expect(")");
			return functions[token](...args);
		} else if (Object.hasOwn(constants, token)) {
			return constants[token];
		} else {
			throw new Error(`Unknown name "${token}" in the expression`);
		}
	};

	const value = parseExpression();
	if (position < tokens.length) {
		throw new Error(`Unexpected "${tokens[position]}" in the expression`);
	}
	return value;
}

function temperatureScale(name: string): string | null {
	return temperatures.includes(name) ? name.replace(/^(degrees |°)/, "")[0] : null;
}

// convert between temperature scales through Celsius
function convertTemperature(value: number, from: string, to: string): number {
	const celsius = from === "f" ? (value - 32) * 5 / 9 : from === "k" ? value - 273.15 : value;
	return to === "f" ? celsius * 9 / 5 + 32 : to === "k" ? celsius + 273.15 : celsius;
}

// convert a value between two named units of the same kind
function convert(value: number, from: string, to: string): number {
	const fromScale = temperatureScale(from);
	const toScale = temperatureScale(to);
	const fromUnit = units.get(from);
	const toUnit = units.get(to);
	if (fromScale && toScale) {
		return convertTemperature(value, fromScale, toScale);
	} else if (!fromUnit) {
		throw new Error(`Unknown unit "${from}"`);
	} else if (!toUnit) {
		throw new Error(`Unknown unit "${to}"`);
	} else if (fromUnit.dimension !== toUnit.dimension) {
		throw new Error(`Cannot convert ${fromUnit.dimension} to ${toUnit.dimension}`);
	} else {
		return value * fromUnit.factor / toUnit.factor;
	}
}

function isUnit(name: string): boolean {
	return units.has(name) || temperatures.includes(name);
}

// round to ten significant figures, dropping trailing zeros
function format(value: number): string {
	if (Number.isFinite(value)) {
		return String(Number(value.toPrecision(10)));
	}
	throw new Error("The result is not a finite number");
}

// a conversion written as "<expression> <unit> to <unit>": the expression and the units, or null when it isn't one
function conversionOf(input: string): { expression: string; from: string; to: string } | null {
	const conversion = /^(.+?)\s*([a-z°][a-z°0-9/ ]*?)\s+(?:to|in|into|as)\s+([a-z°][a-z°0-9/ ]*?)\s*$/i.exec(input.trim()),
			from = conversion?.[2].toLowerCase() ?? "",
			to = conversion?.[3].toLowerCase() ?? "";
	return conversion && isUnit(from) && isUnit(to) ? { expression: conversion[1], from, to } : null;
}

// the result of arithmetic, or of a conversion with the unit converted to
function result(input: string): string {
	const conversion = conversionOf(input);
	return conversion ? `${format(convert(evaluate(conversion.expression), conversion.from, conversion.to))} ${conversion.to}` : format(evaluate(input));
}

// the operators of a sum as they are said, and how each is written
const said: [RegExp, string][] = [
	[/\b(\d+) point (\d+)\b/g, "$1.$2"],
	[/\bsquare root of (\d+(?:\.\d+)?)/g, "sqrt($1)"],
	[/\bcube root of (\d+(?:\.\d+)?)/g, "cbrt($1)"],
	[/\b(?:multiplied by|times|x)\b/g, "*"],
	[/\b(?:divided by|over)\b/g, "/"],
	[/\bplus\b/g, "+"],
	[/\b(?:minus|take away|less)\b/g, "-"],
	[/\bto the power of\b/g, "^"],
	[/\bsquared\b/g, "^2"],
	[/\bcubed\b/g, "^3"],
	[/\b(?:percent|per cent) of\b/g, "% *"],
	[/\b(?:percent|per cent)\b/g, "%"],
	[/\bfactorial\b/g, "!"]
];

// a sum as it was said, "12 times 7" or "15 percent of 80", written with symbols, "12 * 7" or "15 % * 80"
function symbols(text: string): string {
	return said.reduce((sum, [pattern, symbol]) => sum.replace(pattern, symbol), text.split(" ").map(word => numberWords[word] ?? word).join(" "));
}

// whether a sum said can be worked out
function workable(text: string): boolean {
	try {
		result(symbols(text));
		return true;
	} catch {
		return false;
	}
}

// working out a sum, "what is 12 times 7", "convert 10 miles to kilometres", from the words after the first keyword
export const calculateHandlers = replies({
	calculate: {
		parse: ({ path, rest }) => ({ expression: [...path.slice(1), rest].join(" ").trim() }),
		ready: ({ expression }) => Boolean(expression) && workable(expression),
		act: ({ expression }) => reply => {
			reply.push(expression && workable(expression) ? `${result(symbols(expression))}.` : "Unable to comply. Please give the sum again.");
		}
	}
});
