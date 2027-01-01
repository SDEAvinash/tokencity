package ollama

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"sync/atomic"
	"time"
)

// Emit sends one event to the browser.
type Emit func(typ string, v any)

var reqID atomic.Int64

// Dest guesses which kind of app sent the request, from its User-Agent.
func Dest(r *http.Request) string {
	ua := strings.ToLower(r.UserAgent() + " " + r.Header.Get("X-Tokencity-Client"))
	switch {
	case strings.Contains(ua, "tokencity-ui"), strings.Contains(ua, "mozilla"):
		return "chat"
	case strings.HasPrefix(ua, "ollama/"):
		return "cli"
	case containsAny(ua, "claude", "cline", "continue", "cursor", "aider", "copilot", "vscode", "zed", "goose", "opencode"):
		return "agent"
	}
	return "app"
}

func containsAny(s string, subs ...string) bool {
	for _, x := range subs {
		if strings.Contains(s, x) {
			return true
		}
	}
	return false
}

var generative = map[string]bool{"/api/generate": true, "/api/chat": true, "/v1/chat/completions": true, "/v1/completions": true}

// NewProxy forwards everything to Ollama and reports each generation: start, every token, done.
func NewProxy(target string, emit Emit) http.Handler {
	u, _ := url.Parse(target)
	rp := httputil.NewSingleHostReverseProxy(u)
	rp.FlushInterval = -1 // pass each streamed chunk through immediately
	rp.ModifyResponse = func(resp *http.Response) error {
		g, ok := resp.Request.Context().Value(genKey{}).(*gen)
		if !ok || resp.StatusCode != 200 {
			return nil
		}
		resp.Body = &watch{rc: resp.Body, g: g, emit: emit, sse: strings.HasPrefix(g.path, "/v1/")}
		return nil
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if generative[r.URL.Path] && r.Method == http.MethodPost {
			body, _ := io.ReadAll(r.Body)
			r.Body = io.NopCloser(bytes.NewReader(body))
			var req struct {
				Model string `json:"model"`
			}
			json.Unmarshal(body, &req)
			g := &gen{id: reqID.Add(1), path: r.URL.Path, model: req.Model, start: time.Now()}
			emit("start", map[string]any{"type": "start", "id": g.id, "model": g.model, "dest": Dest(r)})
			r = r.WithContext(withGen(r.Context(), g))
		}
		rp.ServeHTTP(w, r)
	})
}

type genKey struct{}

type gen struct {
	id     int64
	path   string
	model  string
	start  time.Time
	tokens int
	first  time.Time
	done   bool
}

// watch reads the streamed answer line by line as it passes through.
type watch struct {
	rc   io.ReadCloser
	g    *gen
	emit Emit
	sse  bool
	buf  bytes.Buffer
}

func (w *watch) Read(p []byte) (int, error) {
	n, err := w.rc.Read(p)
	if n > 0 {
		w.buf.Write(p[:n])
		w.lines()
	}
	if err == io.EOF {
		w.lines()
		if rest := bytes.TrimSpace(w.buf.Bytes()); len(rest) > 0 {
			w.line(rest)
		}
		w.finish(nil)
	}
	return n, err
}

func (w *watch) Close() error { w.finish(nil); return w.rc.Close() }

func (w *watch) lines() {
	for {
		i := bytes.IndexByte(w.buf.Bytes(), '\n')
		if i < 0 {
			return
		}
		ln := bytes.TrimSpace(w.buf.Next(i + 1))
		if len(ln) > 0 {
			w.line(ln)
		}
	}
}

type ollamaChunk struct {
	Response string `json:"response"`
	Thinking string `json:"thinking"`
	Message  struct {
		Content  string `json:"content"`
		Thinking string `json:"thinking"`
	} `json:"message"`
	Done               bool    `json:"done"`
	EvalCount          int     `json:"eval_count"`
	EvalDuration       float64 `json:"eval_duration"`
	PromptEvalCount    int     `json:"prompt_eval_count"`
	PromptEvalDuration float64 `json:"prompt_eval_duration"`
	LoadDuration       float64 `json:"load_duration"`
}

func (w *watch) line(ln []byte) {
	if w.sse {
		if !bytes.HasPrefix(ln, []byte("data:")) {
			return
		}
		ln = bytes.TrimSpace(ln[5:])
		if string(ln) == "[DONE]" {
			w.finish(nil)
			return
		}
		var c struct {
			Choices []struct {
				Delta struct {
					Content   string `json:"content"`
					Reasoning string `json:"reasoning"`
				} `json:"delta"`
				Text string `json:"text"`
			} `json:"choices"`
		}
		if json.Unmarshal(ln, &c) == nil && len(c.Choices) > 0 {
			d := c.Choices[0]
			if t := d.Delta.Content + d.Text; t != "" {
				w.token(t, false)
			} else if d.Delta.Reasoning != "" {
				w.token(d.Delta.Reasoning, true)
			}
		}
		return
	}
	var c ollamaChunk
	if json.Unmarshal(ln, &c) != nil {
		return
	}
	if t := c.Response + c.Message.Content; t != "" {
		w.token(t, false)
	} else if t := c.Thinking + c.Message.Thinking; t != "" {
		w.token(t, true)
	}
	if c.Done {
		w.finish(&c)
	}
}

func (w *watch) token(text string, thinking bool) {
	if w.g.tokens == 0 {
		w.g.first = time.Now()
	}
	w.g.tokens++
	w.emit("token", map[string]any{"type": "token", "id": w.g.id, "text": text, "thinking": thinking})
}

func (w *watch) finish(c *ollamaChunk) {
	if w.g.done {
		return
	}
	w.g.done = true
	ev := map[string]any{"type": "done", "id": w.g.id, "model": w.g.model, "tokens": w.g.tokens}
	if c != nil && c.EvalDuration > 0 { // Ollama's own timings are the most accurate
		ev["tokens"] = c.EvalCount
		ev["decodeTps"] = float64(c.EvalCount) / (c.EvalDuration / 1e9)
		if c.PromptEvalDuration > 0 {
			ev["promptTokens"] = c.PromptEvalCount
			ev["prefillTps"] = float64(c.PromptEvalCount) / (c.PromptEvalDuration / 1e9)
		}
		ev["loadS"] = c.LoadDuration / 1e9
	} else if w.g.tokens > 1 { // OpenAI-style streams carry no timings: measure on the wall clock
		ev["decodeTps"] = float64(w.g.tokens-1) / time.Since(w.g.first).Seconds()
	}
	if !w.g.first.IsZero() {
		ev["ttftS"] = w.g.first.Sub(w.g.start).Seconds()
	}
	w.emit("done", ev)
}

var _ = bufio.ScanLines
