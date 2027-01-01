# tokencity

**Watch the city. Understand the AI ecosystem.**

tokencity turns how AI really runs into a small 3D city you can watch, live on your own Mac: storage, memory, compute, tokens and the apps that use them. Every building is a real part of the system.

*First lesson:* why a 14B model writes only ~27 words a second. For every single token, your Mac reads all 9 GB of it.

[![release](https://img.shields.io/github/v/release/SDEAvinash/tokencity)](https://github.com/SDEAvinash/tokencity/releases) [![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

![tokencity: a model loads from the SSD, the GPU reads the prompt, then every token streams down the memory pipe and drives to the app as a van](docs/media/demo.gif)

**[Try the demo in your browser](https://sdeavinash.github.io/tokencity/city/)** · **[Leaderboard: real Macs, real numbers](https://sdeavinash.github.io/tokencity/leaderboard/)** · **[Blog: benchmarking an M5 Pro](https://sdeavinash.github.io/tokencity/2027/01/01/benchmarking-m5-pro-24gb-with-ollama.html)**

## Run it on your Mac

```sh
brew install SDEAvinash/tap/tokencity
tokencity                                        # opens the city
OLLAMA_HOST=127.0.0.1:11435 ollama run qwen3:14b # talk through it
```

tokencity sits in front of Ollama (port 11435 → 11434). Any app works: point its Ollama URL at `http://127.0.0.1:11435`, and its tokens drive to its building in the city. Apple silicon, macOS, no sudo.

## What you're looking at

| City | Your Mac |
|---|---|
| Storage port | SSD, where model files live |
| Oil tank farm | RAM: model weights, KV cache (context), macOS + apps |
| Pipeline | memory bandwidth, the speed limit for writing |
| Compute district | GPU, the speed limit for reading your prompt |
| Delivery van | a token |
| Ollama API gate | `localhost:11434`, the door every app uses |

One token = one lap: all the weights stream through the pipe, the GPU makes one token, a van drives it to the app that asked. So, roughly:

```
tokens per second ≈ memory bandwidth ÷ model size
        307 GB/s ÷ 9.3 GB ≈ 33   (measured: 27.4)
```

## Benchmark your Mac, join the leaderboard

```sh
tokencity bench -submit
```

Median of 3 runs per model and context size, with a random prefix so the prompt cache can't help. `-submit` opens a pre-filled pull request; the file holds only chip, RAM, bandwidth, Ollama version and the numbers.

## Learning in public, join in

tokencity is my notebook from learning AI engineering, and it's still under construction. If you're learning too, or reading a book about it, turn one idea into a building, a scene or a clearer explanation and send a PR. I'll review it. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

**Next chapter: the LLM as the kernel of an AI OS.** Every building becomes clickable and opens a deep dive: the transformer, attention, the tokenizer, quantization, tool calls, RAG. [See the roadmap and pick a scene →](https://sdeavinash.github.io/tokencity/roadmap/)

## Build from source

```sh
make run      # needs Go and Ollama
```

Go + Three.js, bundled, works offline. See [CONTRIBUTING.md](CONTRIBUTING.md). MIT license.
