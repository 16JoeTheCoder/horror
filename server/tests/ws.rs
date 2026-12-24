//! End to end over real sockets: two clients, lobby to roll to reconnect.
use std::sync::Arc;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use horror_server::auth::DevAuth;
use horror_server::net::{App, router};
use horror_server::room::RoomManager;
use serde_json::{Value, json};
use tokio::net::TcpStream;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async, tungstenite::Message};

struct Client {
    ws: WebSocketStream<MaybeTlsStream<TcpStream>>,
    id: u64,
    seq: u32,
    /// The players as told so far: a snapshot carries only what is new (`Told`).
    known: std::collections::HashMap<u64, serde_json::Map<String, Value>>,
}

impl Client {
    async fn connect(url: &str) -> Self {
        Client { ws: connect_async(url).await.unwrap().0, id: 0, seq: 0, known: Default::default() }
    }
    async fn send(&mut self, v: Value) {
        self.ws.send(Message::text(v.to_string())).await.unwrap();
    }
    async fn until(&mut self, what: &str, f: impl Fn(&Value) -> bool) -> Value {
        let find = async {
            loop {
                match self.ws.next().await {
                    Some(Ok(Message::Text(t))) => {
                        let mut v: Value = serde_json::from_str(&t).unwrap();
                        if v["type"] == "WorldInit" {
                            self.known.clear();
                        }
                        for p in v.get_mut("players").and_then(|p| p.as_array_mut()).into_iter().flatten() {
                            let Some(id) = p["id"].as_u64() else { continue };
                            let mut now = if p["w"] == 1 { Default::default() } else { self.known.remove(&id).unwrap_or_default() };
                            now.extend(p.as_object().unwrap().clone());
                            now.retain(|_, v| !v.is_null());
                            self.known.insert(id, now.clone());
                            *p = Value::Object(now);
                        }
                        if f(&v) {
                            return v;
                        }
                    }
                    Some(Ok(_)) => {}
                    other => panic!("socket ended waiting for {what}: {other:?}"),
                }
            }
        };
        tokio::time::timeout(Duration::from_secs(8), find).await.unwrap_or_else(|_| panic!("timed out: {what}"))
    }
    async fn join(&mut self, code: Option<&str>, auth: &str) -> Value {
        self.send(json!({ "type": "JoinRoom", "room_code": code, "auth_id": auth, "name": auth })).await;
        let w = self.until("WorldInit", |v| v["type"] == "WorldInit" || v["type"] == "Error").await;
        self.id = w["player_id"].as_u64().unwrap_or(0);
        w
    }
    /// Sends one input per snapshot received, i.e. at the server's own pace.
    async fn play(&mut self, ticks: usize, input: Value) -> Value {
        let mut last = Value::Null;
        for _ in 0..ticks {
            self.seq += 1;
            let mut f = input.clone();
            f["type"] = "InputFrame".into();
            f["seq"] = self.seq.into();
            self.send(f).await;
            let s = self.until("snapshot", |v| v["type"] == "Snapshot").await;
            last = me(&s, self.id);
        }
        last
    }
}

/// Zeros stay off the wire; the ones looked at here are put back, as shared/whole.ts does for everybody else.
fn me(s: &Value, id: u64) -> Value {
    let mut p = s["players"].as_array().unwrap().iter().find(|p| p["id"] == id).unwrap().clone();
    for (k, v) in [("char_id", json!(0)), ("roll_dir", json!(0)), ("connected", json!(false))] {
        p.as_object_mut().unwrap().entry(k).or_insert(v);
    }
    p
}

async fn serve() -> (String, String) {
    let app = App { rooms: RoomManager::new(true, 4, None), auth: Arc::new(DevAuth), strict: false };
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = l.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(l, router(app, "does-not-exist".into())).await.unwrap() });
    (format!("ws://{addr}/ws"), addr.to_string())
}

async fn health(addr: &str) -> Value {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut s = TcpStream::connect(addr).await.unwrap();
    s.write_all(b"GET /health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n").await.unwrap();
    let mut out = String::new();
    s.read_to_string(&mut out).await.unwrap();
    assert!(out.starts_with("HTTP/1.1 200"), "{out}");
    serde_json::from_str(out.split("\r\n\r\n").nth(1).unwrap()).unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn two_clients_lobby_match_move_crouch_roll_reconnect() {
    let (url, addr) = serve().await;
    let (mut a, mut b) = (Client::connect(&url).await, Client::connect(&url).await);

    let err = b.join(Some("ZZZZZ"), "auth-bob-1").await;
    assert_eq!(err["code"], "room_not_found");

    let w = a.join(None, "auth-alice").await;
    let code = w["room_code"].as_str().unwrap().to_owned();
    assert!(code.len() == 5 && code.bytes().all(|c| c.is_ascii_uppercase()), "{code}");
    assert_eq!(w["heights"].as_array().unwrap().len(), 65 * 65);
    let w2 = b.join(Some(&code.to_lowercase()), "auth-bob-1").await;
    assert_eq!((w2["room_code"].as_str().unwrap(), &w2["seed"], &w2["heights"]), (code.as_str(), &w["seed"], &w["heights"]));
    tokio::time::sleep(Duration::from_millis(80)).await;
    let h = health(&addr).await;
    assert_eq!((&h["status"], &h["rooms"], &h["players"]), (&json!("ok"), &json!(1), &json!(2)));
    // Budget metrics: memory is live, and an idle lobby is not counted as simulation time.
    assert!(h["ticks"] == 0 && h["tick_p99_ms"] == 0.0 && (cfg!(not(target_os = "linux")) || h["rss_mb"].as_f64().unwrap() > 1.0), "{h}");

    // Lobby: unique characters, ready, no auth ids on the wire.
    b.send(json!({ "type": "LobbySelectChar", "char_id": 0 })).await;
    b.send(json!({ "type": "LobbySelectChar", "char_id": 3 })).await;
    b.send(json!({ "type": "LobbyToggleReady" })).await;
    let (aid, bid) = (a.id, b.id);
    let s = a.until("bob ready as chef", |v| v["type"] == "Snapshot" && v["players"].as_array().unwrap().len() == 2 && me(v, bid)["ready"] == true).await;
    assert_eq!((s["phase"].as_str(), &me(&s, bid)["char_id"], &me(&s, aid)["char_id"]), (Some("lobby"), &json!(3), &json!(0)));
    assert!(!s.to_string().contains("auth-") || s["players"][0]["name"] == "auth-alice");
    assert!(s["players"][0].get("auth_id").is_none());

    // Voice signalling in the lobby.
    a.send(json!({ "type": "RtcSignal", "to_id": bid, "kind": "offer", "payload": { "sdp": "x" } })).await;
    let r = b.until("rtc", |v| v["type"] == "RtcSignal").await;
    assert_eq!((&r["from_id"], &r["payload"]["sdp"]), (&json!(aid), &json!("x")));

    a.send(json!({ "type": "LobbyStartMatch" })).await;
    b.until("playing", |v| v["phase"] == "playing").await;
    a.until("playing", |v| v["phase"] == "playing").await;

    let p0 = a.play(3, json!({})).await;
    let p1 = a.play(15, json!({ "move_z": 1.0 })).await;
    let moved = (p1["p"][0].as_f64().unwrap() - p0["p"][0].as_f64().unwrap()).hypot(p1["p"][2].as_f64().unwrap() - p0["p"][2].as_f64().unwrap());
    assert!(moved > 1.5, "moved {moved}");
    let c = a.play(6, json!({ "crouch": true })).await;
    assert_eq!((&c["height"], &c["crouch"]), (&json!(1.15), &json!(true)));
    let up = a.play(6, json!({})).await;
    assert_eq!(up["height"], json!(1.8));
    for dir in [-1, 1] {
        let r = a.play(8, json!({ "roll_dir": dir })).await;
        assert_eq!(r["roll_dir"], json!(dir));
        let after = a.play(14, json!({ "roll_dir": dir })).await;
        assert_eq!(after["roll_dir"], json!(0), "cooldown ignored");
        a.play(15, json!({})).await;
    }

    // Reconnect with the same identity.
    b.play(4, json!({ "weapon_slot": 2 })).await;
    let before = me(&b.until("pistol out", |v| v["type"] == "Snapshot" && me(v, bid)["weapon"] == 2).await, bid);
    drop(b);
    a.until("bob gone", |v| v["type"] == "Snapshot" && me(v, bid)["connected"] == false).await;
    let mut b = Client::connect(&url).await;
    let w3 = b.join(Some(&code), "auth-bob-1").await;
    assert_eq!(w3["player_id"].as_u64(), Some(bid));
    let s = b.until("rebound", |v| v["type"] == "Snapshot").await;
    assert_eq!(s["players"].as_array().unwrap().len(), 2);
    let now = me(&s, bid);
    assert_eq!((&now["char_id"], &now["weapon"], &now["connected"]), (&before["char_id"], &json!(2), &json!(true)));

    // Fill the room; the seventh is refused, the socket survives to retry.
    let mut extra = vec![];
    for i in 0..4 {
        let mut c = Client::connect(&url).await;
        assert_eq!(c.join(Some(&code), &format!("auth-extra-{i}")).await["type"], "WorldInit");
        extra.push(c);
    }
    let mut seventh = Client::connect(&url).await;
    assert_eq!(seventh.join(Some(&code), "auth-seventh").await["code"], "room_full");
    assert_eq!(seventh.join(None, "auth-seventh").await["type"], "WorldInit");
}

#[tokio::test]
async fn garbage_and_oversize_frames_do_not_hurt_the_server() {
    let (url, addr) = serve().await;
    let mut a = Client::connect(&url).await;
    a.ws.send(Message::text("not json")).await.unwrap();
    a.ws.send(Message::text(r#"{"type":"Nope"}"#)).await.unwrap();
    assert_eq!(a.join(None, "auth-alice").await["type"], "WorldInit");
    let _ = a.ws.send(Message::text("x".repeat(70 * 1024))).await;
    let mut b = Client::connect(&url).await;
    assert_eq!(b.join(None, "auth-bobby").await["type"], "WorldInit");
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(health(&addr).await["players"], 1, "oversize sender should be dropped");
}

#[tokio::test]
async fn room_cap_is_enforced() {
    let (url, _) = serve().await;
    let mut open = vec![];
    for i in 0..4 {
        let mut c = Client::connect(&url).await;
        assert_eq!(c.join(None, &format!("auth-cap-{i}")).await["type"], "WorldInit");
        open.push(c);
    }
    let mut c = Client::connect(&url).await;
    assert_eq!(c.join(None, "auth-cap-5").await["code"], "server_full");
}
