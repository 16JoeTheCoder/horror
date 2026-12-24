//! HTTP routes and the per-socket loop.
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use axum::extract::{ConnectInfo, Request, State};
use axum::extract::ws::{Message, Utf8Bytes, WebSocket, WebSocketUpgrade};
use axum::http::{Extensions, HeaderMap, HeaderValue, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use tokio::sync::{mpsc, oneshot};
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};

use crate::auth::{AuthAdapter, AuthError};
use crate::metrics;
use crate::protocol::{ClientMsg, ServerMsg};
use crate::room::{JoinError, OUTBOX_CAP, Outbox, RoomCmd, RoomHandle, RoomManager};

pub const MAX_MESSAGE: usize = 64 * 1024;
const JOIN_TIMEOUT: Duration = Duration::from_secs(120);
const IDLE_TIMEOUT: Duration = Duration::from_secs(45);
/// 30 inputs + 10 voice levels per second, plus bursts of ICE candidates.
const MSGS_PER_SEC: f64 = 120.0;
const MSG_BURST: f64 = 240.0;

#[derive(Clone)]
pub struct App {
    pub rooms: Arc<RoomManager>,
    pub auth: Arc<dyn AuthAdapter>,
    /// For the public: foreign pages are refused, and one address opens a few rooms at most.
    pub strict: bool,
}

static NEXT_CONN: AtomicU64 = AtomicU64::new(1);

pub fn router(app: App, static_dir: PathBuf) -> Router {
    let index = static_dir.join("index.html");
    Router::new()
        .route("/health", get(health))
        .route("/ws", get(ws))
        .with_state(app.clone())
        .layer(CorsLayer::permissive())
        // After the layer on purpose: no other page may call it.
        .merge(crate::admin::routes().with_state(app))
        .fallback_service(files(static_dir, index))
}

/// The built client, compressed ahead of time, and how long a browser may keep each file.
fn files(dir: PathBuf, index: PathBuf) -> Router {
    let serve = ServeDir::new(dir).precompressed_br().precompressed_gzip().fallback(ServeFile::new(index));
    Router::new().fallback_service(serve).layer(middleware::from_fn(cached))
}

async fn cached(req: Request, next: Next) -> Response {
    let path = req.uri().path().to_owned();
    let mut res = next.run(req).await;
    let kind = res.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
    if let Some(rule) = cache_control(&path, res.status(), kind) {
        res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static(rule));
    }
    res
}

/// For ever only what carries the hash of its content in its name, as Vite writes it: `/assets/<name>-<8>.<ext>`. Everything else may
/// change with a deploy and is asked about again. The page that answers for a missing file is never kept, and "not modified" says
/// nothing, so what the browser was told about the file stands.
fn cache_control(path: &str, status: StatusCode, kind: &str) -> Option<&'static str> {
    if status == StatusCode::NOT_MODIFIED {
        return None;
    }
    let stem = path.strip_prefix("/assets/").filter(|f| !f.contains('/')).and_then(|f| f.rsplit_once('.')).map(|f| f.0.as_bytes());
    let hashed = stem.is_some_and(|s| s.len() > 9 && s[s.len() - 9] == b'-' && s[s.len() - 8..].iter().all(|c| c.is_ascii_alphanumeric() || *c == b'_' || *c == b'-'));
    Some(if hashed && status.is_success() && !kind.starts_with("text/html") { "public, max-age=31536000, immutable" } else { "no-cache" })
}

async fn health(State(app): State<App>) -> impl IntoResponse {
    let (rooms, players) = app.rooms.stats();
    let t = &metrics::TICKS;
    Json(serde_json::json!({
        "status": "ok", "rooms": rooms, "players": players,
        "rss_mb": metrics::rss_mb(), "ticks": t.count(),
        "tick_p50_ms": t.quantile_ms(0.5), "tick_p99_ms": t.quantile_ms(0.99), "tick_max_ms": t.max_ms(),
    }))
}

async fn ws(State(app): State<App>, headers: HeaderMap, ext: Extensions, up: WebSocketUpgrade) -> Response {
    if app.strict && !same_site(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let addr = if app.strict { address(&headers, ext.get::<ConnectInfo<SocketAddr>>().map(|c| c.0.ip())) } else { None };
    up.max_message_size(MAX_MESSAGE).max_frame_size(MAX_MESSAGE).on_upgrade(move |s| socket(app, addr, s))
}

/// Only pages of this server may open a socket. Programs without an `Origin` may too: they have nobody's login to abuse.
pub(crate) fn same_site(h: &HeaderMap) -> bool {
    let text = |k: &str| h.get(k).and_then(|v| v.to_str().ok());
    let Some(origin) = text("origin") else { return true };
    let Some((_, site)) = origin.split_once("://") else { return false };
    text("host") == Some(site) || text("x-forwarded-host") == Some(site)
}

/// Who is asking. Behind the proxy that is the last address it added itself; whatever stands before it can be made up.
/// None = cannot be told apart from the others behind a proxy that says nothing.
fn address(h: &HeaderMap, peer: Option<IpAddr>) -> Option<IpAddr> {
    let peer = peer?;
    let near = match peer {
        IpAddr::V4(a) => a.is_loopback() || a.is_private(),
        IpAddr::V6(a) => a.is_loopback() || a.is_unique_local(),
    };
    if !near {
        return Some(peer);
    }
    h.get_all("x-forwarded-for").iter().next_back()?.to_str().ok()?.rsplit(',').next()?.trim().parse().ok()
}

async fn socket(app: App, addr: Option<IpAddr>, ws: WebSocket) {
    let conn_id = NEXT_CONN.fetch_add(1, Ordering::Relaxed);
    let (mut sink, mut stream) = ws.split();
    let (tx, mut rx) = mpsc::channel::<Utf8Bytes>(OUTBOX_CAP);
    let writer = tokio::spawn(async move {
        let mut ping = tokio::time::interval(Duration::from_secs(15));
        loop {
            let msg = tokio::select! {
                m = rx.recv() => match m { Some(t) => crate::cue::message(t), None => break },
                _ = ping.tick() => Message::Ping(Default::default()),
            };
            if sink.send(msg).await.is_err() {
                return;
            }
        }
        // The room dropped us (replaced or too slow).
        let _ = sink.close().await;
    });

    // Once joined, the room owns the only sender: when it lets go, the writer closes the socket.
    let mut tx = Some(tx);
    let mut joined: Option<(RoomHandle, u32)> = None;
    let (mut tokens, mut last) = (MSG_BURST, Instant::now());
    loop {
        let wait = if joined.is_some() { IDLE_TIMEOUT } else { JOIN_TIMEOUT };
        let Ok(Some(Ok(frame))) = tokio::time::timeout(wait, stream.next()).await else { break };
        let text = match frame {
            Message::Text(t) => t,
            Message::Close(_) => break,
            _ => continue,
        };
        let now = Instant::now();
        tokens = (tokens + now.duration_since(last).as_secs_f64() * MSGS_PER_SEC).min(MSG_BURST);
        last = now;
        if tokens < 1.0 {
            continue;
        }
        tokens -= 1.0;
        let Ok(msg) = serde_json::from_str::<ClientMsg>(&text) else {
            tracing::debug!(conn_id, "unparseable message");
            continue;
        };
        if let Some((room, pid)) = &joined {
            if room.tx.send(RoomCmd::Msg { pid: *pid, conn_id, msg }).await.is_err() {
                break;
            }
        } else if let (ClientMsg::JoinRoom { room_code, auth_id, name }, Some(out)) = (msg, tx.clone()) {
            match join(&app, addr, conn_id, room_code, &auth_id, &name, out.clone()).await {
                Ok(j) => {
                    joined = Some(j);
                    tx = None;
                }
                // The socket stays open so the player can fix the code and retry.
                Err((code, message)) => {
                    let _ = out.try_send(ServerMsg::Error { code, message }.json().into());
                }
            }
        }
    }
    if let Some((room, pid)) = joined {
        let _ = room.tx.send(RoomCmd::Leave { pid, conn_id }).await;
    }
    drop(tx);
    let _ = tokio::time::timeout(Duration::from_secs(2), writer).await;
}

async fn join(
    app: &App,
    addr: Option<IpAddr>,
    conn_id: u64,
    code: Option<String>,
    auth_id: &str,
    name: &str,
    tx: Outbox,
) -> Result<(RoomHandle, u32), (&'static str, &'static str)> {
    let id = app.auth.verify(auth_id, name).map_err(|e| match e {
        AuthError::BadCredential => ("bad_auth", "Your player id is invalid. Reload the page."),
        AuthError::BadName => ("bad_name", "Enter a display name."),
    })?;
    let fail = |e: JoinError| (e.code(), e.message());
    let room = match code.filter(|c| !c.trim().is_empty()) {
        Some(c) => app.rooms.find(&c).ok_or_else(|| fail(JoinError::NotFound))?,
        None => app.rooms.create(addr).map_err(fail)?,
    };
    let (reply, answer) = oneshot::channel();
    let gone = |_| fail(JoinError::NotFound);
    let profile = match &app.rooms.store {
        Some(s) => Box::new(s.load(&id.auth_id).await),
        None => Default::default(),
    };
    room.tx.send(RoomCmd::Join { id, profile, conn_id, tx, reply }).await.map_err(|_| gone(()))?;
    let pid = answer.await.map_err(|_| gone(()))?.map_err(fail)?;
    Ok((room, pid))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn head(list: &[(&'static str, &'static str)]) -> HeaderMap {
        list.iter().map(|(k, v)| (axum::http::HeaderName::from_static(k), v.parse().unwrap())).collect()
    }

    #[test]
    fn a_foreign_page_is_refused_and_ours_is_not() {
        assert!(same_site(&head(&[("origin", "https://game.example"), ("host", "game.example")])));
        assert!(same_site(&head(&[("origin", "https://game.example"), ("host", "127.0.0.1:2567"), ("x-forwarded-host", "game.example")])));
        assert!(same_site(&head(&[("host", "game.example")])));
        assert!(!same_site(&head(&[("origin", "https://evil.example"), ("host", "game.example")])));
        assert!(!same_site(&head(&[("origin", "null"), ("host", "game.example")])));
    }

    #[test]
    fn an_address_behind_the_proxy_cannot_be_made_up() {
        let h = head(&[("x-forwarded-for", "1.1.1.1, 203.0.113.7")]);
        let ip = |s: &str| Some(s.parse::<IpAddr>().unwrap());
        assert_eq!(address(&h, ip("172.18.0.1")), ip("203.0.113.7"));
        assert_eq!(address(&h, ip("198.51.100.4")), ip("198.51.100.4"), "from outside, the header means nothing");
        assert_eq!(address(&head(&[]), ip("127.0.0.1")), None);
    }

    #[test]
    fn only_a_hashed_file_is_kept_for_ever() {
        let (keep, ask) = (Some("public, max-age=31536000, immutable"), Some("no-cache"));
        let ok = StatusCode::OK;
        assert_eq!(cache_control("/assets/index-BgYH2_b-.js", ok, "text/javascript"), keep);
        assert_eq!(cache_control("/assets/barlow-condensed-latin-500-normal-HIEiP5Ov.woff", ok, "font/woff"), keep);
        assert_eq!(cache_control("/assets/index-x1234567.js", ok, "text/html"), ask, "the page answering for a file that is gone");
        assert_eq!(cache_control("/assets/index-BgYH2mbd.js", StatusCode::NOT_FOUND, ""), ask);
        assert_eq!(cache_control("/assets/index-BgYH2mbd.js", StatusCode::NOT_MODIFIED, ""), None);
        for path in ["/", "/index.html", "/assets/world/door.glb", "/assets/characters/nurse-BgYH2mbd.glb", "/assets/logo.png", "/other-BgYH2mbd.js"] {
            assert_eq!(cache_control(path, ok, "application/octet-stream"), ask, "{path}");
        }
    }
}
