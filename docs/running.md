# Running and hosting

## Running it

```
npm install
npm run dev
```

Open the Vite URL. The startup screen lists what will be downloaded: speech recognition, the embedding model for commands and memory, and three voices, the computer's, the admiral's and the Thorlian commander's, about 300 MB in all. Where the browser has WebGPU with 16-bit floats in its shaders, it also offers conversation, a further 709 MB. Press **Engage** to load them. Once the computer's voice is loaded, it voices its stock sentences, the last row, so it is free to listen and reply once the interface is up. Each row shows its progress. On a first visit, the setup panel opens beside them, filled with the defaults from `config.json`, so the ship and crew can be set up while they load, or kept as they are with **Done**. The interface comes up once all are loaded and the setup is done. They are kept in the browser's cache, and later visits load them from there at once, with no need for Engage, as chosen before. The first press or key on the page starts its sound, as the browser allows sound only after one. Conversation can also be switched on or off later, under **Conversation** on the General page of the setup panel, which shows its download's progress, and frees it from the graphics card when switched off. The choice is kept for later visits. Speech recognition is left out where the browser can't use the microphone.

Click the red microphone, beside the command box, to switch on voice commands. It turns green, and its line through goes. Then:

- Say "Computer, what is the length of the ship?" as a single phrase, or
- Say "Computer", wait for the chirp, then give the command within 8 seconds.

The box at the bottom shows the command as it is heard, without the wake word. You can also type commands into it, without the wake word, and they work without the microphone.

The **Help** button, beside Setup at the bottom, shows what the computer can do, in sections: the basics, navigation, the viewer and sensors, the ship's systems, comms and missions, the library and personal things. Each section has a button for each of its features, showing what to say for it. Press a command to put it in the box, ready to change or carry out. The sections are in `src/help.ts`.

Press Enter, or the yellow button at the end of the command box, to carry out a typed command. To cancel, press Escape, or the red cross, which takes the place of the yellow button while the computer carries out a command or speaks. This stops the command being carried out and anything being said. It also drops a request waiting for the authorisation code. While the computer is listening, you can say "cancel", "never mind", "belay that", "disregard" or "forget it" instead. The microphone is off while the computer works and speaks, so use the button or Escape then. Anything the command already did, such as writing to memory, stays done. **Sound on**, beside the status lamp in the top bar, mutes all of the computer's sound, and reads Muted while it does. The button at the right end of the top bar hides the rest of the frame round the main panel, so the main viewer has nearly the whole screen, such as on a phone, and shows it again; the choice is kept for later visits. With the frame hidden, the ship's name is left out, and the alert conditions and the journey join the top bar on its row. The frame takes its size from what is in it, and the top bar's indicators go up to a second row when there isn't room for them on one. On small screens, such as a phone either way up, the frame is slimmer, the weapons, operational and microphone level indicators are left out.

## Hosting

`npm run build` writes the site to `dist/`, which can be served from any folder of any web server. Serve it with these two headers, which isolate the page from other origins so the models can run on several threads:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: credentialless
```

`public/.htaccess` sets them on Apache, and is copied into `dist/`. `npm run dev` and `npm run preview` set them too. Without them it still works, on one thread. Serve it over HTTPS, or from localhost, as browsers only give the microphone, the cache and WebGPU to secure pages.

The site serves the ONNX Runtime itself, one copy that the voices, the voice activity model and Transformers.js all share. Each visitor's browser fetches the rest itself: the voices and models from Hugging Face, the weather from Open-Meteo, headlines from The New York Times, and look-ups from Memory Alpha and Wikipedia.

## Settings

`config.json` holds the defaults, built into the site. The **Setup** button at the bottom right opens a panel for the settings each visitor makes their own: the ship's name and when it was built, the home town the weather is for, the authorisation code, the ship's decks and rooms, and the crew (see [Ship designer and crew manager](commands.md#ship-designer-and-crew-manager)). They are kept in the browser's local storage, over `config.json`, and take effect as soon as they are saved, whether on the startup screen or later with the Setup button.

## What the browser keeps

The ship, its discoveries and beacons, messages, timers, settings and everything written to memory are kept in the browser's local storage, under names starting `lcars.`. The downloads, voiced lines and embedding vectors are in its cache. Clearing the site's data in the browser starts everything again.
