export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  region: string;
  context_length: number;
  input_usd_per_m: number;
  output_usd_per_m: number;
  latency_ms: number;
  tier: string;
  tags: string[];
  free_tier: boolean;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  spend_inr: number;
  limit_inr: number;
  mode: string;
}

export interface UsageReceipt {
  id: string;
  timestamp: number;
  requested_model: string;
  routed_model: string;
  cache_hit: boolean;
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number;
  cost_inr: number;
  baseline_usd: number;
  saved_inr: number;
  latency_ms: number;
  signature: string;
  reason: string;
}

export interface WalletState {
  balance_inr: number;
  balance_usd: number;
  total_saved_inr: number;
  total_requests: number;
  cache_hits: number;
  gst_ready: boolean;
}

export const USD_TO_INR = 84.5;

export const SEED_MODELS: ModelInfo[] = [
  {
    id: 'auto/smart',
    name: 'Vayu Smart Auto-Router',
    provider: 'VayuRouter',
    region: 'IN / Global',
    context_length: 128000,
    input_usd_per_m: 0.12,
    output_usd_per_m: 0.35,
    latency_ms: 190,
    tier: 'Router',
    tags: ['Auto-Route', 'Save 65%'],
    free_tier: true,
  },
  {
    id: 'sarvam/sarvam-2b-indic',
    name: 'Sarvam 2B Indic',
    provider: 'Sarvam AI',
    region: 'Mumbai (ap-south-1)',
    context_length: 32000,
    input_usd_per_m: 0.05,
    output_usd_per_m: 0.1,
    latency_ms: 140,
    tier: 'Indic',
    tags: ['10 Indian Langs', 'Data Residency IN'],
    free_tier: true,
  },
  {
    id: 'groq/llama-3.3-70b',
    name: 'Llama 3.3 70B Versatile',
    provider: 'Groq',
    region: 'Global Edge',
    context_length: 128000,
    input_usd_per_m: 0,
    output_usd_per_m: 0,
    latency_ms: 120,
    tier: 'Free',
    tags: ['Free Tier', 'Ultra Fast'],
    free_tier: true,
  },
  {
    id: 'google/gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    provider: 'Google',
    region: 'Global / Mumbai',
    context_length: 1000000,
    input_usd_per_m: 0.15,
    output_usd_per_m: 0.6,
    latency_ms: 210,
    tier: 'Fast',
    tags: ['1M Context', 'Multimodal'],
    free_tier: true,
  },
  {
    id: 'deepseek/deepseek-r1',
    name: 'DeepSeek R1',
    provider: 'DeepSeek',
    region: 'Global',
    context_length: 64000,
    input_usd_per_m: 0.55,
    output_usd_per_m: 2.19,
    latency_ms: 420,
    tier: 'Reasoning',
    tags: ['Open Weights', 'Coding'],
    free_tier: false,
  },
  {
    id: 'anthropic/claude-3.7-sonnet',
    name: 'Claude 3.7 Sonnet',
    provider: 'Anthropic',
    region: 'US / Global',
    context_length: 200000,
    input_usd_per_m: 3.0,
    output_usd_per_m: 15.0,
    latency_ms: 680,
    tier: 'Frontier',
    tags: ['Best Coding', 'Reasoning'],
    free_tier: false,
  },
  {
    id: 'openai/gpt-4.1',
    name: 'GPT-4.1',
    provider: 'OpenAI',
    region: 'US / Global',
    context_length: 1000000,
    input_usd_per_m: 2.0,
    output_usd_per_m: 8.0,
    latency_ms: 540,
    tier: 'Frontier',
    tags: ['Tool Use', '1M Context'],
    free_tier: false,
  },
];

export function formatMoney(usd: number, currency: 'INR' | 'USD', decimals = 2): string {
  if (currency === 'INR') {
    const inr = usd * USD_TO_INR;
    return `₹${inr.toFixed(decimals)}`;
  }
  return `$${usd.toFixed(decimals)}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function classifyPromptLocally(prompt: string): { model: ModelInfo; reason: string } {
  const lower = prompt.toLowerCase();
  const words = prompt.trim().split(/\s+/).length;
  const isIndic = ['hindi', 'tamil', 'telugu', 'bengali', 'marathi', 'kannada', 'malayalam', 'gujarati', 'upi', 'gst', 'india', 'indian'].some((k) =>
    lower.includes(k)
  );
  const isHard = ['rust', 'code', 'debug', 'algorithm', 'proof', 'architecture', 'sql', 'typescript', 'deadlock', 'security', 'audit'].some((k) =>
    lower.includes(k)
  ) || words > 60;

  if (isIndic) {
    return {
      model: SEED_MODELS.find((m) => m.id === 'sarvam/sarvam-2b-indic')!,
      reason: 'Detected Indic / India-specific context → routed to low-cost Indic model (Mumbai)',
    };
  }
  if (isHard) {
    return {
      model: SEED_MODELS.find((m) => m.id === 'deepseek/deepseek-r1')!,
      reason: 'High reasoning / code complexity → routed to DeepSeek R1',
    };
  }
  return {
    model: SEED_MODELS.find((m) => m.id === 'groq/llama-3.3-70b')!,
    reason: 'Lightweight / general prompt → routed to ultra-fast Llama 3.3 70B (free tier)',
  };
}
