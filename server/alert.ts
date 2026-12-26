import { replies } from "./command.ts";
import { online, ship } from "./ship/model.ts";
import { update } from "./ship/view.ts";
import { conditionReplies, setCondition, type Condition } from "./state.ts";

const colours: Record<string, Condition> = { red: "red", yellow: "yellow", blue: "blue" },
		shades = /\b(red|yellow|blue)\b/;

// the conditions that raise the shields
const guarded = new Set<Condition>(["yellow", "red"]);

// go to an alert condition, raising the shields at yellow or red alert while the shield generator works, returning what to say, which
// is the condition alone
export function changeAlert(condition: Condition): string {
	setCondition(condition);
	if (guarded.has(condition) && !ship.shields && online("shields")) {
		ship.shields = true;
		update();
	}
	return conditionReplies[condition];
}

// raising an alert, in the colour said along the way, as in "red alert", "go to yellow alert" or "condition blue", and standing down
export const alertHandlers = replies({
	set_alert: {
		parse: ({ path, rest }) => ({ condition: [...path, rest].join(" ") }),
		ready: ({ condition }) => shades.test(condition),
		act: ({ condition }) => reply => {
			const colour = shades.exec(condition);
			reply.push(colour ? changeAlert(colours[colour[1]]) : "Red, yellow or blue alert?");
		}
	},
	stand_down: () => reply => {
		reply.push(changeAlert("normal"));
	}
});
