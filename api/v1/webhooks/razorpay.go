package handler

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"os"
)

func Handler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Content-Type-Options", "nosniff")

	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "Method not allowed"})
		return
	}

	secret := os.Getenv("RAZORPAY_WEBHOOK_SECRET")
	if secret == "" {
		w.WriteHeader(http.StatusServiceUnavailable)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "RAZORPAY_WEBHOOK_SECRET not configured"})
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, 1<<20) // 1MB cap
	body, err := io.ReadAll(r.Body)
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "Invalid webhook payload"})
		return
	}

	receivedSig := r.Header.Get("X-Razorpay-Signature")
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	expectedSig := hex.EncodeToString(mac.Sum(nil))

	if !hmac.Equal([]byte(receivedSig), []byte(expectedSig)) {
		w.WriteHeader(http.StatusUnauthorized)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "Invalid webhook signature"})
		return
	}

	var event struct {
		Event string `json:"event"`
	}
	_ = json.Unmarshal(body, &event)

	_ = json.NewEncoder(w).Encode(map[string]any{
		"ok":       true,
		"verified": true,
		"event":    event.Event,
	})
}
