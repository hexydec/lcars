// the command after the wake word, "" for the wake word alone, or null when it was not said
export function wake(transcript: string): string | null {
	const match = /^\s*(?:hey\s+)?computer\b[\s,.:;!?]*(.*)$/i.exec(transcript);
	return match ? match[1].trim() : null;
}

const codePattern = /\bauthori[sz](?:ation|e)\b.*$/is;

// whether the user is giving an authorisation code, on its own or with a command, as in "initiate self-destruct, authorisation Picard four seven alpha"
export function hasCode(text: string): boolean {
	return codePattern.test(text);
}

// what was said with the code hidden
export function maskCode(text: string): string {
	return text.replace(codePattern, "authorisation ••••••••");
}
