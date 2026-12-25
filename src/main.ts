import { connect } from "./events.ts";
import { chirp, preload } from "./sounds.ts";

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
import "./player.ts";
import "./destruct.ts";
import "./lost.ts";
import "./setup.ts";
import "./help.ts";
import "./schematic.ts";

// every sidebar button, control, and the help and setup buttons, sounds as it is pressed
document.querySelectorAll(".lcars__sidebar .lcars__button, .lcars__control, [data-action=listen], [data-action=mute], [data-action=cancel], [data-action=help], [data-action=setup]").forEach(button => button.addEventListener("click", () => chirp("screen")));

preload();
connect();
