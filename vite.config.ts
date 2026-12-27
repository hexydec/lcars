import { defineConfig } from "vite";

// the page is served from any folder, and isolated from other origins so the models can run on several threads, as the hosting's own
// headers do in public/.htaccess
const isolated = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "credentialless" };

export default defineConfig({
	base: "./",
	server: { headers: isolated },
	preview: { headers: isolated },
	worker: { format: "es" },
	build: { target: "es2023" }
});
