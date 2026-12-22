//! HTTP routes and the per-socket loop.
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use axum::extract::State;
use axum::extract::ws::{Message, Utf8Bytes, WebSocket, WebSocketUpgrade};
use axum::response::IntoResponse;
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
}

static NEXT_CONN: AtomicU64 = AtomicU64::new(1);

pub fn router(app: App, static_dir: PathBuf) -> Router {
    let index = static_dir.join("index.html");
    Router::new()
        .route("/health", get(health))
        .route("/ws", get(ws))
        .with_state(app)
        .layer(CorsLayer::permissive())
        .fallback_service(ServeDir::new(static_dir).precompressed_gzip().fallback(ServeFile::new(index)))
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

async fn ws(State(app): State<App>, up: WebSocketUpgrade) -> impl IntoResponse {
    up.max_message_size(MAX_MESSAGE).max_frame_size(MAX_MESSAGE).on_upgrade(move |s| socket(app, s))
}

async fn socket(app: App, ws: WebSocket) {
    let conn_id = NEXT_CONN.fetch_add(1, Ordering::Relaxed);
    let (mut sink, mut stream) = ws.split();
    let (tx, mut rx) = mpsc::channel::<Utf8Bytes>(OUTBOX_CAP);
    let writer = tokio::spawn(async move {
        let mut ping = tokio::time::interval(Duration::from_secs(15));
        loop {
            let msg = tokio::select! {
                m = rx.recv() => match m { Some(t) => Message::Text(t), None => break },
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
            match join(&app, conn_id, room_code, &auth_id, &name, out.clone()).await {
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
        None => app.rooms.create().map_err(fail)?,
    };
    let (reply, answer) = oneshot::channel();
    let gone = |_| fail(JoinError::NotFound);
    room.tx.send(RoomCmd::Join { id, conn_id, tx, reply }).await.map_err(|_| gone(()))?;
    let pid = answer.await.map_err(|_| gone(()))?.map_err(fail)?;
    Ok((room, pid))
}
