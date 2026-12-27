import React, { useEffect, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  AiChat02Icon,
  CheckmarkBadge01Icon,
  Copy01Icon,
  CpuChargeIcon,
  Delete02Icon,
  FlashIcon,
  Key01Icon,
  Layers01Icon,
  PlusSignIcon,
  ReceiptDollarIcon,
  Search01Icon,
  ShieldKeyIcon,
  SparklesIcon,
  Tick02Icon,
  Wallet01Icon,
} from '@hugeicons/core-free-icons';
import {
  ApiKeyRecord,
  classifyPromptLocally,
  formatMoney,
  ModelInfo,
  SEED_MODELS,
  sha256Hex,
  UsageReceipt,
  USD_TO_INR,
  WalletState,
} from './data/models';
import { supabase } from './lib/supabase';

type Tab = 'models' | 'playground' | 'keys' | 'wallet' | 'receipts';

const API_BASE = (import.meta as unknown as { env?: { VITE_API_URL?: string } }).env?.VITE_API_URL || '';

const SAMPLE_PROMPTS = [
  { label: 'Indic / UPI Query', text: 'Explain how UPI AutoPay works for a SaaS startup in India with GST invoicing in simple Hindi and English.' },
  { label: 'Rust Systems Task', text: 'Debug a Rust tokio deadlock when holding a std::sync::MutexGuard across an .await point.' },
  { label: 'Quick Summary', text: 'Summarize the difference between latency and throughput in two crisp sentences.' },
];

export default function App() {
  const [tab, setTab] = useState<Tab>('models');
  const [currency, setCurrency] = useState<'INR' | 'USD'>('INR');
  const [gatewayOnline, setGatewayOnline] = useState(false);

  const [models, setModels] = useState<ModelInfo[]>(SEED_MODELS);
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'default' | 'input' | 'output' | 'latency' | 'context'>('default');
  const [sdkLang, setSdkLang] = useState<'ts' | 'py' | 'curl'>('ts');
  const [byokKey, setByokKey] = useState('');

  const [wallet, setWallet] = useState<WalletState>({
    balance_inr: 500.0,
    balance_usd: 500.0 / USD_TO_INR,
    total_saved_inr: 184.6,
    total_requests: 0,
    cache_hits: 0,
    gst_ready: true,
  });

  const [keys, setKeys] = useState<ApiKeyRecord[]>([
    {
      id: 'demo-key-1',
      name: 'Production Web App',
      prefix: 'sk-vayu-9f2a8c...',
      created_at: 'Today',
      spend_inr: 42.8,
      limit_inr: 2500.0,
      mode: 'Managed + Auto-Route',
    },
  ]);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyLimit, setNewKeyLimit] = useState('500');
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [receipts, setReceipts] = useState<UsageReceipt[]>([]);
  const [localCache, setLocalCache] = useState<Record<string, { text: string; model: string; tokens: number }>>({});

  // Playground state
  const [selectedModel, setSelectedModel] = useState('auto/smart');
  const [prompt, setPrompt] = useState(SAMPLE_PROMPTS[0].text);
  const [useCache, setUseCache] = useState(true);
  const [running, setRunning] = useState(false);
  const [lastAnswer, setLastAnswer] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<UsageReceipt | null>(null);

  // Auth state
  const [user, setUser] = useState<{ name: string; email: string } | null>(() => {
    try {
      const saved = localStorage.getItem('routebase_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      const u = data.session?.user;
      if (u) {
        setUser({
          name: (u.user_metadata?.full_name as string) || u.email?.split('@')[0] || 'User',
          email: u.email || '',
        });
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user;
      if (u) {
        setUser({
          name: (u.user_metadata?.full_name as string) || u.email?.split('@')[0] || 'User',
          email: u.email || '',
        });
      } else {
        setUser(null);
      }
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authEmail.trim() || !authPassword.trim()) return;
    setAuthError(null);
    setAuthBusy(true);
    try {
      if (supabase) {
        if (authMode === 'signup') {
          const { error } = await supabase.auth.signUp({
            email: authEmail.trim(),
            password: authPassword,
            options: { data: { full_name: authName.trim() } },
          });
          if (error) {
            setAuthError(error.message);
            return;
          }
        } else {
          const { error } = await supabase.auth.signInWithPassword({
            email: authEmail.trim(),
            password: authPassword,
          });
          if (error) {
            setAuthError(error.message);
            return;
          }
        }
        setAuthOpen(false);
        setAuthPassword('');
        return;
      }
      const profile = {
        name: authMode === 'signup' && authName.trim() ? authName.trim() : authEmail.split('@')[0],
        email: authEmail.trim(),
      };
      setUser(profile);
      localStorage.setItem('routebase_user', JSON.stringify(profile));
      setAuthOpen(false);
      setAuthPassword('');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (!supabase) {
      setAuthError('Add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY in Vercel to enable Google login.');
      return;
    }
    setAuthError(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) setAuthError(error.message);
  };

  const handleSignOut = async () => {
    if (supabase) await supabase.auth.signOut();
    setUser(null);
    localStorage.removeItem('routebase_user');
  };

  // Top-up state
  const [topupAmount, setTopupAmount] = useState(50);
  const [topupNotice, setTopupNotice] = useState<string | null>(null);
  const isValidTopup = topupAmount >= 50;
  const razorpayFee = isValidTopup ? Number((topupAmount * 0.02).toFixed(2)) : 0;
  const razorpayGst = isValidTopup ? Number((razorpayFee * 0.18).toFixed(2)) : 0;
  const totalPayable = isValidTopup ? Number((topupAmount + razorpayFee + razorpayGst).toFixed(2)) : 0;

  useEffect(() => {
    const checkGateway = async () => {
      try {
        const res = await fetch(`${API_BASE}/v1/models`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.data)) setModels(data.data);
          setGatewayOnline(true);
          const [wRes, kRes, rRes] = await Promise.all([
            fetch(`${API_BASE}/api/wallet`),
            fetch(`${API_BASE}/api/keys`),
            fetch(`${API_BASE}/api/receipts`),
          ]);
          if (wRes.ok) setWallet(await wRes.json());
          if (kRes.ok) {
            const kd = await kRes.json();
            if (Array.isArray(kd?.keys)) setKeys(kd.keys);
          }
          if (rRes.ok) {
            const rd = await rRes.json();
            if (Array.isArray(rd?.receipts)) setReceipts(rd.receipts);
          }
        }
      } catch {
        setGatewayOnline(false);
      }
    };
    checkGateway();
  }, []);

  const copyText = (text: string, id: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleCreateKey = async () => {
    if (!newKeyName.trim()) return;
    const limit = Number(newKeyLimit) || 500;
    if (gatewayOnline) {
      try {
        const res = await fetch(`${API_BASE}/api/keys`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: newKeyName.trim(), limit_inr: limit }),
        });
        if (res.ok) {
          const data = await res.json();
          setKeys((prev) => [data.key, ...prev]);
          setCreatedSecret(data.secret);
          setNewKeyName('');
          return;
        }
      } catch {
        // fall through to local
      }
    }
    const id = crypto.randomUUID();
    const secret = `sk-vayu-${id.replace(/-/g, '')}`;
    const rec: ApiKeyRecord = {
      id,
      name: newKeyName.trim(),
      prefix: `sk-vayu-${id.slice(0, 8)}...`,
      created_at: 'Just now',
      spend_inr: 0,
      limit_inr: limit,
      mode: 'Managed + Auto-Route',
    };
    setKeys((prev) => [rec, ...prev]);
    setCreatedSecret(secret);
    setNewKeyName('');
  };

  const handleDeleteKey = async (id: string) => {
    if (gatewayOnline) {
      try {
        await fetch(`${API_BASE}/api/keys/${id}`, { method: 'DELETE' });
      } catch {
        // ignore
      }
    }
    setKeys((prev) => prev.filter((k) => k.id !== id));
  };

  const handleTopup = async (method: string) => {
    if (gatewayOnline) {
      try {
        const res = await fetch(`${API_BASE}/api/wallet/topup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ amount_inr: topupAmount, method }),
        });
        if (res.ok) {
          const data = await res.json();
          setWallet(data.wallet);
          setTopupNotice(`Added ₹${topupAmount} via ${method} (GST invoice ready).`);
          setTimeout(() => setTopupNotice(null), 3500);
          return;
        }
      } catch {
        // fall through
      }
    }
    setWallet((prev) => {
      const nextInr = prev.balance_inr + topupAmount;
      return { ...prev, balance_inr: nextInr, balance_usd: nextInr / USD_TO_INR };
    });
    setTopupNotice(`Added ₹${topupAmount} via ${method} (demo mode, GST invoice ready).`);
    setTimeout(() => setTopupNotice(null), 3500);
  };

  const handleRunPlayground = async () => {
    if (!prompt.trim() || running) return;
    setRunning(true);
    try {
      if (gatewayOnline) {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (byokKey.trim()) headers['x-provider-key'] = byokKey.trim();
        const res = await fetch(`${API_BASE}/v1/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: selectedModel,
            messages: [{ role: 'user', content: prompt.trim() }],
            use_cache: useCache,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setLastAnswer(data.choices?.[0]?.message?.content ?? 'No output');
          if (data.vayu_receipt) {
            setLastReceipt(data.vayu_receipt);
            setReceipts((prev) => [data.vayu_receipt, ...prev]);
          }
          const wRes = await fetch(`${API_BASE}/api/wallet`);
          if (wRes.ok) setWallet(await wRes.json());
          setRunning(false);
          return;
        }
      }

      // Local edge-safe simulation (for pure Vercel deploys before linking Rust gateway)
      const norm = prompt.trim().toLowerCase().replace(/\s+/g, ' ');
      const { model: routed, reason } =
        selectedModel === 'auto/smart'
          ? classifyPromptLocally(prompt)
          : {
              model: models.find((m) => m.id === selectedModel) || models[0],
              reason: `Direct route to ${selectedModel}`,
            };

      let answer = '';
      let cacheHit = false;
      let completionTokens = 0;

      if (useCache && localCache[norm]) {
        cacheHit = true;
        answer = localCache[norm].text;
        completionTokens = localCache[norm].tokens;
      } else {
        answer = `[VayuRouter → ${routed.name}] ${reason}. Ready for upstream provider forwarding on your Rust gateway (${routed.region}).`;
        completionTokens = Math.round(answer.split(/\s+/).length * 1.4) + 18;
        if (useCache) {
          setLocalCache((prev) => ({ ...prev, [norm]: { text: answer, model: routed.id, tokens: completionTokens } }));
        }
      }

      const promptTokens = Math.round(prompt.trim().split(/\s+/).length * 1.35) + 8;
      const baselineUsd = (promptTokens * 3.0 + completionTokens * 15.0) / 1_000_000;
      const actualUsd = cacheHit
        ? 0.00001
        : (promptTokens * routed.input_usd_per_m + completionTokens * routed.output_usd_per_m) / 1_000_000;
      const savedInr = Math.max(0, baselineUsd - actualUsd) * USD_TO_INR;
      const costInr = actualUsd * USD_TO_INR;
      const rcptId = `rcpt_${crypto.randomUUID().slice(0, 12)}`;
      const ts = Math.floor(Date.now() / 1000);
      const sig = await sha256Hex(`${rcptId}|${ts}|${routed.id}|${promptTokens}|${completionTokens}|${actualUsd.toFixed(6)}`);

      const receipt: UsageReceipt = {
        id: rcptId,
        timestamp: ts,
        requested_model: selectedModel,
        routed_model: routed.id,
        cache_hit: cacheHit,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        cost_usd: actualUsd,
        cost_inr: costInr,
        baseline_usd: baselineUsd,
        saved_inr: savedInr,
        latency_ms: cacheHit ? 9 : routed.latency_ms,
        signature: sig,
        reason,
      };

      setLastAnswer(answer);
      setLastReceipt(receipt);
      setReceipts((prev) => [receipt, ...prev]);
      setWallet((prev) => {
        const bal = Math.max(0, prev.balance_inr - costInr);
        return {
          ...prev,
          balance_inr: bal,
          balance_usd: bal / USD_TO_INR,
          total_saved_inr: prev.total_saved_inr + savedInr,
          total_requests: prev.total_requests + 1,
          cache_hits: prev.cache_hits + (cacheHit ? 1 : 0),
        };
      });
    } finally {
      setRunning(false);
    }
  };

  const filteredModels = models
    .filter((m) => {
      const q = search.toLowerCase();
      const matchText =
        m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q) || m.provider.toLowerCase().includes(q);
      const matchTier = tierFilter === 'All' || m.tier === tierFilter || (tierFilter === 'Free' && m.free_tier);
      return matchText && matchTier;
    })
    .sort((a, b) => {
      if (sortBy === 'input') return a.input_usd_per_m - b.input_usd_per_m;
      if (sortBy === 'output') return a.output_usd_per_m - b.output_usd_per_m;
      if (sortBy === 'latency') return a.latency_ms - b.latency_ms;
      if (sortBy === 'context') return b.context_length - a.context_length;
      return 0;
    });

  const sdkSnippets = {
    ts: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "https://vayu-router.vercel.app/v1",
  apiKey: process.env.ROUTEBASE_API_KEY,
});

const res = await client.chat.completions.create({
  model: "auto/smart", // Auto-routes Indic, simple, or hard prompts
  messages: [{ role: "user", content: "Explain GST filing for SaaS" }],
});`,
    py: `from openai import OpenAI

client = OpenAI(
    base_url="https://vayu-router.vercel.app/v1",
    api_key="sk-rb-...",
)

res = client.chat.completions.create(
    model="auto/smart",  # Auto-routes Indic, simple, or hard prompts
    messages=[{"role": "user", "content": "Explain GST filing for SaaS"}],
)
print(res.choices[0].message.content)`,
    curl: `curl https://vayu-router.vercel.app/v1/chat/completions \\
  -H "Authorization: Bearer sk-rb-..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "auto/smart",
    "messages": [{"role": "user", "content": "Explain GST filing for SaaS"}]
  }'`,
  };

  const balanceDisplay =
    currency === 'INR' ? `₹${wallet.balance_inr.toFixed(2)}` : `$${(wallet.balance_inr / USD_TO_INR).toFixed(2)}`;
  const savedDisplay =
    currency === 'INR' ? `₹${wallet.total_saved_inr.toFixed(2)}` : `$${(wallet.total_saved_inr / USD_TO_INR).toFixed(2)}`;

  const navItems: { id: Tab; label: string; icon: typeof Layers01Icon }[] = [
    { id: 'models', label: 'Models', icon: Layers01Icon },
    { id: 'playground', label: 'Smart Router', icon: AiChat02Icon },
    { id: 'keys', label: 'API Keys', icon: Key01Icon },
    { id: 'wallet', label: 'Wallet & UPI', icon: Wallet01Icon },
    { id: 'receipts', label: 'Receipts', icon: ReceiptDollarIcon },
  ];

  return (
    <div className="min-h-screen text-slate-900">
      {/* Top Announcement Bar */}
      <div className="flex h-7 items-center justify-between border-b border-slate-900/5 bg-white/60 px-4 font-mono text-[10px] uppercase tracking-widest text-slate-500 backdrop-blur-md sm:px-6">
        <span className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#FF4D00]" />
          ROUTEBASE · POST-QUANTUM READY AI GATEWAY
        </span>
        <span className="hidden sm:inline">PQC-READY RECEIPTS · INR & USD BILLING · GST READY</span>
      </div>

      {/* Frosted Glass Navigation */}
      <header className="glass-nav sticky top-0 z-30">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <button onClick={() => setTab('models')} className="flex items-center gap-2.5 font-semibold tracking-tight transition-opacity hover:opacity-80">
              <svg width="26" height="26" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className="rounded-md shadow-sm">
                <rect width="32" height="32" fill="#0F172A" />
                <rect x="7" y="20" width="18" height="4" fill="#FFFFFF" />
                <path d="M7 16L16 8L25 16H19L16 13L13 16H7Z" fill="#FF4D00" />
              </svg>
              <span className="text-[17px] font-bold tracking-tight text-slate-900" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
                routebase<span className="text-[#FF4D00]">.</span>
              </span>
            </button>

            <nav className="hidden items-center gap-1 md:flex">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-all duration-200 ${
                    tab === item.id
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-white/80 hover:text-slate-900'
                  }`}
                >
                  <HugeiconsIcon icon={item.icon} size={14} strokeWidth={1.8} />
                  {item.label}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-slate-900/10 bg-white/70 p-0.5 text-[10px] font-semibold backdrop-blur">
              <button
                onClick={() => setCurrency('INR')}
                className={`rounded-md px-2 py-0.5 transition-all ${currency === 'INR' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-500 hover:text-slate-900'}`}
              >
                ₹ INR
              </button>
              <button
                onClick={() => setCurrency('USD')}
                className={`rounded-md px-2 py-0.5 transition-all ${currency === 'USD' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-500 hover:text-slate-900'}`}
              >
                $ USD
              </button>
            </div>

            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden rounded-lg border border-slate-900/10 bg-white/80 px-2.5 py-1 text-[12px] font-medium text-slate-800 sm:inline">
                  {user.name}
                </span>
                <button
                  onClick={handleSignOut}
                  className="rounded-lg border border-slate-900/10 bg-white/80 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-white hover:text-slate-900"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                onClick={() => {
                  setAuthMode('signin');
                  setAuthOpen(true);
                }}
                className="rounded-lg border border-slate-900/10 bg-white/80 px-3 py-1.5 text-[12px] font-semibold text-slate-900 transition hover:bg-white"
              >
                Sign In
              </button>
            )}

            <button
              onClick={() => setTab('playground')}
              className="hidden rounded-lg bg-[#FF4D00] px-3.5 py-1.5 text-[12px] font-semibold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#e64500] sm:inline-flex"
            >
              Launch →
            </button>
          </div>
        </div>

        {/* Mobile Nav */}
        <div className="flex gap-1 overflow-x-auto border-t border-slate-900/5 px-3 py-1.5 md:hidden">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all ${
                tab === item.id ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              <HugeiconsIcon icon={item.icon} size={13} strokeWidth={1.8} />
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {/* Smooth Frosted Glass Hero */}
      <section className="relative overflow-hidden border-b border-slate-900/5">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[#FF4D00]/10 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -left-24 bottom-0 h-72 w-72 rounded-full bg-sky-400/10 blur-3xl"
          aria-hidden="true"
        />
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:items-center lg:py-16">
          <div className="animate-fade-up lg:col-span-7">
            <div className="glass-panel mb-5 inline-flex items-center gap-2 rounded-full px-3.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-widest text-slate-700">
              <span className="h-1.5 w-1.5 rounded-full bg-[#FF4D00]" />
              Autonomous AI Router · India & Global
            </div>
            <h1
              className="text-4xl font-semibold leading-[1.06] tracking-tight text-slate-900 sm:text-5xl lg:text-[54px]"
              style={{ fontFamily: "'Space Grotesk', sans-serif" }}
            >
              One smooth API.
              <br />
              Smarter <span className="text-[#FF4D00]">routing</span>.
              <br />
              Half the bill.
            </h1>
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-slate-600">
              Route every prompt across Sarvam Indic, Groq Llama, Gemini, DeepSeek, Claude, and GPT automatically —
              with cryptographic receipts, prompt caching, and instant ₹ INR UPI top-ups.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                onClick={() => setTab('playground')}
                className="rounded-xl bg-slate-900 px-5 py-2.5 text-[13px] font-semibold text-white shadow-md transition-all duration-200 hover:-translate-y-0.5 hover:bg-slate-800"
              >
                Open Smart Router →
              </button>
              <button
                onClick={() => setTab('keys')}
                className="glass-panel rounded-xl px-5 py-2.5 text-[13px] font-semibold text-slate-900 transition-all duration-200 hover:-translate-y-0.5 hover:bg-white"
              >
                Get API Key
              </button>
            </div>

            <div className="glass-panel mt-8 grid max-w-lg grid-cols-3 divide-x divide-slate-900/5 overflow-hidden rounded-2xl">
              <div className="p-3.5">
                <p className="font-mono text-[10px] uppercase text-slate-500">Wallet</p>
                <p className="mt-0.5 font-mono text-[15px] font-semibold text-slate-900">{balanceDisplay}</p>
              </div>
              <div className="p-3.5">
                <p className="font-mono text-[10px] uppercase text-slate-500">Auto-Saved</p>
                <p className="mt-0.5 font-mono text-[15px] font-semibold text-emerald-700">{savedDisplay}</p>
              </div>
              <div className="p-3.5">
                <p className="font-mono text-[10px] uppercase text-slate-500">Cache Hits</p>
                <p className="mt-0.5 font-mono text-[15px] font-semibold text-[#FF4D00]">{wallet.cache_hits}</p>
              </div>
            </div>
          </div>

          <div className="animate-fade-up-delay lg:col-span-5">
            <div className="glass-panel overflow-hidden rounded-2xl transition-transform duration-300 hover:-translate-y-1">
              <div className="flex items-center justify-between border-b border-slate-900/5 bg-white/50 px-4 py-3 font-mono text-[10px] uppercase tracking-wider text-slate-500">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  GATEWAY TELEMETRY
                </span>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">200 OK</span>
              </div>
              <pre className="overflow-x-auto p-5 font-mono text-[12px] leading-relaxed text-slate-800">
{`POST /v1/chat/completions
{
  "model": "auto/smart",
  "routed": "groq/llama-3.3-70b",
  "region": "global-edge",
  "latency_ms": 118,
  "cost_inr": 0.0000,
  "saved_vs_frontier": "100%",
  "sig": "sha256:9f86d081...c7d6"
}`}
              </pre>
            </div>
          </div>
        </div>
      </section>

      {/* Architectural Glass Feature Strip */}
      <section className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="glass-panel rounded-2xl p-5 transition-transform duration-200 hover:-translate-y-0.5">
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-[#FF4D00]/10 text-[#FF4D00]">
              <HugeiconsIcon icon={SparklesIcon} size={18} strokeWidth={1.8} />
            </div>
            <h3 className="text-[14px] font-semibold text-slate-900">Smart Auto-Routing</h3>
            <p className="mt-1 text-[12.5px] leading-relaxed text-slate-600">
              Automatically dispatches every prompt to the fastest, lowest-cost model across Indic and global regions.
            </p>
          </div>
          <div className="glass-panel rounded-2xl p-5 transition-transform duration-200 hover:-translate-y-0.5">
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700">
              <HugeiconsIcon icon={FlashIcon} size={18} strokeWidth={1.8} />
            </div>
            <h3 className="text-[14px] font-semibold text-slate-900">Token Compression & Cache</h3>
            <p className="mt-1 text-[12.5px] leading-relaxed text-slate-600">
              Filler stripping, sliding-window pruning, and prefix alignment cut input bills by up to 98% on repeat reads.
            </p>
          </div>
          <div className="glass-panel rounded-2xl p-5 transition-transform duration-200 hover:-translate-y-0.5">
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900/5 text-slate-900">
              <HugeiconsIcon icon={ShieldKeyIcon} size={18} strokeWidth={1.8} />
            </div>
            <h3 className="text-[14px] font-semibold text-slate-900">PQC-Ready Receipts</h3>
            <p className="mt-1 text-[12.5px] leading-relaxed text-slate-600">
              Every API call returns a verifiable cryptographic digest proving exact model, tokens, and INR/USD cost.
            </p>
          </div>
        </div>
      </section>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {/* Open-source shadcn/ui-style Workspace Tab Bar */}
        <div className="mb-6 flex items-center justify-between border-b border-[#E2E2DE]">
          <div className="flex gap-1 overflow-x-auto">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`relative flex shrink-0 items-center gap-1.5 px-3 py-2.5 text-[13px] font-medium transition-colors ${
                  tab === item.id ? 'text-[#111111]' : 'text-zinc-500 hover:text-[#111111]'
                }`}
              >
                <HugeiconsIcon icon={item.icon} size={15} strokeWidth={1.8} />
                {item.label}
                {tab === item.id && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#111111]" />}
              </button>
            ))}
          </div>
          <span className="hidden font-mono text-[11px] text-zinc-500 sm:inline">
            {filteredModels.length} models · live pricing
          </span>
        </div>

        {/* MODELS TAB */}
        {tab === 'models' && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 sm:max-w-sm">
                <HugeiconsIcon
                  icon={Search01Icon}
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
                />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search models or providers..."
                  className="h-9 w-full rounded-md border border-zinc-200 bg-white pl-9 pr-3 text-[13px] outline-none focus:border-zinc-400"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {['All', 'Free', 'Indic', 'Router', 'Reasoning', 'Frontier'].map((t) => (
                  <button
                    key={t}
                    onClick={() => setTierFilter(t)}
                    className={`rounded-md border px-2.5 py-1 text-[12px] font-medium transition ${
                      tierFilter === t
                        ? 'border-[#09090B] bg-[#09090B] text-white'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="glass-panel overflow-x-auto rounded-2xl">
              <table className="w-full min-w-[680px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50/70 text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                    <th className="px-4 py-3">Model</th>
                    <th className="px-4 py-3">Region</th>
                    <th className="px-4 py-3">
                      <button onClick={() => setSortBy('context')} className="hover:text-[#09090B]">
                        Context {sortBy === 'context' ? '↓' : ''}
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button onClick={() => setSortBy('input')} className="hover:text-[#09090B]">
                        Input / 1M {sortBy === 'input' ? '↑' : ''}
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button onClick={() => setSortBy('output')} className="hover:text-[#09090B]">
                        Output / 1M {sortBy === 'output' ? '↑' : ''}
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button onClick={() => setSortBy('latency')} className="hover:text-[#09090B]">
                        Latency {sortBy === 'latency' ? '↑' : ''}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {filteredModels.map((m) => (
                    <tr key={m.id} className="hover:bg-zinc-50/60">
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-[#09090B]">{m.name}</span>
                          {m.free_tier && (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                              Free Tier
                            </span>
                          )}
                          {m.tags.map((tag) => (
                            <span key={tag} className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] text-zinc-600">
                              {tag}
                            </span>
                          ))}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-zinc-500">{m.id}</div>
                      </td>
                      <td className="px-4 py-3.5 text-zinc-600">{m.region}</td>
                      <td className="px-4 py-3.5 font-mono text-[12px] text-zinc-600">
                        {(m.context_length / 1000).toFixed(0)}k
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[12px]">
                        {m.input_usd_per_m === 0 ? 'Free' : formatMoney(m.input_usd_per_m, currency)}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[12px]">
                        {m.output_usd_per_m === 0 ? 'Free' : formatMoney(m.output_usd_per_m, currency)}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[12px] text-zinc-600">{m.latency_ms}ms</td>
                      <td className="px-4 py-3.5 text-right">
                        <button
                          onClick={() => {
                            setSelectedModel(m.id);
                            setTab('playground');
                          }}
                          className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[12px] font-medium text-[#09090B] hover:bg-zinc-50"
                        >
                          Test →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Quickstart Snippet */}
            <div className="glass-panel rounded-2xl p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[14px] font-semibold">Drop-in OpenAI SDK compatibility</h2>
                  <p className="text-[12px] text-zinc-500">Change only your baseURL and start saving immediately.</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex rounded-md border border-zinc-200 bg-zinc-50 p-0.5 text-[11px] font-medium">
                    {(
                      [
                        ['ts', 'TypeScript'],
                        ['py', 'Python'],
                        ['curl', 'cURL'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        onClick={() => setSdkLang(id)}
                        className={`rounded px-2 py-0.5 transition ${
                          sdkLang === id ? 'bg-white text-[#09090B] shadow-sm' : 'text-zinc-500'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => copyText(sdkSnippets[sdkLang], 'sdk')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 px-2.5 py-1 text-[12px] font-medium hover:bg-zinc-50"
                  >
                    <HugeiconsIcon icon={copiedId === 'sdk' ? Tick02Icon : Copy01Icon} size={14} />
                    {copiedId === 'sdk' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
              <pre className="overflow-x-auto rounded-md border border-zinc-200 bg-[#FAFAFA] p-3.5 font-mono text-[12px] leading-relaxed text-zinc-800">
                {sdkSnippets[sdkLang]}
              </pre>
            </div>
          </div>
        )}

        {/* SMART ROUTER PLAYGROUND TAB */}
        {tab === 'playground' && (
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <div className="glass-panel rounded-2xl p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HugeiconsIcon icon={SparklesIcon} size={16} strokeWidth={1.8} />
                    <h2 className="text-[14px] font-semibold">Smart Semantic Auto-Router</h2>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 text-[12px] font-medium text-zinc-600">
                    <input
                      type="checkbox"
                      checked={useCache}
                      onChange={(e) => setUseCache(e.target.checked)}
                      className="rounded border-zinc-300"
                    />
                    Semantic Cache
                  </label>
                </div>

                <div className="mb-3 flex flex-wrap gap-1.5">
                  {SAMPLE_PROMPTS.map((sp) => (
                    <button
                      key={sp.label}
                      onClick={() => setPrompt(sp.text)}
                      className="rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100"
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>

                <div className="mb-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                      Target Model
                    </label>
                    <select
                      value={selectedModel}
                      onChange={(e) => setSelectedModel(e.target.value)}
                      className="h-9 w-full rounded-md border border-zinc-200 bg-white px-3 text-[13px] outline-none focus:border-zinc-400"
                    >
                      {models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.id})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                      Provider Key (optional)
                    </label>
                    <input
                      type="password"
                      value={byokKey}
                      onChange={(e) => setByokKey(e.target.value)}
                      placeholder="Paste your key (optional)"
                      className="h-9 w-full rounded-md border border-zinc-200 bg-white px-3 font-mono text-[12px] outline-none focus:border-zinc-400"
                    />
                  </div>
                </div>

                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={4}
                  placeholder="Enter a prompt to test routing, caching, and signed receipts..."
                  className="w-full rounded-md border border-zinc-200 bg-[#FAFAFA] p-3 text-[13px] outline-none focus:border-zinc-400"
                />

                <div className="mt-3 flex items-center justify-between">
                  <span className="text-[12px] text-zinc-500">
                    Run the same prompt twice to see an instant cache hit.
                  </span>
                  <button
                    onClick={handleRunPlayground}
                    disabled={running}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#09090B] px-4 py-2 text-[13px] font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
                  >
                    <HugeiconsIcon icon={FlashIcon} size={15} />
                    {running ? 'Routing...' : 'Run Request'}
                  </button>
                </div>
              </div>

              {lastAnswer && (
                <div className="glass-panel rounded-2xl p-5">
                  <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-zinc-500">Gateway Response</p>
                  <p className="text-[13px] leading-relaxed text-zinc-800">{lastAnswer}</p>
                </div>
              )}
            </div>

            <div className="lg:col-span-5">
              <div className="glass-panel rounded-2xl p-5">
                <div className="mb-4 flex items-center gap-2">
                  <HugeiconsIcon icon={CheckmarkBadge01Icon} size={16} className="text-emerald-600" />
                  <h2 className="text-[14px] font-semibold">Signed Usage Receipt</h2>
                </div>

                {!lastReceipt ? (
                  <p className="text-[13px] text-zinc-500">
                    Send a request to generate a cryptographically signed SHA-256 billing receipt.
                  </p>
                ) : (
                  <div className="space-y-3 text-[13px]">
                    <div className="flex justify-between border-b border-zinc-100 pb-2">
                      <span className="text-zinc-500">Routed To</span>
                      <span className="font-mono text-[12px] font-medium">{lastReceipt.routed_model}</span>
                    </div>
                    <div className="flex justify-between border-b border-zinc-100 pb-2">
                      <span className="text-zinc-500">Cache Status</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                          lastReceipt.cache_hit ? 'bg-emerald-50 text-emerald-700' : 'bg-zinc-100 text-zinc-700'
                        }`}
                      >
                        {lastReceipt.cache_hit ? 'CACHE HIT' : 'CACHE MISS'}
                      </span>
                    </div>
                    <div className="flex justify-between border-b border-zinc-100 pb-2">
                      <span className="text-zinc-500">Latency</span>
                      <span className="font-mono text-[12px]">{lastReceipt.latency_ms}ms</span>
                    </div>
                    <div className="flex justify-between border-b border-zinc-100 pb-2">
                      <span className="text-zinc-500">Tokens (in / out)</span>
                      <span className="font-mono text-[12px]">
                        {lastReceipt.prompt_tokens} / {lastReceipt.completion_tokens}
                      </span>
                    </div>
                    <div className="flex justify-between border-b border-zinc-100 pb-2">
                      <span className="text-zinc-500">Actual Cost</span>
                      <span className="font-mono text-[12px] font-medium">
                        {formatMoney(lastReceipt.cost_usd, currency, 5)}
                      </span>
                    </div>
                    <div className="flex justify-between border-b border-zinc-100 pb-2">
                      <span className="text-zinc-500">Saved vs Frontier</span>
                      <span className="font-mono text-[12px] font-semibold text-emerald-700">
                        {currency === 'INR'
                          ? `₹${lastReceipt.saved_inr.toFixed(4)}`
                          : `$${(lastReceipt.saved_inr / USD_TO_INR).toFixed(5)}`}
                      </span>
                    </div>
                    <div className="rounded-md border border-zinc-200 bg-[#FAFAFA] p-2.5">
                      <div className="mb-1 flex items-center justify-between">
                        <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-500">
                          Integrity Digest (SHA-256)
                        </p>
                        <span className="border border-[#FF4D00]/30 bg-[#FF4D00]/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-[#FF4D00]">
                          PQC-Ready · ML-DSA Path
                        </span>
                      </div>
                      <p className="break-all font-mono text-[11px] text-zinc-700">{lastReceipt.signature}</p>
                    </div>
                    <p className="text-[12px] text-zinc-500">{lastReceipt.reason}</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* API KEYS TAB */}
        {tab === 'keys' && (
          <div className="space-y-5">
            <div className="glass-panel rounded-2xl p-5">
              <h2 className="mb-3 text-[14px] font-semibold">Create API Key</h2>
              <div className="flex flex-col gap-3 sm:flex-row">
                <input
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder="Key label (e.g. Support Bot Prod)"
                  className="h-9 flex-1 rounded-md border border-zinc-200 px-3 text-[13px] outline-none focus:border-zinc-400"
                />
                <input
                  value={newKeyLimit}
                  onChange={(e) => setNewKeyLimit(e.target.value)}
                  type="number"
                  placeholder="Limit (₹)"
                  className="h-9 w-full rounded-md border border-zinc-200 px-3 font-mono text-[13px] outline-none focus:border-zinc-400 sm:w-36"
                />
                <button
                  onClick={handleCreateKey}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-[#09090B] px-4 text-[13px] font-medium text-white hover:bg-zinc-800"
                >
                  <HugeiconsIcon icon={PlusSignIcon} size={15} />
                  Create Key
                </button>
              </div>
              {createdSecret && (
                <div className="mt-3 flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-900">
                  <span className="truncate font-mono">{createdSecret}</span>
                  <button
                    onClick={() => copyText(createdSecret, 'newsecret')}
                    className="ml-3 shrink-0 font-semibold underline"
                  >
                    {copiedId === 'newsecret' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}
            </div>

            <div className="glass-panel overflow-x-auto rounded-2xl">
              <table className="w-full min-w-[580px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50/70 text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Key</th>
                    <th className="px-4 py-3">Mode</th>
                    <th className="px-4 py-3">Spend / Limit</th>
                    <th className="px-4 py-3 text-right">Revoke</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {keys.map((k) => (
                    <tr key={k.id}>
                      <td className="px-4 py-3.5 font-medium">{k.name}</td>
                      <td className="px-4 py-3.5 font-mono text-[12px] text-zinc-600">{k.prefix}</td>
                      <td className="px-4 py-3.5 text-[12px] text-zinc-600">{k.mode}</td>
                      <td className="px-4 py-3.5 font-mono text-[12px]">
                        ₹{k.spend_inr.toFixed(2)} / ₹{k.limit_inr.toFixed(0)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <button
                          onClick={() => handleDeleteKey(k.id)}
                          className="rounded p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-red-600"
                          title="Revoke key"
                        >
                          <HugeiconsIcon icon={Delete02Icon} size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* WALLET & UPI TAB */}
        {tab === 'wallet' && (
          <div className="grid gap-5 md:grid-cols-2">
            <div className="glass-panel rounded-2xl p-5">
              <p className="text-[12px] font-medium text-zinc-500">Prepaid Credits Balance</p>
              <p className="mt-1 font-mono text-3xl font-semibold tracking-tight">{balanceDisplay}</p>
              <p className="mt-1 text-[12px] text-zinc-500">
                Zero monthly fee. Only pay for what you use with GST-compliant receipts.
              </p>

              <div className="mt-5">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                  Select or Enter Amount (Minimum ₹50)
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {[50, 200, 500, 1000].map((amt) => (
                    <button
                      key={amt}
                      onClick={() => setTopupAmount(amt)}
                      className={`rounded-md border py-2 font-mono text-[13px] font-medium transition ${
                        topupAmount === amt
                          ? 'border-[#09090B] bg-[#09090B] text-white'
                          : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                      }`}
                    >
                      ₹{amt}
                    </button>
                  ))}
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  <span className="font-mono text-[13px] text-zinc-500">₹</span>
                  <input
                    type="number"
                    min={50}
                    value={topupAmount}
                    onChange={(e) => setTopupAmount(Math.max(0, Number(e.target.value)))}
                    className="h-9 w-full rounded-md border border-zinc-200 bg-white px-3 font-mono text-[13px] outline-none focus:border-zinc-400"
                    placeholder="Enter amount (min ₹50)"
                  />
                </div>
                {!isValidTopup && (
                  <p className="mt-1.5 text-[11px] font-medium text-red-600">Minimum top-up amount is ₹50.</p>
                )}
              </div>

              {/* Razorpay Fee Calculation Breakdown */}
              <div className="mt-4 space-y-1.5 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-[12px]">
                <div className="flex justify-between">
                  <span className="text-zinc-600">Wallet Credits Added</span>
                  <span className="font-mono font-medium">₹{isValidTopup ? topupAmount.toFixed(2) : '0.00'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-600">Razorpay Gateway Fee (2%)</span>
                  <span className="font-mono">₹{razorpayFee.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-600">GST on Fee (18%)</span>
                  <span className="font-mono">₹{razorpayGst.toFixed(2)}</span>
                </div>
                <div className="flex justify-between border-t border-zinc-200 pt-1.5 font-semibold text-slate-900">
                  <span>Total Payable</span>
                  <span className="font-mono">₹{totalPayable.toFixed(2)}</span>
                </div>
              </div>

              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <button
                  disabled={!isValidTopup}
                  onClick={() => handleTopup('UPI (GPay / PhonePe)')}
                  className="flex-1 rounded-md bg-[#09090B] py-2.5 text-[13px] font-medium text-white hover:bg-zinc-800 disabled:opacity-40"
                >
                  Pay ₹{totalPayable.toFixed(2)} via UPI
                </button>
                <button
                  disabled={!isValidTopup}
                  onClick={() => handleTopup('Razorpay / Card')}
                  className="flex-1 rounded-md border border-zinc-200 bg-white py-2.5 text-[13px] font-medium text-[#09090B] hover:bg-zinc-50 disabled:opacity-40"
                >
                  Card / Razorpay
                </button>
              </div>

              {topupNotice && (
                <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-800">
                  {topupNotice}
                </div>
              )}
            </div>

            <div className="glass-panel rounded-2xl p-5">
              <div className="mb-3 flex items-center gap-2">
                <HugeiconsIcon icon={ShieldKeyIcon} size={16} strokeWidth={1.8} />
                <h2 className="text-[14px] font-semibold">India-First Billing</h2>
              </div>
              <ul className="space-y-3 text-[13px] text-zinc-600">
                <li className="flex gap-2.5">
                  <span className="mt-0.5 text-emerald-600">
                    <HugeiconsIcon icon={CheckmarkBadge01Icon} size={15} />
                  </span>
                  <span>
                    <strong className="text-[#09090B]">UPI Auto-Topup & INR Pricing:</strong> No forex markup or
                    international card rejections.
                  </span>
                </li>
                <li className="flex gap-2.5">
                  <span className="mt-0.5 text-emerald-600">
                    <HugeiconsIcon icon={CheckmarkBadge01Icon} size={15} />
                  </span>
                  <span>
                    <strong className="text-[#09090B]">GST-Ready Invoices:</strong> Clean monthly summaries ready for
                    Indian startups & freelancers.
                  </span>
                </li>
                <li className="flex gap-2.5">
                  <span className="mt-0.5 text-emerald-600">
                    <HugeiconsIcon icon={CheckmarkBadge01Icon} size={15} />
                  </span>
                  <span>
                    <strong className="text-[#09090B]">Flexible Access:</strong> Start free with managed tiers or bring
                    your own provider keys anytime.
                  </span>
                </li>
              </ul>
            </div>
          </div>
        )}

        {/* SIGNED RECEIPTS TAB */}
        {tab === 'receipts' && (
          <div className="glass-panel overflow-x-auto rounded-2xl">
            <table className="w-full min-w-[680px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/70 text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                  <th className="px-4 py-3">Receipt ID</th>
                  <th className="px-4 py-3">Routed Model</th>
                  <th className="px-4 py-3">Cache</th>
                  <th className="px-4 py-3">Cost</th>
                  <th className="px-4 py-3">Saved</th>
                  <th className="px-4 py-3">SHA-256 Proof</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {receipts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-zinc-500">
                      No receipts yet. Run a request in the Smart Router tab to generate one.
                    </td>
                  </tr>
                ) : (
                  receipts.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-3 font-mono text-[12px]">{r.id}</td>
                      <td className="px-4 py-3 font-mono text-[12px] text-zinc-700">{r.routed_model}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                            r.cache_hit ? 'bg-emerald-50 text-emerald-700' : 'bg-zinc-100 text-zinc-600'
                          }`}
                        >
                          {r.cache_hit ? 'HIT' : 'MISS'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[12px]">{formatMoney(r.cost_usd, currency, 5)}</td>
                      <td className="px-4 py-3 font-mono text-[12px] font-medium text-emerald-700">
                        {currency === 'INR' ? `₹${r.saved_inr.toFixed(4)}` : `$${(r.saved_inr / USD_TO_INR).toFixed(5)}`}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-zinc-500">{r.signature.slice(0, 18)}…</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {/* Frosted Glass Sign In / Sign Up Modal */}
      {authOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4 backdrop-blur-sm"
          onClick={() => setAuthOpen(false)}
        >
          <div
            className="glass-panel w-full max-w-md rounded-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <svg width="24" height="24" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className="rounded-md">
                  <rect width="32" height="32" fill="#0F172A" />
                  <rect x="7" y="20" width="18" height="4" fill="#FFFFFF" />
                  <path d="M7 16L16 8L25 16H19L16 13L13 16H7Z" fill="#FF4D00" />
                </svg>
                <h2 className="text-[16px] font-semibold text-slate-900">
                  {authMode === 'signin' ? 'Sign in to routebase.' : 'Create your account'}
                </h2>
              </div>
              <button onClick={() => setAuthOpen(false)} className="text-sm text-slate-400 hover:text-slate-700">
                ✕
              </button>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-slate-900/10 bg-white/60 p-1 text-[12px] font-medium">
              <button
                type="button"
                onClick={() => setAuthMode('signin')}
                className={`rounded-lg py-1.5 transition ${authMode === 'signin' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('signup')}
                className={`rounded-lg py-1.5 transition ${authMode === 'signup' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              >
                Sign Up
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              {authMode === 'signup' && (
                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    placeholder="Salman Samad"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white/90 px-3 text-[13px] outline-none focus:border-slate-400"
                  />
                </div>
              )}
              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white/90 px-3 text-[13px] outline-none focus:border-slate-400"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white/90 px-3 text-[13px] outline-none focus:border-slate-400"
                />
              </div>
              {authError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">
                  {authError}
                </p>
              )}
              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-xl bg-slate-900 py-2.5 text-[13px] font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
              >
                {authBusy ? 'Please wait...' : authMode === 'signin' ? 'Sign In →' : 'Create Free Account →'}
              </button>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 text-[13px] font-medium text-slate-800 transition hover:bg-slate-50"
              >
                Continue with Google
              </button>
            </form>
          </div>
        </div>
      )}

      <footer className="glass-nav mt-16 border-b-0 border-t border-slate-900/5 py-10 text-slate-600">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 text-[12px] sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-2.5 text-slate-900">
            <svg width="22" height="22" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className="rounded-md">
              <rect width="32" height="32" fill="#0F172A" />
              <rect x="7" y="20" width="18" height="4" fill="#FFFFFF" />
              <path d="M7 16L16 8L25 16H19L16 13L13 16H7Z" fill="#FF4D00" />
            </svg>
            <span className="text-[15px] font-bold tracking-tight" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
              routebase<span className="text-[#FF4D00]">.</span>
            </span>
          </div>
          <div className="flex flex-wrap gap-6 text-[12px]">
            <span>Models</span>
            <span>Smart Router</span>
            <span>PQC-Ready Security</span>
            <span>UPI & GST Ready</span>
            <span className="font-medium text-emerald-700">All Systems Operational</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
