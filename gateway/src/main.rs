use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{delete, get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

const USD_TO_INR: f64 = 84.5;

#[derive(Clone, Serialize, Deserialize)]
struct ModelInfo {
    id: String,
    name: String,
    provider: String,
    region: String,
    context_length: u32,
    input_usd_per_m: f64,
    output_usd_per_m: f64,
    latency_ms: u32,
    tier: String,
    tags: Vec<String>,
    free_tier: bool,
}

#[derive(Clone, Serialize, Deserialize)]
struct ApiKeyRecord {
    id: String,
    name: String,
    prefix: String,
    created_at: String,
    spend_inr: f64,
    limit_inr: f64,
    mode: String,
}

#[derive(Clone, Serialize, Deserialize)]
struct UsageReceipt {
    id: String,
    timestamp: u64,
    requested_model: String,
    routed_model: String,
    cache_hit: bool,
    prompt_tokens: u32,
    completion_tokens: u32,
    cost_usd: f64,
    cost_inr: f64,
    baseline_usd: f64,
    saved_inr: f64,
    latency_ms: u64,
    signature: String,
    reason: String,
}

#[derive(Clone, Serialize, Deserialize)]
struct WalletState {
    balance_inr: f64,
    balance_usd: f64,
    total_saved_inr: f64,
    total_requests: u64,
    cache_hits: u64,
    gst_ready: bool,
}

struct AppState {
    models: Vec<ModelInfo>,
    keys: Mutex<Vec<ApiKeyRecord>>,
    receipts: Mutex<Vec<UsageReceipt>>,
    wallet: Mutex<WalletState>,
    cache: Mutex<HashMap<String, (String, String, u32)>>,
    http: reqwest::Client,
}

#[derive(Deserialize, Serialize, Clone)]
struct ChatMessage {
    role: String,
    content: String,
}

#[derive(Deserialize)]
struct ChatRequest {
    model: Option<String>,
    messages: Vec<ChatMessage>,
    #[serde(default)]
    use_cache: Option<bool>,
}

#[derive(Deserialize)]
struct CreateKeyRequest {
    name: String,
    limit_inr: Option<f64>,
    mode: Option<String>,
}

#[derive(Deserialize)]
struct TopupRequest {
    amount_inr: f64,
    method: Option<String>,
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn normalize_prompt(text: &str) -> String {
    text.trim()
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn sign_receipt(payload: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(payload.as_bytes());
    hex::encode(hasher.finalize())
}

fn classify_and_route(prompt: &str, models: &[ModelInfo]) -> (ModelInfo, String) {
    let lower = prompt.to_lowercase();
    let word_count = prompt.split_whitespace().count();

    let is_indic = ["hindi", "tamil", "telugu", "bengali", "marathi", "kannada", "malayalam", "gujarati", "upi", "gst", "india", "indian"]
        .iter()
        .any(|k| lower.contains(k));

    let is_code_or_hard = ["rust", "code", "debug", "algorithm", "proof", "architecture", "sql", "typescript", "theorem", "deadlock", "security", "audit"]
        .iter()
        .any(|k| lower.contains(k))
        || word_count > 60;

    if is_indic {
        if let Some(m) = models.iter().find(|m| m.id == "sarvam/sarvam-2b-indic") {
            return (m.clone(), "Detected Indic/India-specific context -> routed to low-cost Indic model".into());
        }
    }

    if is_code_or_hard {
        if let Some(m) = models.iter().find(|m| m.id == "deepseek/deepseek-r1") {
            return (m.clone(), "High reasoning/code complexity detected -> routed to DeepSeek R1".into());
        }
    }

    if let Some(m) = models.iter().find(|m| m.id == "groq/llama-3.3-70b") {
        return (m.clone(), "Lightweight/general prompt -> routed to ultra-fast Llama 3.3 70B (free tier)".into());
    }

    (models[0].clone(), "Default routing".into())
}

fn seed_models() -> Vec<ModelInfo> {
    vec![
        ModelInfo {
            id: "auto/smart".into(),
            name: "Vayu Smart Auto-Router".into(),
            provider: "VayuRouter".into(),
            region: "IN / Global".into(),
            context_length: 128_000,
            input_usd_per_m: 0.12,
            output_usd_per_m: 0.35,
            latency_ms: 190,
            tier: "Router".into(),
            tags: vec!["Auto-Route".into(), "Save 65%".into()],
            free_tier: true,
        },
        ModelInfo {
            id: "sarvam/sarvam-2b-indic".into(),
            name: "Sarvam 2B Indic".into(),
            provider: "Sarvam AI".into(),
            region: "Mumbai (ap-south-1)".into(),
            context_length: 32_000,
            input_usd_per_m: 0.05,
            output_usd_per_m: 0.10,
            latency_ms: 140,
            tier: "Indic".into(),
            tags: vec!["10 Indian Langs".into(), "Data Residency IN".into()],
            free_tier: true,
        },
        ModelInfo {
            id: "groq/llama-3.3-70b".into(),
            name: "Llama 3.3 70B Versatile".into(),
            provider: "Groq".into(),
            region: "Global Edge".into(),
            context_length: 128_000,
            input_usd_per_m: 0.0,
            output_usd_per_m: 0.0,
            latency_ms: 120,
            tier: "Free".into(),
            tags: vec!["Free Tier".into(), "Ultra Fast".into()],
            free_tier: true,
        },
        ModelInfo {
            id: "google/gemini-2.5-flash".into(),
            name: "Gemini 2.5 Flash".into(),
            provider: "Google".into(),
            region: "Global / Mumbai".into(),
            context_length: 1_000_000,
            input_usd_per_m: 0.15,
            output_usd_per_m: 0.60,
            latency_ms: 210,
            tier: "Fast".into(),
            tags: vec!["1M Context".into(), "Multimodal".into()],
            free_tier: true,
        },
        ModelInfo {
            id: "deepseek/deepseek-r1".into(),
            name: "DeepSeek R1".into(),
            provider: "DeepSeek".into(),
            region: "Global".into(),
            context_length: 64_000,
            input_usd_per_m: 0.55,
            output_usd_per_m: 2.19,
            latency_ms: 420,
            tier: "Reasoning".into(),
            tags: vec!["Open Weights".into(), "Coding".into()],
            free_tier: false,
        },
        ModelInfo {
            id: "anthropic/claude-3.7-sonnet".into(),
            name: "Claude 3.7 Sonnet".into(),
            provider: "Anthropic".into(),
            region: "US / Global".into(),
            context_length: 200_000,
            input_usd_per_m: 3.00,
            output_usd_per_m: 15.00,
            latency_ms: 680,
            tier: "Frontier".into(),
            tags: vec!["Best Coding".into(), "Reasoning".into()],
            free_tier: false,
        },
        ModelInfo {
            id: "openai/gpt-4.1".into(),
            name: "GPT-4.1".into(),
            provider: "OpenAI".into(),
            region: "US / Global".into(),
            context_length: 1_000_000,
            input_usd_per_m: 2.00,
            output_usd_per_m: 8.00,
            latency_ms: 540,
            tier: "Frontier".into(),
            tags: vec!["Tool Use".into(), "1M Context".into()],
            free_tier: false,
        },
    ]
}

async fn health() -> impl IntoResponse {
    Json(serde_json::json!({
        "status": "ok",
        "engine": "vayu-gateway-rust",
        "version": "0.1.0",
        "features": ["semantic-auto-router", "response-cache", "sha256-receipts", "upi-inr-billing"]
    }))
}

async fn list_models(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(serde_json::json!({
        "object": "list",
        "data": state.models,
    }))
}

async fn get_wallet(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let wallet = state.wallet.lock().unwrap().clone();
    Json(wallet)
}

async fn topup_wallet(
    State(state): State<Arc<AppState>>,
    Json(req): Json<TopupRequest>,
) -> impl IntoResponse {
    let amount = req.amount_inr.max(0.0);
    let mut wallet = state.wallet.lock().unwrap();
    wallet.balance_inr += amount;
    wallet.balance_usd = wallet.balance_inr / USD_TO_INR;
    Json(serde_json::json!({
        "ok": true,
        "method": req.method.unwrap_or_else(|| "UPI".into()),
        "added_inr": amount,
        "wallet": *wallet,
    }))
}

async fn list_keys(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let keys = state.keys.lock().unwrap().clone();
    Json(serde_json::json!({ "keys": keys }))
}

async fn create_key(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreateKeyRequest>,
) -> impl IntoResponse {
    let raw_id = Uuid::new_v4().to_string();
    let short = &raw_id[..8];
    let full_secret = format!("sk-vayu-{}", raw_id.replace('-', ""));
    let record = ApiKeyRecord {
        id: raw_id.clone(),
        name: req.name,
        prefix: format!("sk-vayu-{}...", short),
        created_at: "Just now".into(),
        spend_inr: 0.0,
        limit_inr: req.limit_inr.unwrap_or(500.0),
        mode: req.mode.unwrap_or_else(|| "Managed + Auto-Route".into()),
    };
    state.keys.lock().unwrap().insert(0, record.clone());
    (
        StatusCode::CREATED,
        Json(serde_json::json!({ "key": record, "secret": full_secret })),
    )
}

async fn delete_key(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let mut keys = state.keys.lock().unwrap();
    keys.retain(|k| k.id != id);
    Json(serde_json::json!({ "ok": true, "deleted": id }))
}

async fn list_receipts(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let receipts = state.receipts.lock().unwrap().clone();
    Json(serde_json::json!({ "receipts": receipts }))
}

async fn forward_upstream(
    http: &reqwest::Client,
    routed_model: &str,
    messages: &[ChatMessage],
    headers: &HeaderMap,
) -> Result<(String, u32, u32), String> {
    let byok = headers
        .get("x-provider-key")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let (url, api_key, upstream_model) = if routed_model.starts_with("groq/") {
        let key = byok.or_else(|| std::env::var("GROQ_API_KEY").ok());
        ("https://api.groq.com/openai/v1/chat/completions", key, "llama-3.3-70b-versatile")
    } else if routed_model.starts_with("google/") {
        let key = byok.or_else(|| std::env::var("GEMINI_API_KEY").ok());
        (
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
            key,
            "gemini-2.0-flash",
        )
    } else if routed_model.starts_with("openai/") {
        let key = byok.or_else(|| std::env::var("OPENAI_API_KEY").ok());
        ("https://api.openai.com/v1/chat/completions", key, "gpt-4.1")
    } else {
        let key = byok
            .or_else(|| std::env::var("OPENROUTER_API_KEY").ok())
            .or_else(|| std::env::var("GROQ_API_KEY").ok());
        ("https://openrouter.ai/api/v1/chat/completions", key, routed_model)
    };

    let Some(token) = api_key else {
        return Err(format!(
            "No live API key configured for {}. Set GROQ_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY, or OPENAI_API_KEY in gateway env, or pass x-provider-key header (BYOK).",
            routed_model
        ));
    };

    let payload = serde_json::json!({
        "model": upstream_model,
        "messages": messages,
    });

    let res = http
        .post(url)
        .bearer_auth(token)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Upstream network error: {}", e))?;

    if !res.status().is_success() {
        let status = res.status();
        let body = res.text().await.unwrap_or_default();
        return Err(format!("Upstream returned {}: {}", status, body));
    }

    let json: serde_json::Value = res
        .json()
        .await
        .map_err(|e| format!("Invalid upstream JSON: {}", e))?;

    let text = json["choices"][0]["message"]["content"]
        .as_str()
        .unwrap_or("")
        .to_string();
    let p_tok = json["usage"]["prompt_tokens"].as_u64().unwrap_or(0) as u32;
    let c_tok = json["usage"]["completion_tokens"].as_u64().unwrap_or(0) as u32;

    Ok((text, p_tok, c_tok))
}

async fn chat_completions(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<ChatRequest>,
) -> impl IntoResponse {
    let start = Instant::now();
    let requested = req.model.unwrap_or_else(|| "auto/smart".into());
    let user_prompt = req
        .messages
        .iter()
        .rev()
        .find(|m| m.role == "user")
        .map(|m| m.content.as_str())
        .unwrap_or("Hello");

    let use_cache = req.use_cache.unwrap_or(true);
    let cache_key = normalize_prompt(user_prompt);

    let (routed_model, reason) = if requested == "auto/smart" {
        classify_and_route(user_prompt, &state.models)
    } else {
        let found = state
            .models
            .iter()
            .find(|m| m.id == requested)
            .cloned()
            .unwrap_or_else(|| state.models[0].clone());
        (found, format!("Direct model selection: {}", requested))
    };

    let (answer, cache_hit, prompt_tokens, completion_tokens) = if use_cache {
        if let Some((cached_text, _cached_model, tokens)) = state.cache.lock().unwrap().get(&cache_key).cloned() {
            let p_tok = ((user_prompt.split_whitespace().count() as f64) * 1.35) as u32 + 8;
            (cached_text, true, p_tok, tokens)
        } else {
            match forward_upstream(&state.http, &routed_model.id, &req.messages, &headers).await {
                Ok((text, p_tok, c_tok)) => {
                    state
                        .cache
                        .lock()
                        .unwrap()
                        .insert(cache_key, (text.clone(), routed_model.id.clone(), c_tok));
                    (text, false, p_tok, c_tok)
                }
                Err(err) => {
                    return (
                        StatusCode::BAD_GATEWAY,
                        Json(serde_json::json!({
                            "error": { "message": err, "type": "upstream_configuration_error" }
                        })),
                    )
                        .into_response();
                }
            }
        }
    } else {
        match forward_upstream(&state.http, &routed_model.id, &req.messages, &headers).await {
            Ok((text, p_tok, c_tok)) => (text, false, p_tok, c_tok),
            Err(err) => {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(serde_json::json!({
                        "error": { "message": err, "type": "upstream_configuration_error" }
                    })),
                )
                    .into_response();
            }
        }
    };
    let baseline_usd = ((prompt_tokens as f64) * 3.0 + (completion_tokens as f64) * 15.0) / 1_000_000.0;
    let actual_usd = if cache_hit {
        0.00001
    } else {
        ((prompt_tokens as f64) * routed_model.input_usd_per_m
            + (completion_tokens as f64) * routed_model.output_usd_per_m)
            / 1_000_000.0
    };
    let saved_usd = (baseline_usd - actual_usd).max(0.0);
    let cost_inr = actual_usd * USD_TO_INR;
    let saved_inr = saved_usd * USD_TO_INR;
    let latency_ms = start.elapsed().as_millis() as u64 + if cache_hit { 6 } else { routed_model.latency_ms as u64 };
    let receipt_id = format!("rcpt_{}", &Uuid::new_v4().to_string()[..12]);
    let ts = now_unix();
    let payload = format!(
        "{}|{}|{}|{}|{}|{:.6}|{:.6}",
        receipt_id, ts, routed_model.id, prompt_tokens, completion_tokens, actual_usd, baseline_usd
    );
    let signature = sign_receipt(&payload);

    let receipt = UsageReceipt {
        id: receipt_id.clone(),
        timestamp: ts,
        requested_model: requested,
        routed_model: routed_model.id.clone(),
        cache_hit,
        prompt_tokens,
        completion_tokens,
        cost_usd: actual_usd,
        cost_inr,
        baseline_usd,
        saved_inr,
        latency_ms,
        signature,
        reason,
    };

    {
        let mut wallet = state.wallet.lock().unwrap();
        wallet.balance_inr = (wallet.balance_inr - cost_inr).max(0.0);
        wallet.balance_usd = wallet.balance_inr / USD_TO_INR;
        wallet.total_saved_inr += saved_inr;
        wallet.total_requests += 1;
        if cache_hit {
            wallet.cache_hits += 1;
        }
    }

    state.receipts.lock().unwrap().insert(0, receipt.clone());

    Json(serde_json::json!({
        "id": format!("chatcmpl-{}", receipt_id),
        "object": "chat.completion",
        "created": ts,
        "model": routed_model.id,
        "choices": [{
            "index": 0,
            "message": {
                "role": "assistant",
                "content": answer
            },
            "finish_reason": "stop"
        }],
        "usage": {
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens
        },
        "vayu_receipt": receipt
    }))
    .into_response()
}

#[tokio::main]
async fn main() {
    let state = Arc::new(AppState {
        models: seed_models(),
        keys: Mutex::new(vec![ApiKeyRecord {
            id: "demo-key-1".into(),
            name: "Production Web App".into(),
            prefix: "sk-vayu-9f2a8c...".into(),
            created_at: "Today".into(),
            spend_inr: 42.80,
            limit_inr: 2500.0,
            mode: "Managed + Auto-Route".into(),
        }]),
        receipts: Mutex::new(vec![]),
        wallet: Mutex::new(WalletState {
            balance_inr: 500.00,
            balance_usd: 500.00 / USD_TO_INR,
            total_saved_inr: 184.60,
            total_requests: 0,
            cache_hits: 0,
            gst_ready: true,
        }),
        cache: Mutex::new(HashMap::new()),
        http: reqwest::Client::new(),
    });

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/health", get(health))
        .route("/v1/models", get(list_models))
        .route("/v1/chat/completions", post(chat_completions))
        .route("/api/wallet", get(get_wallet))
        .route("/api/wallet/topup", post(topup_wallet))
        .route("/api/keys", get(list_keys).post(create_key))
        .route("/api/keys/:id", delete(delete_key))
        .route("/api/receipts", get(list_receipts))
        .with_state(state)
        .layer(cors);

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(8080);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    println!("VayuRouter Rust Gateway listening on http://{}", addr);
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
