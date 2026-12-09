use chrono::NaiveDate;
use mathom_core::{
    Error, ItemFilter, NewPlace, Place, PlaceChanges, PlaceKind, PlanInput, Point, Rect, Store,
};
use tempfile::TempDir;

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, 8).unwrap()
}

fn sample() -> (TempDir, Store) {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    assert!(store.seed_sample(today()).unwrap());
    (dir, store)
}

fn find(store: &Store, name: &str) -> Place {
    store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.name == name)
        .unwrap_or_else(|| panic!("no place called {name}"))
}

fn level(parent: &str, name: &str, position: Option<i64>) -> NewPlace {
    NewPlace {
        parent_id: Some(parent.to_string()),
        kind: PlaceKind::Level,
        name: name.into(),
        position,
    }
}

/// Levels of a home from the bottom up.
fn levels(store: &Store) -> Vec<(String, i64)> {
    let mut levels: Vec<_> = store
        .places()
        .unwrap()
        .into_iter()
        .filter(|p| p.kind == PlaceKind::Level)
        .map(|p| (p.name, p.position))
        .collect();
    levels.sort_by_key(|(_, position)| *position);
    levels
}

fn invalid<T: std::fmt::Debug>(result: mathom_core::Result<T>) -> bool {
    matches!(result, Err(Error::Invalid(_)))
}

#[test]
fn a_library_from_the_first_version_opens_and_takes_levels() {
    let dir = TempDir::new().unwrap();
    {
        let conn = rusqlite::Connection::open(dir.path().join("mathom.db")).unwrap();
        conn.execute_batch(include_str!("../migrations/001_initial.sql"))
            .unwrap();
        conn.execute_batch(
            "PRAGMA user_version = 1;
             INSERT INTO places (id, parent_id, kind, name, position, created_at, updated_at)
             VALUES ('h', NULL, 'home', 'Home', 0, 'now', 'now'),
                    ('r', 'h', 'room', 'Den', 0, 'now', 'now');
             UPDATE places SET plan_x = 0, plan_y = 0, plan_w = 100, plan_h = 80 WHERE id = 'r';
             INSERT INTO items (id, name, place_id, created_at, updated_at)
             VALUES ('i', 'Record player', 'r', 'now', 'now');
             INSERT INTO item_search (item_id, name, tags, place, details)
             VALUES ('i', 'Record player', '', 'Den', '');",
        )
        .unwrap();
    }

    let mut store = Store::open(dir.path()).unwrap();
    let den = find(&store, "Den");
    assert_eq!(
        den.rect,
        Some(Rect {
            x: 0.0,
            y: 0.0,
            w: 100.0,
            h: 80.0
        })
    );
    assert_eq!(den.item_count, 1);

    store.create_place(level("h", "Upstairs", None)).unwrap();
    assert_eq!(
        levels(&store),
        [("Ground floor".into(), 0), ("Upstairs".into(), 1)]
    );
    let ground = find(&store, "Ground floor");
    assert_eq!(
        find(&store, "Den").level_id.as_deref(),
        Some(ground.id.as_str())
    );
    let hits = store.search("record").unwrap();
    assert_eq!(hits.items.len(), 1);
}

#[test]
fn the_first_level_gathers_the_rooms_into_a_ground_floor() {
    let (_dir, mut store) = sample();
    let home = store.places().unwrap().remove(0).id;
    let upstairs = store.create_place(level(&home, "Upstairs", None)).unwrap();
    assert_eq!(upstairs.level_id.as_deref(), Some(upstairs.id.as_str()));

    let ground = find(&store, "Ground floor");
    assert_eq!(ground.total_count, 12);
    let rooms: Vec<Place> = store
        .places()
        .unwrap()
        .into_iter()
        .filter(|p| p.kind == PlaceKind::Room)
        .collect();
    assert_eq!(rooms.len(), 7);
    assert!(
        rooms
            .iter()
            .all(|r| r.parent_id.as_deref() == Some(ground.id.as_str()))
    );

    // Things deep inside a room know their level too.
    let items = store.items(&ItemFilter::default()).unwrap();
    assert!(
        items
            .iter()
            .all(|i| i.level_id.as_deref() == Some(ground.id.as_str()))
    );
    let camera_bag = find(&store, "Camera bag");
    assert_eq!(camera_bag.level_id.as_deref(), Some(ground.id.as_str()));

    // Search still finds things by their room.
    let hits = store.search("garage").unwrap();
    assert!(hits.items.iter().any(|i| i.name == "Cordless drill"));
}

#[test]
fn levels_go_above_or_below_others() {
    let (_dir, mut store) = sample();
    let home = store.places().unwrap().remove(0).id;
    // Below everything, before any level exists: the rooms stay on a ground
    // floor above it.
    store.create_place(level(&home, "Cellar", Some(0))).unwrap();
    assert_eq!(
        levels(&store),
        [("Cellar".into(), 0), ("Ground floor".into(), 1)]
    );

    store.create_place(level(&home, "Loft", None)).unwrap();
    store
        .create_place(level(&home, "First floor", Some(2)))
        .unwrap();
    assert_eq!(
        levels(&store),
        [
            ("Cellar".into(), 0),
            ("Ground floor".into(), 1),
            ("First floor".into(), 2),
            ("Loft".into(), 3),
        ]
    );
}

#[test]
fn rooms_go_on_a_level_once_a_home_has_levels() {
    let (_dir, mut store) = sample();
    let home = store.places().unwrap().remove(0).id;
    let upstairs = store.create_place(level(&home, "Upstairs", None)).unwrap();

    let room = |parent: &str| NewPlace {
        parent_id: Some(parent.to_string()),
        kind: PlaceKind::Room,
        name: "Study".into(),
        position: None,
    };
    assert!(invalid(store.create_place(room(&home))));
    let study = store.create_place(room(&upstairs.id)).unwrap();
    assert_eq!(study.level_id.as_deref(), Some(upstairs.id.as_str()));

    // A level can only sit in a home.
    let garage = find(&store, "Garage").id;
    assert!(invalid(store.create_place(level(
        &garage,
        "Mezzanine",
        None
    ))));

    // Rooms move between levels, and not back onto a home with levels.
    let office = find(&store, "Office").id;
    let moved = store
        .update_place(
            &office,
            PlaceChanges {
                name: None,
                parent_id: Some(upstairs.id.clone()),
            },
        )
        .unwrap();
    assert_eq!(moved.level_id.as_deref(), Some(upstairs.id.as_str()));
    assert!(invalid(store.update_place(
        &office,
        PlaceChanges {
            name: None,
            parent_id: Some(home.clone()),
        },
    )));

    // A level with rooms on it can't be deleted; an empty one can.
    let ground = find(&store, "Ground floor").id;
    assert!(invalid(store.delete_place(&ground)));
    let attic = store.create_place(level(&home, "Attic", None)).unwrap();
    store.delete_place(&attic.id).unwrap();
}

#[test]
fn rooms_and_furniture_move_on_the_plan() {
    let (_dir, mut store) = sample();
    let kitchen = find(&store, "Kitchen").id;
    let rect = Rect {
        x: 300.0,
        y: 20.0,
        w: 160.0,
        h: 120.0,
    };
    let moved = store
        .set_place_plan(
            &kitchen,
            PlanInput {
                rect: Some(rect),
                outline: None,
                pin: None,
            },
        )
        .unwrap();
    assert_eq!(moved.rect, Some(rect));

    let tiny = Rect {
        x: 0.0,
        y: 0.0,
        w: 4.0,
        h: 40.0,
    };
    assert!(invalid(store.set_place_plan(
        &kitchen,
        PlanInput {
            rect: Some(tiny),
            outline: None,
            pin: None
        }
    )));
    let nowhere = Rect {
        x: f64::NAN,
        y: 0.0,
        w: 40.0,
        h: 40.0,
    };
    assert!(invalid(store.set_place_plan(
        &kitchen,
        PlanInput {
            rect: Some(nowhere),
            outline: None,
            pin: None
        }
    )));
    assert!(invalid(
        store.set_place_plan(&kitchen, PlanInput::default())
    ));

    let desk = find(&store, "Desk").id;
    let pin = Point { x: 500.0, y: 200.0 };
    let moved = store
        .set_place_plan(
            &desk,
            PlanInput {
                rect: None,
                outline: None,
                pin: Some(pin),
            },
        )
        .unwrap();
    assert_eq!(moved.pin, Some(pin));

    let camera_bag = find(&store, "Camera bag").id;
    assert!(invalid(store.set_place_plan(
        &camera_bag,
        PlanInput {
            rect: None,
            outline: None,
            pin: Some(pin)
        }
    )));
    assert!(matches!(
        store.set_place_plan("missing", PlanInput::default()),
        Err(Error::NotFound(_))
    ));
}

#[test]
fn rooms_can_have_an_outline_of_corners() {
    let (_dir, mut store) = sample();
    let kitchen = find(&store, "Kitchen").id;
    let corners = |pairs: &[(f64, f64)]| -> Vec<Point> {
        pairs.iter().map(|&(x, y)| Point { x, y }).collect()
    };
    let l_shape = corners(&[
        (0.0, 0.0),
        (280.0, 0.0),
        (280.0, 140.0),
        (200.0, 140.0),
        (200.0, 220.0),
        (0.0, 220.0),
    ]);
    let saved = store
        .set_place_plan(
            &kitchen,
            PlanInput {
                rect: None,
                outline: Some(l_shape.clone()),
                pin: None,
            },
        )
        .unwrap();
    // The box around the corners stands in as the room's rectangle.
    assert_eq!(
        saved.rect,
        Some(Rect {
            x: 0.0,
            y: 0.0,
            w: 280.0,
            h: 220.0
        })
    );
    assert_eq!(saved.outline.as_ref(), Some(&l_shape));
    assert_eq!(store.place(&kitchen).unwrap().outline, Some(l_shape));

    // Angled walls are fine.
    let slanted = corners(&[(0.0, 0.0), (200.0, 0.0), (260.0, 120.0), (0.0, 120.0)]);
    let saved = store
        .set_place_plan(
            &kitchen,
            PlanInput {
                rect: None,
                outline: Some(slanted.clone()),
                pin: None,
            },
        )
        .unwrap();
    assert_eq!(saved.outline, Some(slanted));

    for bad in [
        corners(&[(0.0, 0.0), (100.0, 0.0)]),
        corners(&[(0.0, 0.0), (100.0, 100.0), (100.0, 0.0), (0.0, 100.0)]),
        corners(&[(0.0, 0.0), (5.0, 0.0), (5.0, 5.0), (0.0, 5.0)]),
        corners(&[(0.0, 0.0), (f64::NAN, 0.0), (100.0, 100.0)]),
    ] {
        assert!(
            invalid(store.set_place_plan(
                &kitchen,
                PlanInput {
                    rect: None,
                    outline: Some(bad.clone()),
                    pin: None,
                },
            )),
            "{bad:?} was accepted"
        );
    }

    // Giving it a rectangle again makes it a plain rectangle.
    let rect = Rect {
        x: 300.0,
        y: 20.0,
        w: 160.0,
        h: 120.0,
    };
    let saved = store
        .set_place_plan(
            &kitchen,
            PlanInput {
                rect: Some(rect),
                outline: None,
                pin: None,
            },
        )
        .unwrap();
    assert_eq!(saved.rect, Some(rect));
    assert_eq!(saved.outline, None);
}
