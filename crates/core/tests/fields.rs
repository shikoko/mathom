use chrono::NaiveDate;
use mathom_core::{Error, FieldKind, ItemField, ItemInput, Store};
use tempfile::TempDir;

fn field(label: &str, kind: FieldKind, value: &str) -> ItemField {
    ItemField {
        label: label.into(),
        kind,
        value: value.into(),
    }
}

fn lamp(fields: Vec<ItemField>) -> ItemInput {
    ItemInput {
        name: "Desk lamp".into(),
        fields,
        ..Default::default()
    }
}

#[test]
fn items_keep_the_fields_added_to_them() {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let item = store
        .create_item(lamp(vec![
            field(" Model ", FieldKind::Text, " Arc 2 "),
            field("Bulb", FieldKind::Text, "  "),
            field("Watts", FieldKind::Number, "7,5"),
            field("Cleaned", FieldKind::Date, "2025-06-01"),
            field("Product page", FieldKind::Link, "example.com/lamp"),
        ]))
        .unwrap();
    // Trimmed, empty ones dropped, numbers and links tidied, order kept.
    assert_eq!(
        item.fields,
        [
            field("Model", FieldKind::Text, "Arc 2"),
            field("Watts", FieldKind::Number, "7.5"),
            field("Cleaned", FieldKind::Date, "2025-06-01"),
            field("Product page", FieldKind::Link, "https://example.com/lamp"),
        ]
    );

    // Updates replace them.
    let mut input = lamp(vec![field("Model", FieldKind::Text, "Arc 3")]);
    input.place_id = None;
    let updated = store.update_item(&item.summary.id, input).unwrap();
    assert_eq!(updated.fields, [field("Model", FieldKind::Text, "Arc 3")]);
}

#[test]
fn search_finds_fields() {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    store
        .create_item(lamp(vec![field("Colour", FieldKind::Text, "Teal")]))
        .unwrap();
    assert_eq!(store.search("teal").unwrap().items.len(), 1);
    assert_eq!(store.search("colour").unwrap().items.len(), 1);

    let today = NaiveDate::from_ymd_opt(2026, 12, 8).unwrap();
    let sample = TempDir::new().unwrap();
    let mut store = Store::open(sample.path()).unwrap();
    store.seed_sample(today).unwrap();
    let hits = store.search("frame size").unwrap();
    assert_eq!(hits.items[0].name, "Road bike");
}

#[test]
fn fields_are_checked() {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    for bad in [
        field("", FieldKind::Text, "Something"),
        field("Watts", FieldKind::Number, "bright"),
        field("Cleaned", FieldKind::Date, "June"),
        field("Page", FieldKind::Link, "ftp://example.com"),
        field("Page", FieldKind::Link, "two words"),
    ] {
        let label = format!("{bad:?}");
        assert!(
            matches!(store.create_item(lamp(vec![bad])), Err(Error::Invalid(_))),
            "{label} should be refused"
        );
    }
    let many = (0..51)
        .map(|n| field(&format!("Field {n}"), FieldKind::Text, "x"))
        .collect();
    assert!(matches!(
        store.create_item(lamp(many)),
        Err(Error::Invalid(_))
    ));
}
