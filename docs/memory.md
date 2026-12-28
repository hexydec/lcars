# Memory

The memory banks are files of Markdown lines:

- `core/index.md` and `core/ship/specifications.md` are in `memory.json`, built into the site. They are protected: the computer can only read them. `core/index.md` holds the computer's directives and is included in the chat prompt, so keep it short. The protected folders are set by `memory.protected` in `config.json`.
- Every exchange is recorded in `data/logs/YYYY-MM-DD.md`.
- "Remember my favourite drink is tea" appends the note, with the date, to `memory.notes` (`data/notes.md`). The computer writes nothing else to memory but the logs.
- `data/logs/personal/YYYY-MM-DD.md` holds personal log entries (see [Personal log](commands.md#personal-log)).
- `data/classified/` (`memory.classified`) is left out of memory search, so nothing in it is recalled or given to a model.
- To correct a note, say it again, such as "remember my favourite drink is now coffee". The notes are dated, so the latest is the one to go by.

All but the protected files are kept in the browser's local storage, each under `lcars.memory:` and its path.

## Search

Memory is searched by meaning, so "favourite drink" finds "Favorite drink: Earl Grey" and "scared of beaming" finds "Afraid of transporters".

- Each line of every memory file is embedded with `search.model`. The vectors are kept in the browser's cache with the model that made them, so a line is embedded only once.
- A question of fact no command takes, and "What do you remember about the captain", are answered from up to `search.recall` lines scoring at least `search.recallScore`, read out as they were written. Lines from `core/index.md` are left out, as it is in the chat prompt, and so are the logs.
- When conversation is loaded, each thing it talks through is searched the same way, and what is recalled is given to it.
