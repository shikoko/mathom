//! The files of 3D models: what a model file uses beside it, where a
//! staged one is, and whether a light copy came out right.

use std::collections::BTreeSet;
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Component, Path, PathBuf};

use crate::model_types::ModelKind;
use crate::{Error, Result};

/// The model files MATHOM reads, by extension: meshes, then splats.
pub const MODEL_TYPES: &[&str] = &[
    "glb", "gltf", "obj", "usdz", "usd", "usda", "usdc", "spz", "ply",
];

/// The light copy is made small; one bigger than this didn't come from MATHOM.
const MOST_LIGHT: usize = 64 * 1024 * 1024;

/// The light copy's file name, for each kind.
pub(crate) fn light_name(kind: ModelKind) -> &'static str {
    match kind {
        ModelKind::Mesh => "light.glb",
        ModelKind::Splat => "light.spz",
    }
}

/// A light copy as MATHOM makes it: a GLB for a mesh, a (gzipped) SPZ for a
/// splat, and not too big.
pub(crate) fn check_light(light: &[u8], kind: ModelKind) -> Result<()> {
    let magic: &[u8] = match kind {
        ModelKind::Mesh => b"glTF",
        ModelKind::Splat => &[0x1f, 0x8b],
    };
    if light.len() < 12 || !light.starts_with(magic) || light.len() > MOST_LIGHT {
        return Err(Error::invalid(
            "The scan's light copy didn't come out right. Try it again.",
        ));
    }
    Ok(())
}

/// A PLY file of a Gaussian splat says so in its header: each point has an
/// opacity, a size and a turn. One without them is a mesh or a plain point
/// cloud, which MATHOM doesn't read.
pub(crate) fn ply_is_splat(path: &Path) -> bool {
    let mut head = Vec::new();
    let Ok(file) = fs::File::open(path) else {
        return false;
    };
    if file.take(64 * 1024).read_to_end(&mut head).is_err() {
        return false;
    }
    let text = String::from_utf8_lossy(&head);
    let Some(end) = text.find("end_header") else {
        return false;
    };
    let header = &text[..end];
    header.starts_with("ply")
        && ["opacity", "scale_0", "rot_0"]
            .iter()
            .all(|p| header.lines().any(|l| l.trim().ends_with(&format!(" {p}"))))
}

/// A file a model uses, by its path from the model's folder.
pub(crate) struct Used {
    pub path: PathBuf,
    /// Without it the model can't be read at all.
    pub needed: bool,
}

pub(crate) fn extension(name: &str) -> String {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

/// Ids name folders, so only ids MATHOM made are let through.
pub(crate) fn check_id(id: &str) -> Result<()> {
    if id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        Ok(())
    } else {
        Err(Error::NotFound("scan"))
    }
}

/// A path written inside a model file, if it's one beside it or below; never
/// one that climbs out of the model's folder or starts somewhere else.
fn beside(written: &str) -> Option<PathBuf> {
    let written = percent_decoded(written.trim()).replace('\\', "/");
    let path = PathBuf::from(&written);
    let plain = path.components().all(|c| matches!(c, Component::Normal(_)));
    (plain && !written.is_empty() && !written.contains(':')).then_some(path)
}

/// `%20` and the like in a glTF's addresses, as the characters they stand for.
fn percent_decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let hex = |b: u8| (b as char).to_digit(16).map(|d| d as u8);
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (hex(bytes[i + 1]), hex(bytes[i + 2]))
        {
            out.push(hi * 16 + lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A glTF's buffers (needed) and pictures (it can do without).
pub(crate) fn gltf_uses(source: &Path) -> Result<Vec<Used>> {
    let text = fs::read(source)?;
    let json: serde_json::Value = serde_json::from_slice(&text)
        .map_err(|_| Error::invalid("That glTF file can't be read."))?;
    let mut out = Vec::new();
    let mut seen = BTreeSet::new();
    for (list, needed) in [("buffers", true), ("images", false)] {
        for entry in json[list].as_array().into_iter().flatten() {
            let Some(uri) = entry["uri"].as_str() else {
                continue;
            };
            if uri.starts_with("data:") {
                continue;
            }
            if let Some(path) = beside(uri)
                && seen.insert(path.clone())
            {
                out.push(Used { path, needed });
            }
        }
    }
    Ok(out)
}

/// An OBJ's material files and the pictures they use. Without them it's
/// still a shape, only grey.
pub(crate) fn obj_uses(source: &Path) -> Vec<Used> {
    let beside_obj = source.parent().unwrap_or(Path::new(""));
    let mut seen = BTreeSet::new();
    let mut out = Vec::new();
    let mut add = |path: PathBuf, out: &mut Vec<Used>| {
        if seen.insert(path.clone()) {
            out.push(Used {
                path,
                needed: false,
            });
        }
    };
    let Ok(file) = fs::File::open(source) else {
        return out;
    };
    let mut materials = Vec::new();
    for line in BufReader::new(file).split(b'\n').map_while(|l| l.ok()) {
        let Some(rest) = line.strip_prefix(b"mtllib") else {
            continue;
        };
        let rest = String::from_utf8_lossy(rest);
        let rest = rest.trim();
        // Usually one name, which may have spaces in it; a line can list several.
        let names: Vec<&str> = if rest.matches(".mtl").count() <= 1 {
            vec![rest]
        } else {
            rest.split_whitespace().collect()
        };
        for name in names {
            if let Some(path) = beside(name) {
                materials.push(path.clone());
                add(path, &mut out);
            }
        }
    }
    for material in materials {
        let Ok(text) = fs::read(beside_obj.join(&material)) else {
            continue;
        };
        let folder = material.parent().map(Path::to_path_buf).unwrap_or_default();
        for line in String::from_utf8_lossy(&text).lines() {
            let line = line.trim();
            let keyword = line
                .split_whitespace()
                .next()
                .unwrap_or("")
                .to_ascii_lowercase();
            if !(keyword.starts_with("map_")
                || matches!(keyword.as_str(), "bump" | "disp" | "decal" | "norm"))
            {
                continue;
            }
            // The picture comes last, after any options.
            let Some(name) = line.split_whitespace().last() else {
                continue;
            };
            if let Some(path) = beside(name) {
                add(folder.join(path), &mut out);
            }
        }
    }
    out
}

/// The model file in a staged folder (the rest are files it uses).
pub(crate) fn main_file(dir: &Path) -> Option<String> {
    fs::read_dir(dir).ok()?.flatten().find_map(|entry| {
        let name = entry.file_name().into_string().ok()?;
        (entry.path().is_file() && MODEL_TYPES.contains(&extension(&name).as_str())).then_some(name)
    })
}

pub(crate) fn folder_size(dir: &Path) -> Result<u64> {
    let mut size = 0;
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let meta = entry.metadata()?;
        size += if meta.is_dir() {
            folder_size(&entry.path())?
        } else {
            meta.len()
        };
    }
    Ok(size)
}
