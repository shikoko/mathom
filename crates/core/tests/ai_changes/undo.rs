//! Undoing a batch: newest first, leaving what was changed since.

use super::*;

#[test]
fn a_batch_is_undone_newest_first_even_when_it_changed_one_thing_twice() {
    let (_dir, mut store) = library();
    let added = store
        .make_ai_change(
            "Claude",
            "Bought.",
            Asked::AddItem(laser_measure(&store)),
            today(),
        )
        .unwrap();
    let mut noted = input(&store.item(&added.target_id).unwrap());
    noted.notes = Some("Came with a pouch".into());
    let asked = Asked::ChangeItem {
        id: added.target_id.clone(),
        input: noted,
    };
    let edited = store
        .make_ai_change("Claude", "You said so.", asked, today())
        .unwrap();
    let moved = move_projector(&mut store, "Claude");
    assert_eq!(added.batch, edited.batch);
    assert_eq!(added.batch, moved.batch);

    // The first change alone waits for the one after it.
    let error = store.undo_ai_change(&added.id).unwrap_err().to_string();
    assert_eq!(
        error,
        "Laser measure was changed again after this. Undo that first."
    );

    // Undoing the edit puts back when it was last changed, so the add can
    // be undone next.
    store.undo_ai_change(&edited.id).unwrap();
    store.undo_ai_change(&added.id).unwrap();
    assert!(store.item(&added.target_id).is_err());

    let left = store.undo_ai_batch(&added.batch).unwrap();
    assert_eq!(left.undone, 1, "only the move was left");
    assert!(left.refused.is_empty());
    let projector = item(&store, "Projector");
    assert_ne!(projector.summary.place_id, Some(place(&store, "Wardrobe")));
    assert!(store.undo_ai_batch(&added.batch).is_err(), "nothing left");
}

#[test]
fn undoing_a_batch_leaves_what_was_changed_since_and_says_why() {
    let (_dir, mut store) = library();
    let moved = move_projector(&mut store, "Claude");
    let mut other = laser_measure(&store);
    other.name = "Stud finder".into();
    let added = store
        .make_ai_change("Claude", "Bought.", Asked::AddItem(other), today())
        .unwrap();

    // Edited by hand since.
    let mut edited = input(&store.item(&moved.target_id).unwrap());
    edited.notes = Some("Lamp replaced".into());
    std::thread::sleep(std::time::Duration::from_millis(5));
    store.update_item(&moved.target_id, edited).unwrap();

    let done = store.undo_ai_batch(&moved.batch).unwrap();
    assert_eq!(done.undone, 1);
    assert_eq!(
        done.refused,
        [
            "Projector has been changed since, so undoing this would lose that. \
          Change it back by hand."
        ]
    );
    assert!(
        store.item(&added.target_id).is_err(),
        "the stud finder went"
    );
    assert!(!store.ai_change(&moved.id).unwrap().undone);
}
