//! The meter dashboard's server: the page (web/), the meter sources, the saved dashboards, and a
//! WebSocket relay per source.
//!
//! - **Sources:** the devices of the NMOS registry that advertise a meter feed
//!   (`urn:x-mxl:control:meter/v1`, mxl-audio-meter), and the fixed ones of `DASH_SOURCES`.
//! - **Relay** `/ws/source/{id}`: one upstream connection per browser connection, frames passed as
//!   they are. The browser reaches meters it could not reach itself (another network, the VPN),
//!   and each browser connection keeps its own WATCHes at the meter, released when it closes.
//! - **Dashboards** `/api/dashboards[/{name}]`: JSON documents in `DASH_DATA`, shared by everyone
//!   who opens the page.
//!
//! Settings (environment):
//! - `DASH_PORT` (5310), `DASH_REGISTRY` (Query API base, e.g. `http://172.30.3.201`; empty: none),
//! - `DASH_SOURCES` (`label=ws://host:port/ws;...`), `DASH_DATA` (`./data`), `DASH_WEB` (`./web`).

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::{Message as AMessage, WebSocket, WebSocketUpgrade};
use axum::extract::{Path as UrlPath, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use serde_json::{json, Value};
use tokio::sync::RwLock;
use tokio_tungstenite::tungstenite::Message as TMessage;

const METER_CONTROL: &str = "urn:x-mxl:control:meter/v1";

#[derive(Clone, Debug, Serialize)]
struct Source {
    id: String,
    label: String,
    url: String,
    /// "registry" or "config"
    origin: &'static str,
}

struct AppState {
    sources: RwLock<Vec<Source>>,
    fixed: Vec<Source>,
    registry: Option<String>,
    data: PathBuf,
    http: reqwest::Client,
}

type S = Arc<AppState>;

fn env(key: &str, default: &str) -> String {
    std::env::var(key).ok().filter(|v| !v.trim().is_empty()).unwrap_or_else(|| default.to_string())
}

fn slug(s: &str) -> String {
    s.chars().map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' }).collect::<String>().trim_matches('-').to_string()
}

fn fixed_sources(spec: &str) -> Vec<Source> {
    spec.split(';')
        .filter_map(|item| {
            let (label, url) = item.trim().split_once('=')?;
            Some(Source { id: format!("cfg-{}", slug(label)), label: label.trim().into(), url: url.trim().into(), origin: "config" })
        })
        .collect()
}

/// The registry's meter devices.
async fn discover(http: &reqwest::Client, registry: &str) -> anyhow::Result<Vec<Source>> {
    let url = format!("{}/x-nmos/query/v1.3/devices?paging.limit=1000", registry.trim_end_matches('/'));
    let devices: Vec<Value> = http.get(url).timeout(Duration::from_secs(3)).send().await?.error_for_status()?.json().await?;
    Ok(devices
        .iter()
        .filter_map(|d| {
            let href = d["controls"].as_array()?.iter().find(|c| c["type"] == METER_CONTROL)?["href"].as_str()?.to_string();
            Some(Source { id: d["id"].as_str()?.to_string(), label: d["label"].as_str().unwrap_or("meter").to_string(), url: href, origin: "registry" })
        })
        .collect())
}

async fn refresh(state: &AppState) {
    let mut all = state.fixed.clone();
    if let Some(reg) = &state.registry {
        match discover(&state.http, reg).await {
            Ok(found) => all.extend(found),
            Err(e) => {
                tracing::warn!(error = %e, "registry not readable: keeping the sources known");
                let known = state.sources.read().await;
                all.extend(known.iter().filter(|s| s.origin == "registry").cloned());
            }
        }
    }
    all.sort_by(|a, b| a.label.cmp(&b.label));
    *state.sources.write().await = all;
}

async fn sources(State(state): State<S>) -> Json<Vec<Source>> {
    Json(state.sources.read().await.clone())
}

// ── dashboards ──

fn valid_name(name: &str) -> bool {
    !name.is_empty() && name.len() <= 64 && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn dashboard_path(data: &Path, name: &str) -> PathBuf {
    data.join(format!("{name}.json"))
}

async fn list_dashboards(State(state): State<S>) -> Response {
    let mut out = Vec::new();
    if let Ok(mut dir) = tokio::fs::read_dir(&state.data).await {
        while let Ok(Some(e)) = dir.next_entry().await {
            let name = e.file_name().to_string_lossy().to_string();
            let Some(name) = name.strip_suffix(".json") else { continue };
            let doc: Value = tokio::fs::read_to_string(e.path()).await.ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
            out.push(json!({ "name": name, "title": doc["title"].as_str().unwrap_or(name), "widgets": doc["widgets"].as_array().map_or(0, Vec::len) }));
        }
    }
    out.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
    Json(out).into_response()
}

async fn get_dashboard(State(state): State<S>, UrlPath(name): UrlPath<String>) -> Response {
    if !valid_name(&name) {
        return (StatusCode::BAD_REQUEST, "bad name").into_response();
    }
    match tokio::fs::read_to_string(dashboard_path(&state.data, &name)).await {
        Ok(text) => ([(axum::http::header::CONTENT_TYPE, "application/json")], text).into_response(),
        Err(_) => (StatusCode::NOT_FOUND, "no such dashboard").into_response(),
    }
}

async fn put_dashboard(State(state): State<S>, UrlPath(name): UrlPath<String>, Json(doc): Json<Value>) -> Response {
    if !valid_name(&name) || !doc.is_object() {
        return (StatusCode::BAD_REQUEST, "a name of letters, digits, - and _, and a JSON object").into_response();
    }
    let text = serde_json::to_string_pretty(&doc).unwrap_or_default();
    if text.len() > 1 << 20 {
        return (StatusCode::PAYLOAD_TOO_LARGE, "a dashboard is at most 1 MB").into_response();
    }
    let path = dashboard_path(&state.data, &name);
    let tmp = path.with_extension("json.tmp");
    let saved = async {
        tokio::fs::create_dir_all(&state.data).await?;
        let mut f = tokio::fs::File::create(&tmp).await?;
        tokio::io::AsyncWriteExt::write_all(&mut f, text.as_bytes()).await?;
        f.sync_all().await?;
        tokio::fs::rename(&tmp, &path).await
    }
    .await;
    match saved {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}

async fn delete_dashboard(State(state): State<S>, UrlPath(name): UrlPath<String>) -> Response {
    if !valid_name(&name) {
        return (StatusCode::BAD_REQUEST, "bad name").into_response();
    }
    match tokio::fs::remove_file(dashboard_path(&state.data, &name)).await {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(_) => (StatusCode::NOT_FOUND, "no such dashboard").into_response(),
    }
}

// ── relay ──

async fn relay(State(state): State<S>, UrlPath(id): UrlPath<String>, ws: WebSocketUpgrade) -> Response {
    let found = state.sources.read().await.iter().find(|s| s.id == id).cloned();
    let Some(source) = found else { return (StatusCode::NOT_FOUND, "no such source").into_response() };
    ws.on_upgrade(move |socket| pipe(socket, source))
}

async fn pipe(browser: WebSocket, source: Source) {
    let upstream = match tokio::time::timeout(Duration::from_secs(5), tokio_tungstenite::connect_async(&source.url)).await {
        Ok(Ok((u, _))) => u,
        Ok(Err(e)) => return refuse(browser, &source, &e.to_string()).await,
        Err(_) => return refuse(browser, &source, "no answer in 5 s").await,
    };
    let (mut up_tx, mut up_rx) = upstream.split();
    let (mut b_tx, mut b_rx) = browser.split();
    loop {
        tokio::select! {
            m = up_rx.next() => match m {
                Some(Ok(TMessage::Text(t))) => if b_tx.send(AMessage::Text(t)).await.is_err() { break },
                Some(Ok(TMessage::Close(_))) | None | Some(Err(_)) => break,
                Some(Ok(_)) => {}
            },
            m = b_rx.next() => match m {
                Some(Ok(AMessage::Text(t))) => if up_tx.send(TMessage::Text(t)).await.is_err() { break },
                Some(Ok(AMessage::Close(_))) | None | Some(Err(_)) => break,
                Some(Ok(_)) => {}
            },
        }
    }
    let _ = up_tx.send(TMessage::Close(None)).await;
    let _ = b_tx.send(AMessage::Close(None)).await;
}

/// Tells the page why, then closes.
async fn refuse(mut browser: WebSocket, source: &Source, why: &str) {
    tracing::warn!(source = %source.label, url = %source.url, why, "meter not reachable");
    let msg = json!({ "op": "ERROR", "id": null, "code": "unreachable", "message": format!("{} ({}): {why}", source.label, source.url) });
    let _ = browser.send(AMessage::Text(msg.to_string())).await;
    let _ = browser.send(AMessage::Close(None)).await;
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt().with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into())).init();
    let port: u16 = env("DASH_PORT", "5310").parse()?;
    let registry = Some(env("DASH_REGISTRY", "http://172.30.3.201")).filter(|r| r != "none");
    let web = PathBuf::from(env("DASH_WEB", "./web"));
    let state = Arc::new(AppState {
        sources: RwLock::new(Vec::new()),
        fixed: fixed_sources(&env("DASH_SOURCES", "")),
        registry,
        data: PathBuf::from(env("DASH_DATA", "./data")),
        http: reqwest::Client::new(),
    });
    refresh(&state).await;
    tracing::info!(sources = state.sources.read().await.len(), registry = ?state.registry, "sources");
    {
        let state = state.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(10)).await;
                refresh(&state).await;
            }
        });
    }
    let app = Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route("/api/sources", get(sources))
        .route("/api/dashboards", get(list_dashboards))
        .route("/api/dashboards/:name", get(get_dashboard).put(put_dashboard).delete(delete_dashboard))
        .route("/ws/source/:id", get(relay))
        .fallback_service(tower_http::services::ServeDir::new(&web).append_index_html_on_directories(true))
        .with_state(state);
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    tracing::info!(port, web = %web.display(), "listening");
    axum::serve(listener, app)
        .with_graceful_shutdown(async {
            let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("SIGTERM handler");
            tokio::select! { _ = term.recv() => {}, _ = tokio::signal::ctrl_c() => {} }
        })
        .await?;
    Ok(())
}
