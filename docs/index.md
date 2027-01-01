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

### 🚧 Under construction, come build it with me

I'm learning AI engineering in public, and tokencity grows one chapter at a time. Tools and agents, and a look inside the LLM, are next.

Learning AI or reading a book about it? Turn one idea into a building, a scene or a clearer explanation, and push it as a PR. I'll review it.

**Next: [the LLM as the kernel of an AI OS]({{ '/roadmap/' | relative_url }})**, where every building becomes a clickable deep dive. Pick a scene and build it with me.

[How to contribute →](https://github.com/SDEAvinash/tokencity/blob/main/CONTRIBUTING.md)

[Source on GitHub](https://github.com/SDEAvinash/tokencity)
