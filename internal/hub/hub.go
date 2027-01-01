// Package hub fans live events out to every browser tab over Server-Sent Events.
package hub

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
)

type Hub struct {
	mu   sync.Mutex
	subs map[chan []byte]struct{}
	last map[string][]byte // latest event per type, replayed to new tabs
}

func New() *Hub { return &Hub{subs: map[chan []byte]struct{}{}, last: map[string][]byte{}} }

// Send broadcasts v (which must have a "type" field) to all subscribers.
func (h *Hub) Send(typ string, v any) {
	b, err := json.Marshal(v)
	if err != nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if typ == "hw" || strings.HasPrefix(typ, "model") {
		h.last[typ] = b
	}
	for c := range h.subs {
		select {
		case c <- b:
		default: // slow tab: drop rather than block the proxy
		}
	}
}

func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	fl, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	c := make(chan []byte, 256)
	h.mu.Lock()
	h.subs[c] = struct{}{}
	for _, b := range h.last {
		fmt.Fprintf(w, "data: %s\n\n", b)
	}
	h.mu.Unlock()
	fl.Flush()
	defer func() { h.mu.Lock(); delete(h.subs, c); h.mu.Unlock() }()
	for {
		select {
		case <-r.Context().Done():
			return
		case b := <-c:
			fmt.Fprintf(w, "data: %s\n\n", b)
			fl.Flush()
		}
	}
}
