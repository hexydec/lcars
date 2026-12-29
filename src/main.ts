import { embedExamples } from "../core/examples.ts";
import { connect } from "./events.ts";
import { chirp, preload } from "./sounds.ts";
import { startUp } from "./startup.ts";

// the interface's parts, each showing its own panel or part of the screen and following the computer core's events for it
import "./log.ts";
import "./conversation.ts";
import "./alert.ts";
import "./mission.ts";
import "./ship.ts";
import "./starchart.ts";
import "./viewscreen.ts";
import "./weather.ts";
import "./comms.ts";
import "./credits.ts";
import "./destruct.ts";
import "./lost.ts";
import "./setup.ts";
import "./help.ts";
import "./schematic.ts";
import "./frame.ts";

// every sidebar button, control, and the help and setup buttons, sounds as it is pressed
document.querySelectorAll(".lcars__sidebar .lcars__button, .lcars__control, [data-action=frame], [data-action=listen], [data-action=mute], [data-action=cancel], [data-action=credits], [data-action=help], [data-action=setup]").forEach(button => button.addEventListener("click", () => chirp("screen")));

// once the voices and models are loaded, start the interface, embedding the commands' examples
preload();
startUp().then(() => {
	connect();
	embedExamples();
});
