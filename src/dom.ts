// an element of the page, which is always there
export function element<T extends HTMLElement = HTMLElement>(selector: string): T {
	return document.querySelector<T>(selector)!;
}
