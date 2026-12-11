//! Ollama, the free app that runs AI models on this computer. MATHOM talks to
//! it over its local web API: is it running, which models can see pictures,
//! and downloading one that can.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use reqwest::Client;
use serde::Serialize;
use serde_json::{Value, json};

use super::reading::Ask;

/// Where Ollama listens: `OLLAMA_HOST` if it's set, like Ollama itself reads it.
pub fn base_url() -> String {
    url_from(std::env::var("OLLAMA_HOST").ok().as_deref())
}

fn url_from(host: Option<&str>) -> String {
    let host = host
        .map(str::trim)
        .filter(|h| !h.is_empty())
        .unwrap_or("127.0.0.1:11434");
    let host = host.trim_end_matches('/');
    let with_scheme = if host.contains("://") {
        host.to_string()
    } else {
        format!("http://{host}")
    };
    // Ollama listening everywhere is still reached at this computer's own address.
    let with_scheme = with_scheme.replacen("://0.0.0.0", "://127.0.0.1", 1);
    // A host without a port gets Ollama's.
    let after_scheme = &with_scheme[with_scheme.find("://").unwrap() + 3..];
    if after_scheme.contains(':') {
        with_scheme
    } else {
        format!("{with_scheme}:11434")
    }
}

#[derive(Serialize, Debug, Default, ts_rs::TS)]
#[ts(rename = "OllamaStatus")]
pub struct Status {
    pub running: bool,
    pub version: Option<String>,
    /// Every downloaded model, with whether it can see pictures.
    pub models: Vec<Model>,
}

#[derive(Serialize, Debug, Clone, PartialEq, ts_rs::TS)]
#[ts(rename = "OllamaModel")]
pub struct Model {
    pub name: String,
    /// Bytes on disk.
    pub size: u64,
    pub vision: bool,
}

/// How far a download has got, across all of its parts.
#[derive(Serialize, Debug, Clone, PartialEq, ts_rs::TS)]
#[ts(rename = "DownloadProgress")]
pub struct Progress {
    pub status: String,
    pub completed: u64,
    pub total: u64,
}

/// Asks Ollama what it has. Not running is an answer, not an error.
pub async fn status(http: &Client) -> Status {
    let base = base_url();
    let version = match get_json(http, &format!("{base}/api/version"), Duration::from_secs(3)).await
    {
        Ok(v) => v["version"].as_str().map(String::from),
        Err(_) => return Status::default(),
    };
    let mut models = Vec::new();
    if let Ok(tags) = get_json(http, &format!("{base}/api/tags"), Duration::from_secs(10)).await {
        for m in tags["models"].as_array().into_iter().flatten() {
            let Some(name) = m["name"].as_str() else {
                continue;
            };
            let capabilities = show(http, name)
                .await
                .ok()
                .map(|s| s["capabilities"].clone());
            models.push(Model {
                name: name.to_string(),
                size: m["size"].as_u64().unwrap_or(0),
                vision: can_see(name, capabilities.as_ref()),
            });
        }
    }
    Status {
        running: true,
        version,
        models,
    }
}

/// Whether a model can look at pictures: what Ollama says about it, or, for
/// an Ollama too old to say, whether it's one of the families that can.
fn can_see(name: &str, capabilities: Option<&Value>) -> bool {
    if let Some(list) = capabilities.and_then(Value::as_array) {
        return list.iter().any(|c| c.as_str() == Some("vision"));
    }
    const SEEING: [&str; 9] = [
        "qwen3-vl",
        "qwen2.5vl",
        "gemma4",
        "gemma3",
        "llava",
        "llama3.2-vision",
        "minicpm-v",
        "moondream",
        "granite3.2-vision",
    ];
    let family = name.split(':').next().unwrap_or(name);
    SEEING.contains(&family)
}

/// What Ollama knows about one model; fails if it hasn't got it.
pub async fn show(http: &Client, model: &str) -> Result<Value, String> {
    let response = http
        .post(format!("{}/api/show", base_url()))
        .json(&json!({ "model": model }))
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(not_reached)?;
    if !response.status().is_success() {
        return Err(format!(
            "Ollama hasn't got {model}. Download it again in Settings."
        ));
    }
    response.json().await.map_err(|e| e.to_string())
}

/// Downloads a model, telling `progress` how far it's got about ten times a
/// second, until it's done, it fails, or `cancel` is set.
pub async fn pull(
    http: &Client,
    model: &str,
    cancel: &AtomicBool,
    mut progress: impl FnMut(Progress),
) -> Result<(), String> {
    let response = http
        .post(format!("{}/api/pull", base_url()))
        .json(&json!({ "model": model, "stream": true }))
        .send()
        .await
        .map_err(not_reached)?;
    if !response.status().is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(format!(
            "Ollama couldn't download {model}: {}",
            error_in(&text).unwrap_or(text)
        ));
    }

    let mut tally = Tally::default();
    let mut stream = response.bytes_stream();
    let mut pending = Vec::new();
    let mut last_sent = Instant::now() - Duration::from_secs(1);
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            return Err("Stopped".into());
        }
        pending.extend_from_slice(&chunk.map_err(|e| format!("The download stopped: {e}"))?);
        while let Some(end) = pending.iter().position(|&b| b == b'\n') {
            let line: Vec<u8> = pending.drain(..=end).collect();
            let Ok(event) = serde_json::from_slice::<Value>(&line) else {
                continue;
            };
            if let Some(error) = event["error"].as_str() {
                return Err(format!("Ollama couldn't download {model}: {error}"));
            }
            let done = tally.add(&event);
            if done || last_sent.elapsed() >= Duration::from_millis(100) {
                progress(tally.progress());
                last_sent = Instant::now();
            }
            if done {
                return Ok(());
            }
        }
    }
    Err(format!(
        "The download of {model} stopped before it finished."
    ))
}

/// Adds up a download whose parts each report their own size.
#[derive(Default)]
struct Tally {
    status: String,
    parts: BTreeMap<String, (u64, u64)>,
}

impl Tally {
    /// Takes in one line from Ollama; true once it says it's done.
    fn add(&mut self, event: &Value) -> bool {
        let status = event["status"].as_str().unwrap_or_default();
        if let (Some(digest), Some(total)) = (event["digest"].as_str(), event["total"].as_u64()) {
            let completed = event["completed"].as_u64().unwrap_or(0).min(total);
            self.parts.insert(digest.to_string(), (completed, total));
        }
        self.status = status.to_string();
        status == "success"
    }

    fn progress(&self) -> Progress {
        let (completed, total) = self
            .parts
            .values()
            .fold((0, 0), |(c, t), (pc, pt)| (c + pc, t + pt));
        let completed = if self.status == "success" {
            total
        } else {
            completed
        };
        Progress {
            status: self.status.clone(),
            completed,
            total,
        }
    }
}

/// Asks a model on this computer what's on a photo. Returns its answer.
/// A model that isn't loaded yet takes a while to start, and a computer
/// without a fast graphics card reads slowly, so it gets a long time.
pub async fn chat(http: &Client, model: &str, ask: &Ask, photo: &str) -> Result<String, String> {
    chat_at(http, &base_url(), model, ask, photo).await
}

async fn chat_at(
    http: &Client,
    base: &str,
    model: &str,
    ask: &Ask,
    photo: &str,
) -> Result<String, String> {
    // Ollama's guide suggests putting the shape in the words as well.
    let prompt = format!(
        "{}\n\nAnswer with JSON in this shape:\n{}",
        ask.prompt, ask.schema
    );
    let response = http
        .post(format!("{base}/api/chat"))
        .json(&json!({
            "model": model,
            "stream": false,
            "format": ask.schema,
            "options": { "temperature": 0 },
            "messages": [
                { "role": "system", "content": ask.system },
                { "role": "user", "content": prompt, "images": [photo] }
            ]
        }))
        .timeout(Duration::from_secs(600))
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "Ollama took more than ten minutes. A smaller model reads faster.".to_string()
            } else {
                not_reached(e)
            }
        })?;
    let status = response.status();
    let text = response.text().await.unwrap_or_default();
    if status.as_u16() == 404 {
        return Err(format!(
            "Ollama hasn't got {model} any more. Pick another model in Settings."
        ));
    }
    if !status.is_success() {
        return Err(format!(
            "Ollama couldn't read the photo: {}",
            error_in(&text).unwrap_or_else(|| status.to_string())
        ));
    }
    let body: Value = serde_json::from_str(&text)
        .map_err(|_| "Ollama sent an answer MATHOM couldn't read.".to_string())?;
    body["message"]["content"]
        .as_str()
        .map(String::from)
        .ok_or_else(|| "Ollama sent an empty answer.".to_string())
}

async fn get_json(http: &Client, url: &str, timeout: Duration) -> Result<Value, String> {
    let response = http
        .get(url)
        .timeout(timeout)
        .send()
        .await
        .map_err(not_reached)?;
    if !response.status().is_success() {
        return Err(format!("Ollama answered {}", response.status()));
    }
    response.json().await.map_err(|e| e.to_string())
}

fn not_reached(_: reqwest::Error) -> String {
    "Couldn't reach Ollama. Make sure it's open, then try again.".into()
}

fn error_in(text: &str) -> Option<String> {
    let v: Value = serde_json::from_str(text).ok()?;
    v["error"].as_str().map(String::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_ollama_where_ollama_host_says() {
        assert_eq!(url_from(None), "http://127.0.0.1:11434");
        assert_eq!(url_from(Some("")), "http://127.0.0.1:11434");
        assert_eq!(url_from(Some("0.0.0.0:11434")), "http://127.0.0.1:11434");
        assert_eq!(url_from(Some("0.0.0.0")), "http://127.0.0.1:11434");
        assert_eq!(
            url_from(Some("http://studio.local:8080/")),
            "http://studio.local:8080"
        );
        assert_eq!(
            url_from(Some("https://ollama.example.com")),
            "https://ollama.example.com:11434"
        );
    }

    #[test]
    fn knows_which_models_see() {
        let vision = json!(["completion", "vision"]);
        let text = json!(["completion", "tools"]);
        assert!(can_see("anything:latest", Some(&vision)));
        assert!(!can_see("qwen3-vl:8b", Some(&text)));
        // An older Ollama doesn't say, so it goes by the family.
        assert!(can_see("qwen3-vl:8b", None));
        assert!(can_see("gemma4", None));
        assert!(!can_see("llama3.1:8b", None));
    }

    #[test]
    fn adds_up_a_download_across_its_parts() {
        let mut tally = Tally::default();
        assert!(!tally.add(&json!({ "status": "pulling manifest" })));
        tally.add(
            &json!({ "status": "pulling a1", "digest": "a1", "total": 6000, "completed": 1500 }),
        );
        tally
            .add(&json!({ "status": "pulling b2", "digest": "b2", "total": 1000, "completed": 0 }));
        tally.add(
            &json!({ "status": "pulling a1", "digest": "a1", "total": 6000, "completed": 3000 }),
        );
        assert_eq!(
            tally.progress(),
            Progress {
                status: "pulling a1".into(),
                completed: 3000,
                total: 7000
            }
        );
        tally.add(&json!({ "status": "verifying sha256 digest" }));
        assert!(tally.add(&json!({ "status": "success" })));
        assert_eq!(tally.progress().completed, 7000);
    }

    /// Answers one request with `status` and `body`, and hands back what was asked.
    fn stub(status: u16, body: &'static str) -> (String, std::thread::JoinHandle<String>) {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = Vec::new();
            let mut buf = [0u8; 65536];
            loop {
                let n = stream.read(&mut buf).unwrap();
                request.extend_from_slice(&buf[..n]);
                let text = String::from_utf8_lossy(&request);
                if let Some(head_end) = text.find("\r\n\r\n") {
                    let length = text[..head_end]
                        .lines()
                        .find_map(|l| {
                            l.to_ascii_lowercase()
                                .strip_prefix("content-length:")
                                .map(|v| v.trim().parse::<usize>().unwrap())
                        })
                        .unwrap_or(0);
                    if request.len() >= head_end + 4 + length {
                        break;
                    }
                }
            }
            write!(
                stream,
                "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            )
            .unwrap();
            String::from_utf8_lossy(&request).into_owned()
        });
        (base, handle)
    }

    fn ask() -> Ask {
        Ask::new(
            &[],
            "EUR",
            super::super::reading::BoxOrder::XFirst,
            (100, 80),
        )
    }

    #[test]
    fn asks_ollama_about_a_photo() {
        let (base, server) = stub(
            200,
            r#"{"model":"qwen3-vl:8b","message":{"role":"assistant","content":"{\"title\":\"Shelf\",\"items\":[]}"},"done":true}"#,
        );
        crate::assistant::install_crypto();
        let http = Client::new();
        let answer =
            tauri::async_runtime::block_on(chat_at(&http, &base, "qwen3-vl:8b", &ask(), "QUJD"))
                .unwrap();
        assert_eq!(answer, r#"{"title":"Shelf","items":[]}"#);
        let request = server.join().unwrap();
        assert!(request.starts_with("POST /api/chat"), "{request}");
        let body: Value =
            serde_json::from_str(&request[request.find("\r\n\r\n").unwrap() + 4..]).unwrap();
        assert_eq!(body["model"], "qwen3-vl:8b");
        assert_eq!(body["stream"], false);
        assert_eq!(body["format"]["required"][4], "items");
        assert_eq!(body["messages"][1]["images"], json!(["QUJD"]));
    }

    #[test]
    fn says_when_ollama_hasnt_got_the_model() {
        let (base, _server) = stub(404, r#"{"error":"model 'gone' not found"}"#);
        crate::assistant::install_crypto();
        let http = Client::new();
        let error = tauri::async_runtime::block_on(chat_at(&http, &base, "gone", &ask(), "QUJD"))
            .unwrap_err();
        assert_eq!(
            error,
            "Ollama hasn't got gone any more. Pick another model in Settings."
        );
    }
}
