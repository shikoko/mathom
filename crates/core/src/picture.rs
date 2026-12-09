//! Photos for the assistant: turned upright, made smaller, and cropped into
//! the photos of the items it finds.

use std::fs;
use std::io::Cursor;
use std::path::Path;

use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ImageDecoder, ImageReader};

use crate::model::PhotoBox;
use crate::{Error, Result};

/// The longest side of the copy kept while a scan waits in the inbox. Big
/// enough for sharp crops of small things, small enough to stay light.
pub const KEEP_EDGE: u32 = 3000;

/// A JPEG in memory, with its size.
pub struct Picture {
    pub jpeg: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

/// Reads a photo, turns it the way the camera held it, and makes it no
/// bigger than `edge` on its longest side.
pub fn load(source: &Path, edge: u32) -> Result<DynamicImage> {
    let name = source
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "That photo".to_string());
    let extension = source
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if matches!(extension.as_str(), "heic" | "heif") {
        return Err(Error::invalid(format!(
            "{name} is a HEIC photo, which MATHOM can't read yet. Save it as a JPEG and scan that."
        )));
    }
    let unreadable = || Error::invalid(format!("{name} isn't a photo MATHOM can read."));
    let reader = ImageReader::open(source)
        .map_err(|_| Error::invalid(format!("Couldn't open {name}.")))?
        .with_guessed_format()
        .map_err(|_| unreadable())?;
    let mut decoder = reader.into_decoder().map_err(|_| unreadable())?;
    let orientation = decoder.orientation().ok();
    let mut image = DynamicImage::from_decoder(decoder).map_err(|_| unreadable())?;
    if let Some(orientation) = orientation {
        image.apply_orientation(orientation);
    }
    Ok(shrink(image, edge))
}

/// Makes a picture no bigger than `edge` on its longest side.
pub fn shrink(image: DynamicImage, edge: u32) -> DynamicImage {
    if image.width().max(image.height()) <= edge {
        image
    } else {
        image.resize(edge, edge, FilterType::CatmullRom)
    }
}

pub fn jpeg(image: &DynamicImage, quality: u8) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    DynamicImage::ImageRgb8(image.to_rgb8())
        .write_with_encoder(JpegEncoder::new_with_quality(
            &mut Cursor::new(&mut bytes),
            quality,
        ))
        .map_err(|e| Error::invalid(format!("Couldn't save the photo: {e}")))?;
    Ok(bytes)
}

/// The kept copy of a scan, made smaller for sending to the assistant.
pub fn for_assistant(kept: &Path, edge: u32) -> Result<Picture> {
    let image = load(kept, edge)?;
    Ok(Picture {
        jpeg: jpeg(&image, 85)?,
        width: image.width(),
        height: image.height(),
    })
}

/// Saves a photo as the kept copy of a scan. Returns its size.
pub fn keep(source: &Path, target: &Path) -> Result<(u32, u32)> {
    let image = load(source, KEEP_EDGE)?;
    if let Some(dir) = target.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(target, jpeg(&image, 88)?)?;
    Ok((image.width(), image.height()))
}

/// Cuts a thing out of a photo with a little room around it, for its own
/// photo: 4:3, the shape items' photos are shown in, so a tall or long
/// thing is whole in its tile, with the photo around it filling the sides.
/// Without a box, the whole photo.
pub fn crop(image: &DynamicImage, photo_box: Option<PhotoBox>) -> DynamicImage {
    let Some(b) = photo_box else {
        return shrink(image.clone(), 1600);
    };
    let (w, h) = (image.width() as f64, image.height() as f64);
    // A tenth of the thing's size on every side, and never less than a few
    // pixels, but no bigger than the photo.
    let pw = (b.w * w * 1.2).max(b.w * w + 16.0).min(w);
    let ph = (b.h * h * 1.2).max(b.h * h + 16.0).min(h);
    // Then widened or heightened to 4:3, as far as the photo goes.
    let (cw, ch) = if pw < ph * 4.0 / 3.0 {
        ((ph * 4.0 / 3.0).min(w), ph)
    } else {
        (pw, (pw * 3.0 / 4.0).min(h))
    };
    let (cx, cy) = ((b.x + b.w / 2.0) * w, (b.y + b.h / 2.0) * h);
    let (left, right) = fit(cx - cw / 2.0, cx + cw / 2.0, w);
    let (top, bottom) = fit(cy - ch / 2.0, cy + ch / 2.0, h);
    let cut = image.crop_imm(
        left as u32,
        top as u32,
        ((right - left) as u32).max(1),
        ((bottom - top) as u32).max(1),
    );
    shrink(cut, 1600)
}

/// Slides a span back inside `0..size`, cutting it only if it's longer.
fn fit(start: f64, end: f64, size: f64) -> (f64, f64) {
    let length = (end - start).min(size).round();
    let start = start.clamp(0.0, size - length).round();
    (start, start + length)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, RgbImage};

    fn photo(dir: &Path, w: u32, h: u32) -> std::path::PathBuf {
        let path = dir.join("photo.png");
        RgbImage::from_pixel(w, h, Rgb([200, 120, 40]))
            .save(&path)
            .unwrap();
        path
    }

    #[test]
    fn keeps_a_smaller_upright_copy() {
        let dir = tempfile::tempdir().unwrap();
        let source = photo(dir.path(), 4000, 2000);
        let target = dir.path().join("scans/kept.jpg");
        assert_eq!(keep(&source, &target).unwrap(), (3000, 1500));
        let picture = for_assistant(&target, 1568).unwrap();
        assert_eq!((picture.width, picture.height), (1568, 784));
        assert_eq!(&picture.jpeg[..2], &[0xFF, 0xD8]);
    }

    #[test]
    fn small_photos_stay_their_size() {
        let dir = tempfile::tempdir().unwrap();
        let source = photo(dir.path(), 800, 600);
        let target = dir.path().join("kept.jpg");
        assert_eq!(keep(&source, &target).unwrap(), (800, 600));
    }

    #[test]
    fn says_which_photos_it_cant_read() {
        let dir = tempfile::tempdir().unwrap();
        let heic = dir.path().join("IMG_0001.HEIC");
        fs::write(&heic, b"not really").unwrap();
        let error = load(&heic, 100).unwrap_err().to_string();
        assert!(error.contains("HEIC"), "{error}");
        let text = dir.path().join("notes.jpg");
        fs::write(&text, b"hello").unwrap();
        let error = load(&text, 100).unwrap_err().to_string();
        assert_eq!(error, "notes.jpg isn't a photo MATHOM can read.");
    }

    #[test]
    fn crops_with_room_around_and_stays_inside() {
        let image = DynamicImage::ImageRgb8(RgbImage::new(1000, 500));
        let b = PhotoBox {
            x: 0.1,
            y: 0.2,
            w: 0.2,
            h: 0.4,
        };
        let cut = crop(&image, Some(b));
        // 200 x 200 plus a tenth on each side, widened to 4:3.
        assert_eq!((cut.width(), cut.height()), (320, 240));
        let edge = PhotoBox {
            x: 0.9,
            y: 0.9,
            w: 0.1,
            h: 0.1,
        };
        // In the corner, the crop slides back inside the photo.
        let cut = crop(&image, Some(edge));
        assert_eq!((cut.width(), cut.height()), (120, 90));
        let tall = PhotoBox {
            x: 0.5,
            y: 0.0,
            w: 0.02,
            h: 1.0,
        };
        // As tall as the photo, so only as wide as 4:3 of that.
        assert_eq!(crop(&image, Some(tall)).height(), 500);
        assert_eq!(crop(&image, Some(tall)).width(), 667);
        assert_eq!(crop(&image, None).width(), 1000);
    }
}
