package handler

import (
	"encoding/json"
	"net/http"
)

type ModelInfo struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	Provider      string   `json:"provider"`
	Region        string   `json:"region"`
	ContextLength int      `json:"context_length"`
	InputUSDPerM  float64  `json:"input_usd_per_m"`
	OutputUSDPerM float64  `json:"output_usd_per_m"`
	LatencyMS     int      `json:"latency_ms"`
	Tier          string   `json:"tier"`
	Tags          []string `json:"tags"`
	FreeTier      bool     `json:"free_tier"`
}

var models = []ModelInfo{
	{
		ID: "siliconflow/deepseek-v3", Name: "DeepSeek V3 FP8 (SiliconFlow)", Provider: "SiliconFlow",
		Region: "Global Edge", ContextLength: 128000, InputUSDPerM: 0.25, OutputUSDPerM: 1.00,
		LatencyMS: 170, Tier: "Fast", Tags: []string{"MLA", "MoE", "FP8"}, FreeTier: false,
	},
	{
		ID: "qwen/qwen-turbo", Name: "Qwen Turbo (MoE)", Provider: "Alibaba Qwen",
		Region: "Global Edge", ContextLength: 1000000, InputUSDPerM: 0.05, OutputUSDPerM: 0.20,
		LatencyMS: 130, Tier: "Fast", Tags: []string{"MoE", "1M Context", "MTP"}, FreeTier: false,
	},
	{
		ID: "deepinfra/llama-3.3-70b", Name: "Llama 3.3 70B (DeepInfra)", Provider: "DeepInfra",
		Region: "Global Edge", ContextLength: 128000, InputUSDPerM: 0.13, OutputUSDPerM: 0.40,
		LatencyMS: 180, Tier: "Fast", Tags: []string{"Lowest Floor", "Prompt Cache"}, FreeTier: false,
	},
	{
		ID: "novita/deepseek-v3", Name: "DeepSeek V3 (Novita)", Provider: "Novita AI",
		Region: "Global Edge", ContextLength: 128000, InputUSDPerM: 0.14, OutputUSDPerM: 0.28,
		LatencyMS: 210, Tier: "Fast", Tags: []string{"Ultra Cheap", "Open Weights"}, FreeTier: false,
	},
	{
		ID: "cerebras/llama-3.3-70b", Name: "Llama 3.3 70B (Cerebras)", Provider: "Cerebras",
		Region: "US Wafer-Scale", ContextLength: 128000, InputUSDPerM: 0.60, OutputUSDPerM: 0.60,
		LatencyMS: 55, Tier: "Fast", Tags: []string{"Warp Speed", "~3000 tok/s"}, FreeTier: false,
	},
	{
		ID: "sglang/radix-fast", Name: "SGLang RadixAttention", Provider: "Self-Hosted OSS",
		Region: "Custom Edge", ContextLength: 128000, InputUSDPerM: 0.02, OutputUSDPerM: 0.06,
		LatencyMS: 75, Tier: "Fast", Tags: []string{"OSS", "5x Prefix Cache"}, FreeTier: true,
	},
	{
		ID: "vllm/paged-attn", Name: "vLLM PagedAttention", Provider: "Self-Hosted OSS",
		Region: "Custom Edge", ContextLength: 128000, InputUSDPerM: 0.03, OutputUSDPerM: 0.08,
		LatencyMS: 90, Tier: "Fast", Tags: []string{"OSS", "Continuous Batch"}, FreeTier: true,
	},
	{
		ID: "llamacpp/local", Name: "llama.cpp Quantized", Provider: "Self-Hosted OSS",
		Region: "Local / CPU", ContextLength: 32000, InputUSDPerM: 0.0, OutputUSDPerM: 0.0,
		LatencyMS: 110, Tier: "Free", Tags: []string{"OSS", "Zero Cost"}, FreeTier: true,
	},
	{
		ID: "fireworks/deepseek-v4-flash", Name: "DeepSeek V4.1 Flash (Spot)", Provider: "Fireworks AI",
		Region: "Global Edge", ContextLength: 128000, InputUSDPerM: 0.15, OutputUSDPerM: 0.60,
		LatencyMS: 160, Tier: "Fast", Tags: []string{"Spot 50% Off", "99% Cache Off"}, FreeTier: false,
	},
	{
		ID: "together/deepseek-v4-flash", Name: "DeepSeek V4.1 Flash", Provider: "Together AI",
		Region: "Global Edge", ContextLength: 128000, InputUSDPerM: 0.24, OutputUSDPerM: 0.96,
		LatencyMS: 190, Tier: "Fast", Tags: []string{"Prompt Cache", "Open Weights"}, FreeTier: false,
	},
	{
		ID: "auto/smart", Name: "RouteBase Smart Router", Provider: "RouteBase",
		Region: "IN / Global", ContextLength: 128000, InputUSDPerM: 0.12, OutputUSDPerM: 0.35,
		LatencyMS: 190, Tier: "Router", Tags: []string{"Auto-Route", "Save 65%"}, FreeTier: true,
	},
	{
		ID: "sarvam/sarvam-2b-indic", Name: "Sarvam 2B Indic", Provider: "Sarvam AI",
		Region: "Mumbai (ap-south-1)", ContextLength: 32000, InputUSDPerM: 0.05, OutputUSDPerM: 0.10,
		LatencyMS: 140, Tier: "Indic", Tags: []string{"10 Indian Langs", "Data Residency IN"}, FreeTier: true,
	},
	{
		ID: "groq/llama-3.3-70b", Name: "Llama 3.3 70B Versatile", Provider: "Groq",
		Region: "Global Edge", ContextLength: 128000, InputUSDPerM: 0, OutputUSDPerM: 0,
		LatencyMS: 120, Tier: "Free", Tags: []string{"Free Tier", "Ultra Fast"}, FreeTier: true,
	},
	{
		ID: "google/gemini-2.5-flash", Name: "Gemini 2.5 Flash", Provider: "Google",
		Region: "Global / Mumbai", ContextLength: 1000000, InputUSDPerM: 0.15, OutputUSDPerM: 0.60,
		LatencyMS: 210, Tier: "Fast", Tags: []string{"1M Context", "Multimodal"}, FreeTier: true,
	},
	{
		ID: "deepseek/deepseek-r1", Name: "DeepSeek R1", Provider: "DeepSeek",
		Region: "Global", ContextLength: 64000, InputUSDPerM: 0.55, OutputUSDPerM: 2.19,
		LatencyMS: 420, Tier: "Reasoning", Tags: []string{"Open Weights", "Coding"}, FreeTier: false,
	},
	{
		ID: "anthropic/claude-3.7-sonnet", Name: "Claude 3.7 Sonnet", Provider: "Anthropic",
		Region: "US / Global", ContextLength: 200000, InputUSDPerM: 3.00, OutputUSDPerM: 15.00,
		LatencyMS: 680, Tier: "Frontier", Tags: []string{"Best Coding", "Reasoning"}, FreeTier: false,
	},
	{
		ID: "openai/gpt-4.1", Name: "GPT-4.1", Provider: "OpenAI",
		Region: "US / Global", ContextLength: 1000000, InputUSDPerM: 2.00, OutputUSDPerM: 8.00,
		LatencyMS: 540, Tier: "Frontier", Tags: []string{"Tool Use", "1M Context"}, FreeTier: false,
	},
}

func Handler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET,OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type,Authorization,x-provider-key")
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600")

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}

	_ = json.NewEncoder(w).Encode(map[string]any{
		"object": "list",
		"engine": "go-vercel-native",
		"data":   models,
	})
}
