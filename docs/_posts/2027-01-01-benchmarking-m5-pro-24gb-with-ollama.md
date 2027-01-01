---
layout: post
title: "Benchmarking my new Mac mini M5 Pro (24 GB) with Ollama"
date: 2027-01-01
---

I just got a Mac mini with an M5 Pro and 24 GB of memory. Before building anything on it, I wanted to know what the machine actually does for every token a local model produces. Which part is busy? What is the real limit? And would a different Mac have been a better buy?

This post has the numbers, how I got them, and what I think they mean.

## The setup

| | |
|---|---|
| Machine | Mac mini, Apple M5 Pro |
| Memory | 24 GB unified memory |
| Memory bandwidth | 307 GB/s (Apple's spec, not something I measured) |
| OS | macOS 27.3.1 |
| Ollama | 0.40.26 |

The models I pulled (from `ollama list` and `ollama show`):

| Model | Type | Parameters | Quantization | Size on disk |
|---|---|---|---|---|
| `qwen3:14b` | dense | 14.8B | Q4_K_M | 9.3 GB |
| `qwen3:30b-a3b` | mixture of experts (about 3B active per token) | 30.5B | Q4_K_M | 18 GB |

## The method

I wrote a small Python script that talks to Ollama's API. A few details matter a lot for honest numbers:

- **Defeat the prefix cache.** Ollama reuses work when a prompt starts the same way as the last one, which makes prompt reading look almost free. Every run starts with a random nonce, so every run pays the full cost.
- **Warm up after changing context size.** Changing `num_ctx` makes Ollama reload the model. Each context size gets one warm-up run that isn't counted.
- **Fixed output length.** Every run generates exactly 256 tokens at temperature 0, with Qwen3's "thinking" turned off. Otherwise runs produce different amounts of text and aren't comparable.
- **Medians of 3 runs.** One run can be unlucky. I report the median and keep the min and max.
- **Three context sizes: 2k, 8k, 32k.** Short chat, a typical RAG prompt, and a long document. Long context changes the picture more than I expected.
- **Watch swap.** I read `vm.swapusage` before and after each row. If macOS starts swapping, the numbers stop describing the chip and start describing the SSD.

## Results

Median of 3 runs, 256 generated tokens each.

| Model | Context | Prefill (tok/s) | Time to first token | Decode (tok/s) | Memory when loaded |
|---|---|---|---|---|---|
| qwen3:14b | 2k | 561 | 2.9 s | 27.4 | 9.2 GB |
| qwen3:14b | 8k | 457 | 16.5 s | 24.2 | 9.2 GB |
| qwen3:14b | 32k | 297–306 | 104–107 s | 17.4–17.5 | 11.3–11.9 GB |
| qwen3:30b-a3b | 2k | 1,167 | 1.4 s | 77.8 | 18.8 GB |
| qwen3:30b-a3b | 8k | 752 | 10.2 s | 56.2 | 19.2 GB |
| qwen3:30b-a3b | 32k | 243 | 130 s | 23.2 | 20.5 GB, swap grew to 6 GB |

The 14B at 32k shows a range because I ran it twice: the first run overlapped with a large model download, so I reran it. Both runs are shown.

Cold load from disk: about 1.5–2.3 s for the 14B and 11.9 s for the 30B-A3B.

## What the numbers mean

I find it easiest to picture the Mac as a small city. The SSD is a port where models arrive. RAM is a tank farm: one big tank holds the model weights, another holds the KV cache (the model's memory of your prompt), and a few grey tanks belong to macOS and your other apps. The memory bus is a pipeline, and the GPU is the district where the work happens. Every generated token is a delivery van that leaves through Ollama's gate at `localhost:11434` and drives to whichever app asked for it.

### Decode has a speed limit, and it's the pipeline

For a dense model, producing **one** token means reading **all** of the weights from RAM once. So the pipeline sets a ceiling:

> decode tok/s ≈ memory bandwidth ÷ model size

For `qwen3:14b`: 307 GB/s ÷ 9.3 GB ≈ **33 tok/s** at most, in theory. I measured **27.4 tok/s**, about 83% of that ceiling. That's close enough that I trust the formula as a first estimate.

### Prefill is a different job

Reading your prompt (prefill) processes many tokens at once, so the same weights get reused across the whole batch. That makes prefill limited by GPU compute, not the pipeline. That's why prefill runs at hundreds of tokens per second while decode runs at tens.

### Why the MoE model is ~2.8× faster, but hungrier

`qwen3:30b-a3b` is a mixture-of-experts model. It holds 30B parameters, but each token only uses about 3B of them. So each van needs far fewer bytes from the pipeline, and decode jumped to **77.8 tok/s** vs 27.4 for the 14B.

The catch: *all* 30B parameters still have to sit in the tank farm. It used 18.8–20.5 GB, which leaves roughly 3.5 GB for macOS and everything else on a 24 GB machine.

### Long context slows everything down

The KV cache grows with every token of context, and it's read on every decode step along with the weights. More to read per van means fewer vans per second: the 14B drops from 27.4 tok/s at 2k to 17.4 tok/s at 32k.

Long prompts are also slow to *read*. A 32k prompt took 104–130 s before the first token appeared. In practice I'll keep RAG prompts at 8k or below and rely on prefix caching in agent loops (which this benchmark disabled on purpose).

### What happened at 30B + 32k

This is where the tank farm overflowed. Swap grew from about 2.7 GB to 6 GB during the 30B runs, and the model's prefill dropped to 243 tok/s, *below* the 14B's 297. Most of its speed advantage disappeared. The 14B rerun at 32k added no swap.

When the model doesn't fit, some of the work goes through the SSD port instead of RAM, and the whole city slows down.

## Which Mac should you buy?

This is hedged, because I've only measured one machine. But the numbers point to three rules:

1. **RAM decides what fits.** Add up model size + KV cache for your longest context + what macOS and your apps need. If that's more than your RAM, you'll swap, and the numbers above stop applying.
2. **Memory bandwidth decides decode speed.** Use the formula: bandwidth (GB/s) ÷ model size (GB) gives a rough ceiling for a dense model. My measured result was about 83% of it.
3. **GPU cores decide prefill.** If you paste long documents or run RAG, time to first token matters more than decode speed, and that's compute.

You can estimate any machine yourself. For example, a Mac with twice my bandwidth should, by the formula alone, roughly double the 14B's decode ceiling. That's an **estimate, not a measurement**. I'd love to see real numbers from other machines.

For my 24 GB machine: `qwen3:14b` is the comfortable everyday model, with room left for other tools. `qwen3:30b-a3b` is great for short, fast jobs, but only when it runs alone.

## See it yourself

I built **tokencity** to make this visible: a small Go + Three.js tool that sits in front of Ollama and animates each token as a van driving through the city.

- [Open the 3D city demo]({{ '/city/' | relative_url }})
- [Source and README on GitHub](https://github.com/SDEAvinash/tokencity)

## What I got wrong / open questions

- **The KV cache grew less than I expected.** For `qwen3:14b` (40 layers, 8 KV heads, 128-dim heads), an fp16 KV cache should take about 160 KB per token, so roughly 5.4 GB at 32k (my estimate from the model's specs). Memory only grew from 9.2 GB to 11.3–11.9 GB. Maybe Ollama is quantizing the KV cache, or reports memory differently. Next step: check `OLLAMA_KV_CACHE_TYPE` and `OLLAMA_FLASH_ATTENTION`, and measure again.
- **The 2k → 8k memory barely changed** (9.15 → 9.2 GB), which also doesn't match a simple KV estimate. Same question as above.
- **Swap numbers are cumulative.** macOS doesn't release swap quickly, so only an *increase* during a run means memory pressure.
- **I disabled the prefix cache.** Real agent loops reuse their prompt prefix, so real-world time to first token should be much better. Measuring that is a good follow-up.
- **The MoE model reached less of its own ceiling.** If only ~3B parameters are read per token, the formula predicts far more than 77.8 tok/s. Routing between experts and other overhead probably eat into it. I don't have a good measurement of that yet.
- **Running several models at once** (chat model + embeddings + reranker) is the real test for 24 GB. That's next.

## This is a work in progress, and you're invited

I'm a backend engineer learning AI engineering in public, and tokencity is basically my notebook turned into a tool. A lot of it is still under construction. Next on my list: a chapter on tools and agents, and one that opens up the refinery to show what happens inside the LLM for each token. I'll get some of it wrong the first time. The KV cache numbers above already prove that.

Here's the part I'm most excited about. If you're learning AI too, or reading a book about it, take one idea that just clicked for you and turn it into something you can see: a new building, a new scene, a clearer explanation. Push your idea as a PR. I'll review it and help get it merged. It doesn't need to be perfect, and you don't need to be an expert. Half of what's here came from me being confused for a week.

- [How to contribute](https://github.com/SDEAvinash/tokencity/blob/main/CONTRIBUTING.md)
- [Add your Mac to the leaderboard]({{ '/leaderboard/' | relative_url }})
