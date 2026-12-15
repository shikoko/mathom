use std::fs;
use std::path::{Path, PathBuf};

use chrono::NaiveDate;
use mathom_core::{ModelFacts, ModelKind, NewPlace, PlaceKind, Point, Store};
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

/// A file in a folder of its own, like a phone app's export.
fn export(dir: &TempDir, name: &str, bytes: &[u8]) -> PathBuf {
    let folder = dir.path().join("export");
    let path = folder.join(name);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, bytes).unwrap();
    path
}

fn light() -> Vec<u8> {
    let mut bytes = b"glTF".to_vec();
    bytes.extend_from_slice(&[2, 0, 0, 0, 20, 0, 0, 0, 0, 0, 0, 0]);
    bytes
}

const FACTS: ModelFacts = ModelFacts {
    kind: None,
    triangles: 184_000,
    light_triangles: 14_000,
    width: 2.1,
    depth: 0.9,
    height: 0.8,
    outline: None,
    ceiling: None,
};

/// What a room's model comes with: its walls' outline (4.2 by 3.1 m) and its ceiling.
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

fn files_in(dir: &Path) -> usize {
    if !dir.exists() {
        return 0;
    }
    fs::read_dir(dir)
        .unwrap()
        .flatten()
        .map(|e| {
            if e.path().is_dir() {
                files_in(&e.path())
            } else {
                1
            }
        })
        .sum()
}

#[test]
fn a_kept_model_has_its_file_and_light_copy() {
    let (dir, mut store) = sample();
    let cabinet = place(&store, PlaceKind::Furniture, "TV cabinet");
    let source = export(&dir, "tv cabinet.glb", b"glTF scan bytes");

    let staged = store.stage_model(&source).unwrap();
    assert_eq!(staged.file_name, "tv cabinet.glb");
    assert_eq!(fs::read(&staged.path).unwrap(), b"glTF scan bytes");
    assert!(store.models().unwrap().is_empty());

    let kept = store
        .keep_model(&staged.id, &cabinet, &light(), FACTS)
        .unwrap();
    assert_eq!(kept.place_id, cabinet);
    assert_eq!(kept.file_name, "tv cabinet.glb");
    assert_eq!(fs::read(&kept.original).unwrap(), b"glTF scan bytes");
    assert_eq!(fs::read(&kept.light).unwrap(), light());
    assert_eq!(kept.size, 15);
    assert_eq!(kept.light_size, 16);
    assert_eq!((kept.width, kept.depth, kept.height), (2.1, 0.9, 0.8));
    assert_eq!(kept.turn, 0.0);
    // Nothing is left waiting.
    assert_eq!(files_in(&store.models_dir().join("incoming")), 0);
    assert_eq!(store.models().unwrap().len(), 1);
}

#[test]
fn a_new_model_takes_the_old_ones_place() {
    let (dir, mut store) = sample();
    let cabinet = place(&store, PlaceKind::Furniture, "TV cabinet");
    let first = store
        .stage_model(&export(&dir, "first.glb", b"one"))
        .unwrap();
    let first = store
        .keep_model(&first.id, &cabinet, &light(), FACTS)
        .unwrap();
    let turned = store
        .turn_model(&cabinet, -std::f64::consts::FRAC_PI_2)
        .unwrap();
    assert!((turned.turn - 3.0 * std::f64::consts::FRAC_PI_2).abs() < 1e-9);

    let second = store
        .stage_model(&export(&dir, "second.usdz", b"two"))
        .unwrap();
    let second = store
        .keep_model(&second.id, &cabinet, &light(), FACTS)
        .unwrap();
    assert_eq!(second.file_name, "second.usdz");
    assert_ne!(second.light, first.light);
    assert_eq!(second.turn, 0.0);
    assert!(!Path::new(&first.original).exists());
    assert!(!Path::new(&first.light).exists());
    assert_eq!(files_in(&store.models_dir().join(&cabinet)), 2);
    assert_eq!(store.models().unwrap().len(), 1);
}

#[test]
fn removing_a_model_or_its_piece_deletes_its_files() {
    let (dir, mut store) = sample();
    let cabinet = place(&store, PlaceKind::Furniture, "TV cabinet");
    let staged = store.stage_model(&export(&dir, "a.glb", b"a")).unwrap();
    store
        .keep_model(&staged.id, &cabinet, &light(), FACTS)
        .unwrap();
    store.remove_model(&cabinet, ModelKind::Mesh).unwrap();
    assert!(
        store
            .place_model(&cabinet, ModelKind::Mesh)
            .unwrap()
            .is_none()
    );
    assert!(!store.models_dir().join(&cabinet).exists());

    let living = place(&store, PlaceKind::Room, "Living room");
    let stool = store
        .create_place(NewPlace {
            parent_id: Some(living),
            kind: PlaceKind::Furniture,
            name: "Stool".into(),
            position: None,
        })
        .unwrap();
    let staged = store.stage_model(&export(&dir, "stool.glb", b"s")).unwrap();
    store
        .keep_model(&staged.id, &stool.id, &light(), FACTS)
        .unwrap();
    store.delete_place(&stool.id).unwrap();
    assert!(store.models().unwrap().is_empty());
    assert!(!store.models_dir().join(&stool.id).exists());
}

#[test]
fn a_gltf_brings_the_files_it_uses() {
    let (dir, store) = sample();
    export(&dir, "scene.bin", b"buffer");
    export(&dir, "textures/sofa base.jpg", b"picture");
    let gltf = br#"{
        "buffers": [{ "uri": "scene.bin" }, { "uri": "data:application/octet-stream;base64,AAAA" }],
        "images": [{ "uri": "textures/sofa%20base.jpg" }, { "uri": "gone.png" }, { "uri": "../../secret.png" }]
    }"#;
    let staged = store.stage_model(&export(&dir, "sofa.gltf", gltf)).unwrap();
    let folder = Path::new(&staged.path).parent().unwrap().to_path_buf();
    assert_eq!(fs::read(folder.join("scene.bin")).unwrap(), b"buffer");
    assert_eq!(
        fs::read(folder.join("textures/sofa base.jpg")).unwrap(),
        b"picture"
    );
    assert_eq!(files_in(&folder), 3);
    assert_eq!(staged.size, (gltf.len() + 6 + 7) as i64);
}

#[test]
fn a_gltf_without_its_buffer_is_turned_away() {
    let (dir, store) = sample();
    let gltf = br#"{ "buffers": [{ "uri": "missing.bin" }] }"#;
    let error = store
        .stage_model(&export(&dir, "sofa.gltf", gltf))
        .unwrap_err()
        .to_string();
    assert!(error.contains("missing.bin"), "{error}");
    assert_eq!(files_in(&store.models_dir().join("incoming")), 0);
}

#[test]
fn an_obj_brings_its_materials_and_pictures() {
    let (dir, store) = sample();
    export(
        &dir,
        "textured output.mtl",
        b"newmtl a\nmap_Kd -bm 1 tex\\albedo.jpg\nbump normal.png\n",
    );
    export(&dir, "tex/albedo.jpg", b"jpg");
    let obj = b"# 3D scan\r\nmtllib textured output.mtl\r\nv 0 0 0\r\n";
    let staged = store.stage_model(&export(&dir, "chair.obj", obj)).unwrap();
    let folder = Path::new(&staged.path).parent().unwrap().to_path_buf();
    assert!(folder.join("textured output.mtl").is_file());
    assert!(folder.join("tex/albedo.jpg").is_file());
    // A picture it names that isn't there is left out.
    assert_eq!(files_in(&folder), 3);
}

#[test]
fn a_room_model_keeps_its_walls_and_goes_on_the_plan() {
    let (dir, mut store) = sample();
    let living = place(&store, PlaceKind::Room, "Living room");
    let staged = store
        .stage_model(&export(&dir, "Living room.glb", b"glTF room"))
        .unwrap();
    let kept = store
        .keep_model(&staged.id, &living, &light(), room_facts())
        .unwrap();
    let outline = kept.outline.clone().unwrap();
    assert_eq!(outline.len(), 4);
    assert_eq!(outline[1], Point { x: 2.1, y: -1.55 });
    assert_eq!(kept.ceiling, Some(2.45));
    assert_eq!(kept.at, None, "it waits to be put on the plan");

    let placed = store
        .set_model_place(
            &living,
            ModelKind::Mesh,
            Point { x: 120.0, y: 80.0 },
            -std::f64::consts::FRAC_PI_2,
        )
        .unwrap();
    assert_eq!(placed.at, Some(Point { x: 120.0, y: 80.0 }));
    assert!((placed.turn - 3.0 * std::f64::consts::FRAC_PI_2).abs() < 1e-9);
    assert_eq!(store.models().unwrap()[0].outline, kept.outline);

    // A new model of the room waits to be put on the plan again.
    let again = store
        .stage_model(&export(&dir, "Living room 2.glb", b"glTF room 2"))
        .unwrap();
    let replaced = store
        .keep_model(&again.id, &living, &light(), room_facts())
        .unwrap();
    assert_eq!(replaced.at, None);
    assert_eq!(replaced.turn, 0.0);

    // A piece's model has no walls, whatever it's given; and it isn't put on the plan.
    let cabinet = place(&store, PlaceKind::Furniture, "TV cabinet");
    let piece = store
        .stage_model(&export(&dir, "cabinet.glb", b"glTF piece"))
        .unwrap();
    let kept = store
        .keep_model(&piece.id, &cabinet, &light(), room_facts())
        .unwrap();
    assert_eq!((kept.outline, kept.ceiling, kept.at), (None, None, None));
    assert!(
        store
            .set_model_place(&cabinet, ModelKind::Mesh, Point { x: 0.0, y: 0.0 }, 0.0)
            .is_err()
    );
    assert!(
        store
            .set_model_place(
                &living,
                ModelKind::Mesh,
                Point {
                    x: f64::NAN,
                    y: 0.0
                },
                0.0
            )
            .is_err()
    );
}

#[test]
fn a_room_model_without_walls_is_turned_away() {
    let (dir, mut store) = sample();
    let living = place(&store, PlaceKind::Room, "Living room");
    let staged = store.stage_model(&export(&dir, "room.glb", b"r")).unwrap();
    let two = ModelFacts {
        outline: Some(vec![Point { x: 0.0, y: 0.0 }, Point { x: 1.0, y: 0.0 }]),
        ..room_facts()
    };
    let error = store
        .keep_model(&staged.id, &living, &light(), two)
        .unwrap_err()
        .to_string();
    assert!(error.contains("walls"), "{error}");
    let far = ModelFacts {
        outline: Some(vec![
            Point { x: 0.0, y: 0.0 },
            Point { x: 1e9, y: 0.0 },
            Point { x: 0.0, y: 1.0 },
        ]),
        ..room_facts()
    };
    assert!(
        store
            .keep_model(&staged.id, &living, &light(), far)
            .is_err()
    );
    let ceiling = ModelFacts {
        ceiling: Some(-1.0),
        ..room_facts()
    };
    assert!(
        store
            .keep_model(&staged.id, &living, &light(), ceiling)
            .is_err()
    );
}

#[test]
fn only_models_are_taken_and_only_on_furniture_and_rooms() {
    let (dir, mut store) = sample();
    let error = store
        .stage_model(&export(&dir, "notes.txt", b"hi"))
        .unwrap_err()
        .to_string();
    assert!(error.contains("isn't a 3D scan"), "{error}");

    let living = place(&store, PlaceKind::Room, "Living room");
    let cabinet = place(&store, PlaceKind::Furniture, "TV cabinet");
    let home = store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.kind == PlaceKind::Home)
        .unwrap()
        .id;
    let staged = store.stage_model(&export(&dir, "room.glb", b"r")).unwrap();
    // A room's model needs its walls; a home takes none.
    assert!(
        store
            .keep_model(&staged.id, &living, &light(), FACTS)
            .is_err()
    );
    assert!(
        store
            .keep_model(&staged.id, &home, &light(), room_facts())
            .is_err()
    );
    assert!(
        store
            .keep_model(&staged.id, &cabinet, b"not a model", FACTS)
            .is_err()
    );
    let huge = ModelFacts {
        width: f64::NAN,
        ..FACTS
    };
    assert!(
        store
            .keep_model(&staged.id, &cabinet, &light(), huge)
            .is_err()
    );
    assert!(
        store
            .keep_model("../../etc", &cabinet, &light(), FACTS)
            .is_err()
    );
    // Still waiting, until it's let go.
    assert!(Path::new(&staged.path).exists());
    store.discard_staged_model(&staged.id).unwrap();
    assert!(!Path::new(&staged.path).exists());
}

#[test]
fn models_left_waiting_are_cleared() {
    let (dir, store) = sample();
    let staged = store.stage_model(&export(&dir, "a.glb", b"a")).unwrap();
    store.clear_staged_models().unwrap();
    assert!(!Path::new(&staged.path).exists());
}
