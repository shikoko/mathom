//! From a shop's page or a photo to a model on the piece: the page is read
//! for the photo and size, the photo goes to Tripo, and the model it makes
//! comes back staged, like a scan the person chose, for the UI to make its
//! light copy, size it and keep it on the piece.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use mathom_core::{Error, StagedModel};
use serde::{Deserialize, Serialize};
use tauri::State;
use tauri::ipc::Channel;
use ts_rs::TS;

use super::dims::Size;
use super::{Maker, read_capped, shop, tripo};
use crate::AppState;
use crate::commands::with;

/// A page is read up to this many bytes; a photo, and a model, these.
const MOST_PAGE: u64 = 5 << 20;
const MOST_PHOTO: u64 = 20 << 20;
const MOST_MODEL: u64 = 150 << 20;
/// Photos of a piece kept from its page, the main one first.
const PHOTOS: usize = 4;
/// How long a model may take, and how often to ask.
const LONGEST: Duration = Duration::from_secs(600);
const EVERY: Duration = Duration::from_millis(2500);

/// A photo from a shop's page: where it was, and the copy fetched to show.
#[derive(Serialize, Clone, Debug, TS)]
#[serde(rename_all = "camelCase")]
pub struct ShopPhoto {
    pub url: String,
    pub path: String,
}

/// What a shop's page says about a piece.
#[derive(Serialize, Clone, Debug, TS)]
#[serde(rename_all = "camelCase")]
#[ts(optional_fields = nullable)]
pub struct ShopPage {
    pub url: String,
    /// The shop's address, like "northgate.example".
    pub host: String,
    pub name: Option<String>,
    pub photos: Vec<ShopPhoto>,
    pub size: Size,
    /// A 3D model the shop has of it (a GLB), to use as it is.
    pub model: Option<String>,
}

/// The photo to make a model from: a file (the person's, or one fetched
/// from a page), with its address on the web if it has one.
#[derive(Deserialize, Debug, TS)]
#[serde(rename_all = "camelCase")]
#[ts(optional_fields = nullable)]
pub struct MakeFrom {
    pub path: String,
    pub url: Option<String>,
    /// What to call the model's file: the piece's name, or the product's.
    pub name: String,
}

/// How far making a model has got.
#[derive(Serialize, Clone, Debug, TS)]
#[serde(rename_all = "camelCase")]
pub struct MakeProgress {
    /// "sending" the photo, "waiting" its turn, "making" it, "fetching" the model.
    pub step: String,
    /// 0 to 100, while it's being made.
    pub progress: u8,
}

/// A model made, staged, and what it cost.
#[derive(Serialize, Clone, Debug, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "MadeModel", optional_fields = nullable)]
pub struct Made {
    pub staged: StagedModel,
    pub credits: Option<f64>,
}

/// Reads a shop's page for the piece it sells, and fetches its photos.
#[tauri::command]
pub async fn read_shop(state: State<'_, Maker>, url: String) -> Result<ShopPage, String> {
    let url = url.trim().to_string();
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return Err("Paste the whole address of the shop's page, starting https://.".into());
    }
    let host = url.split('/').nth(2).unwrap_or("").to_string();
    let response = state
        .http
        .get(&url)
        .header("Accept", "text/html,application/xhtml+xml")
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| format!("Couldn't reach {host}: {e}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "{host} wouldn't show the page to MATHOM ({}). Save a photo of it from the page and use that.",
            response.status()
        ));
    }
    let page_url = response.url().to_string();
    let html =
        String::from_utf8_lossy(&read_capped(response, MOST_PAGE, "The page").await?).into_owned();
    let product = shop::product_of(&html, &page_url);
    if product.photos.is_empty() {
        return Err(format!(
            "MATHOM couldn't find a photo of it on {host}'s page. Save a photo of it from the page and use that."
        ));
    }
    let folder = fresh(&state.incoming)?;
    let mut photos = Vec::new();
    for (n, photo) in product.photos.iter().enumerate() {
        if photos.len() == PHOTOS {
            break;
        }
        if let Ok(path) = fetch_photo(&state.http, photo, &folder, n).await {
            photos.push(ShopPhoto {
                url: photo.clone(),
                path: path.to_string_lossy().into_owned(),
            });
        }
    }
    if photos.is_empty() {
        return Err(format!(
            "{host} wouldn't let MATHOM fetch the photos. Save one from the page and use that."
        ));
    }
    let model = match (product.shopify, shop::shopify_facts(&page_url)) {
        (true, Some(facts)) => shopify_model(&state.http, &facts).await,
        _ => None,
    };
    Ok(ShopPage {
        url: page_url,
        host,
        name: product.name,
        photos,
        size: product.size,
        model,
    })
}

/// Makes a model from a photo with Tripo, and stages it.
#[tauri::command]
pub async fn make_model(
    state: State<'_, Maker>,
    library: State<'_, AppState>,
    from: MakeFrom,
    progress: Channel<MakeProgress>,
) -> Result<Made, String> {
    let key = state.key()?;
    let tell = |step: &str, n: u8| {
        let _ = progress.send(MakeProgress {
            step: step.into(),
            progress: n,
        });
    };
    tell("sending", 0);
    let bytes = fs::read(&from.path).map_err(|_| "Couldn't read the photo.".to_string())?;
    let input = match photo_kind(&bytes) {
        Some(ext) => tripo::upload(&state.http, &key, &bytes, &format!("photo.{ext}")).await?,
        None => from
            .url
            .clone()
            .ok_or("Tripo takes photos as JPEG or PNG. Save it as one of those and try again.")?,
    };
    let task = tripo::start(&state.http, &key, &input).await?;
    let began = Instant::now();
    let (model, credits) = loop {
        tokio::time::sleep(EVERY).await;
        match tripo::task(&state.http, &key, &task).await? {
            tripo::Task::Going { queued, progress } => {
                tell(if queued { "waiting" } else { "making" }, progress)
            }
            tripo::Task::Made { model, credits } => break (model, credits),
            tripo::Task::Failed(why) => {
                return Err(format!(
                    "Tripo couldn't make a model from that photo: {why}. Try another, with the piece clear of other things."
                ));
            }
        }
        if began.elapsed() > LONGEST {
            return Err("Tripo is taking a long time. Try again later: you won't be billed twice for a model it hasn't made.".into());
        }
    };
    tell("fetching", 100);
    let glb = tripo::fetch(&state.http, &model, MOST_MODEL).await?;
    let staged = stage_bytes(&state.incoming, &library, &from.name, &glb)?;
    Ok(Made { staged, credits })
}

/// Fetches a shop's own 3D model of a piece, and stages it.
#[tauri::command]
pub async fn stage_shop_model(
    state: State<'_, Maker>,
    library: State<'_, AppState>,
    url: String,
    name: String,
) -> Result<StagedModel, String> {
    let response = state
        .http
        .get(&url)
        .timeout(Duration::from_secs(180))
        .send()
        .await
        .map_err(|e| format!("Couldn't fetch the shop's model: {e}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "Couldn't fetch the shop's model ({}).",
            response.status()
        ));
    }
    let glb = read_capped(response, MOST_MODEL, "The shop's model").await?;
    stage_bytes(&state.incoming, &library, &name, &glb)
}

/// A Shopify product's model, if it has one.
async fn shopify_model(http: &reqwest::Client, facts: &str) -> Option<String> {
    let response = http
        .get(facts)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .ok()?;
    let bytes = read_capped(response, MOST_PAGE, "The shop's facts")
        .await
        .ok()?;
    shop::shopify_model(&serde_json::from_slice(&bytes).ok()?)
}

async fn fetch_photo(
    http: &reqwest::Client,
    url: &str,
    folder: &Path,
    n: usize,
) -> Result<PathBuf, String> {
    let response = http
        .get(url)
        .header("Accept", "image/jpeg,image/png,image/webp")
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(response.status().to_string());
    }
    let bytes = read_capped(response, MOST_PHOTO, "The photo").await?;
    let ext = photo_kind(&bytes)
        .or_else(|| is_webp(&bytes).then_some("webp"))
        .ok_or("not a photo")?;
    let path = folder.join(format!("photo-{n}.{ext}"));
    fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    Ok(path)
}

/// JPEG or PNG, by its first bytes: what Tripo takes sent up.
pub fn photo_kind(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("jpg")
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else {
        None
    }
}

fn is_webp(bytes: &[u8]) -> bool {
    bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP"
}

/// A new folder to fetch into, beside staged models.
fn fresh(incoming: &Path) -> Result<PathBuf, String> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis());
    let folder = incoming.join(format!(
        "from-{now:x}-{}",
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    fs::create_dir_all(&folder).map_err(|e| format!("Couldn't make a folder for it: {e}"))?;
    Ok(folder)
}

/// Writes a GLB where staged models wait and stages it, named for the piece.
fn stage_bytes(
    incoming: &Path,
    library: &State<'_, AppState>,
    name: &str,
    glb: &[u8],
) -> Result<StagedModel, String> {
    if !glb.starts_with(b"glTF") {
        return Err("What came back isn't a 3D model (GLB).".into());
    }
    let folder = fresh(incoming)?;
    let path = folder.join(format!("{}.glb", file_name(name)));
    fs::write(&path, glb).map_err(|e| format!("Couldn't save the model: {e}"))?;
    let staged = with(library, |s| s.stage_model(&path)).map_err(|e: Error| e.to_string());
    let _ = fs::remove_dir_all(&folder);
    staged
}

/// A name that's safe as a file's on every system.
pub fn file_name(name: &str) -> String {
    let clean: String = name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | ',' | '(' | ')') {
                c
            } else {
                ' '
            }
        })
        .collect();
    let short: String = clean
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(60)
        .collect();
    if short.is_empty() {
        "Made model".into()
    } else {
        short
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn photos_are_told_by_their_first_bytes() {
        assert_eq!(photo_kind(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("jpg"));
        assert_eq!(photo_kind(b"\x89PNG\r\n\x1a\n...."), Some("png"));
        assert_eq!(photo_kind(b"RIFF....WEBPVP8 "), None);
        assert!(is_webp(b"RIFF\x10\0\0\0WEBPVP8 "));
    }

    #[test]
    fn file_names_are_safe() {
        assert_eq!(
            file_name("Contour lounge chair, mustard"),
            "Contour lounge chair, mustard"
        );
        assert_eq!(file_name("a/b\\c:d*"), "a b c d");
        assert_eq!(file_name("  "), "Made model");
    }
}
