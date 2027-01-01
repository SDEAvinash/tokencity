---
layout: default
---

# tokencity

A tiny 3D city that shows what your Mac does for every token a local LLM generates.

## [Open the 3D city demo →]({{ '/city/' | relative_url }})

**[Leaderboard: real Macs, real numbers →]({{ '/leaderboard/' | relative_url }})**

Read the blog post: [Benchmarking my new Mac mini M5 Pro (24 GB) with Ollama]({{ site.baseurl }}{% post_url 2027-01-01-benchmarking-m5-pro-24gb-with-ollama %})

### Quick start

```sh
brew install SDEAvinash/tap/tokencity
tokencity
OLLAMA_HOST=127.0.0.1:11435 ollama run qwen3:14b
```

[Source on GitHub](https://github.com/SDEAvinash/tokencity)
