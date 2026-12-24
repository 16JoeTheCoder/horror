//! `/admin`: the page that turns the numbers in `tune.rs`, and the three calls it makes.
//! Who may: with ADMIN_KEY set, whoever knows it. Without, only this very computer, and only on a development server.
use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::time::Duration;

use axum::extract::{ConnectInfo, State};
use axum::http::{Extensions, HeaderMap, StatusCode, header};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;

use crate::net::{App, same_site};
use crate::{metrics, tune};

const PAGE: &str = include_str!("admin.html");
const KEY_MIN: usize = 12;

pub fn routes() -> Router<App> {
    Router::new().route("/admin", get(page)).route("/admin/", get(page)).route("/admin/api/knobs", get(knobs)).route("/admin/api/set", post(set))
}

async fn page() -> impl IntoResponse {
    let rules = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
    ([(header::CONTENT_SECURITY_POLICY, rules), (header::CACHE_CONTROL, "no-store"), (header::REFERRER_POLICY, "no-referrer")], Html(PAGE))
}

/// Takes as long for a key that is almost right as for one that is not.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |d, (x, y)| d | (x ^ y)) == 0
}

pub fn allowed(key: Option<&str>, given: Option<&str>, strict: bool, here: bool) -> Result<(), &'static str> {
    match key.filter(|k| !k.is_empty()) {
        Some(k) if k.len() < KEY_MIN => Err("ADMIN_KEY is too short: at least 12 characters."),
        Some(k) if given.is_some_and(|g| same(k, g)) => Ok(()),
        Some(_) => Err("key"),
        None if !strict && here => Ok(()),
        None => Err("This page is switched off. Start the server with ADMIN_KEY set to use it from here."),
    }
}

async fn gate(app: &App, h: &HeaderMap, ext: &Extensions) -> Result<(), Response> {
    let refuse = |code: StatusCode, why: &str| (code, Json(serde_json::json!({ "error": why }))).into_response();
    if !same_site(h) {
        return Err(refuse(StatusCode::FORBIDDEN, "Not from another page."));
    }
    // Through a proxy everybody seems to be this computer. And only by its own name: a page elsewhere can point one at it.
    let host = h.get(header::HOST).and_then(|v| v.to_str().ok()).unwrap_or("");
    let name = host.rsplit_once(':').map_or(host, |x| x.0);
    let here = ext.get::<ConnectInfo<SocketAddr>>().is_some_and(|c| c.0.ip().is_loopback()) && !h.contains_key("x-forwarded-for") && matches!(name, "localhost" | "127.0.0.1" | "[::1]");
    let key = std::env::var("ADMIN_KEY").ok();
    let given = h.get("x-admin-key").and_then(|v| v.to_str().ok());
    if let Err(why) = allowed(key.as_deref(), given, app.strict, here) {
        if given.is_some() {
            tokio::time::sleep(Duration::from_millis(800)).await;
        }
        return Err(refuse(StatusCode::UNAUTHORIZED, why));
    }
    Ok(())
}

async fn knobs(State(app): State<App>, h: HeaderMap, ext: Extensions) -> Response {
    if let Err(no) = gate(&app, &h, &ext).await {
        return no;
    }
    let (rooms, players) = app.rooms.stats();
    Json(serde_json::json!({ "knobs": &*tune::KNOBS, "changed": tune::changed(), "rooms": rooms, "players": players, "tick_ms": metrics::TICKS.quantile_ms(0.99) })).into_response()
}

#[derive(Deserialize)]
struct Set {
    values: BTreeMap<String, f32>,
    /// Everything that is not named goes back to how it was made.
    #[serde(default)]
    whole: bool,
}

async fn set(State(app): State<App>, h: HeaderMap, ext: Extensions, Json(body): Json<Set>) -> Response {
    if let Err(no) = gate(&app, &h, &ext).await {
        return no;
    }
    match tune::set(&body.values, body.whole) {
        Ok(n) => Json(serde_json::json!({ "set": n, "changed": tune::changed() })).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e, "changed": tune::changed() }))).into_response(),
    }
}
