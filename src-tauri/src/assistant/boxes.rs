//! Where something is on a picture, as each provider writes it and as
//! MATHOM keeps it: fractions of the picture's width and height.

use mathom_core::PhotoBox;

use super::Provider;

/// How a provider writes where a thing is on a picture. Gemini was trained
/// on `[ymin, xmin, ymax, xmax]`, so it's asked for that; the rest for
/// `[x_min, y_min, x_max, y_max]`. Both run from 0 to 1000.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum BoxOrder {
    XFirst,
    YFirst,
}

impl BoxOrder {
    pub fn of(provider: Provider) -> BoxOrder {
        if provider == Provider::Gemini {
            BoxOrder::YFirst
        } else {
            BoxOrder::XFirst
        }
    }

    /// How the answer's shape describes a box.
    pub fn note(self) -> &'static str {
        match self {
            BoxOrder::XFirst => {
                "[x_min, y_min, x_max, y_max], each from 0 to 1000 across the picture's width and height"
            }
            BoxOrder::YFirst => "[ymin, xmin, ymax, xmax], each from 0 to 1000",
        }
    }

    /// A box as fractions of the picture. Some models answer in pixels of
    /// the picture they were sent instead of 0 to 1000, so a box past 1000
    /// is read as pixels.
    pub fn spot(self, raw: &[f64], (width, height): (u32, u32)) -> Option<PhotoBox> {
        let [a, b, c, d] = <[f64; 4]>::try_from(raw).ok()?;
        if ![a, b, c, d].iter().all(|v| v.is_finite()) {
            return None;
        }
        let (x0, y0, x1, y1) = match self {
            BoxOrder::XFirst => (a, b, c, d),
            BoxOrder::YFirst => (b, a, d, c),
        };
        let pixels = x0.max(x1) > 1000.5 || y0.max(y1) > 1000.5;
        let (sx, sy) = if pixels {
            (width as f64, height as f64)
        } else {
            (1000.0, 1000.0)
        };
        let fit = |v: f64, s: f64| (v / s).clamp(0.0, 1.0);
        let (left, right) = (fit(x0.min(x1), sx), fit(x0.max(x1), sx));
        let (top, bottom) = (fit(y0.min(y1), sy), fit(y0.max(y1), sy));
        let (w, h) = (right - left, bottom - top);
        (w > 0.005 && h > 0.005).then_some(PhotoBox {
            x: left,
            y: top,
            w,
            h,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn near(b: PhotoBox, want: [f64; 4]) -> bool {
        [b.x, b.y, b.w, b.h]
            .iter()
            .zip(want)
            .all(|(got, want)| (got - want).abs() < 1e-9)
    }

    #[test]
    fn reads_boxes_the_way_each_provider_writes_them() {
        let gemini = BoxOrder::of(Provider::Gemini);
        let b = gemini
            .spot(&[100.0, 200.0, 300.0, 600.0], (1000, 500))
            .unwrap();
        assert!(near(b, [0.2, 0.1, 0.4, 0.2]), "{b:?}");
        let pixels = BoxOrder::of(Provider::Openai);
        let size = (1568, 1032);
        let b = pixels.spot(&[784.0, 516.0, 1568.0, 1032.0], size).unwrap();
        assert!(near(b, [0.5, 0.5, 0.5, 0.5]), "{b:?}");
        assert!(pixels.spot(&[1.0, 2.0, 3.0], size).is_none());
        assert!(pixels.spot(&[500.0, 500.0, 500.0, 900.0], size).is_none());
        assert!(gemini.note().starts_with("[ymin"));
    }
}
