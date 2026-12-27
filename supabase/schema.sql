-- RouteBase Supabase Postgres Schema
-- Paste into Supabase Dashboard -> SQL Editor -> Run

-- 1. User Wallets (INR balance + lifetime savings)
create table if not exists public.wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance_inr numeric(12,4) not null default 0,
  total_saved_inr numeric(12,4) not null default 0,
  total_requests bigint not null default 0,
  cache_hits bigint not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.wallets enable row level security;

create policy "Users can view own wallet"
  on public.wallets for select
  using (auth.uid() = user_id);

-- 2. Hashed API Keys (never store raw secrets)
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  prefix text not null,
  key_hash text not null unique,
  spend_inr numeric(12,4) not null default 0,
  limit_inr numeric(12,2) not null default 500,
  revoked boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.api_keys enable row level security;

create policy "Users manage own API keys"
  on public.api_keys for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 3. Verifiable Usage Receipts (GST-ready + PQC digest column)
create table if not exists public.usage_receipts (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  requested_model text not null,
  routed_model text not null,
  cache_hit boolean not null default false,
  prompt_tokens integer not null default 0,
  completion_tokens integer not null default 0,
  cost_inr numeric(12,6) not null default 0,
  saved_inr numeric(12,6) not null default 0,
  latency_ms integer not null default 0,
  signature text not null,
  created_at timestamptz not null default now()
);

alter table public.usage_receipts enable row level security;

create policy "Users view own receipts"
  on public.usage_receipts for select
  using (auth.uid() = user_id);
