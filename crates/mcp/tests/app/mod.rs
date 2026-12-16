//! An AI app on the other end of the server's pipe, for the tests: JSON-RPC
//! messages, one per line. Apps that predate the 2026-07-28 revision of MCP
//! start with an `initialize` handshake; newer ones send the protocol
//! version with every request instead.

#![allow(dead_code)]

use chrono::NaiveDate;
use mathom_core::Store;
use mathom_mcp::Library;
use rmcp::ServiceExt;
use serde_json::{Value, json};
use tempfile::TempDir;
use tokio::io::{
    AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream, Lines, ReadHalf, WriteHalf,
};

pub fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, 8).unwrap()
}

pub fn library(shared: bool) -> TempDir {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    store.seed_sample(today()).unwrap();
    store.set_shares_with_ai_apps(shared).unwrap();
    dir
}

/// An AI app on the other end of the pipe.
pub struct App {
    lines: Lines<BufReader<ReadHalf<DuplexStream>>>,
    write: WriteHalf<DuplexStream>,
    next: i64,
    /// Sent with every request by apps on the stateless revision.
    meta: Option<Value>,
}

impl App {
    pub fn start(dir: &TempDir) -> App {
        let (app, server) = tokio::io::duplex(1 << 20);
        let library = Library::new(dir.path()).on(today());
        tokio::spawn(async move {
            if let Ok(running) = library.serve(server).await {
                let _ = running.waiting().await;
            }
        });
        let (read, write) = tokio::io::split(app);
        App {
            lines: BufReader::new(read).lines(),
            write,
            next: 1,
            meta: None,
        }
    }

    /// Starts like an app from before the stateless revision.
    pub async fn handshake(dir: &TempDir) -> App {
        App::handshake_as(dir, "test-app").await
    }

    /// Starts like an app from before the stateless revision, named `name`.
    pub async fn handshake_as(dir: &TempDir, name: &str) -> App {
        let mut app = App::start(dir);
        let init = app
            .request(
                "initialize",
                json!({
                    "protocolVersion": "2025-11-25",
                    "capabilities": {},
                    "clientInfo": { "name": name, "version": "1.0.0" }
                }),
            )
            .await;
        assert_eq!(init["result"]["serverInfo"]["name"], "mathom", "{init}");
        assert_eq!(init["result"]["protocolVersion"], "2025-11-25");
        assert!(init["result"]["capabilities"]["tools"].is_object());
        app.send(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }))
            .await;
        app
    }

    /// Starts like an app on the stateless revision.
    pub fn stateless(dir: &TempDir) -> App {
        let mut app = App::start(dir);
        app.meta = Some(json!({
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientCapabilities": {},
            "io.modelcontextprotocol/clientInfo": { "name": "test-app", "version": "1.0.0" }
        }));
        app
    }

    pub async fn send(&mut self, message: Value) {
        let line = format!("{message}\n");
        self.write.write_all(line.as_bytes()).await.unwrap();
    }

    pub async fn request(&mut self, method: &str, mut params: Value) -> Value {
        let id = self.next;
        self.next += 1;
        if let Some(meta) = &self.meta {
            params["_meta"] = meta.clone();
        }
        self.send(json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))
            .await;
        loop {
            let line = self
                .lines
                .next_line()
                .await
                .unwrap()
                .expect("the server hung up");
            let message: Value = serde_json::from_str(&line).unwrap();
            if message["id"] == id {
                return message;
            }
        }
    }

    /// Calls a tool and returns its result.
    pub async fn call(&mut self, tool: &str, arguments: Value) -> Value {
        let reply = self
            .request(
                "tools/call",
                json!({ "name": tool, "arguments": arguments }),
            )
            .await;
        assert!(reply["error"].is_null(), "{reply}");
        reply["result"].clone()
    }

    /// Calls a tool that should work and returns what it found.
    pub async fn found(&mut self, tool: &str, arguments: Value) -> Value {
        let result = self.call(tool, arguments).await;
        assert_ne!(result["isError"], true, "{result}");
        result["structuredContent"].clone()
    }
}

pub fn text(result: &Value) -> &str {
    result["content"][0]["text"].as_str().unwrap()
}
