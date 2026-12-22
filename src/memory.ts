import { marked } from "marked";
import { memoryFile, memoryTree, type MemoryNode } from "./api.ts";
import { element } from "./dom.ts";
import { on } from "./events.ts";
import { register, shown } from "./panels.ts";

const tree = element<HTMLUListElement>(".lcars__tree");
const doc = element(".lcars__doc");

// show raw HTML in memory files as text rather than markup
marked.use({
	renderer: {
		html: ({ text }) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
	}
});

// show a file, marking it in the tree
async function open(path: string): Promise<void> {
	doc.innerHTML = marked.parse(await memoryFile(path), { async: false });
	tree.querySelectorAll<HTMLButtonElement>(".lcars__tree-file").forEach(button => {
		button.setAttribute("aria-current", String(button.dataset.path === path));
	});
}

// render the folder tree, with a lock on the protected areas
function render(nodes: MemoryNode[], list: HTMLUListElement): void {
	list.replaceChildren(...nodes.map(node => {
		const item = document.createElement("li");
		if (node.type === "dir") {
			const label = document.createElement("span");
			label.className = "lcars__tree-dir";
			label.textContent = node.name;
			const children = document.createElement("ul");
			render(node.children ?? [], children);
			item.append(label, children);
		} else {
			const button = document.createElement("button");
			button.type = "button";
			button.className = "lcars__tree-file";
			button.dataset.path = node.path;
			button.textContent = node.name.replace(/\.md$/, "");
			button.addEventListener("click", () => open(node.path));
			item.append(button);
		}
		if (node.protected && !node.path.includes("/")) {
			const lock = document.createElement("span");
			lock.className = "lcars__lock";
			lock.textContent = "Locked";
			item.firstElementChild!.after(lock);
		}
		return item;
	}));
}

async function refresh(): Promise<void> {
	render(await memoryTree(), tree);
}

// the tree is read as the memory browser opens, and again after each reply while it is open, in case the reply changed the memory banks
register("memory", element(".lcars__panel--memory"), element<HTMLButtonElement>("[data-action=memory]"), visible => {
	if (visible) {
		refresh();
	}
});

on("replied", () => {
	if (shown() === "memory") {
		refresh();
	}
});
