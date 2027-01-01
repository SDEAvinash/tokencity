# Contributing

Welcome. tokencity is an open, friendly place for people who are learning AI. I'm learning too: I'm a backend engineer, and this project is my notebook turned into a tool. You don't need to be an expert to add to it.

All of these are welcome:

- a new metaphor for something the city doesn't show yet
- a new scene or building
- a clearer explanation or hover tip
- a bug fix or a typo fix
- your Mac's benchmark for the leaderboard

**Push your idea as a PR. I'll review it and help get it merged.** This is a one-person project, so review may take a few days. I will get to it.

## Where to start: the roadmap

The next chapter treats **the LLM as the kernel of an AI operating system**, and every city building becomes a clickable deep dive. Each scene is a ticket: [see the roadmap](https://sdeavinash.github.io/tokencity/roadmap/). Start with [#5, clickable buildings](https://github.com/SDEAvinash/tokencity/issues/5), which the others build on, or pick any scene and comment that you're on it.

## Turn your learning into a scene

Just read a chapter that made something click? That's the best time to draw it.

1. **Pick one concept you just learned.** One. For example, from a book chapter on attention, tokenization or agents.
2. **Find its real-world metaphor.** In the city a token is a delivery van, RAM is an oil tank farm and memory bandwidth is the pipeline. What's yours?
3. **Keep the city rule:** every building and every van must mean something real. No decoration that teaches nothing.
4. **Keep on-screen text short.** Details go in hover tips.
5. **Cite your source in the PR:** the book, paper, talk or doc you learned it from.
6. **If it's big, open an issue first** with the **Learning scene** template, so we can agree on the shape before you build it.

Rough sketches and half-finished ideas are fine. We can shape them together in review.

## Add your Mac to the leaderboard

```sh
brew install SDEAvinash/tap/tokencity
tokencity bench -submit
```

This runs the benchmark, then opens GitHub with your result filled in as a pull request. Review it and press **Propose changes**. The file holds only the chip, RAM, bandwidth, Ollama version and the numbers, nothing else about you or your machine.

Already ran it? `tokencity submit results/<file>.json`.

## Improve the city or the tool

```sh
make run        # build and open the city (needs Go and Ollama)
make pages      # after editing web/static, copy it into docs/city
```

- `cmd/tokencity` starts the server.
- `internal/ollama` is the proxy that watches tokens.
- `internal/mac` reads the Mac's state.
- `web/static` is the Three.js city.

Look for issues labelled **good first issue**. Small, focused pull requests are easiest to review.
