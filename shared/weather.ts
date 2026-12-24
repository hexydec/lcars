// the icon shown for a kind of weather
export type Icon = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "thunder";

// the parts of the weather that can be read out
export type Part = "now" | "today" | "tomorrow";

// a day's forecast: its conditions, highest and lowest temperatures in degrees Celsius, and chance of rain as a percentage
export type Day = { condition: string; icon: Icon; high: number; low: number; rain: number };

// the weather at a place, now, today and tomorrow, rounded as it is spoken, with wind in kilometres per hour from a compass point
export type Readings = {
	place: string;
	now: { condition: string; icon: Icon; temperature: number; feels: number; wind: number; from: string };
	today: Day;
	tomorrow: Day;
};
