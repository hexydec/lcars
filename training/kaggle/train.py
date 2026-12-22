"""Fine-tune a model on the computer's conversations with LoRA.

Run it directly for one GPU, or under torchrun with a process per GPU to share the work between them. The loss is taken on the computer's turns only: its tool calls and replies.
The learning rate stays constant after a short warm-up, so stopping at the time limit leaves a usable adapter."""

import argparse
import json
import os
import time

import torch
from peft import LoraConfig, get_peft_model
from torch.utils.data import Dataset
from transformers import AutoModelForCausalLM, AutoTokenizer, Trainer, TrainerCallback, TrainingArguments

from common import load_jsonl, render


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True, help="Hugging Face model id, e.g. ibm-granite/granite-4.0-1b")
    parser.add_argument("--train", required=True, help="train.jsonl")
    parser.add_argument("--valid", required=True, help="valid.jsonl")
    parser.add_argument("--output", required=True, help="Folder for checkpoints and the finished adapter")
    parser.add_argument("--epochs", type=float, default=1.0)
    parser.add_argument("--learning-rate", type=float, default=1e-4)
    parser.add_argument("--rank", type=int, default=16, help="LoRA rank")
    parser.add_argument("--max-length", type=int, default=6144, help="Longer sequences are left out")
    parser.add_argument("--accumulate", type=int, default=16, help="Sequences per optimiser step on each GPU")
    parser.add_argument("--limit", type=int, default=0, help="Use only this many training conversations, for a dry run")
    parser.add_argument("--valid-count", type=int, default=200, help="Validation conversations used for the evaluation loss")
    parser.add_argument("--max-steps", type=int, default=-1, help="Stop after this many steps, for a dry run")
    parser.add_argument("--dtype", default="float32", choices=["float32", "float16"], help="Precision of the frozen base weights; float16 halves their memory")
    parser.add_argument("--compute", default="float16", choices=["float16", "float32"], help="Arithmetic precision; float32 for models that overflow in float16, such as Granite")
    parser.add_argument("--hours", type=float, default=9.0, help="Stop and save after this long, inside Kaggle's 12 hour limit")
    return parser.parse_args()


def sequences(tokenizer, example):
    """The text to train on and the character spans of the computer's turns within it.

    Each turn is the text between the prompt for that turn, as the model sees it when generating, and the conversation through that turn.
    When every turn renders the same inside the whole conversation, the conversation is one sequence; otherwise, as with templates that
    render earlier turns differently, each turn is its own sequence."""
    messages, tools = example["messages"], example["tools"]
    full = render(tokenizer, messages, tools, False)
    turns = [
        (render(tokenizer, messages[:k], tools, True), render(tokenizer, messages[: k + 1], tools, False))
        for k, message in enumerate(messages)
        if message["role"] == "assistant"
    ]
    for prompt, through in turns:
        assert through.startswith(prompt), "The chat template renders a turn differently from its generation prompt"
    if all(full.startswith(through) for _, through in turns):
        return [(full, [(len(prompt), len(through)) for prompt, through in turns])]
    return [(through, [(len(prompt), len(through))]) for prompt, through in turns]


def encode(tokenizer, text, targets):
    """Token ids and labels, tokenising the context and each target separately, as the model will see them when generating."""
    ids, labels, at = [], [], 0
    for start, end in targets:
        context = tokenizer(text[at:start], add_special_tokens=False)["input_ids"]
        target = tokenizer(text[start:end], add_special_tokens=False)["input_ids"]
        ids += context + target
        labels += [-100] * len(context) + target
        at = end
    tail = tokenizer(text[at:], add_special_tokens=False)["input_ids"]
    return ids + tail, labels + [-100] * len(tail)


class Conversations(Dataset):
    def __init__(self, tokenizer, examples, max_length):
        encoded = [encode(tokenizer, text, targets) for example in examples for text, targets in sequences(tokenizer, example)]
        self.items = [{"input_ids": ids, "labels": labels} for ids, labels in encoded if len(ids) <= max_length]
        lengths = sorted(len(item["input_ids"]) for item in self.items)
        print(
            f"{len(examples)} conversations gave {len(encoded)} sequences, {len(encoded) - len(self.items)} left out as too long. "
            f"Tokens: median {lengths[len(lengths) // 2]}, longest {lengths[-1]}, total {sum(lengths)}.",
            flush=True,
        )

    def __len__(self):
        return len(self.items)

    def __getitem__(self, index):
        return self.items[index]


def collate(pad):
    """Pad a batch to its longest sequence."""

    def batch(items):
        longest = max(len(item["input_ids"]) for item in items)

        def fill(rows, value):
            return [row + [value] * (longest - len(row)) for row in rows]

        return {
            "input_ids": torch.tensor(fill([item["input_ids"] for item in items], pad)),
            "labels": torch.tensor(fill([item["labels"] for item in items], -100)),
            "attention_mask": torch.tensor(fill([[1] * len(item["input_ids"]) for item in items], 0)),
        }

    return batch


class Deadline(TrainerCallback):
    """Stop and save when the time is up, every process at the same step, as soon as any of them runs out of time."""

    def __init__(self, hours):
        self.end = time.time() + hours * 3600

    def on_step_end(self, args, state, control, **kwargs):
        late = torch.tensor(float(time.time() > self.end), device=args.device)
        if torch.distributed.is_initialized():
            torch.distributed.all_reduce(late, op=torch.distributed.ReduceOp.MAX)
        if late.item():
            control.should_training_stop = True
            control.should_save = True
        return control


def main():
    args = arguments()
    tokenizer = AutoTokenizer.from_pretrained(args.model)
    train = Conversations(tokenizer, load_jsonl(args.train, args.limit), args.max_length)
    valid = Conversations(tokenizer, load_jsonl(args.valid, args.valid_count), args.max_length)

    # the T4 has no bfloat16, so the base weights are in full precision, or float16 for a model too big for that,
    # and the arithmetic in float16, or in full precision for a model that overflows in float16
    model = AutoModelForCausalLM.from_pretrained(args.model, dtype=getattr(torch, args.dtype), attn_implementation="sdpa")
    model.config.use_cache = False
    model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
    model = get_peft_model(
        model,
        LoraConfig(r=args.rank, lora_alpha=args.rank * 2, lora_dropout=0.05, target_modules="all-linear", task_type="CAUSAL_LM"),
    )
    model.print_trainable_parameters()

    settings = TrainingArguments(
        output_dir=args.output,
        per_device_train_batch_size=1,
        per_device_eval_batch_size=1,
        gradient_accumulation_steps=args.accumulate,
        num_train_epochs=args.epochs,
        max_steps=args.max_steps,
        learning_rate=args.learning_rate,
        lr_scheduler_type="constant_with_warmup",
        warmup_steps=20,
        fp16=args.compute == "float16",
        logging_steps=10,
        eval_strategy="steps",
        eval_steps=100,
        save_strategy="steps",
        save_steps=100,
        save_total_limit=2,
        report_to="none",
        remove_unused_columns=False,
        dataloader_num_workers=2,
        ddp_find_unused_parameters=False,
    )
    trainer = Trainer(
        model=model,
        args=settings,
        train_dataset=train,
        eval_dataset=valid,
        data_collator=collate(tokenizer.pad_token_id),
        callbacks=[Deadline(args.hours)],
    )
    trainer.train()
    final = trainer.evaluate()

    # the finished adapter, with the losses for comparing runs, saved by the first process only
    rank = torch.distributed.get_rank() if torch.distributed.is_initialized() else 0
    if rank == 0:
        adapter = os.path.join(args.output, "adapter")
        model.save_pretrained(adapter)
        tokenizer.save_pretrained(adapter)
        with open(os.path.join(args.output, "history.json"), "w", encoding="utf-8") as file:
            json.dump({"model": args.model, "log": trainer.state.log_history, "final": final}, file, indent=1)
        print(f"Adapter saved to {adapter} by process {rank}", flush=True)
    print(f"Process {rank} of {torch.distributed.get_world_size() if torch.distributed.is_initialized() else 1} finished", flush=True)


if __name__ == "__main__":
    main()
