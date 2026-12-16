//! Asking the assistant something: the words, the pictures that go with
//! them and the shape the answer must take, sent to wherever it runs. A
//! scan asks about one photo, reading a paper about its pages, and a
//! question about papers with words alone.

use std::time::{Duration, Instant};

use reqwest::Client;
use serde_json::{Value, json};

use super::providers::{answer_text, anthropic, read, unreachable};
use super::reading::Ask;
use super::{Assistant, Provider, ollama};

/// How long an answer may take. Most take a few seconds.
const READ_TIMEOUT: Duration = Duration::from_secs(180);

/// The most a reply may run to. A busy photo needs a few thousand.
const MOST_TOKENS: u32 = 16_000;

/// One question, as every provider is sent it.
pub struct Question {
    pub system: String,
    pub prompt: String,
    /// The answer's shape, as JSON Schema.
    pub schema: Value,
    /// JPEGs in base64, in the order the words name them.
    pub pictures: Vec<String>,
    /// What a provider that won't answer declined, like "to describe this
    /// photo".
    pub declined: &'static str,
    /// What to say when the answer ran out of room.
    pub too_much: &'static str,
}

/// An answer's words, the model that gave it, and how long it took.
pub struct Answered {
    pub text: String,
    pub model: String,
    pub millis: i64,
}

impl Question {
    /// What a scan asks about one photo.
    pub fn about_photo(ask: &Ask, photo: String) -> Question {
        Question {
            system: ask.system.clone(),
            prompt: ask.prompt.clone(),
            schema: ask.schema.clone(),
            pictures: vec![photo],
            declined: "to describe this photo",
            too_much: "There was too much on this photo to list in one go. Try a closer photo.",
        }
    }
}

/// Asks wherever the assistant runs, as it's set now.
pub async fn put(assistant: &Assistant, question: &Question) -> Result<Answered, String> {
    let settings = assistant.settings();
    if !settings.on {
        return Err("Turn the assistant on in Settings first.".into());
    }
    let (Some(provider), Some(model)) = (settings.provider, settings.model) else {
        return Err("Pick where the assistant runs in Settings.".into());
    };
    let started = Instant::now();
    let text = if provider == Provider::Ollama {
        ollama::chat(&assistant.http, &model, question).await?
    } else {
        let key = assistant.key(provider)?;
        ask(&assistant.http, provider, &key, &model, question).await?
    };
    Ok(Answered {
        text,
        model,
        millis: started.elapsed().as_millis() as i64,
    })
}

/// Asks a provider, with its pictures sent as base64 JPEGs. Returns the
/// text of its answer.
async fn ask(
    http: &Client,
    provider: Provider,
    key: &str,
    model: &str,
    q: &Question,
) -> Result<String, String> {
    let request = match provider {
        Provider::Anthropic => {
            let mut content: Vec<Value> = q
                .pictures
                .iter()
                .map(|data| json!({ "type": "image", "source": { "type": "base64", "media_type": "image/jpeg", "data": data } }))
                .collect();
            content.push(json!({ "type": "text", "text": q.prompt }));
            anthropic(http.post("https://api.anthropic.com/v1/messages"), key).json(&json!({
                "model": model,
                "max_tokens": MOST_TOKENS,
                "system": q.system,
                "messages": [{ "role": "user", "content": content }],
                // Low effort: pages need reading, not long thought.
                "output_config": {
                    "effort": "low",
                    "format": { "type": "json_schema", "schema": q.schema }
                }
            }))
        }
        Provider::Openai => {
            let mut content: Vec<Value> = q
                .pictures
                .iter()
                .map(|data| json!({ "type": "input_image", "image_url": format!("data:image/jpeg;base64,{data}"), "detail": "high" }))
                .collect();
            content.push(json!({ "type": "input_text", "text": q.prompt }));
            http.post("https://api.openai.com/v1/responses")
                .bearer_auth(key)
                .json(&json!({
                    "model": model,
                    "instructions": q.system,
                    "input": [{ "role": "user", "content": content }],
                    "text": { "format": {
                        "type": "json_schema", "name": "answer", "strict": true, "schema": q.schema
                    } },
                    "max_output_tokens": MOST_TOKENS,
                    // Don't keep the pictures on OpenAI's side.
                    "store": false
                }))
        }
        Provider::Gemini => {
            // Google suggests the words before the pictures.
            let mut parts = vec![json!({ "text": q.prompt })];
            parts.extend(
                q.pictures.iter().map(
                    |data| json!({ "inlineData": { "mimeType": "image/jpeg", "data": data } }),
                ),
            );
            http.post(format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
            ))
            .header("x-goog-api-key", key)
            .json(&json!({
                "systemInstruction": { "parts": [{ "text": q.system }] },
                "contents": [{ "role": "user", "parts": parts }],
                "generationConfig": {
                    "responseMimeType": "application/json",
                    "responseJsonSchema": q.schema,
                    "maxOutputTokens": MOST_TOKENS
                }
            }))
        }
        Provider::Ollama => return Err("Ollama is asked on this computer.".into()),
    };
    let response = request.timeout(READ_TIMEOUT).send().await.map_err(|e| {
        if e.is_timeout() {
            format!(
                "{} took more than three minutes. Try again.",
                provider.maker()
            )
        } else {
            unreachable(provider, &e)
        }
    })?;
    let body = read(provider, response).await?;
    answer_text(provider, &body, q.declined, q.too_much)
}
