// Package bench measures prefill and decode speed for each model and context size.
package bench

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/SDEAvinash/tokencity/internal/mac"
	"github.com/SDEAvinash/tokencity/internal/ollama"
)

type Row struct {
	Model      string  `json:"model"`
	Ctx        int     `json:"ctx"`
	PromptTok  int     `json:"promptTokens"`
	PrefillTps float64 `json:"prefillTps"`
	TTFTS      float64 `json:"ttftS"`
	DecodeTps  float64 `json:"decodeTps"`
	MemGB      float64 `json:"memGB"`
	SwapGB     float64 `json:"swapGB"`
}

type Result struct {
	When    time.Time  `json:"when"`
	Machine mac.Static `json:"machine"`
	Ollama  string     `json:"ollama"`
	Runs    int        `json:"runsPerCell"`
	Rows    []Row      `json:"rows"`
}

const filler = "The pipeline carries weights from memory to the compute district, one lap for every token. "

// Run is `tokencity bench`.
func Run(args []string, base string) error {
	fs := flag.NewFlagSet("bench", flag.ExitOnError)
	models := fs.String("models", "", "comma-separated models (default: every model on disk)")
	ctxs := fs.String("ctx", "2048,8192", "comma-separated context sizes")
	runs := fs.Int("runs", 3, "runs per cell; the median is reported")
	n := fs.Int("n", 128, "tokens to generate per run")
	outDir := fs.String("out", "results", "folder for the JSON result")
	submit := fs.Bool("submit", false, "open a pull request that adds your result to the public leaderboard")
	fs.Parse(args)

	c := ollama.NewClient(base)
	var names []string
	if *models != "" {
		names = strings.Split(*models, ",")
	} else {
		files, err := c.Files()
		if err != nil {
			return fmt.Errorf("is Ollama running at %s? %w", base, err)
		}
		for _, f := range files {
			names = append(names, f.Name)
		}
	}
	res := Result{When: time.Now().UTC(), Machine: mac.ReadStatic(), Runs: *runs}
	var v struct{ Version string }
	if r, err := http.Get(base + "/api/version"); err == nil {
		json.NewDecoder(r.Body).Decode(&v)
		r.Body.Close()
	}
	res.Ollama = v.Version
	fmt.Printf("%s · %.0f GB · %.0f GB/s · Ollama %s\n\n", res.Machine.Chip, res.Machine.RAMGB, res.Machine.BandwidthGBs, res.Ollama)
	fmt.Printf("%-22s %6s %12s %8s %11s %8s\n", "model", "ctx", "prefill t/s", "TTFT s", "decode t/s", "RAM GB")
	for _, m := range names {
		for _, cs := range strings.Split(*ctxs, ",") {
			ctx, _ := strconv.Atoi(strings.TrimSpace(cs))
			// warm-up: changing num_ctx makes Ollama reload the model; keep that load out of the numbers
			if _, err := once(base, m, ctx, 1); err != nil {
				return err
			}
			var cells []Row
			for i := 0; i < *runs; i++ {
				row, err := once(base, m, ctx, *n)
				if err != nil {
					return err
				}
				if ld, err := c.Loaded(); err == nil {
					for _, l := range ld {
						if l.Name == m {
							row.MemGB = l.SizeGB
						}
					}
				}
				row.SwapGB = mac.ReadLive().SwapUsedGB
				cells = append(cells, row)
			}
			sort.Slice(cells, func(i, j int) bool { return cells[i].DecodeTps < cells[j].DecodeTps })
			med := cells[len(cells)/2]
			for _, c := range cells { // the model's size in RAM: a reading can land mid-reload, so keep the largest
				med.MemGB = max(med.MemGB, c.MemGB)
				med.SwapGB = max(med.SwapGB, c.SwapGB)
			}
			res.Rows = append(res.Rows, med)
			fmt.Printf("%-22s %6d %12.0f %8.1f %11.1f %8.1f\n", m, ctx, med.PrefillTps, med.TTFTS, med.DecodeTps, med.MemGB)
		}
	}
	os.MkdirAll(*outDir, 0o755)
	name := fmt.Sprintf("%s-%.0fgb-%s.json", strings.ReplaceAll(strings.ToLower(res.Machine.Chip), " ", "-"), res.Machine.RAMGB, res.When.Format("20060102-150405"))
	p := filepath.Join(*outDir, name)
	b, _ := json.MarshalIndent(res, "", "  ")
	if err := os.WriteFile(p, b, 0o644); err != nil {
		return err
	}
	fmt.Printf("\nsaved %s\n", p)
	if *submit {
		return Submit(name, b)
	}
	fmt.Println("share it on the leaderboard: add -submit")
	return nil
}

// once sends one prompt of about ctx*0.75 tokens. A random prefix defeats Ollama's prompt cache.
func once(base, model string, ctx, n int) (Row, error) {
	nonce := make([]byte, 8)
	rand.Read(nonce)
	reps := ctx * 3 / 4 / 18 // the filler sentence is about 18 tokens
	prompt := "[" + hex.EncodeToString(nonce) + "] " + strings.Repeat(filler, max(1, reps)) + "\nSummarize the text above in one long paragraph."
	body, _ := json.Marshal(map[string]any{
		"model": model, "prompt": prompt, "stream": false, "think": false,
		"options": map[string]any{"num_ctx": ctx, "num_predict": n, "temperature": 0, "seed": 1},
	})
	r, err := http.Post(base+"/api/generate", "application/json", bytes.NewReader(body))
	if err != nil {
		return Row{}, err
	}
	defer r.Body.Close()
	var g struct {
		Error              string  `json:"error"`
		EvalCount          float64 `json:"eval_count"`
		EvalDuration       float64 `json:"eval_duration"`
		PromptEvalCount    int     `json:"prompt_eval_count"`
		PromptEvalDuration float64 `json:"prompt_eval_duration"`
		LoadDuration       float64 `json:"load_duration"`
	}
	if err := json.NewDecoder(r.Body).Decode(&g); err != nil {
		return Row{}, err
	}
	if g.Error != "" {
		return Row{}, fmt.Errorf("%s: %s", model, g.Error)
	}
	row := Row{Model: model, Ctx: ctx, PromptTok: g.PromptEvalCount}
	if g.PromptEvalDuration > 0 {
		row.PrefillTps = float64(g.PromptEvalCount) / (g.PromptEvalDuration / 1e9)
	}
	row.TTFTS = (g.LoadDuration + g.PromptEvalDuration) / 1e9
	if g.EvalDuration > 0 {
		row.DecodeTps = g.EvalCount / (g.EvalDuration / 1e9)
	}
	return row, nil
}

// Repo is where community results go.
const Repo = "SDEAvinash/tokencity"

// Submit opens GitHub's "new file" page with the result filled in. GitHub forks the
// repo and opens a pull request for you; nothing is sent until you press the button.
// The JSON holds only the chip, RAM, bandwidth, Ollama version and the measurements.
func Submit(name string, b []byte) error {
	var compact bytes.Buffer
	if err := json.Compact(&compact, b); err != nil {
		return err
	}
	u := fmt.Sprintf("https://github.com/%s/new/main/docs/results?filename=%s&value=%s&message=%s",
		Repo, url.QueryEscape(name), url.QueryEscape(compact.String()+"\n"), url.QueryEscape("Add "+strings.TrimSuffix(name, ".json")))
	fmt.Println("opening GitHub to submit your result (review it, then press Commit / Propose changes)")
	return exec.Command("open", u).Run()
}
