# RouteBase

Unified OpenAI-compatible AI API gateway built with **React + Vite + Hugeicons** on the frontend and **native Go serverless functions** on Vercel.

## Features
- **Smart Auto-Routing (`auto/smart`)** — routes Indic, reasoning/coding, and general prompts automatically.
- **Automatic Fallback Chain** — fails over across Groq, Fireworks AI, Together AI, DeepInfra, Novita AI, Gemini, and Cerebras.
- **Token Savings & Speed** — prompt compression, filler stripping, sliding-window pruning, prefix alignment, Delta-Reply Mode (`delta_reply: true`), Hard-Cap Budget Autopilot (`max_inr_per_call`), thread-safe bounded cache, and persistent HTTP/2 keep-alive pooling.
- **Security Hardening** — per-IP rate limiting (`30 req/min`), `64 KB` request body cap, configurable `ALLOWED_ORIGIN` CORS, security headers, and HMAC-SHA256 Razorpay webhook verification.
- **India & Global Ready** — `₹ INR` / `$ USD` toggle, `₹50` minimum top-up with live Razorpay fee + GST breakdown, Supabase Auth (Email/Google), and Postgres RLS schema (`supabase/schema.sql`).

## Endpoints
- `GET /v1/health` — uptime monitoring health check
- `GET /v1/models` — edge-cached model catalog (`s-maxage=300`)
- `POST /v1/chat/completions` — OpenAI-compatible gateway with receipts
- `POST /v1/webhooks/razorpay` — HMAC-SHA256 verified payment webhook

## Environment Variables (Vercel)
```env
# Optional: restrict browser CORS
ALLOWED_ORIGIN=https://vayu-router.vercel.app

# Upstream AI providers (add any combination)
GROQ_API_KEY=
GEMINI_API_KEY=
FIREWORKS_API_KEY=
TOGETHER_API_KEY=
DEEPINFRA_API_KEY=
NOVITA_API_KEY=
CEREBRAS_API_KEY=
OPENROUTER_API_KEY=
OPENAI_API_KEY=

# Supabase Auth
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=

# Razorpay webhook verification
RAZORPAY_WEBHOOK_SECRET=
```

## Quickstart (OpenAI SDK)
```ts
import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "https://vayu-router.vercel.app/v1",
  apiKey: process.env.ROUTEBASE_API_KEY,
});

const res = await client.chat.completions.create({
  model: "auto/smart",
  messages: [{ role: "user", content: "Explain HTTP/2 in two sentences." }],
});
```

## Local Development
```bash
npm install
npm run dev
```
