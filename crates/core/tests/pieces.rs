use std::fs;
use std::path::PathBuf;

use chrono::NaiveDate;
use mathom_core::{ModelFacts, ModelKind, NewPlace, PieceBox, PlaceKind, Point, Store};
use tempfile::TempDir;

fn sample() -> (TempDir, Store) {
    let dir = TempDir::new().unwrap();
    let mut store = Store::open(dir.path().join("library")).unwrap();
    store
        .seed_sample(NaiveDate::from_ymd_opt(2026, 12, 8).unwrap())
        .unwrap();
    (dir, store)
}

fn place(store: &Store, kind: PlaceKind, name: &str) -> String {
    store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.kind == kind && p.name == name)
        .unwrap()
        .id
}

fn export(dir: &TempDir, name: &str) -> PathBuf {
    let path = dir.path().join("export").join(name);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, b"glTF room").unwrap();
    path
}

fn light() -> Vec<u8> {
    let mut bytes = b"glTF".to_vec();
    bytes.extend_from_slice(&[2, 0, 0, 0, 20, 0, 0, 0, 0, 0, 0, 0]);
    bytes
}

fn room_facts() -> ModelFacts {
    let corners = [(-2.1, -1.55), (2.1, -1.55), (2.1, 1.55), (-2.1, 1.55)];
    ModelFacts {
        kind: None,
        triangles: 420_000,
        light_triangles: 39_000,
        width: 4.2,
        depth: 3.1,
        height: 2.5,
        outline: Some(corners.iter().map(|&(x, y)| Point { x, y }).collect()),
        ceiling: Some(2.45),
    }
}

/// Keeps a scan of the room, as its shape.
fn scan(dir: &TempDir, store: &mut Store, room: &str, name: &str) {
    let staged = store.stage_model(&export(dir, name)).unwrap();
    store
        .keep_model(&staged.id, room, &light(), room_facts())
        .unwrap();
}

fn piece_box(piece: &str, room: &str, kind: ModelKind) -> PieceBox {
    PieceBox {
        place_id: piece.to_string(),
        room_id: room.to_string(),
        kind,
        x: 1.2,
        z: -0.4,
        width: 2.1,
        depth: 0.9,
        height: 0.8,
        angle: -std::f64::consts::FRAC_PI_2,
    }
}

#[test]
fn a_room_scan_keeps_where_its_pieces_are() {
    let (dir, mut store) = sample();
    let living = place(&store, PlaceKind::Room, "Living room");
    let cabinet = place(&store, PlaceKind::Furniture, "TV cabinet");
    assert!(store.piece_poses().unwrap().boxes.is_empty());

    // Not before the room has a scan of that kind.
    let shape = piece_box(&cabinet, &living, ModelKind::Mesh);
    assert!(store.keep_piece_boxes(vec![shape.clone()]).is_err());
    scan(&dir, &mut store, &living, "living.glb");
    store.keep_piece_boxes(vec![shape.clone()]).unwrap();
    let boxes = store.piece_poses().unwrap().boxes;
    assert_eq!(boxes.len(), 1);
    assert_eq!((boxes[0].x, boxes[0].width), (1.2, 2.1));
    assert!((boxes[0].angle - 3.0 * std::f64::consts::FRAC_PI_2).abs() < 1e-9);

    // Kept again, it takes the old box's place.
    store
        .keep_piece_boxes(vec![PieceBox {
            x: 0.5,
            ..shape.clone()
        }])
        .unwrap();
    let boxes = store.piece_poses().unwrap().boxes;
    assert_eq!((boxes.len(), boxes[0].x), (1, 0.5));

    // The room's look has none, as it has no look.
    assert!(
        store
            .keep_piece_boxes(vec![piece_box(&cabinet, &living, ModelKind::Splat)])
            .is_err()
    );

    // Lining the scan up again keeps them: they're in its own metres.
    store
        .set_model_place(&living, ModelKind::Mesh, Point { x: 10.0, y: 20.0 }, 1.0)
        .unwrap();
    assert_eq!(store.piece_poses().unwrap().boxes.len(), 1);

    // A new scan of the room, and the old one's boxes go.
    scan(&dir, &mut store, &living, "living again.glb");
    assert!(store.piece_poses().unwrap().boxes.is_empty());
    store.keep_piece_boxes(vec![shape.clone()]).unwrap();
    store.remove_model(&living, ModelKind::Mesh).unwrap();
    assert!(store.piece_poses().unwrap().boxes.is_empty());
}

#[test]
fn boxes_are_only_for_furniture_in_rooms_and_look_right() {
    let (dir, mut store) = sample();
    let living = place(&store, PlaceKind::Room, "Living room");
    let cabinet = place(&store, PlaceKind::Furniture, "TV cabinet");
    scan(&dir, &mut store, &living, "living.glb");
    let good = piece_box(&cabinet, &living, ModelKind::Mesh);

    let swapped = piece_box(&living, &cabinet, ModelKind::Mesh);
    assert!(store.keep_piece_boxes(vec![swapped]).is_err());
    let flat = PieceBox {
        height: 0.0,
        ..good.clone()
    };
    let far = PieceBox {
        x: f64::INFINITY,
        ..good.clone()
    };
    for bad in [flat, far] {
        assert!(store.keep_piece_boxes(vec![good.clone(), bad]).is_err());
    }
    // None of a batch is kept when one is wrong.
    assert!(store.piece_poses().unwrap().boxes.is_empty());
    assert!(
        store
            .keep_piece_boxes(vec![PieceBox {
                place_id: "nowhere".into(),
                ..good
            }])
            .is_err()
    );
}

#[test]
fn a_piece_keeps_its_turn_until_it_goes() {
    let (dir, mut store) = sample();
    let living = place(&store, PlaceKind::Room, "Living room");
    let cabinet = place(&store, PlaceKind::Furniture, "TV cabinet");
    scan(&dir, &mut store, &living, "living.glb");
    store
        .keep_piece_boxes(vec![piece_box(&cabinet, &living, ModelKind::Mesh)])
        .unwrap();

    store.turn_piece(&cabinet, Some(-0.5)).unwrap();
    let turns = store.piece_poses().unwrap().turns;
    assert_eq!(turns.len(), 1);
    assert!((turns[0].turn - (std::f64::consts::TAU - 0.5)).abs() < 1e-9);
    store.turn_piece(&cabinet, Some(1.0)).unwrap();
    assert_eq!(store.piece_poses().unwrap().turns[0].turn, 1.0);
    // Back as its room's scan has it.
    store.turn_piece(&cabinet, None).unwrap();
    assert!(store.piece_poses().unwrap().turns.is_empty());

    assert!(store.turn_piece(&living, Some(1.0)).is_err());
    assert!(store.turn_piece(&cabinet, Some(f64::NAN)).is_err());

    // A piece that goes takes its box and turn with it.
    let stool = store
        .create_place(NewPlace {
            parent_id: Some(living.clone()),
            kind: PlaceKind::Furniture,
            name: "Stool".into(),
            position: None,
        })
        .unwrap();
    store
        .keep_piece_boxes(vec![piece_box(&stool.id, &living, ModelKind::Mesh)])
        .unwrap();
    store.turn_piece(&stool.id, Some(2.0)).unwrap();
    store.delete_place(&stool.id).unwrap();
    let poses = store.piece_poses().unwrap();
    assert_eq!((poses.boxes.len(), poses.turns.len()), (1, 0));
}
