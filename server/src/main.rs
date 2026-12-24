use std::path::PathBuf;
use std::sync::Arc;

use horror_server::auth::DevAuth;
use horror_server::net::{App, router};
use horror_server::room::{DEFAULT_MAX_ROOMS, RoomManager};
use horror_server::store::Store;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();
    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(2567);
    if std::env::args().nth(1).as_deref() == Some("healthcheck") {
        std::process::exit(if healthy(port) { 0 } else { 1 });
    }
    let dir = PathBuf::from(std::env::var("STATIC_DIR").unwrap_or_else(|_| "client/dist".into()));
    if !dir.join("index.html").exists() {
        tracing::warn!(dir = %dir.display(), "no index.html; build the client or set STATIC_DIR");
    }
    // K / J dev keys. Set DEV_ACTIONS=0 for a public playtest.
    let dev = std::env::var("DEV_ACTIONS").map_or(true, |v| v != "0");
    let max_rooms = std::env::var("MAX_ROOMS").ok().and_then(|v| v.parse().ok()).unwrap_or(DEFAULT_MAX_ROOMS);
    // Profiles. Without a writable place for them everybody is simply new each time.
    let data = PathBuf::from(std::env::var("DATA_DIR").unwrap_or_else(|_| "data".into()));
    let store = std::fs::create_dir_all(&data).map_err(|e| e.to_string()).and_then(|_| Store::open(&data.join("horror.db")).map_err(|e| e.to_string()));
    let store = store.inspect_err(|e| tracing::warn!(dir = %data.display(), "profiles are not saved: {e}")).ok();
    horror_server::tune::open(data.join("tuning.json"));
    let app = App { rooms: RoomManager::new(dev, max_rooms, store), auth: Arc::new(DevAuth), strict: !dev };
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await.expect("port is free");
    tracing::info!(port, dev, "horror-server listening");
    tracing::info!("tuning page: http://localhost:{port}/admin");
    axum::serve(listener, router(app, dir).into_make_service_with_connect_info::<std::net::SocketAddr>()).with_graceful_shutdown(shutdown()).await.expect("server runs");
}

/// `horror-server healthcheck`: lets the container probe itself without shipping curl.
fn healthy(port: u16) -> bool {
    use std::io::{Read, Write};
    let probe = || -> std::io::Result<bool> {
        let mut s = std::net::TcpStream::connect(("127.0.0.1", port))?;
        s.set_read_timeout(Some(std::time::Duration::from_secs(2)))?;
        s.write_all(b"GET /health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")?;
        let mut head = [0u8; 15];
        s.read_exact(&mut head)?;
        Ok(&head[9..12] == b"200")
    };
    probe().unwrap_or(false)
}

async fn shutdown() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut term = signal(SignalKind::terminate()).expect("SIGTERM handler");
        tokio::select! { _ = tokio::signal::ctrl_c() => {}, _ = term.recv() => {} }
    }
    #[cfg(not(unix))]
    let _ = tokio::signal::ctrl_c().await;
    tracing::info!("shutting down");
    // Open game sockets would hold a graceful shutdown forever.
    tokio::spawn(async {
        tokio::time::sleep(std::time::Duration::from_secs(2)).await;
        std::process::exit(0);
    });
}
