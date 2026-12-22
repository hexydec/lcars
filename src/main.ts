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
import "./comms.ts";
import "./memory.ts";
import "./player.ts";
import "./destruct.ts";

// every sidebar button and control sounds as it is pressed
document.querySelectorAll(".lcars__sidebar .lcars__button, .lcars__control").forEach(button => button.addEventListener("click", () => chirp("screen")));

preload();
connect();
