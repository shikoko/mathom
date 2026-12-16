use std::fs;
use std::path::PathBuf;

use chrono::NaiveDate;
use mathom_core::{
    Error, ItemFilter, PaperInput, PaperKind, PaperRead, RenewalKind, RenewalVerb, Store,
};
use tempfile::TempDir;

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, 16).unwrap()
}

fn open() -> (TempDir, Store) {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    store.seed_sample(today()).unwrap();
    (dir, store)
}

fn passport() -> PaperInput {
    PaperInput {
        title: "Passport".into(),
        kind: PaperKind::Identity,
        for_whom: Some(" Ana ".into()),
        issuer: Some("Passport Office".into()),
        number: Some("X1234567".into()),
        dated: Some("2017-02-18".into()),
        ends: Some("2027-02-18".into()),
        place_id: None,
        kept_note: Some("blue folder".into()),
        item_id: None,
        renewal_id: None,
        note: None,
    }
}

fn policy() -> PaperInput {
    PaperInput {
        title: "Home insurance policy".into(),
        kind: PaperKind::Insurance,
        for_whom: None,
        issuer: Some("Brightside Mutual".into()),
        number: None,
        dated: None,
        ends: None,
        place_id: None,
        kept_note: None,
        item_id: None,
        renewal_id: None,
        note: None,
    }
}

fn write(dir: &TempDir, name: &str, bytes: &[u8]) -> PathBuf {
    let path = dir.path().join(name);
    fs::write(&path, bytes).unwrap();
    path
}

fn pages(texts: &[&str]) -> Vec<String> {
    texts.iter().map(|t| t.to_string()).collect()
}

#[test]
fn papers_are_kept_with_where_the_original_is_and_what_they_are_for() {
    let (_dir, mut store) = open();
    let drawer = store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.kind == mathom_core::PlaceKind::Furniture)
        .unwrap();
    let item = store.items(&ItemFilter::default()).unwrap().remove(0);

    let paper = store
        .create_paper(PaperInput {
            place_id: Some(drawer.id.clone()),
            item_id: Some(item.id.clone()),
            ..passport()
        })
        .unwrap();
    assert_eq!(paper.title, "Passport");
    assert_eq!(paper.for_whom.as_deref(), Some("Ana"));
    assert_eq!(paper.ends.as_deref(), Some("2027-02-18"));
    assert_eq!(paper.place_path.last().unwrap().id, drawer.id);
    assert_eq!(paper.item_name.as_deref(), Some(item.name.as_str()));
    assert!(paper.files.is_empty());

    // Deleting the item it was for leaves the paper.
    store.delete_item(&item.id).unwrap();
    assert!(store.paper(&paper.id).unwrap().item_id.is_none());

    let changed = store
        .update_paper(
            &paper.id,
            PaperInput {
                title: "Ana's passport".into(),
                ends: Some(" 2027-03-01 ".into()),
                ..passport()
            },
        )
        .unwrap();
    assert_eq!(changed.title, "Ana's passport");
    assert_eq!(changed.ends.as_deref(), Some("2027-03-01"));
    assert!(changed.place_id.is_none());
    assert_eq!(store.papers().unwrap().len(), 1);
}

#[test]
fn a_paper_needs_a_name_real_dates_and_places_that_exist() {
    let (_dir, mut store) = open();
    let blank = PaperInput {
        title: "  ".into(),
        ..passport()
    };
    assert!(matches!(store.create_paper(blank), Err(Error::Invalid(_))));
    let bad_date = PaperInput {
        ends: Some("18/02/2027".into()),
        ..passport()
    };
    assert!(matches!(
        store.create_paper(bad_date),
        Err(Error::Invalid(_))
    ));
    let nowhere = PaperInput {
        place_id: Some("no-such-place".into()),
        ..passport()
    };
    assert!(matches!(
        store.create_paper(nowhere),
        Err(Error::NotFound("place"))
    ));
    let no_renewal = PaperInput {
        renewal_id: Some("no-such-renewal".into()),
        ..passport()
    };
    assert!(matches!(
        store.create_paper(no_renewal),
        Err(Error::NotFound("renewal"))
    ));
    assert!(store.papers().unwrap().is_empty());
}

#[test]
fn files_are_copied_in_and_their_pages_read() {
    let (dir, mut store) = open();
    let paper = store.create_paper(policy()).unwrap();
    let pdf = write(&dir, "Policy.pdf", b"%PDF pretend");
    let photo = write(&dir, "back.jpg", b"\xff\xd8 pretend");

    let file = store.add_paper_file(&paper.id, &pdf).unwrap();
    assert_eq!(file.file_name, "Policy.pdf");
    assert_eq!(file.mime.as_deref(), Some("application/pdf"));
    assert_eq!(file.pages, None);
    assert_eq!(file.read_by, None);
    assert_eq!(fs::read(&file.path).unwrap(), b"%PDF pretend");
    let picture = store.add_paper_file(&paper.id, &photo).unwrap();
    assert_eq!(picture.pages, Some(1));

    let read = store
        .set_paper_pages(
            &paper.id,
            &file.id,
            &pages(&["Schedule of cover", "", "Escape of water: excess  €250"]),
            PaperRead::Pdf,
        )
        .unwrap();
    assert_eq!(read.pages, Some(3));
    assert_eq!(read.read_by, Some(PaperRead::Pdf));
    assert_eq!(
        store.paper_page_text(&paper.id, &file.id, 3).unwrap(),
        "Escape of water: excess €250"
    );
    assert_eq!(store.paper_page_text(&paper.id, &file.id, 2).unwrap(), "");

    let files = store.paper(&paper.id).unwrap().files;
    assert_eq!(
        files.iter().map(|f| f.id.as_str()).collect::<Vec<_>>(),
        [file.id.as_str(), picture.id.as_str()]
    );

    // Another paper can't open or read it.
    let other = store.create_paper(passport()).unwrap();
    assert!(store.paper_file(&other.id, &file.id).is_err());
    assert!(
        store
            .set_paper_pages(&other.id, &file.id, &pages(&["x"]), PaperRead::Pdf)
            .is_err()
    );

    store.remove_paper_file(&paper.id, &file.id).unwrap();
    assert!(!fs::exists(&file.path).unwrap());
    assert!(store.find_in_papers("excess").unwrap().is_empty());

    store.delete_paper(&paper.id).unwrap();
    assert!(!fs::exists(&picture.path).unwrap());
    assert!(store.paper(&paper.id).is_err());
    assert!(store.find_in_papers("brightside").unwrap().is_empty());
}

#[test]
fn words_are_found_on_pages_and_in_details() {
    let (dir, mut store) = open();
    let home = store.create_paper(policy()).unwrap();
    let pdf = write(&dir, "Policy.pdf", b"%PDF pretend");
    let file = store.add_paper_file(&home.id, &pdf).unwrap();
    store
        .set_paper_pages(
            &home.id,
            &file.id,
            &pages(&[
                "Schedule of cover for the flat.",
                "Escape of water from pipes or a washing machine: the excess is €250.",
                "Accidental damage is covered. The excess is €100.",
                "Excess for subsidence: €1,000.",
                "Excess for storms: €100.",
            ]),
            PaperRead::Pdf,
        )
        .unwrap();
    let passport = store.create_paper(passport()).unwrap();

    // Words on a page, with a few around them and the found ones lit.
    let found = store.find_in_papers("washing").unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].paper_id, home.id);
    let hit = &found[0].hits[0];
    assert_eq!(hit.file_id.as_deref(), Some(file.id.as_str()));
    assert_eq!(hit.page, Some(2));
    assert!(hit.words.iter().any(|w| w.lit && w.text == "washing"));
    assert!(
        hit.words
            .iter()
            .any(|w| !w.lit && w.text.contains("machine"))
    );

    // Every word must be in the paper, but not on the same page.
    assert_eq!(store.find_in_papers("brightside water").unwrap().len(), 1);
    assert!(
        store
            .find_in_papers("brightside passport")
            .unwrap()
            .is_empty()
    );

    // Three places are shown; the other pages are counted.
    let excess = store.find_in_papers("exc").unwrap();
    assert_eq!(excess[0].hits.len(), 3);
    assert_eq!(excess[0].more_pages, 1);

    // Its details: the number, who it's for, the kind and where it's kept.
    for query in ["x1234567", "ana", "identity", "blue folder"] {
        let found = store.find_in_papers(query).unwrap();
        assert_eq!(found.len(), 1, "{query}");
        assert_eq!(found[0].paper_id, passport.id, "{query}");
        assert_eq!(found[0].hits[0].page, None, "{query}");
    }
    // Found by its title only, it shows no snippet: the title says it.
    let by_title = store.find_in_papers("policy").unwrap();
    assert_eq!(by_title[0].paper_id, home.id);
    assert!(by_title[0].hits.is_empty());

    // Accents fold, and the title counts most.
    store
        .update_paper(
            &passport.id,
            PaperInput {
                title: "Carte d'identité".into(),
                ..crate::passport()
            },
        )
        .unwrap();
    assert_eq!(
        store.find_in_papers("identite").unwrap()[0].paper_id,
        passport.id
    );
    assert!(store.find_in_papers("  ").unwrap().is_empty());
    assert!(store.find_in_papers("\"*").unwrap().is_empty());
}

#[test]
fn a_paper_that_ends_becomes_a_renewal() {
    let (_dir, mut store) = open();
    let paper = store.create_paper(passport()).unwrap();
    let reminded = store.remind_paper(&paper.id, today()).unwrap();
    let renewal_id = reminded.renewal_id.clone().unwrap();
    assert_eq!(reminded.renewal_name.as_deref(), Some("Passport"));
    let renewal = store.renewal(&renewal_id, today()).unwrap();
    assert_eq!(renewal.date, "2027-02-18");
    assert_eq!(renewal.kind, RenewalKind::Documents);
    assert_eq!(renewal.verb, RenewalVerb::Ends);
    assert_eq!(renewal.remind_days, 90);

    // Asking again doesn't make another.
    store.remind_paper(&paper.id, today()).unwrap();
    assert_eq!(
        store
            .renewals(today())
            .unwrap()
            .iter()
            .filter(|r| r.name == "Passport")
            .count(),
        1
    );

    // Deleting the renewal leaves the paper.
    store.delete_renewal(&renewal_id).unwrap();
    assert!(store.paper(&paper.id).unwrap().renewal_id.is_none());

    // One with no end date can't.
    let policy = store.create_paper(policy()).unwrap();
    assert!(matches!(
        store.remind_paper(&policy.id, today()),
        Err(Error::Invalid(_))
    ));
}
