use std::fs;
use std::path::PathBuf;

use chrono::NaiveDate;
use mathom_core::{PaperFact, PaperInput, PaperKind, PaperRead, PaperReading, PhotoBox, Store};
use tempfile::TempDir;

fn open() -> (TempDir, Store) {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    store
        .seed_sample(NaiveDate::from_ymd_opt(2026, 12, 16).unwrap())
        .unwrap();
    (dir, store)
}

fn paper(title: &str, kind: PaperKind) -> PaperInput {
    PaperInput {
        title: title.into(),
        kind,
        for_whom: None,
        issuer: None,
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

fn fact(label: &str, value: &str, file_id: Option<&str>, page: Option<u32>) -> PaperFact {
    PaperFact {
        label: label.into(),
        value: value.into(),
        file_id: file_id.map(String::from),
        page,
        spot: None,
    }
}

#[test]
fn what_the_assistant_reads_fills_in_only_what_the_paper_does_not_say() {
    let (dir, mut store) = open();
    let mut input = paper("Scan 0042", PaperKind::Other);
    input.number = Some("typed by hand".into());
    let made = store.create_paper(input).unwrap();
    let photo = store
        .add_paper_file(&made.id, &write(&dir, "Scan 0042.jpg", b"\xff\xd8 pretend"))
        .unwrap();

    let reading = PaperReading {
        kind: Some(PaperKind::Car),
        title: Some(" Car inspection report ".into()),
        for_whom: Some("Ana".into()),
        issuer: Some("  ".into()),
        number: Some("RT-118".into()),
        dated: Some("2026-03-02".into()),
        ends: Some("next March".into()),
        summary: Some("The car passed its inspection.".into()),
        facts: vec![
            PaperFact {
                spot: Some(PhotoBox {
                    x: 0.1,
                    y: 0.2,
                    w: 0.3,
                    h: 0.05,
                }),
                ..fact("Mileage", "84 210 km", Some(&photo.id), Some(1))
            },
            fact("Result", "Passed", None, Some(3)),
            fact("Elsewhere", "Left out", Some("not-its-file"), Some(1)),
            fact("Past the last page", "Left out", Some(&photo.id), Some(2)),
            fact(" ", "Left out", None, None),
        ],
        pages: vec![
            (
                photo.id.clone(),
                1,
                "Vehicle inspection  report\nmileage 84 210 km".into(),
            ),
            (photo.id.clone(), 2, "a photo has one page".into()),
        ],
        model: "claude-haiku-5-5".into(),
    };
    let read = store
        .keep_paper_reading(&made.id, reading.clone(), true)
        .unwrap();
    assert_eq!(
        read.filled,
        ["title", "kind", "forWhom", "dated"],
        "the number was typed in; the end date wasn't a date"
    );
    let p = read.paper;
    assert_eq!(p.title, "Car inspection report");
    assert_eq!(p.kind, PaperKind::Car);
    assert_eq!(p.for_whom.as_deref(), Some("Ana"));
    assert_eq!(p.issuer, None);
    assert_eq!(p.number.as_deref(), Some("typed by hand"));
    assert_eq!(p.dated.as_deref(), Some("2026-03-02"));
    assert_eq!(p.ends, None);
    assert_eq!(p.summary.as_deref(), Some("The car passed its inspection."));
    assert_eq!(p.read_with.as_deref(), Some("claude-haiku-5-5"));
    assert!(p.read_at.is_some());
    assert_eq!(p.facts.len(), 2);
    assert_eq!(p.facts[0].label, "Mileage");
    assert!(p.facts[0].spot.is_some());
    assert_eq!(
        (p.facts[1].file_id.as_deref(), p.facts[1].page),
        (None, None),
        "not on a file, so not on a page"
    );
    assert_eq!(p.files[0].read_by, Some(PaperRead::Assistant));
    assert_eq!(p.files[0].pages, Some(1));

    // The words on the photo, the facts and the summary can all be found.
    for words in ["vehicle inspection", "84 210", "passed", "Mileage"] {
        let found = store.find_in_papers(words).unwrap();
        assert_eq!(found.len(), 1, "{words}");
    }
    let on_photo = &store.find_in_papers("report").unwrap()[0].hits[0];
    assert_eq!(on_photo.page, Some(1));

    // Read again: the title is kept unless it was only guessed, and the
    // kind once it isn't "other".
    let again = PaperReading {
        title: Some("MOT".into()),
        kind: Some(PaperKind::Money),
        facts: vec![],
        summary: None,
        ..reading
    };
    let read = store.keep_paper_reading(&made.id, again, false).unwrap();
    assert!(read.filled.is_empty());
    assert_eq!(read.paper.title, "Car inspection report");
    assert_eq!(read.paper.kind, PaperKind::Car);
    assert!(read.paper.facts.is_empty(), "facts are replaced");
    assert_eq!(read.paper.summary, None);
    assert!(store.find_in_papers("passed").unwrap().is_empty());
}

#[test]
fn a_question_is_answered_from_the_pages_with_its_words() {
    let (dir, mut store) = open();
    let policy = store
        .create_paper(paper("Home insurance policy", PaperKind::Insurance))
        .unwrap();
    let pdf = store
        .add_paper_file(&policy.id, &write(&dir, "Policy.pdf", b"%PDF pretend"))
        .unwrap();
    store
        .set_paper_pages(
            &policy.id,
            &pdf.id,
            &[
                "Schedule. What is covered by this home policy.".into(),
                "The excess is EUR 250 for each claim, EUR 350 for escape of water.".into(),
            ],
            PaperRead::Pdf,
        )
        .unwrap();
    let manual = store
        .create_paper(paper("Espresso machine manual", PaperKind::Manuals))
        .unwrap();
    let manual_pdf = store
        .add_paper_file(&manual.id, &write(&dir, "Manual.pdf", b"%PDF pretend"))
        .unwrap();
    store
        .set_paper_pages(
            &manual.id,
            &manual_pdf.id,
            &["Descale the machine every month. What is in the box.".into()],
            PaperRead::Pdf,
        )
        .unwrap();

    let sources = store
        .paper_sources("What's the excess on my home insurance?", 8)
        .unwrap();
    assert_eq!(sources[0].paper_id, policy.id);
    assert_eq!(
        (sources[0].file_id.as_str(), sources[0].page),
        (pdf.id.as_str(), 2)
    );
    assert!(
        sources.iter().all(|s| s.paper_id == policy.id),
        "\"what\" and \"is\" don't pick the manual"
    );
    assert_eq!(
        store.paper_sources("descale", 8).unwrap()[0].paper_id,
        manual.id
    );
    assert!(store.paper_sources("What is it?", 8).unwrap().is_empty());
    assert_eq!(store.paper_sources("the", 1).unwrap().len(), 0);
    assert_eq!(
        store
            .paper_sources("policy excess descale", 1)
            .unwrap()
            .len(),
        1
    );
}
