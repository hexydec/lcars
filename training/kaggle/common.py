"""Reading the training data, and rendering conversations with a model's chat template."""

import json


def load_jsonl(path, limit=0):
    with open(path, encoding="utf-8") as file:
        rows = [json.loads(line) for line in file if line.strip()]
    return rows[:limit] if limit else rows


def render(tokenizer, messages, tools, generation):
    """A conversation as the model sees it, ending with the start of the computer's turn when generation is true.

    Thinking is turned off for the models that have it, as the computer gives short spoken replies."""
    return tokenizer.apply_chat_template(
        messages,
        tools=tools,
        tokenize=False,
        add_generation_prompt=generation,
        enable_thinking=False,
    )
