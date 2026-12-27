# RouteBase API Documentation

Base URL: **`https://vayu-router.vercel.app/v1`**

RouteBase is an OpenAI-compatible AI inference gateway with automatic routing, multi-provider failover, token compression, hard-cap budgets, and verifiable billing receipts.

---

## 1. Authentication

Pass your API key in the standard `Authorization` header:

```http
Authorization: Bearer sk-rb-...
```

Optional Bring-Your-Own-Key (BYOK) passthrough for testing with your own provider key:

```http
x-provider-key: YOUR_PROVIDER_KEY
```

---

## 2. Endpoints

### `GET /v1/health`
Returns live service status. Ideal for UptimeRobot or BetterStack monitors.

```json
{
  "status": "ok",
  "service": "routebase",
  "timestamp": "2026-12-27T15:15:00Z"
}
```

### `GET /v1/models`
Edge-cached model catalog (`Cache-Control: public, s-maxage=300, stale-while-revalidate=600`).

### `POST /v1/chat/completions`
Drop-in replacement for OpenAI Chat Completions with RouteBase optimization flags:

| Field | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `model` | `string` | `"auto/smart"` | Model ID or `"auto/smart"` for automatic routing |
| `messages` | `array` | required | Standard `{ role, content }` message list |
| `compress_prompt` | `boolean` | `true` | Collapses whitespace and strips low-entropy filler phrases |
| `compact_output` | `boolean` | `false` | Adds concise-output instruction to reduce output tokens |
| `delta_reply` | `boolean` | `false` | Requests only changed lines/diffs or core answer |
| `max_inr_per_call` | `number` | `null` | Hard-cap budget autopilot; downgrades to free tier if exceeded |
| `use_cache` | `boolean` | `true` | Serves repeated normalized prompts from bounded cache |

#### Example Request
```bash
curl https://vayu-router.vercel.app/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer sk-rb-..." \
  -d '{
    "model": "auto/smart",
    "compress_prompt": true,
    "delta_reply": true,
    "max_inr_per_call": 0.05,
    "messages": [{ "role": "user", "content": "Explain HTTP/2 in one sentence." }]
  }'
```

#### Response Headers
- `X-RouteBase-Cache: HIT` — returned when served from cache
- `X-RouteBase-Latency-Ms: <ms>` — gateway processing time on cache hits

### `POST /v1/webhooks/razorpay`
Verifies Razorpay webhook events using constant-time **HMAC-SHA256** (`X-Razorpay-Signature`). Requires `RAZORPAY_WEBHOOK_SECRET` in environment variables.

---

## 3. Automatic Fallback Chain

When a provider returns `429`, `5xx`, or times out, RouteBase automatically fails over across configured providers in order:

```text
Requested Model → Groq → Fireworks AI → Together AI → DeepInfra → Novita AI → Gemini → Cerebras
```

---

## 4. Error Codes & Limits

| Status | Meaning |
| :--- | :--- |
| `400` | Invalid JSON body, empty `messages`, or payload exceeds **64 KB** |
| `401` | Invalid Razorpay webhook signature |
| `429` | Per-IP rate limit exceeded (**30 requests / minute**) |
| `502` | No upstream API key configured or all fallback providers failed |

---

## 5. Security Controls
- Per-IP sliding-window rate limiter (`30 req/min`)
- `64 KB` max request body on `/v1/chat/completions` (`1 MB` on webhook)
- Security headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Strict-Transport-Security`
- Configurable CORS via `ALLOWED_ORIGIN`
- SHA-256 receipt integrity digests with PQC upgrade path (`ML-DSA-65`)
