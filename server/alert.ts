import { command } from "./command.ts";
import { ship } from "./ship/model.ts";
import { update } from "./ship/view.ts";
import { conditionReplies, setCondition, type Condition } from "./state.ts";

// standing down: "stand down", "all clear", "condition green", "cancel red alert", "alert off"
const standDown = /^(?:stand down(?: from)?(?: (?:red|yellow|blue) alert)?|all clear|condition green|(?:cancel|stop|end|disengage|clear|deactivate|belay|secure from) (?:(?:red|yellow|blue) )?alert|(?:(?:red|yellow|blue) )?alert off)$/;

const colours: Record<string, Condition> = { red: "red", yellow: "yellow", blue: "blue" };

// raising an alert: "red alert", "go to yellow alert", "sound red alert", "condition blue"
const raise = /^(?:(?:go to|set|sound|initiate|activate|declare|engage|call) )?(?:condition )?(red|yellow|blue) alert$|^condition (red|yellow|blue)$/;

// the conditions that raise the shields
const guarded = new Set<Condition>(["yellow", "red"]);

// go to an alert condition, raising the shields at yellow or red alert, returning what to say, which is the condition alone
export function changeAlert(condition: Condition): string {
	setCondition(condition);
	if (guarded.has(condition) && !ship.shields) {
		ship.shields = true;
		update();
	}
	return conditionReplies[condition];
}

// the alert condition, as the tool sets it
export const alert = command("set_alert", said => {
	const [, colour, condition] = raise.exec(said.words) ?? [];
	if (standDown.test(said.words)) {
		return reply => {
			reply.push(changeAlert("normal"));
		};
	} else if (colour || condition) {
		return reply => {
			reply.push(changeAlert(colours[colour ?? condition]));
		};
	}
	return null;
});
