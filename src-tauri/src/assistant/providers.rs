//! The AI providers someone can bring their own key for: Anthropic (Claude),
//! OpenAI and Google (Gemini). Checking a key only lists the provider's
//! models, which is free, so nothing is spent until something is asked
//! (see `asking`).

use std::time::Duration;

use reqwest::{Client, RequestBuilder, Response};
use serde_json::Value;

use super::Provider;

/// The Claude API version MATHOM is written against.
pub const ANTHROPIC_VERSION: &str = "2026-10-21";

const TIMEOUT: Duration = Duration::from_secs(20);

/// The text of an answer, or why there isn't one: `declined` says what the
/// provider wouldn't do, and `too_much` what to say when it ran out of room.
pub(super) fn answer_text(
    provider: Provider,
    body: &Value,
    declined: &str,
    too_much: &str,
) -> Result<String, String> {
    let refused = format!("{} declined {declined}.", provider.maker());
    let text = match provider {
        Provider::Anthropic => {
            match body["stop_reason"].as_str() {
                Some("refusal") => return Err(refused),
                Some("max_tokens") => return Err(too_much.to_string()),
                _ => {}
            }
            body["content"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|block| block["type"] == "text")
                .filter_map(|block| block["text"].as_str())
                .collect::<String>()
        }
        Provider::Openai => {
            if body["status"] == "incomplete" {
                return Err(too_much.to_string());
            }
            let mut text = String::new();
            for part in body["output"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|o| o["type"] == "message")
                .flat_map(|o| o["content"].as_array().into_iter().flatten())
            {
                match part["type"].as_str() {
                    Some("refusal") => return Err(refused),
                    Some("output_text") => text.push_str(part["text"].as_str().unwrap_or("")),
                    _ => {}
                }
            }
            text
        }
        Provider::Gemini => {
            if body["promptFeedback"]["blockReason"].is_string() {
                return Err(refused);
            }
            let candidate = &body["candidates"][0];
            match candidate["finishReason"].as_str() {
                Some("MAX_TOKENS") => return Err(too_much.to_string()),
                Some("STOP") | None => {}
                Some(_) if candidate["content"]["parts"].is_null() => return Err(refused),
                Some(_) => {}
            }
            candidate["content"]["parts"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|part| part["thought"] != true)
                .filter_map(|part| part["text"].as_str())
                .collect::<String>()
        }
        Provider::Ollama => String::new(),
    };
    if text.trim().is_empty() {
        return Err(format!(
            "{} sent an empty answer. Try again.",
            provider.maker()
        ));
    }
    Ok(text)
}

/// The models a key can use: a working key's answer, or why it didn't work.
pub async fn list_models(
    http: &Client,
    provider: Provider,
    key: &str,
) -> Result<Vec<String>, String> {
    let request = match provider {
        Provider::Anthropic => anthropic(
            http.get("https://api.anthropic.com/v1/models?limit=1000"),
            key,
        ),
        Provider::Openai => http
            .get("https://api.openai.com/v1/models")
            .bearer_auth(key),
        Provider::Gemini => http
            .get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000")
            .header("x-goog-api-key", key),
        Provider::Ollama => return Err("Ollama doesn't use a key.".into()),
    };
    let body = send(provider, request).await?;
    Ok(model_ids(provider, &body))
}

/// Asks about one model, which is free, to see that the key and the model
/// both still work.
pub async fn check_model(
    http: &Client,
    provider: Provider,
    key: &str,
    model: &str,
) -> Result<(), String> {
    let request = match provider {
        Provider::Anthropic => anthropic(
            http.get(format!("https://api.anthropic.com/v1/models/{model}")),
            key,
        ),
        Provider::Openai => http
            .get(format!("https://api.openai.com/v1/models/{model}"))
            .bearer_auth(key),
        Provider::Gemini => http
            .get(format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{model}"
            ))
            .header("x-goog-api-key", key),
        Provider::Ollama => return Err("Ollama doesn't use a key.".into()),
    };
    send(provider, request).await.map(|_| ())
}

pub(super) fn anthropic(request: RequestBuilder, key: &str) -> RequestBuilder {
    request
        .header("x-api-key", key)
        .header("anthropic-version", ANTHROPIC_VERSION)
}

async fn send(provider: Provider, request: RequestBuilder) -> Result<Value, String> {
    let response = request
        .timeout(TIMEOUT)
        .send()
        .await
        .map_err(|e| unreachable(provider, &e))?;
    read(provider, response).await
}

/// The body of a good answer, or a sentence saying what went wrong.
pub async fn read(provider: Provider, response: Response) -> Result<Value, String> {
    let status = response.status();
    let text = response.text().await.unwrap_or_default();
    if status.is_success() {
        return serde_json::from_str(&text).map_err(|e| {
            format!(
                "{} sent an answer MATHOM couldn't read: {e}",
                provider.maker()
            )
        });
    }
    let said = said(&text);
    let why = match status.as_u16() {
        400 if said
            .as_deref()
            .is_some_and(|s| s.to_lowercase().contains("api key")) =>
        {
            "That key wasn't accepted.".to_string()
        }
        401 | 403 => "That key wasn't accepted.".to_string(),
        404 => "That model isn't available with this key.".to_string(),
        429 => format!(
            "{} says to slow down, or the account is out of credit.",
            provider.maker()
        ),
        500..=599 => format!(
            "{} is having trouble right now. Try again in a minute.",
            provider.maker()
        ),
        _ => format!("{} answered {}.", provider.maker(), status),
    };
    Err(match said {
        Some(said) => format!("{why} {} said: {said}", provider.maker()),
        None => why,
    })
}

pub(super) fn unreachable(provider: Provider, error: &reqwest::Error) -> String {
    if error.is_timeout() {
        format!("{} took too long to answer. Try again.", provider.maker())
    } else {
        format!(
            "Couldn't reach {}. Check your internet connection.",
            provider.maker()
        )
    }
}

/// The provider's own explanation, which all three put in `error.message`.
fn said(text: &str) -> Option<String> {
    let v: Value = serde_json::from_str(text).ok()?;
    let message = v["error"]["message"]
        .as_str()
        .or_else(|| v["message"].as_str())?;
    let message = message.trim();
    (!message.is_empty()).then(|| message.to_string())
}

fn model_ids(provider: Provider, body: &Value) -> Vec<String> {
    match provider {
        Provider::Gemini => body["models"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|m| m["name"].as_str())
            .map(|name| name.trim_start_matches("models/").to_string())
            .collect(),
        _ => body["data"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|m| m["id"].as_str())
            .map(String::from)
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_each_providers_model_list() {
        let anthropic = json!({ "data": [{ "id": "claude-haiku-5-5" }, { "id": "claude-sonnet-5-5" }], "has_more": false });
        assert_eq!(
            model_ids(Provider::Anthropic, &anthropic),
            ["claude-haiku-5-5", "claude-sonnet-5-5"]
        );
        let openai = json!({ "object": "list", "data": [{ "id": "gpt-6-luna" }] });
        assert_eq!(model_ids(Provider::Openai, &openai), ["gpt-6-luna"]);
        let gemini = json!({ "models": [{ "name": "models/gemini-4-hydrogen" }] });
        assert_eq!(model_ids(Provider::Gemini, &gemini), ["gemini-4-hydrogen"]);
    }

    fn read_answer(provider: Provider, body: &Value) -> Result<String, String> {
        answer_text(
            provider,
            body,
            "to describe this photo",
            "There was too much.",
        )
    }

    #[test]
    fn finds_the_answer_in_each_providers_reply() {
        let anthropic = json!({ "stop_reason": "end_turn", "content": [
            { "type": "thinking", "thinking": "" },
            { "type": "text", "text": "{\"items\": []}" }
        ] });
        assert_eq!(
            read_answer(Provider::Anthropic, &anthropic).unwrap(),
            r#"{"items": []}"#
        );
        let cut_off = json!({ "stop_reason": "max_tokens", "content": [] });
        assert!(
            read_answer(Provider::Anthropic, &cut_off)
                .unwrap_err()
                .contains("too much")
        );

        let openai = json!({ "status": "completed", "output": [
            { "type": "reasoning", "summary": [] },
            { "type": "message", "content": [{ "type": "output_text", "text": "{}" }] }
        ] });
        assert_eq!(read_answer(Provider::Openai, &openai).unwrap(), "{}");
        let refusal = json!({ "status": "completed", "output": [
            { "type": "message", "content": [{ "type": "refusal", "refusal": "No." }] }
        ] });
        assert_eq!(
            read_answer(Provider::Openai, &refusal).unwrap_err(),
            "OpenAI declined to describe this photo."
        );

        let gemini = json!({ "candidates": [{ "finishReason": "STOP", "content": { "parts": [
            { "text": "thinking it over", "thought": true },
            { "text": "{\"title\": \"Shelf\"}" }
        ] } }] });
        assert_eq!(
            read_answer(Provider::Gemini, &gemini).unwrap(),
            r#"{"title": "Shelf"}"#
        );
        let blocked = json!({ "promptFeedback": { "blockReason": "SAFETY" } });
        assert!(read_answer(Provider::Gemini, &blocked).is_err());
        let empty =
            json!({ "candidates": [{ "finishReason": "STOP", "content": { "parts": [] } }] });
        assert!(
            read_answer(Provider::Gemini, &empty)
                .unwrap_err()
                .contains("empty")
        );
    }

    #[test]
    fn finds_what_the_provider_said() {
        let anthropic = r#"{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}"#;
        assert_eq!(said(anthropic).as_deref(), Some("invalid x-api-key"));
        let gemini = r#"{"error":{"code":400,"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}"#;
        assert_eq!(
            said(gemini).as_deref(),
            Some("API key not valid. Please pass a valid API key.")
        );
        assert_eq!(said("<html>Bad gateway</html>"), None);
    }
}
