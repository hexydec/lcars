// what is said to call off something the computer is waiting on, such as a code it asked for
export const cancels = /^\W*(?:cancel|abort|belay|never ?mind)\b/i;

// number words up to ten as digits
export const numberWords: Record<string, string> = { zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };

// the words of a command alone: lower case, without politeness, small words or punctuation
export function bare(text: string): string {
	return text.toLowerCase()
		.replace(/['’]/g, "")
		.replace(/[^\p{L}\p{N}\s]/gu, " ")
		.replace(/\b(?:please|the|a|this|that)\b/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

// a name's bare words run together, as speech recognition writes names in many ways, such as "ionstorm", "qonos" or "starbase11"
export function squash(text: string): string {
	return bare(text).replace(/ /g, "");
}

// number words as digits, joining decimals, so "nine point two" and "9 2" are both "9.2"
export function digits(text: string): string {
	return text.split(/\s+/).map(word => numberWords[word] ?? word).join(" ").replace(/(\d+)\s*(?:point\s*|\s)(\d+)/g, "$1.$2");
}
