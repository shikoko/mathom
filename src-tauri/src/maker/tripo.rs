//! Tripo's API (version 3): a photo goes up, a task makes a 3D model of
//! what's in it, and the model comes back as a GLB. The person's own key,
//! and their account's credits, which Tripo bills. Checking the balance is
//! free.

use std::time::Duration;

use reqwest::{Client, RequestBuilder, Response};
use serde_json::{Value, json};

const BASE: &str = "https://openapi.tripo3d.ai/v3";

/// The model Tripo recommends for a photo of one thing.
const MODEL: &str = "v3.1-20260211";

/// What Tripo calls its answers' `code` when all went well.
const FINE: i64 = 0;

/// Where a task is.
#[derive(Debug, Clone, PartialEq)]
pub enum Task {
    /// Waiting its turn, or being made: how far, 0 to 100.
    Going {
        queued: bool,
        progress: u8,
    },
    /// Made: where to fetch the GLB, and what it cost in credits.
    Made {
        model: String,
        credits: Option<f64>,
    },
    Failed(String),
}

/// The credits left on the account, and those held for tasks under way.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Balance {
    pub credits: f64,
    pub held: f64,
}

pub async fn balance(http: &Client, key: &str) -> Result<Balance, String> {
    let data = send(http.get(format!("{BASE}/account/balance")), key).await?;
    Ok(Balance {
        credits: data["balance"].as_f64().unwrap_or(0.0),
        held: data["frozen"].as_f64().unwrap_or(0.0),
    })
}

/// Sends a photo (JPEG or PNG) up, for a task to use.
pub async fn upload(http: &Client, key: &str, photo: &[u8], name: &str) -> Result<String, String> {
    let (body, boundary) = form(photo, name);
    let request = http
        .post(format!("{BASE}/files"))
        .header(
            "Content-Type",
            format!("multipart/form-data; boundary={boundary}"),
        )
        .body(body);
    let data = send(request, key).await?;
    data["file_token"]
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| "Tripo took the photo but didn't say where it put it.".into())
}

/// Starts making a model from a photo: one sent up (its token) or on the web (its address).
pub async fn start(http: &Client, key: &str, input: &str) -> Result<String, String> {
    let request = http
        .post(format!("{BASE}/generation/image-to-model"))
        .json(&json!({ "input": input, "model": MODEL, "texture": true, "pbr": true }));
    let data = send(request, key).await?;
    data["task_id"]
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| "Tripo didn't start making it.".into())
}

pub async fn task(http: &Client, key: &str, id: &str) -> Result<Task, String> {
    let data = send(http.get(format!("{BASE}/tasks/{id}")), key).await?;
    Ok(task_from(&data))
}

/// Fetches the model made, at most `most` bytes.
pub async fn fetch(http: &Client, url: &str, most: u64) -> Result<Vec<u8>, String> {
    let response = http
        .get(url)
        .timeout(Duration::from_secs(180))
        .send()
        .await
        .map_err(|e| format!("Couldn't fetch the model from Tripo: {e}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "Couldn't fetch the model from Tripo ({}).",
            response.status()
        ));
    }
    super::read_capped(response, most, "The model").await
}

/// Where a task is, from Tripo's answer about it.
pub fn task_from(data: &Value) -> Task {
    let progress = data["progress"].as_u64().unwrap_or(0).min(100) as u8;
    match data["status"].as_str().unwrap_or("") {
        "success" => match data["output"]["model_url"]
            .as_str()
            .or_else(|| data["output"]["pbr_model_url"].as_str())
        {
            Some(url) => Task::Made {
                model: url.to_string(),
                credits: data["credits_consumed"].as_f64(),
            },
            None => Task::Failed(
                "Tripo made it, but the model's gone (they keep models a week).".into(),
            ),
        },
        "failed" | "cancelled" | "banned" | "expired" => Task::Failed(
            data["error_message"]
                .as_str()
                .filter(|m| !m.is_empty())
                .unwrap_or("it gave no reason")
                .to_string(),
        ),
        "queued" => Task::Going {
            queued: true,
            progress,
        },
        _ => Task::Going {
            queued: false,
            progress,
        },
    }
}

/// One request, with the key; the `data` of the answer, or what went wrong in words.
async fn send(request: RequestBuilder, key: &str) -> Result<Value, String> {
    let response = request
        .bearer_auth(key)
        .timeout(Duration::from_secs(60))
        .send()
        .await
        .map_err(|e| format!("Couldn't reach Tripo: {e}"))?;
    answer(response).await
}

async fn answer(response: Response) -> Result<Value, String> {
    let status = response.status().as_u16();
    let body: Value = response.json().await.unwrap_or(Value::Null);
    let code = body["code"]
        .as_i64()
        .unwrap_or(if status < 300 { FINE } else { -1 });
    if status < 300 && code == FINE {
        return Ok(body["data"].clone());
    }
    Err(trouble(
        status,
        code,
        body["message"].as_str().unwrap_or(""),
    ))
}

/// What went wrong, in words, from Tripo's status and code.
pub fn trouble(status: u16, code: i64, message: &str) -> String {
    match (status, code) {
        (_, 2010) => {
            "Your Tripo account is out of credits. Top it up at Tripo, then try again.".into()
        }
        (401, _) | (_, 2) | (_, 1002) => {
            "Tripo didn't take the key. Check it in Settings › AI assistant.".into()
        }
        (403, _) => {
            "Tripo won't do that with this key. Check the key's permissions at Tripo.".into()
        }
        (429, _) | (_, 2000) | (_, 1007) => {
            "Tripo is busy with another model on your account. Try again in a minute.".into()
        }
        (400, _) if !message.is_empty() => format!("Tripo couldn't use that: {message}."),
        _ if !message.is_empty() => format!("Tripo had a problem: {message}."),
        _ => format!("Tripo had a problem ({status})."),
    }
}

/// A form with one file in it, as `multipart/form-data`, and its boundary.
fn form(file: &[u8], name: &str) -> (Vec<u8>, String) {
    let boundary = format!("mathom-{:016x}", rand_word());
    let kind = if name.to_ascii_lowercase().ends_with(".png") {
        "image/png"
    } else {
        "image/jpeg"
    };
    let safe: String = name
        .chars()
        .filter(|c| !matches!(c, '"' | '\r' | '\n'))
        .collect();
    let mut body = format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{safe}\"\r\nContent-Type: {kind}\r\n\r\n"
    )
    .into_bytes();
    body.extend_from_slice(file);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    (body, boundary)
}

/// Enough to keep a boundary out of a photo's bytes.
fn rand_word() -> u64 {
    use std::hash::{BuildHasher, Hasher};
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u128(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0),
    );
    h.finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_task_says_where_it_is() {
        let going = json!({ "status": "running", "progress": 42 });
        assert_eq!(
            task_from(&going),
            Task::Going {
                queued: false,
                progress: 42
            }
        );
        let waiting = json!({ "status": "queued", "progress": 0 });
        assert_eq!(
            task_from(&waiting),
            Task::Going {
                queued: true,
                progress: 0
            }
        );
        let made = json!({
            "status": "success", "progress": 100, "credits_consumed": 30.0,
            "output": { "model_url": "https://cdn.example/model_pbr.glb" }
        });
        assert_eq!(
            task_from(&made),
            Task::Made {
                model: "https://cdn.example/model_pbr.glb".into(),
                credits: Some(30.0)
            }
        );
        let failed = json!({ "status": "failed", "error_message": "No object found" });
        assert_eq!(task_from(&failed), Task::Failed("No object found".into()));
        // Made a week ago: the files are gone.
        let gone = json!({ "status": "success", "files_expired": true });
        assert!(matches!(task_from(&gone), Task::Failed(_)));
    }

    #[test]
    fn trouble_is_put_in_words() {
        assert!(trouble(403, 2010, "Insufficient balance").contains("out of credits"));
        assert!(trouble(401, 1002, "").contains("didn't take the key"));
        assert!(trouble(429, 2000, "").contains("busy"));
        assert!(trouble(400, 1004, "bad input").contains("bad input"));
        assert_eq!(trouble(500, -1, ""), "Tripo had a problem (500).");
    }

    #[test]
    fn a_photo_goes_up_as_a_form() {
        let (body, boundary) = form(b"\x89PNG..", "chair \"one\".png");
        let text = String::from_utf8_lossy(&body);
        assert!(text.starts_with(&format!("--{boundary}\r\n")));
        assert!(text.contains("filename=\"chair one.png\""));
        assert!(text.contains("Content-Type: image/png\r\n\r\n\u{fffd}PNG..\r\n"));
        assert!(text.ends_with(&format!("--{boundary}--\r\n")));
    }
}
