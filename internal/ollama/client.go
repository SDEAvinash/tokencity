// Package ollama talks to the local Ollama server and watches the traffic that goes through it.
package ollama

import (
	"encoding/json"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type Client struct {
	Base string
	http *http.Client
}

func NewClient(base string) *Client {
	return &Client{Base: strings.TrimRight(base, "/"), http: &http.Client{Timeout: 5 * time.Second}}
}

func (c *Client) get(path string, v any) error {
	r, err := c.http.Get(c.Base + path)
	if err != nil {
		return err
	}
	defer r.Body.Close()
	return json.NewDecoder(r.Body).Decode(v)
}

// File is a model stored on the SSD.
type File struct {
	Name   string  `json:"name"`
	SizeGB float64 `json:"sizeGB"`
}

// Loaded is a model sitting in RAM right now.
type Loaded struct {
	Name      string    `json:"name"`
	SizeGB    float64   `json:"sizeGB"`
	VRAMGB    float64   `json:"vramGB"` // part on the GPU; less than SizeGB means some runs on the CPU
	Context   int       `json:"ctx"`
	ExpiresAt time.Time `json:"expiresAt"`
}

func (c *Client) Files() ([]File, error) {
	var t struct {
		Models []struct {
			Name string `json:"name"`
			Size float64
		} `json:"models"`
	}
	if err := c.get("/api/tags", &t); err != nil {
		return nil, err
	}
	out := make([]File, 0, len(t.Models))
	for _, m := range t.Models {
		out = append(out, File{m.Name, m.Size / 1e9})
	}
	return out, nil
}

func (c *Client) Loaded() ([]Loaded, error) {
	var p struct {
		Models []struct {
			Name      string    `json:"name"`
			Size      float64   `json:"size"`
			SizeVRAM  float64   `json:"size_vram"`
			Context   int       `json:"context_length"`
			ExpiresAt time.Time `json:"expires_at"`
		} `json:"models"`
	}
	if err := c.get("/api/ps", &p); err != nil {
		return nil, err
	}
	out := make([]Loaded, 0, len(p.Models))
	for _, m := range p.Models {
		out = append(out, Loaded{m.Name, m.Size / 1e9, m.SizeVRAM / 1e9, m.Context, m.ExpiresAt})
	}
	return out, nil
}

// Info is what the scene needs to know about a model's shape.
type Info struct {
	Name         string  `json:"name"`
	Family       string  `json:"family"`
	Params       string  `json:"params"`
	Quant        string  `json:"quant"`
	FileGB       float64 `json:"fileGB"`
	Layers       int     `json:"layers"`
	Experts      int     `json:"experts"`      // 0 for a dense model
	ExpertsUsed  int     `json:"expertsUsed"`  // experts picked per token
	ActiveRatio  float64 `json:"activeRatio"`  // share of weights read per token
	KVBytesPerTk float64 `json:"kvBytesPerTk"` // fp16 KV cache bytes per token
	MaxContext   int     `json:"maxCtx"`
}

var reActive = regexp.MustCompile(`(?i)-a(\d+(?:\.\d+)?)b`)

func num(m map[string]any, suffix string) float64 {
	for k, v := range m {
		if strings.HasSuffix(k, suffix) {
			if f, ok := v.(float64); ok {
				return f
			}
		}
	}
	return 0
}

func (c *Client) Show(name string, files []File) (Info, error) {
	body := strings.NewReader(`{"model":` + strconv.Quote(name) + `}`)
	r, err := c.http.Post(c.Base+"/api/show", "application/json", body)
	if err != nil {
		return Info{}, err
	}
	defer r.Body.Close()
	var s struct {
		Details struct {
			Family string `json:"family"`
			Params string `json:"parameter_size"`
			Quant  string `json:"quantization_level"`
		} `json:"details"`
		ModelInfo map[string]any `json:"model_info"`
	}
	if err := json.NewDecoder(r.Body).Decode(&s); err != nil {
		return Info{}, err
	}
	mi := s.ModelInfo
	in := Info{Name: name, Family: s.Details.Family, Params: s.Details.Params, Quant: s.Details.Quant, ActiveRatio: 1}
	in.Layers = int(num(mi, ".block_count"))
	in.Experts = int(num(mi, ".expert_count"))
	in.ExpertsUsed = int(num(mi, ".expert_used_count"))
	in.MaxContext = int(num(mi, ".context_length"))
	kvHeads, heads, emb := num(mi, ".attention.head_count_kv"), num(mi, ".attention.head_count"), num(mi, ".embedding_length")
	headDim := num(mi, ".attention.key_length")
	if headDim == 0 && heads > 0 {
		headDim = emb / heads
	}
	in.KVBytesPerTk = 2 * float64(in.Layers) * kvHeads * headDim * 2 // keys + values, 2 bytes each
	for _, f := range files {
		if f.Name == name {
			in.FileGB = f.SizeGB
		}
	}
	if in.Experts > 0 { // mixture of experts: only part of the weights is read per token
		total, _ := strconv.ParseFloat(strings.TrimSuffix(strings.ToUpper(in.Params), "B"), 64)
		if m := reActive.FindStringSubmatch(name); m != nil && total > 0 {
			a, _ := strconv.ParseFloat(m[1], 64)
			in.ActiveRatio = a / total
		} else if in.ExpertsUsed > 0 {
			in.ActiveRatio = float64(in.ExpertsUsed) / float64(in.Experts)
		}
	}
	return in, nil
}
