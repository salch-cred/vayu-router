package handler

import (
	"encoding/json"
	"net/http"
	"time"
)

func Handler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")

	_ = json.NewEncoder(w).Encode(map[string]any{
		"status":    "ok",
		"service":   "routebase",
		"timestamp": time.Now().UTC().Format(time.RFC3339),
	})
}
