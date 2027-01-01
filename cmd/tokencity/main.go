// tokencity shows, as a small 3D city, what your Mac does for every token a local LLM writes.
package main

import (
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	"github.com/SDEAvinash/tokencity/internal/bench"
	"github.com/SDEAvinash/tokencity/internal/hub"
	"github.com/SDEAvinash/tokencity/internal/mac"
	"github.com/SDEAvinash/tokencity/internal/ollama"
	"github.com/SDEAvinash/tokencity/web"
)

var version = "dev"

func main() {
	ollamaURL := os.Getenv("TOKENCITY_OLLAMA")
	if ollamaURL == "" {
		ollamaURL = "http://127.0.0.1:11434"
	}
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "bench":
			if err := bench.Run(os.Args[2:], ollamaURL); err != nil {
				log.Fatal(err)
			}
			return
		case "submit":
			if len(os.Args) < 3 {
				log.Fatal("usage: tokencity submit results/<file>.json")
			}
			b, err := os.ReadFile(os.Args[2])
			if err != nil {
				log.Fatal(err)
			}
			if err := bench.Submit(filepath.Base(os.Args[2]), b); err != nil {
				log.Fatal(err)
			}
			return
		case "version", "--version":
			fmt.Println("tokencity", version)
			return
		}
	}
	addr := flag.String("listen", "127.0.0.1:11435", "address for the city and the Ollama proxy")
	noOpen := flag.Bool("no-open", false, "don't open the browser")
	flag.Parse()

	h := hub.New()
	c := ollama.NewClient(ollamaURL)
	go watch(h, c)

	mux := http.NewServeMux()
	mux.Handle("/tc/events", h)
	mux.Handle("/api/", ollama.NewProxy(ollamaURL, h.Send))
	mux.Handle("/v1/", ollama.NewProxy(ollamaURL, h.Send))
	mux.Handle("/", web.Handler())

	url := "http://" + *addr
	fmt.Printf("tokencity %s\n  city:  %s\n  use it: OLLAMA_HOST=%s ollama run qwen3:14b\n", version, url, *addr)
	if !*noOpen {
		go func() { time.Sleep(400 * time.Millisecond); exec.Command("open", url).Run() }()
	}
	log.Fatal(http.ListenAndServe(*addr, mux))
}

// watch sends the Mac's state every second and details of every model it sees.
func watch(h *hub.Hub, c *ollama.Client) {
	st := mac.ReadStatic()
	var files []ollama.File
	seen := map[string]bool{}
	for i := 0; ; i++ {
		if i%10 == 0 {
			if f, err := c.Files(); err == nil {
				files = f
			}
		}
		loaded, err := c.Loaded()
		for _, l := range loaded {
			if !seen[l.Name] {
				if in, err := c.Show(l.Name, files); err == nil {
					seen[l.Name] = true
					h.Send("model:"+l.Name, map[string]any{"type": "model", "info": in})
				}
			}
		}
		h.Send("hw", map[string]any{
			"type": "hw", "mac": st, "live": mac.ReadLive(),
			"ollama": err == nil, "loaded": loaded, "files": files,
		})
		time.Sleep(time.Second)
	}
}
