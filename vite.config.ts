import { defineConfig } from "vite";
import config from "./config.json" with { type: "json" };

export default defineConfig({
	server: {
		proxy: {
			"/api": {
				target: `http://127.0.0.1:${config.port}`,

				// a stream already under way from the computer core, such as its events, ends when the computer core drops it, as when it
				// restarts, so the browser connects again rather than waiting on a stream with nothing more to come
				configure: proxy => proxy.on("error", (_error, _request, response) => {
					if ("headersSent" in response && response.headersSent) {
						response.end();
					}
				})
			}
		}
	}
});
