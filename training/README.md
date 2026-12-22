# Fine-tuning the computer's model

The computer's language model mostly picks a tool, fills in its arguments, and turns the tool's result into a short spoken reply. A small model fine-tuned on that job can do it as well as a larger general one, and answer faster. This folder generates the training conversations, and holds the scripts that fine-tune a model on a free Kaggle GPU instance, install the result in Ollama, and score it against the model in use now.

## What the model learns
- **Commands:** timers, reminders, alerts, music, crew locations, the computer's status and personal logs. These end at the tool call, as the tool's result is spoken as it is.
- **Information:**
  - the tools and their results: weather, news, daylight, the sea, the calendar, calculations and Wikipedia;
  - follow-up questions;
  - unknown places, and services that are down.
- **Memory:**
  - remembering facts, either appended to a file in the index or as a new file plus an index line;
  - answering from recalled lines, or searching first and saying when something is not on record;
  - correcting and forgetting facts;
  - reading the logs, the protected core and classified files;
  - refusing to change protected memory.
- **Talk:**
  - the time, date and stardate from the context;
  - questions about the computer itself;
  - thanks, answered "Acknowledged.";
  - things it is not connected to;
  - requests missing a detail;
  - helm orders the ship's own handling missed.
- **Junk:** chatter, television, fragments, passing remarks and recognition noise, refused with "Unable to comply. Please restate the request." Very short real requests, such as "weather" or "pause", are trained alongside it, so the model doesn't refuse them too.

Each conversation has the real system prompt and tool definitions. They're filled with a made-up home town, ship, directives and memory files, and up to three earlier exchanges, including ship commands. All of it is synthetic: nothing comes from the memory banks or the private settings.

## 1. Generate the data

```
npm run train:data
```

This writes these files to `training/data/`, which is not committed:
- `train.jsonl`: 8,000 conversations;
- `valid.jsonl`: 400 conversations from a different seed;
- `eval.jsonl`: 111 hand-written test cases, using a town, ship, names and wordings the training data does not.

Options:

```
node training/generate.ts --count 8000 --valid 400 --seed 1701
```

Before writing, the generator checks every conversation for private details and writes nothing if it finds any. It checks for:
- the values in `config.local.json`;
- the words listed in `training/private-terms.txt`, one per line, a file that is not committed;
- the authorisation code, found by hashing every run of words the way the server hashes a code, so the code itself is never stored or printed.

## 2. Upload to Kaggle

1. Create a Kaggle dataset, for example *computer-training*, and upload these into it together:
   - `train.jsonl` and `valid.jsonl` from `training/data/`;
   - `common.py`, `train.py` and `export.py` from `training/kaggle/`.
2. Create a notebook from `training/kaggle/computer.ipynb` (File → Import Notebook) and change these settings:
   - **Accelerator:** GPU T4 x2.
   - **Internet:** on. Kaggle asks for phone verification the first time.
   - **Input:** add the dataset.
3. Run the first three cells, then the **dry run**. It trains for two steps on both GPUs, which takes a few minutes and shows the setup works.
4. Start the full run with **Save Version → Save & Run All (Commit)**. It carries on with the browser closed.

## 3. The run

The notebook runs these steps in order:

1. **Training:** trains `ibm-granite/granite-4.0-1b` with LoRA, with the loss on the computer's turns only. It runs a process on each GPU, each taking 8 conversations a step, so the two share the work and get through twice as much data in the time. Granite overflows in float16, so it trains in full precision. It stops after 10 hours at most, leaving time inside Kaggle's 12 hour limit for setup and the export. The learning rate is constant after warm-up, so stopping early still leaves a usable adapter.
2. **Export:** merges the adapter into the base model and converts it to an 8-bit GGUF file, about 1.7 GB.

Each conversation is around 3,500 tokens, most of it the system prompt and tool definitions, and trains as one sequence. The log shows the progress (`/kaggle/working/train.log`).

## 4. Install in Ollama

1. Download the `.gguf` file from the notebook's Output tab.
2. Make sure the Ollama model it was trained from is installed, as its chat template is reused:

   ```
   ollama pull granite4:1b
   ```

   Any Ollama copy of the same base model will do, such as `hf.co/ibm-granite/granite-4.0-1b-GGUF:Q4_K_M`.
3. Install the GGUF:

   ```
   node training/install.ts --gguf computer-granite-q8_0.gguf --base granite4:1b --name computer
   ```
4. Point the computer at it in `config.local.json`:

   ```json
   { "llm": { "model": "computer" } }
   ```

## 5. Score it

```
node training/score.ts granite4:micro computer
```

This runs the held-out test cases in `training/data/eval.jsonl` against each Ollama model named, sent the way the computer sends them, so each model is scored as Ollama serves it. It checks whether the model calls the right tools with the right arguments, or replies in the right words. Then it prints the models side by side, by group of cases, with:
- how many junk inputs got through;
- how many real requests were refused as junk;
- the average time for each answer.

The scores for every case, with each model's answer, are written to `training/data/scores-<model>.json`.

## Files

| File | What it does |
| --- | --- |
| `generate.ts` | Writes the training and validation conversations, after the privacy check |
| `eval-cases.ts` | Writes the held-out test cases |
| `install.ts` | Installs a GGUF file in Ollama, with the base model's template |
| `score.ts` | Scores Ollama models on the test cases |
| `src/` | The made-up world, and the scenarios: commands, information, memory and talk |
| `kaggle/computer.ipynb` | The Kaggle notebook |
| `kaggle/train.py` | LoRA fine-tuning, on one GPU or several under torchrun |
| `kaggle/export.py` | Merges an adapter and converts it to GGUF |
| `kaggle/common.py` | Reading the data, and rendering conversations with a model's chat template |
