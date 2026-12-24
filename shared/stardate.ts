// Kelvin timeline stardate: the year, then the day of the year
export function stardate(date: Date = new Date()): string {
	const day = Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 0)) / 86400000);
	return `${date.getFullYear()}.${String(day).padStart(3, "0")}`;
}

// a date as entered, YYYY-MM-DD, or null when it is not a real date
export function parseDay(text: string): Date | null {
	const [year, month, day] = text.split("-").map(Number),
			date = new Date(2000, month - 1, day);
	date.setFullYear(year);
	return /^\d{4}-\d{2}-\d{2}$/.test(text) && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}
