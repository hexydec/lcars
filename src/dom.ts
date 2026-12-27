// an element of the page, which is always there
export function element<T extends HTMLElement = HTMLElement>(selector: string): T {
	return document.querySelector<T>(selector)!;
}

// a canvas sized to the screen pixels it is shown at, giving its width and height in them and how many there are to a page pixel
export function fitCanvas(canvas: HTMLCanvasElement): { width: number; height: number; ratio: number } {
	const ratio = window.devicePixelRatio || 1,
			width = Math.round(canvas.clientWidth * ratio),
			height = Math.round(canvas.clientHeight * ratio);
	if (canvas.width !== width || canvas.height !== height) {
		canvas.width = width;
		canvas.height = height;
	}
	return { width, height, ratio };
}

// a new element with its class and text
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text: string = ""): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	node.className = className;
	node.textContent = text;
	return node;
}

// a pill button that does something when pressed
export function pill(text: string, colour: string, press: () => void): HTMLButtonElement {
	const button = make("button", `lcars__pill ${colour}`, text);
	button.type = "button";
	button.addEventListener("click", press);
	return button;
}

// a list of choices, as value and label pairs, showing the chosen one
export function choose(name: string, choices: [string, string][], value: string, change: (value: string) => void): HTMLSelectElement {
	const select = make("select", "lcars__field-input");
	select.setAttribute("aria-label", name);
	select.append(...choices.map(([key, label]) => new Option(label, key)));
	select.value = value;
	select.addEventListener("change", () => change(select.value));
	return select;
}

// a text box, kept in step with a value as it is typed
export function textBox(name: string, value: string, change: (value: string) => void, type: string = "text"): HTMLInputElement {
	const input = make("input", "lcars__field-input");
	input.type = type;
	input.value = value;
	input.setAttribute("aria-label", name);
	input.placeholder = name;
	input.addEventListener("input", () => change(input.value));
	return input;
}

// a checkbox with its label
export function checkBox(text: string, checked: boolean, change: (checked: boolean) => void): HTMLLabelElement {
	const label = make("label", "lcars__check"),
			input = make("input", "");
	input.type = "checkbox";
	input.checked = checked;
	input.addEventListener("change", () => change(input.checked));
	label.append(input, text);
	return label;
}
