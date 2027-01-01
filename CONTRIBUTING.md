# Contributing

Thanks for helping. The two easiest ways:

## 1. Add your Mac to the leaderboard

```sh
brew install SDEAvinash/tap/tokencity
tokencity bench -submit
```

This runs the benchmark, then opens GitHub with your result filled in as a pull request. Review it and press **Propose changes**. The file holds only the chip, RAM, bandwidth, Ollama version and the numbers, nothing else about you or your machine.

Already ran it? `tokencity submit results/<file>.json`.

## 2. Improve the city or the tool

```sh
make run        # build and open the city (needs Go and Ollama)
make pages      # after editing web/static, copy it into docs/city
```

- `cmd/tokencity` starts the server; `internal/ollama` is the proxy that watches tokens; `internal/mac` reads the Mac's state; `web/static` is the Three.js city.
- Rule of the city: every building and every van means something real. No decoration that teaches nothing.
- Keep text on screen short; explanations go in hover tips.

Look for issues labelled **good first issue**. Small, focused pull requests are easiest to review.
