//! Changes as they're made, kept and shown.

use super::*;

#[test]
fn changes_are_off_until_turned_on() {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    store.seed_sample(today()).unwrap();
    assert!(!store.lets_ai_apps_change().unwrap());
    store.set_shares_with_ai_apps(true).unwrap();
    let asked = Asked::AddItem(laser_measure(&store));
    let refused = store.make_ai_change("Claude", "You bought it.", asked.clone(), today());
    assert!(refused.is_err());

    // Changing needs reading too.
    store.set_lets_ai_apps_change(true).unwrap();
    store.set_shares_with_ai_apps(false).unwrap();
    assert!(
        store
            .make_ai_change("Claude", "You bought it.", asked.clone(), today())
            .is_err()
    );
    store.set_shares_with_ai_apps(true).unwrap();
    assert!(
        store
            .make_ai_change("Claude", "You bought it.", asked, today())
            .is_ok()
    );
}

#[test]
fn a_change_needs_a_reason() {
    let (_dir, mut store) = library();
    let asked = Asked::AddItem(laser_measure(&store));
    assert!(
        store
            .make_ai_change("Claude", "  ", asked, today())
            .is_err()
    );
    assert!(store.ai_changes(today()).unwrap().is_empty());
}

#[test]
fn an_added_thing_shows_what_it_was_given_and_undo_takes_it_away() {
    let (_dir, mut store) = library();
    let asked = Asked::AddItem(laser_measure(&store));
    let change = store
        .make_ai_change("Claude", "You bought it today.", asked, today())
        .unwrap();
    assert_eq!(change.kind, ChangeKind::AddItem);
    assert_eq!(change.name, "Laser measure");
    assert_eq!(change.app, "Claude");
    let labels: Vec<_> = change.fields.iter().map(|f| f.label.as_str()).collect();
    assert_eq!(labels, ["Place", "Price", "Bought", "From", "Tags"]);
    assert_eq!(
        change.fields[0].after.as_deref(),
        Some("Garage › Shelf unit › Tools box")
    );
    assert_eq!(change.fields[1].after.as_deref(), Some("89.00 EUR"));
    assert!(change.fields.iter().all(|f| f.before.is_none()));
    assert!(store.item(&change.target_id).is_ok());

    let undone = store.undo_ai_change(&change.id).unwrap();
    assert!(undone.undone);
    assert!(undone.undone_at.is_some());
    assert!(store.item(&change.target_id).is_err());
    assert!(store.undo_ai_change(&change.id).is_err(), "only once");
    // It's still listed, as undone.
    assert!(store.ai_changes(today()).unwrap()[0].undone);
}

#[test]
fn a_move_is_a_move_and_undo_puts_it_back() {
    let (_dir, mut store) = library();
    let projector = item(&store, "Projector");
    let mut moved = input(&projector);
    moved.place_id = Some(place(&store, "Wardrobe"));
    let change = store
        .make_ai_change(
            "Claude",
            "You moved it to the bedroom.",
            Asked::ChangeItem {
                id: projector.summary.id.clone(),
                input: moved,
            },
            today(),
        )
        .unwrap();
    assert_eq!(change.kind, ChangeKind::MoveItem);
    assert_eq!(change.fields.len(), 1);
    assert_eq!(
        change.fields[0].before.as_deref(),
        Some("Living room › TV cabinet")
    );
    assert_eq!(
        change.fields[0].after.as_deref(),
        Some("Bedroom › Wardrobe")
    );
    // Where it went and where it was, for the house.
    assert_eq!(change.place_id, Some(place(&store, "Wardrobe")));
    assert_eq!(change.was_place_id, projector.summary.place_id);

    store.undo_ai_change(&change.id).unwrap();
    let back = store.item(&projector.summary.id).unwrap();
    assert_eq!(back.summary.place_id, projector.summary.place_id);
}

#[test]
fn an_edit_lists_each_field_and_undo_leaves_later_edits_alone() {
    let (_dir, mut store) = library();
    let drill = item(&store, "Cordless drill");
    let mut edited = input(&drill);
    edited.warranty_until = Some("2028-06-30".into());
    edited.serial = Some("BX-2207".into());
    let change = store
        .make_ai_change(
            "Cursor",
            "You registered it.",
            Asked::ChangeItem {
                id: drill.summary.id.clone(),
                input: edited.clone(),
            },
            today(),
        )
        .unwrap();
    assert_eq!(change.kind, ChangeKind::EditItem);
    let warranty = change
        .fields
        .iter()
        .find(|f| f.label == "Warranty until")
        .unwrap();
    assert_eq!(warranty.before, drill.summary.warranty_until);
    assert_eq!(warranty.after.as_deref(), Some("2028-06-30"));
    let serial = change.fields.iter().find(|f| f.label == "Serial").unwrap();
    assert_eq!(serial.before, drill.serial);
    assert_eq!(change.fields.len(), 2, "only what changed");

    // The same again changes nothing.
    let again = Asked::ChangeItem {
        id: drill.summary.id.clone(),
        input: edited.clone(),
    };
    assert!(
        store
            .make_ai_change("Cursor", "Again.", again, today())
            .is_err()
    );

    // Edited by hand since: undo would lose that, so it's refused.
    edited.notes = Some("Lent to the neighbour".into());
    std::thread::sleep(std::time::Duration::from_millis(5));
    store.update_item(&drill.summary.id, edited).unwrap();
    assert!(store.undo_ai_change(&change.id).is_err());
    let now = store.item(&drill.summary.id).unwrap();
    assert_eq!(now.summary.warranty_until.as_deref(), Some("2028-06-30"));
}

#[test]
fn a_renewal_is_added_and_undone() {
    let (_dir, mut store) = library();
    let bike = item(&store, "Road bike");
    let asked = Asked::AddRenewal(RenewalInput {
        name: "Bike insurance".into(),
        kind: RenewalKind::Insurance,
        date: "2027-03-03".into(),
        verb: RenewalVerb::Renews,
        every: Some(Every {
            n: 1,
            unit: EveryUnit::Year,
        }),
        remind_days: 30,
        place_id: None,
        item_id: Some(bike.summary.id.clone()),
        note: None,
    });
    let change = store
        .make_ai_change("Claude", "It renews every 3 March.", asked, today())
        .unwrap();
    assert_eq!(change.kind, ChangeKind::AddRenewal);
    let words: Vec<_> = change
        .fields
        .iter()
        .map(|f| (f.label.as_str(), f.after.as_deref().unwrap()))
        .collect();
    assert_eq!(
        words,
        [
            ("Renews", "2027-03-03"),
            ("Comes round", "Every year"),
            ("Reminds", "30 days before"),
            ("For", "Road bike"),
        ]
    );
    assert!(store.renewal(&change.target_id, today()).is_ok());
    store.undo_ai_change(&change.id).unwrap();
    assert!(store.renewal(&change.target_id, today()).is_err());
}

#[test]
fn changes_close_together_from_one_app_are_one_batch() {
    let (_dir, mut store) = library();
    let first = store
        .make_ai_change(
            "Claude",
            "Bought.",
            Asked::AddItem(laser_measure(&store)),
            today(),
        )
        .unwrap();
    let mut other = laser_measure(&store);
    other.name = "Stud finder".into();
    let second = store
        .make_ai_change("Claude", "Bought.", Asked::AddItem(other.clone()), today())
        .unwrap();
    other.name = "Spirit level".into();
    let elsewhere = store
        .make_ai_change("Cursor", "Bought.", Asked::AddItem(other), today())
        .unwrap();
    assert_eq!(first.batch, second.batch);
    assert_ne!(first.batch, elsewhere.batch);

    let listed: Vec<_> = store
        .ai_changes(today())
        .unwrap()
        .into_iter()
        .map(|c| c.name)
        .collect();
    assert_eq!(
        listed,
        ["Spirit level", "Stud finder", "Laser measure"],
        "newest first"
    );
}

#[test]
fn old_changes_are_forgotten() {
    let (_dir, mut store) = library();
    let change = store
        .make_ai_change(
            "Claude",
            "Bought.",
            Asked::AddItem(laser_measure(&store)),
            today(),
        )
        .unwrap();
    // A change is stamped with the clock's time, not `today()`.
    let made: NaiveDate = change.made_at[..10].parse().unwrap();
    let last = made + chrono::Duration::days(mathom_core::KEPT_DAYS);
    let later = last + chrono::Duration::days(1);
    assert_eq!(store.ai_changes(last).unwrap().len(), 1);
    assert!(store.ai_changes(later).unwrap().is_empty());
    assert_eq!(store.forget_old_ai_changes(last).unwrap(), 0);
    assert_eq!(store.forget_old_ai_changes(later).unwrap(), 1);
    assert!(store.ai_changes(made).unwrap().is_empty());
}

#[test]
fn a_thing_moved_into_the_vault_leaves_no_change_behind() {
    let (_dir, mut store) = library();
    let projector = item(&store, "Projector");
    let mut edited = input(&projector);
    edited.notes = Some("Spare bulb in the box".into());
    store
        .make_ai_change(
            "Claude",
            "You told me about the bulb.",
            Asked::ChangeItem {
                id: projector.summary.id.clone(),
                input: edited,
            },
            today(),
        )
        .unwrap();
    let (mut vault, _recovery) = store.create_vault("copper kettle stairs").unwrap();
    store
        .move_into_vault(&mut vault, &projector.summary.id)
        .unwrap();
    assert!(store.ai_changes(today()).unwrap().is_empty());
}
