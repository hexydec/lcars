"""Merge a LoRA adapter into its base model and convert the result to a GGUF file for Ollama, with llama.cpp's converter."""

import argparse
import os
import shutil
import subprocess
import sys

import torch
from huggingface_hub import hf_hub_download
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True, help="Hugging Face model id of the base model")
    parser.add_argument("--adapter", required=True, help="Folder of the trained LoRA adapter")
    parser.add_argument("--output", required=True, help="The GGUF file to write")
    parser.add_argument("--llama-cpp", required=True, help="Folder of a llama.cpp checkout, for convert_hf_to_gguf.py")
    parser.add_argument("--outtype", default="q8_0", help="GGUF weight type: q8_0, f16 or bf16")
    return parser.parse_args()


def main():
    args = arguments()
    merged = args.output + ".merged"

    # merge in full precision on the CPU, then keep the merged weights in bfloat16, as the base models were trained in
    model = AutoModelForCausalLM.from_pretrained(args.model, dtype=torch.float32)
    model = PeftModel.from_pretrained(model, args.adapter).merge_and_unload()
    model.to(torch.bfloat16).save_pretrained(merged)
    AutoTokenizer.from_pretrained(args.adapter).save_pretrained(merged)
    del model

    # the base model's own config, as transformers renames some values when it saves one, such as Granite's "attention" layer type
    # to "full_attention", which llama.cpp's converter then reads as a Mamba layer
    shutil.copy(hf_hub_download(args.model, "config.json"), os.path.join(merged, "config.json"))

    subprocess.run(
        [sys.executable, os.path.join(args.llama_cpp, "convert_hf_to_gguf.py"), merged, "--outfile", args.output, "--outtype", args.outtype],
        check=True,
    )
    shutil.rmtree(merged)
    print(f"Written {args.output} ({os.path.getsize(args.output) / 1e9:.2f} GB)", flush=True)


if __name__ == "__main__":
    main()
