package handler

import (
	"encoding/json"
	"net/http"
	"sort"
	"strings"
)

const estimateUSDToINR = 84.5

type priceEntry struct {
	ID   string  `json:"id"`
	InM  float64 `json:"input_usd_per_m"`
	OutM float64 `json:"output_usd_per_m"`
}

var catalog = []priceEntry{
	{ID: "groq/llama-3.3-70b", InM: 0, OutM: 0},
	{ID: "llamacpp/local", InM: 0, OutM: 0},
	{ID: "sarvam/sarvam-2b-indic", InM: 0.05, OutM: 0.10},
	{ID: "novita/deepseek-v3", InM: 0.14, OutM: 0.28},
	{ID: "deepinfra/llama-3.3-70b", InM: 0.13, OutM: 0.40},
	{ID: "fireworks/deepseek-v4-flash", InM: 0.15, OutM: 0.60},
	{ID: "google/gemini-2.5-flash", InM: 0.15, OutM: 0.60},
	{ID: "together/deepseek-v4-flash", InM: 0.24, OutM: 0.96},
	{ID: "cerebras/llama-3.3-70b", InM: 0.60, OutM: 0.60},
	{ID: "deepseek/deepseek-r1", InM: 0.55, OutM: 2.19},
	{ID: "openai/gpt-4.1", InM: 2.00, OutM: 8.00},
	{ID: "anthropic/claude-3.7-sonnet", InM: 3.00, OutM: 15.00},
}

func Handler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "POST,OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type,Authorization")
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Content-Type-Options", "nosniff")

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "Method not allowed"})
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var req struct {
		Prompt          string `json:"prompt"`
		ExpectedOutToks int    `json:"expected_output_tokens"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "Invalid JSON body"})
		return
	}

	inToks := int(float64(len(strings.Fields(req.Prompt)))*1.35) + 4
	outToks := req.ExpectedOutToks
	if outToks <= 0 {
		outToks = 250
	}

	type estRow struct {
		Model   string  `json:"model"`
		CostUSD float64 `json:"cost_usd"`
		CostINR float64 `json:"cost_inr"`
	}
	rows := make([]estRow, 0, len(catalog))
	for _, m := range catalog {
		usd := (float64(inToks)*m.InM + float64(outToks)*m.OutM) / 1_000_000.0
		rows = append(rows, estRow{
			Model:   m.ID,
			CostUSD: usd,
			CostINR: usd * estimateUSDToINR,
		})
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].CostUSD < rows[j].CostUSD })

	_ = json.NewEncoder(w).Encode(map[string]any{
		"estimated_input_tokens":  inToks,
		"estimated_output_tokens": outToks,
		"cheapest_model":          rows[0].Model,
		"estimates":               rows,
	})
}
