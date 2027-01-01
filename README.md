# tokencity

See what your Mac does for every token a local LLM writes, as a small 3D city.

| City | Your Mac |
|---|---|
| Storage port | SSD, where model files live |
| Oil tank farm | RAM: model weights, KV cache (context), macOS + apps |
| Pipeline | memory bandwidth |
| Compute district | GPU |
| Delivery van | one token |
| Ollama API gate | `localhost:11434`, the door every app uses |

One token = one lap: all the weights stream through the pipe, the GPU makes one token, a van drives it to the app that asked.

**[Live demo (replay of a real run)](https://SDEAvinash.github.io/tokencity/city/)** · **[Blog: benchmarking an M5 Pro](https://SDEAvinash.github.io/tokencity/)**

## Run it

```sh
brew install SDEAvinash/tap/tokencity
tokencity                                        # opens the city
OLLAMA_HOST=127.0.0.1:11435 ollama run qwen3:14b # talk through it
```

tokencity sits in front of Ollama (port 11435 → 11434), so any app works: point its Ollama URL at `http://127.0.0.1:11435`. macOS on Apple silicon only. No sudo.

## Benchmark

```sh
tokencity bench -models qwen3:14b -ctx 2048,8192
```

Median of 3 runs per cell, random prefix to skip the prompt cache. Saves `results/<chip>-<time>.json`.

## Build

```sh
make run      # needs Go
make pages    # copy the city into docs/ for GitHub Pages
```

Go + Three.js (bundled, works offline). MIT license.
