import { element } from "./dom.ts";
import { register } from "./panels.ts";

// where the sounds, voices, models and information come from
register("credits", element(".lcars__panel--credits"), element<HTMLButtonElement>("[data-action=credits]"));
