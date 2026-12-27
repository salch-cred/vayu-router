package handler

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

const usdToINR = 84.5

type routeTarget struct {
	ID            string
	URL           string
	UpstreamModel string
	EnvKey        string
	InPerM        float64
	OutPerM       float64
}

var targets = map[string]routeTarget{
	"siliconflow/deepseek-v3": {
		ID: "siliconflow/deepseek-v3", URL: "https://api.siliconflow.com/v1/chat/completions",
		UpstreamModel: "deepseek-ai/DeepSeek-V3", EnvKey: "SILICONFLOW_API_KEY", InPerM: 0.25, OutPerM: 1.00,
	},
	"qwen/qwen-turbo": {
		ID: "qwen/qwen-turbo", URL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions",
		UpstreamModel: "qwen-turbo", EnvKey: "DASHSCOPE_API_KEY", InPerM: 0.05, OutPerM: 0.20,
	},
	"deepinfra/llama-3.3-70b": {
		ID: "deepinfra/llama-3.3-70b", URL: "https://api.deepinfra.com/v1/openai/chat/completions",
		UpstreamModel: "meta-llama/Llama-3.3-70B-Instruct", EnvKey: "DEEPINFRA_API_KEY", InPerM: 0.13, OutPerM: 0.40,
	},
	"novita/deepseek-v3": {
		ID: "novita/deepseek-v3", URL: "https://api.novita.ai/v3/openai/chat/completions",
		UpstreamModel: "deepseek/deepseek-v3", EnvKey: "NOVITA_API_KEY", InPerM: 0.14, OutPerM: 0.28,
	},
	"cerebras/llama-3.3-70b": {
		ID: "cerebras/llama-3.3-70b", URL: "https://api.cerebras.ai/v1/chat/completions",
		UpstreamModel: "llama-3.3-70b", EnvKey: "CEREBRAS_API_KEY", InPerM: 0.60, OutPerM: 0.60,
	},
	"sglang/radix-fast": {
		ID: "sglang/radix-fast", URL: "http://127.0.0.1:30000/v1/chat/completions",
		UpstreamModel: "default", EnvKey: "SGLANG_API_KEY", InPerM: 0.02, OutPerM: 0.06,
	},
	"vllm/paged-attn": {
		ID: "vllm/paged-attn", URL: "http://127.0.0.1:8000/v1/chat/completions",
		UpstreamModel: "default", EnvKey: "VLLM_API_KEY", InPerM: 0.03, OutPerM: 0.08,
	},
	"llamacpp/local": {
		ID: "llamacpp/local", URL: "http://127.0.0.1:8081/v1/chat/completions",
		UpstreamModel: "local", EnvKey: "LLAMACPP_API_KEY", InPerM: 0.0, OutPerM: 0.0,
	},
	"fireworks/deepseek-v4-flash": {
		ID: "fireworks/deepseek-v4-flash", URL: "https://api.fireworks.ai/inference/v1/chat/completions",
		UpstreamModel: "accounts/fireworks/models/deepseek-v3", EnvKey: "FIREWORKS_API_KEY", InPerM: 0.15, OutPerM: 0.60,
	},
	"together/deepseek-v4-flash": {
		ID: "together/deepseek-v4-flash", URL: "https://api.together.xyz/v1/chat/completions",
		UpstreamModel: "deepseek-ai/DeepSeek-V3", EnvKey: "TOGETHER_API_KEY", InPerM: 0.24, OutPerM: 0.96,
	},
	"groq/llama-3.3-70b": {
		ID: "groq/llama-3.3-70b", URL: "https://api.groq.com/openai/v1/chat/completions",
		UpstreamModel: "llama-3.3-70b-versatile", EnvKey: "GROQ_API_KEY", InPerM: 0, OutPerM: 0,
	},
	"google/gemini-2.5-flash": {
		ID: "google/gemini-2.5-flash", URL: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
		UpstreamModel: "gemini-2.0-flash", EnvKey: "GEMINI_API_KEY", InPerM: 0.15, OutPerM: 0.60,
	},
	"openai/gpt-4.1": {
		ID: "openai/gpt-4.1", URL: "https://api.openai.com/v1/chat/completions",
		UpstreamModel: "gpt-4.1", EnvKey: "OPENAI_API_KEY", InPerM: 2.00, OutPerM: 8.00,
	},
	"deepseek/deepseek-r1": {
		ID: "deepseek/deepseek-r1", URL: "https://openrouter.ai/api/v1/chat/completions",
		UpstreamModel: "deepseek/deepseek-r1", EnvKey: "OPENROUTER_API_KEY", InPerM: 0.55, OutPerM: 2.19,
	},
	"anthropic/claude-3.7-sonnet": {
		ID: "anthropic/claude-3.7-sonnet", URL: "https://openrouter.ai/api/v1/chat/completions",
		UpstreamModel: "anthropic/claude-3.7-sonnet", EnvKey: "OPENROUTER_API_KEY", InPerM: 3.00, OutPerM: 15.00,
	},
	"sarvam/sarvam-2b-indic": {
		ID: "sarvam/sarvam-2b-indic", URL: "https://openrouter.ai/api/v1/chat/completions",
		UpstreamModel: "sarvam/sarvam-2b-indic", EnvKey: "OPENROUTER_API_KEY", InPerM: 0.05, OutPerM: 0.10,
	},
}

type chatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type chatRequest struct {
	Model          string        `json:"model"`
	Messages       []chatMessage `json:"messages"`
	CompressPrompt *bool         `json:"compress_prompt,omitempty"`
	CompactOutput  *bool         `json:"compact_output,omitempty"`
	DeltaReply     *bool         `json:"delta_reply,omitempty"`
	MaxINRPerCall  *float64      `json:"max_inr_per_call,omitempty"`
	UseCache       *bool         `json:"use_cache,omitempty"`
}

type cachedEntry struct {
	Content          string
	PromptTokens     int
	CompletionTokens int
	Model            string
}

var (
	cacheMu       sync.RWMutex
	responseCache = map[string]cachedEntry{}
	fastHTTP      = &http.Client{
		Timeout: 30 * time.Second,
		Transport: &http.Transport{
			MaxIdleConns:        1000,
			MaxIdleConnsPerHost: 100,
			IdleConnTimeout:     90 * time.Second,
			ForceAttemptHTTP2:   true,
		},
	}
)

const maxCacheEntries = 2000

// Per-IP sliding-window rate limiter to block bot/wallet-drain attacks (30 req/min)
type ipBucket struct {
	count   int
	resetAt time.Time
}

var (
	rateMu    sync.Mutex
	ipBuckets = map[string]*ipBucket{}
)

func allowIP(ip string) bool {
	rateMu.Lock()
	defer rateMu.Unlock()
	now := time.Now()
	b, ok := ipBuckets[ip]
	if !ok || now.After(b.resetAt) {
		if len(ipBuckets) > 10000 {
			for k := range ipBuckets {
				delete(ipBuckets, k)
				break
			}
		}
		ipBuckets[ip] = &ipBucket{count: 1, resetAt: now.Add(time.Minute)}
		return true
	}
	if b.count >= 30 {
		return false
	}
	b.count++
	return true
}

func cacheGet(key string) (cachedEntry, bool) {
	cacheMu.RLock()
	val, ok := responseCache[key]
	cacheMu.RUnlock()
	return val, ok
}

func cacheSet(key string, entry cachedEntry) {
	cacheMu.Lock()
	if len(responseCache) >= maxCacheEntries {
		// Evict one entry to keep memory strictly bounded
		for k := range responseCache {
			delete(responseCache, k)
			break
		}
	}
	responseCache[key] = entry
	cacheMu.Unlock()
}

func compressText(s string) string {
	// Collapse redundant whitespace and newlines
	out := strings.Join(strings.Fields(s), " ")
	// Strip common low-entropy filler phrases safely (case-insensitive)
	fillers := []string{
		"please note that ",
		"in order to ",
		"at this point in time ",
		"due to the fact that ",
		"please kindly ",
		"i would like you to ",
	}
	lower := strings.ToLower(out)
	for _, f := range fillers {
		if idx := strings.Index(lower, f); idx != -1 {
			out = out[:idx] + out[idx+len(f):]
			lower = strings.ToLower(out)
		}
	}
	return strings.TrimSpace(out)
}

func alignMessages(msgs []chatMessage, compress, compact bool) ([]chatMessage, int, int) {
	out := make([]chatMessage, 0, len(msgs)+1)
	var systemMsgs, otherMsgs []chatMessage
	savedChars := 0
	pruned := 0

	for _, m := range msgs {
		content := m.Content
		if compress {
			comp := compressText(content)
			if len(comp) < len(content) {
				savedChars += len(content) - len(comp)
			}
			content = comp
		}
		item := chatMessage{Role: m.Role, Content: content}
		if m.Role == "system" {
			systemMsgs = append(systemMsgs, item)
		} else {
			otherMsgs = append(otherMsgs, item)
		}
	}

	// Sliding-window pruning: keep the last 6 non-system messages to prevent token explosion
	const maxWindow = 6
	if len(otherMsgs) > maxWindow {
		pruned = len(otherMsgs) - maxWindow
		for _, dropped := range otherMsgs[:pruned] {
			savedChars += len(dropped.Content)
		}
		otherMsgs = otherMsgs[pruned:]
	}

	out = append(out, systemMsgs...)
	if compact {
		out = append(out, chatMessage{
			Role:    "system",
			Content: "Respond concisely with no filler to minimize output tokens.",
		})
	}
	out = append(out, otherMsgs...)
	return out, savedChars, pruned
}

func classifyPrompt(text string) (string, string) {
	lower := strings.ToLower(text)
	for _, k := range []string{"hindi", "tamil", "telugu", "bengali", "marathi", "upi", "gst", "india", "indian"} {
		if strings.Contains(lower, k) {
			return "sarvam/sarvam-2b-indic", "Indic / India context -> low-cost Indic model"
		}
	}
	for _, k := range []string{"rust", "go ", "golang", "code", "debug", "algorithm", "sql", "typescript", "architecture", "security"} {
		if strings.Contains(lower, k) {
			return "deepseek/deepseek-r1", "High reasoning / code complexity -> DeepSeek R1"
		}
	}
	return "groq/llama-3.3-70b", "General / fast prompt -> Groq Llama 3.3 70B (free tier)"
}

func randomHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func Handler(w http.ResponseWriter, r *http.Request) {
	origin := os.Getenv("ALLOWED_ORIGIN")
	if origin == "" {
		origin = "*"
	}
	w.Header().Set("Access-Control-Allow-Origin", origin)
	w.Header().Set("Access-Control-Allow-Methods", "POST,OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type,Authorization,x-provider-key")
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "DENY")
	w.Header().Set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload")

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "Method not allowed"})
		return
	}

	// Anti-abuse rate limit per client IP
	clientIP := r.Header.Get("X-Forwarded-For")
	if clientIP == "" {
		clientIP = r.RemoteAddr
	}
	if idx := strings.Index(clientIP, ","); idx != -1 {
		clientIP = strings.TrimSpace(clientIP[:idx])
	}
	if !allowIP(clientIP) {
		w.WriteHeader(http.StatusTooManyRequests)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": map[string]any{"message": "Rate limit exceeded (30 req/min). Try again shortly."}})
		return
	}

	// Cap request body at 64KB to prevent giant-prompt billing attacks
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)

	start := time.Now()
	var req chatRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": map[string]any{"message": "Invalid or oversized JSON body (max 64KB)"}})
		return
	}
	if len(req.Messages) == 0 {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": map[string]any{"message": "messages array cannot be empty"}})
		return
	}

	requested := req.Model
	if requested == "" {
		requested = "auto/smart"
	}

	lastUser := "Hello"
	for i := len(req.Messages) - 1; i >= 0; i-- {
		if req.Messages[i].Role == "user" {
			lastUser = req.Messages[i].Content
			break
		}
	}

	routedID, reason := requested, fmt.Sprintf("Direct model selection: %s", requested)
	if requested == "auto/smart" {
		routedID, reason = classifyPrompt(lastUser)
	}

	target, ok := targets[routedID]
	if !ok {
		target = targets["groq/llama-3.3-70b"]
	}

	doCompress := req.CompressPrompt == nil || *req.CompressPrompt
	doCompact := req.CompactOutput != nil && *req.CompactOutput
	doDelta := req.DeltaReply != nil && *req.DeltaReply
	useCache := req.UseCache == nil || *req.UseCache

	// Hard-Cap Budget Autopilot: downgrade to lowest-cost route if estimated cost exceeds max_inr_per_call
	budgetCapped := false
	if req.MaxINRPerCall != nil && *req.MaxINRPerCall > 0 {
		estIn := float64(len(strings.Fields(lastUser))+24) * 1.35
		estOut := 250.0
		estINR := ((estIn*target.InPerM + estOut*target.OutPerM) / 1_000_000.0) * usdToINR
		if estINR > *req.MaxINRPerCall {
			target = targets["groq/llama-3.3-70b"]
			reason = fmt.Sprintf("Budget Autopilot capped to ≤₹%.4f/call -> routed to free tier", *req.MaxINRPerCall)
			budgetCapped = true
		}
	}

	alignedMessages, savedChars, prunedMsgs := alignMessages(req.Messages, doCompress, doCompact)
	if doDelta {
		alignedMessages = append([]chatMessage{{
			Role:    "system",
			Content: "Delta-Reply mode: return only the exact changed lines, diff, or core answer with zero repetition.",
		}}, alignedMessages...)
	}
	estTokensSaved := savedChars / 4
	cacheKey := fmt.Sprintf("%s|%s", target.ID, strings.ToLower(compressText(lastUser)))

	if useCache {
		if hit, ok := cacheGet(cacheKey); ok {
			baselineUSD := (float64(hit.PromptTokens)*3.0 + float64(hit.CompletionTokens)*15.0) / 1_000_000.0
			savedINR := baselineUSD * usdToINR
			receiptID := "rcpt_" + randomHex(6)
			ts := time.Now().Unix()
			sum := sha256.Sum256([]byte(fmt.Sprintf("%s|%d|%s|%d|%d|0.000000", receiptID, ts, hit.Model, hit.PromptTokens, hit.CompletionTokens)))
			w.Header().Set("X-RouteBase-Cache", "HIT")
			w.Header().Set("X-RouteBase-Latency-Ms", fmt.Sprintf("%d", time.Since(start).Milliseconds()))
			_ = json.NewEncoder(w).Encode(map[string]any{
				"id":      "chatcmpl-" + receiptID,
				"object":  "chat.completion",
				"created": ts,
				"model":   hit.Model,
				"choices": []map[string]any{{
					"index":         0,
					"message":       map[string]string{"role": "assistant", "content": hit.Content},
					"finish_reason": "stop",
				}},
				"usage": map[string]int{
					"prompt_tokens":     hit.PromptTokens,
					"completion_tokens": hit.CompletionTokens,
					"total_tokens":      hit.PromptTokens + hit.CompletionTokens,
				},
				"vayu_receipt": map[string]any{
					"id":                receiptID,
					"timestamp":         ts,
					"requested_model":   requested,
					"routed_model":      hit.Model,
					"cache_hit":         true,
					"prompt_tokens":     hit.PromptTokens,
					"completion_tokens": hit.CompletionTokens,
					"cost_usd":          0.0,
					"cost_inr":          0.0,
					"baseline_usd":      baselineUSD,
					"saved_inr":         savedINR,
					"latency_ms":        time.Since(start).Milliseconds(),
					"signature":         hex.EncodeToString(sum[:]),
					"reason":            reason + " (served from semantic cache)",
					"compressed_chars":  savedChars,
					"est_tokens_saved":  estTokensSaved,
					"pruned_messages":   prunedMsgs,
				},
			})
			return
		}
	}

	// Build Automatic Fallback Chain: requested target -> cheapest/free backups with configured keys
	fallbackOrder := []string{
		target.ID,
		"groq/llama-3.3-70b",
		"fireworks/deepseek-v4-flash",
		"together/deepseek-v4-flash",
		"deepinfra/llama-3.3-70b",
		"novita/deepseek-v3",
		"google/gemini-2.5-flash",
		"cerebras/llama-3.3-70b",
	}

	seen := map[string]bool{}
	var attempts []routeTarget
	byok := strings.TrimSpace(r.Header.Get("x-provider-key"))

	for _, id := range fallbackOrder {
		if seen[id] {
			continue
		}
		seen[id] = true
		cand, exists := targets[id]
		if !exists {
			continue
		}
		key := byok
		if key == "" {
			key = os.Getenv(cand.EnvKey)
		}
		if key == "" {
			key = os.Getenv("OPENROUTER_API_KEY")
		}
		if key == "" {
			key = os.Getenv("GROQ_API_KEY")
		}
		if key != "" {
			attempts = append(attempts, cand)
		}
		if byok != "" {
			break
		}
	}

	if len(attempts) == 0 {
		w.WriteHeader(http.StatusBadGateway)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"error": map[string]any{
				"message": fmt.Sprintf("No live API key configured for %s. Set %s (or GROQ_API_KEY / GEMINI_API_KEY / FIREWORKS_API_KEY / TOGETHER_API_KEY) in Vercel Env Vars, or pass x-provider-key.", target.ID, target.EnvKey),
				"type":    "upstream_configuration_error",
			},
		})
		return
	}

	var bodyBytes []byte
	var lastErr string
	fallbackUsed := false
	originalTarget := target.ID

	for i, cand := range attempts {
		key := byok
		if key == "" {
			key = os.Getenv(cand.EnvKey)
		}
		if key == "" {
			key = os.Getenv("OPENROUTER_API_KEY")
		}
		if key == "" {
			key = os.Getenv("GROQ_API_KEY")
		}

		upstreamPayload, _ := json.Marshal(map[string]any{
			"model":    cand.UpstreamModel,
			"messages": alignedMessages,
		})
		upReq, err := http.NewRequest(http.MethodPost, cand.URL, bytes.NewReader(upstreamPayload))
		if err != nil {
			lastErr = err.Error()
			continue
		}
		upReq.Header.Set("Content-Type", "application/json")
		upReq.Header.Set("Authorization", "Bearer "+key)

		upResp, err := fastHTTP.Do(upReq)
		if err != nil {
			lastErr = err.Error()
			continue
		}
		b, _ := io.ReadAll(upResp.Body)
		upResp.Body.Close()

		if upResp.StatusCode >= 400 {
			lastErr = fmt.Sprintf("%s returned %d: %s", cand.ID, upResp.StatusCode, string(b))
			continue
		}

		bodyBytes = b
		target = cand
		if i > 0 {
			fallbackUsed = true
			reason = fmt.Sprintf("Auto-failover from %s -> %s", originalTarget, cand.ID)
		}
		break
	}

	if len(bodyBytes) == 0 {
		w.WriteHeader(http.StatusBadGateway)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": map[string]any{"message": lastErr}})
		return
	}

	var upJSON struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
		Usage struct {
			PromptTokens     int `json:"prompt_tokens"`
			CompletionTokens int `json:"completion_tokens"`
		} `json:"usage"`
	}
	_ = json.Unmarshal(bodyBytes, &upJSON)

	content := ""
	if len(upJSON.Choices) > 0 {
		content = upJSON.Choices[0].Message.Content
	}
	promptTokens := upJSON.Usage.PromptTokens
	if promptTokens == 0 {
		promptTokens = len(strings.Fields(lastUser)) + 8
	}
	completionTokens := upJSON.Usage.CompletionTokens
	if completionTokens == 0 {
		completionTokens = len(strings.Fields(content)) + 12
	}

	if useCache && content != "" {
		cacheSet(cacheKey, cachedEntry{
			Content:          content,
			PromptTokens:     promptTokens,
			CompletionTokens: completionTokens,
			Model:            target.ID,
		})
	}

	baselineUSD := (float64(promptTokens)*3.0 + float64(completionTokens)*15.0) / 1_000_000.0
	actualUSD := (float64(promptTokens)*target.InPerM + float64(completionTokens)*target.OutPerM) / 1_000_000.0
	savedINR := baselineUSD - actualUSD
	if savedINR < 0 {
		savedINR = 0
	}
	savedINR *= usdToINR

	receiptID := "rcpt_" + randomHex(6)
	ts := time.Now().Unix()
	sum := sha256.Sum256([]byte(fmt.Sprintf("%s|%d|%s|%d|%d|%.6f", receiptID, ts, target.ID, promptTokens, completionTokens, actualUSD)))
	signature := hex.EncodeToString(sum[:])

	_ = json.NewEncoder(w).Encode(map[string]any{
		"id":      "chatcmpl-" + receiptID,
		"object":  "chat.completion",
		"created": ts,
		"model":   target.ID,
		"choices": []map[string]any{{
			"index":         0,
			"message":       map[string]string{"role": "assistant", "content": content},
			"finish_reason": "stop",
		}},
		"usage": map[string]int{
			"prompt_tokens":     promptTokens,
			"completion_tokens": completionTokens,
			"total_tokens":      promptTokens + completionTokens,
		},
		"vayu_receipt": map[string]any{
			"id":                receiptID,
			"timestamp":         ts,
			"requested_model":   requested,
			"routed_model":      target.ID,
			"cache_hit":         false,
			"prompt_tokens":     promptTokens,
			"completion_tokens": completionTokens,
			"cost_usd":          actualUSD,
			"cost_inr":          actualUSD * usdToINR,
			"baseline_usd":      baselineUSD,
			"saved_inr":         savedINR,
			"latency_ms":        time.Since(start).Milliseconds(),
			"signature":         signature,
			"reason":            reason,
			"compressed_chars":  savedChars,
			"est_tokens_saved":  estTokensSaved,
			"pruned_messages":   prunedMsgs,
			"budget_capped":     budgetCapped,
			"delta_reply":       doDelta,
			"fallback_used":     fallbackUsed,
		},
	})
}
