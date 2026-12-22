import { defineConfig } from "vite";
import config from "./config.json" with { type: "json" };

export default defineConfig({
	server: {
		proxy: {
			"/api": `http://127.0.0.1:${config.port}`
		}
	}
});
