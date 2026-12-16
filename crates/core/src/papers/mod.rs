//! Papers: passports, contracts, policies, certificates, manuals and
//! receipts, kept as a PDF or as photos of their pages. Each says where its
//! paper original is kept, and can belong to an item and lead to a renewal.
//! The words on their pages are read once, and kept so they can be found.
//!
//! The screens say "papers": the system already has a folder named for the
//! other word, and the vault must never write that word to disk.

mod files;
mod find;
mod rows;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::types::Crumb;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum PaperKind {
    /// Passports, ID cards, birth and marriage certificates.
    Identity,
    /// The lease or deeds, energy certificates, the home's bills.
    Home,
    /// Bank, pension, tax.
    Money,
    Insurance,
    Health,
    Car,
    /// Work and school: contracts, diplomas.
    Work,
    Manuals,
    Receipts,
    Other,
}

/// How the words on a file's pages were read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum PaperRead {
    /// From the PDF's own text.
    Pdf,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Paper {
    pub id: String,
    pub title: String,
    pub kind: PaperKind,
    /// Who it's for, like "Ana".
    pub for_whom: Option<String>,
    /// Who issued it, like the passport office or the insurer.
    pub issuer: Option<String>,
    pub number: Option<String>,
    /// The day it's dated, 'YYYY-MM-DD'.
    pub dated: Option<String>,
    /// The day it ends, 'YYYY-MM-DD'.
    pub ends: Option<String>,
    /// Where the paper original is kept.
    pub place_id: Option<String>,
    /// From the home down to where the original is kept.
    pub place_path: Vec<Crumb>,
    /// A word on the spot, like "blue folder".
    pub kept_note: Option<String>,
    pub item_id: Option<String>,
    pub item_name: Option<String>,
    /// The renewal that follows its end date.
    pub renewal_id: Option<String>,
    pub renewal_name: Option<String>,
    pub note: Option<String>,
    /// Its PDF, or a photo of each page, in order.
    pub files: Vec<PaperFile>,
    pub created_at: String,
    pub updated_at: String,
}

/// A paper's PDF, or a photo of one of its pages.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PaperFile {
    pub id: String,
    pub file_name: String,
    /// Absolute path on this computer.
    pub path: String,
    pub mime: Option<String>,
    pub size: i64,
    /// How many pages it has, once its words are read.
    pub pages: Option<u32>,
    /// How its words were read; null until they are.
    pub read_by: Option<PaperRead>,
}

/// A paper as the add and edit form sends it.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PaperInput {
    pub title: String,
    pub kind: PaperKind,
    pub for_whom: Option<String>,
    pub issuer: Option<String>,
    pub number: Option<String>,
    pub dated: Option<String>,
    pub ends: Option<String>,
    pub place_id: Option<String>,
    pub kept_note: Option<String>,
    pub item_id: Option<String>,
    pub renewal_id: Option<String>,
    pub note: Option<String>,
}

/// A paper that has every word looked for, best first, with the places on
/// its pages they were found.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PaperFound {
    pub paper_id: String,
    /// Up to three, best first.
    pub hits: Vec<PaperHit>,
    /// How many pages have a word on them, beyond the hits shown.
    pub more_pages: u32,
}

/// A few words around what was found: on a page, or in the paper's details.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PaperHit {
    /// The file and its page, counted from 1; both null in its details.
    pub file_id: Option<String>,
    pub page: Option<u32>,
    pub words: Vec<Lit>,
}

/// A run of words, lit when it's one that was looked for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
pub struct Lit {
    pub text: String,
    pub lit: bool,
}

/// How a paper's kind or how it was read is written in the database.
fn as_text<T: Serialize>(value: T) -> String {
    match serde_json::to_value(value) {
        Ok(serde_json::Value::String(text)) => text,
        _ => String::new(),
    }
}
