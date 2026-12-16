//! Reading a shop's page about a piece: its name, its photos and its size,
//! from the product facts shops put in their pages for search engines
//! (schema.org's Product, Open Graph), or the page's own words. A Shopify
//! shop may have a 3D model of it too. No new crates: the page is only
//! looked through for those.

use serde_json::Value;

use super::dims::{self, Size};
use super::html::{decode, ld_json, metas, text_of, title};

/// What a page says about what it sells.
#[derive(Debug, Default, PartialEq)]
pub struct Product {
    pub name: Option<String>,
    /// Photos' addresses, the main one first.
    pub photos: Vec<String>,
    pub size: Size,
    /// The page is a Shopify shop's (which can have 3D models of what it sells).
    pub shopify: bool,
}

/// Looks through a page (at `base`) for the product it's about.
pub fn product_of(html: &str, base: &str) -> Product {
    let mut out = Product {
        shopify: html.contains("cdn.shopify.com") || html.contains("Shopify.shop"),
        ..Default::default()
    };
    let mut words = String::new();
    for block in ld_json(html) {
        for p in products(&block) {
            if out.name.is_none() {
                out.name = p["name"].as_str().map(clean);
            }
            for photo in images(&p["image"]) {
                push_photo(&mut out.photos, base, &photo);
            }
            let size = Size {
                width: dims::length_of(&p["width"]).or_else(|| named(&p, "width")),
                depth: dims::length_of(&p["depth"]).or_else(|| named(&p, "depth")),
                height: dims::length_of(&p["height"]).or_else(|| named(&p, "height")),
            };
            out.size = out.size.or(size);
            if let Some(d) = p["description"].as_str() {
                words.push_str(d);
                words.push('\n');
            }
        }
    }
    let metas = metas(html);
    let meta = |key: &str| {
        metas
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(key))
            .map(|(_, v)| v.clone())
    };
    if out.name.is_none() {
        out.name = meta("og:title").or_else(|| title(html)).map(|t| clean(&t));
    }
    for (k, v) in &metas {
        if k.eq_ignore_ascii_case("og:image") || k.eq_ignore_ascii_case("og:image:secure_url") {
            push_photo(&mut out.photos, base, v);
        }
    }
    if let Some(d) = meta("og:description").or_else(|| meta("description")) {
        words.push_str(&d);
        words.push('\n');
    }
    words.push_str(&text_of(html));
    out.size = out.size.or(dims::from_text(&words));
    out.photos.truncate(6);
    out
}

/// A Shopify product's 3D model (a GLB), from its `.js` answer.
pub fn shopify_model(product: &Value) -> Option<String> {
    product["media"].as_array()?.iter().find_map(|m| {
        if m["media_type"].as_str() != Some("model") {
            return None;
        }
        m["sources"].as_array()?.iter().find_map(|s| {
            let url = s["url"].as_str()?;
            (s["format"].as_str() == Some("glb") || url.to_ascii_lowercase().contains(".glb"))
                .then(|| absolute("https://cdn.shopify.com/", url))
        })
    })
}

/// Where a Shopify product page's facts are: the same address with `.js`.
pub fn shopify_facts(page: &str) -> Option<String> {
    let bare = page.split(['?', '#']).next()?.trim_end_matches('/');
    bare.contains("/products/").then(|| format!("{bare}.js"))
}

/// The products in a JSON-LD block: at its top, in a list, in `@graph`, or a product group's first.
fn products(v: &Value) -> Vec<Value> {
    let is = |v: &Value, t: &str| match &v["@type"] {
        Value::String(s) => s == t,
        Value::Array(a) => a.iter().any(|x| x.as_str() == Some(t)),
        _ => false,
    };
    match v {
        Value::Array(list) => list.iter().flat_map(products).collect(),
        Value::Object(o) if o.contains_key("@graph") => products(&o["@graph"]),
        _ if is(v, "Product") => vec![v.clone()],
        _ if is(v, "ProductGroup") => {
            let mut group = v.clone();
            if let Some(first) = v["hasVariant"].as_array().and_then(|a| a.first()) {
                for k in ["image", "width", "depth", "height"] {
                    if group[k].is_null() {
                        group[k] = first[k].clone();
                    }
                }
            }
            vec![group]
        }
        _ => Vec::new(),
    }
}

/// A size schema.org names in `additionalProperty`: `{ "name": "Width", "value": "70 cm" }`.
fn named(p: &Value, name: &str) -> Option<f64> {
    p["additionalProperty"].as_array()?.iter().find_map(|a| {
        let n = a["name"].as_str()?.to_ascii_lowercase();
        if !n.contains(name) {
            return None;
        }
        match &a["value"] {
            Value::String(s) => dims::length(s),
            Value::Number(n) => {
                dims::length_of(&serde_json::json!({ "value": n, "unitCode": a["unitCode"] }))
            }
            _ => None,
        }
    })
}

/// A product's `image`: an address, a list of them, or ImageObjects.
fn images(v: &Value) -> Vec<String> {
    match v {
        Value::String(s) => vec![s.clone()],
        Value::Array(a) => a.iter().flat_map(images).collect(),
        Value::Object(o) => o
            .get("url")
            .or_else(|| o.get("contentUrl"))
            .and_then(|u| u.as_str())
            .map(|u| vec![u.to_string()])
            .unwrap_or_default(),
        _ => Vec::new(),
    }
}

fn push_photo(photos: &mut Vec<String>, base: &str, href: &str) {
    let url = absolute(base, href.trim());
    if url.starts_with("http") && !photos.contains(&url) {
        photos.push(url);
    }
}

/// An address on a page, made whole: `//cdn…`, `/images/…` or a full one.
pub fn absolute(base: &str, href: &str) -> String {
    let href = decode(href);
    if href.starts_with("http://") || href.starts_with("https://") {
        return href;
    }
    let scheme = if base.starts_with("http://") {
        "http:"
    } else {
        "https:"
    };
    if let Some(rest) = href.strip_prefix("//") {
        return format!("{scheme}//{rest}");
    }
    let host_end = base
        .find("://")
        .map(|i| i + 3)
        .and_then(|i| base[i..].find('/').map(|j| i + j))
        .unwrap_or(base.len());
    if href.starts_with('/') {
        return format!("{}{href}", &base[..host_end]);
    }
    let dir = base[..base
        .rfind('/')
        .filter(|&i| i >= host_end)
        .unwrap_or(host_end)]
        .to_string();
    format!("{dir}/{href}")
}

/// A name without the shop's own name after it ("Contour chair | Northgate").
fn clean(name: &str) -> String {
    let name = decode(name);
    let cut = [" | ", " – ", " — ", " - "]
        .iter()
        .filter_map(|s| name.find(s))
        .min();
    let short = cut.map_or(name.as_str(), |i| &name[..i]).trim();
    if short.len() >= 3 {
        short.to_string()
    } else {
        name.trim().to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const PAGE: &str = r#"<!doctype html><html><head>
<title>Contour lounge chair, mustard | Northgate Home</title>
<meta property="og:title" content="Contour lounge chair, mustard">
<meta property="og:image" content="//cdn.northgate.example/chair-front.jpg?v=2&amp;w=1200" />
<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[{"@type":"BreadcrumbList"},{"@type":"Product","name":"Contour lounge chair, mustard",
 "image":["/media/chair-front.jpg",{"@type":"ImageObject","url":"https://cdn.northgate.example/chair-side.jpg"}],
 "width":{"@type":"QuantitativeValue","value":70,"unitCode":"CMT"},
 "additionalProperty":[{"name":"Overall height","value":"99 cm"}]}]}
</script></head><body><h1>Contour lounge chair</h1>
<dl><dt>Depth</dt><dd>82 cm</dd></dl><script>var x = "Width: 3 cm";</script></body></html>"#;

    #[test]
    fn a_product_page() {
        let p = product_of(PAGE, "https://northgate.example/p/contour-lounge-chair");
        assert_eq!(p.name.as_deref(), Some("Contour lounge chair, mustard"));
        assert_eq!(
            p.photos,
            vec![
                "https://northgate.example/media/chair-front.jpg",
                "https://cdn.northgate.example/chair-side.jpg",
                "https://cdn.northgate.example/chair-front.jpg?v=2&w=1200",
            ]
        );
        assert_eq!(p.size.width, Some(0.7));
        assert_eq!(p.size.height, Some(0.99));
        // From the page's own words; a script's aren't read.
        assert_eq!(p.size.depth, Some(0.82));
        assert!(!p.shopify);
    }

    #[test]
    fn a_page_with_only_open_graph() {
        let html = r#"<head><meta name="twitter:card" content="x"><meta content="Oak armchair - Black leather – Shop" property="og:title"><meta property='og:image' content='https://img.example/a.png'></head>"#;
        let p = product_of(html, "https://shop.example/oak");
        assert_eq!(p.name.as_deref(), Some("Oak armchair"));
        assert_eq!(p.photos, vec!["https://img.example/a.png"]);
        assert_eq!(p.size, Size::default());
    }

    #[test]
    fn a_shopify_products_model() {
        let facts = json!({ "media": [
            { "media_type": "image", "src": "//cdn.shopify.com/a.jpg" },
            { "media_type": "model", "sources": [
                { "format": "usdz", "url": "https://cdn.shopify.com/m.usdz" },
                { "format": "glb", "url": "https://cdn.shopify.com/3d/models/chair.glb" } ] } ] });
        assert_eq!(
            shopify_model(&facts).as_deref(),
            Some("https://cdn.shopify.com/3d/models/chair.glb")
        );
        assert_eq!(
            shopify_facts("https://shop.example/products/chair?variant=1").as_deref(),
            Some("https://shop.example/products/chair.js")
        );
        assert_eq!(shopify_facts("https://shop.example/collections/all"), None);
    }

    #[test]
    fn addresses_made_whole() {
        assert_eq!(
            absolute("https://a.example/p/x", "//cdn.example/i.jpg"),
            "https://cdn.example/i.jpg"
        );
        assert_eq!(
            absolute("https://a.example/p/x", "/i.jpg"),
            "https://a.example/i.jpg"
        );
        assert_eq!(
            absolute("https://a.example/p/x", "i.jpg"),
            "https://a.example/p/i.jpg"
        );
        assert_eq!(
            absolute("https://a.example", "i.jpg"),
            "https://a.example/i.jpg"
        );
    }
}
