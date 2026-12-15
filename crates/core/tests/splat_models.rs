//! Gaussian splats (SPZ and PLY files) as rooms' scans, and items' own
//! scans, meshes or splats.

use std::fs;
use std::path::PathBuf;

use chrono::NaiveDate;
use mathom_core::{ItemFilter, ModelFacts, ModelKind, PlaceKind, Point, Store};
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

fn item(store: &Store) -> String {
    store.items(&ItemFilter::default()).unwrap()[0].id.clone()
}

fn export(dir: &TempDir, name: &str, bytes: &[u8]) -> PathBuf {
    let path = dir.path().join("export").join(name);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, bytes).unwrap();
    path
}

/// A light copy as Spark writes an SPZ: gzipped.
fn spz() -> Vec<u8> {
    let mut bytes = vec![0x1f, 0x8b, 8, 0];
    bytes.extend_from_slice(&[0; 16]);
    bytes
}

fn glb() -> Vec<u8> {
    let mut bytes = b"glTF".to_vec();
    bytes.extend_from_slice(&[2, 0, 0, 0, 20, 0, 0, 0, 0, 0, 0, 0]);
    bytes
}

const SPLAT_PLY: &[u8] = b"ply\nformat binary_little_endian 1.0\nelement vertex 1\n\
property float x\nproperty float y\nproperty float z\nproperty float f_dc_0\n\
property float opacity\nproperty float scale_0\nproperty float rot_0\nend_header\n";

fn splat_room() -> ModelFacts {
    let corners = [(-1.7, -2.1), (1.7, -2.1), (1.7, 2.1), (-1.7, 2.1)];
    ModelFacts {
        kind: Some(ModelKind::Splat),
        triangles: 995_000,
        light_triangles: 990_000,
        width: 3.4,
        depth: 4.2,
        height: 2.6,
        outline: Some(corners.iter().map(|&(x, y)| Point { x, y }).collect()),
        ceiling: Some(2.5),
    }
}

fn thing(kind: ModelKind) -> ModelFacts {
    ModelFacts {
        kind: Some(kind),
        triangles: 190_000,
        light_triangles: 150_000,
        width: 1.45,
        depth: 0.4,
        height: 1.1,
        ..ModelFacts::default()
    }
}

#[test]
fn a_room_keeps_a_splat_scan_with_its_light_spz() {
    let (dir, mut store) = sample();
    let living = place(&store, PlaceKind::Room, "Living room");
    let staged = store
        .stage_model(&export(&dir, "Living room.spz", b"spz bytes"))
        .unwrap();
    let kept = store
        .keep_model(&staged.id, &living, &spz(), splat_room())
        .unwrap();
    assert_eq!(kept.kind, ModelKind::Splat);
    assert!(kept.light.ends_with("light.spz"), "{}", kept.light);
    assert_eq!(fs::read(&kept.light).unwrap(), spz());
    assert_eq!(fs::read(&kept.original).unwrap(), b"spz bytes");
    assert_eq!(store.models().unwrap()[0].kind, ModelKind::Splat);
}

fn keep(dir: &TempDir, store: &mut Store, room: &str, name: &str, kind: ModelKind) -> String {
    let staged = store
        .stage_model(&export(dir, name, name.as_bytes()))
        .unwrap();
    let (light, facts) = match kind {
        ModelKind::Splat => (spz(), splat_room()),
        ModelKind::Mesh => (
            glb(),
            ModelFacts {
                kind: None,
                ..splat_room()
            },
        ),
    };
    store
        .keep_model(&staged.id, room, &light, facts)
        .unwrap()
        .original
}

#[test]
fn a_room_keeps_a_shape_and_a_look() {
    let (dir, mut store) = sample();
    let living = place(&store, PlaceKind::Room, "Living room");
    let look = keep(&dir, &mut store, &living, "look.spz", ModelKind::Splat);
    let shape = keep(&dir, &mut store, &living, "shape.glb", ModelKind::Mesh);
    let kinds: Vec<_> = store.models().unwrap().iter().map(|m| m.kind).collect();
    assert_eq!(kinds, [ModelKind::Mesh, ModelKind::Splat]);
    assert!(PathBuf::from(&look).exists(), "the shape left the look");

    // Each goes on the plan on its own.
    let at = Point { x: 40.0, y: 60.0 };
    store
        .set_model_place(&living, ModelKind::Splat, at, 0.5)
        .unwrap();
    let mesh = store
        .place_model(&living, ModelKind::Mesh)
        .unwrap()
        .unwrap();
    assert_eq!(mesh.at, None);
    let splat = store
        .place_model(&living, ModelKind::Splat)
        .unwrap()
        .unwrap();
    assert_eq!((splat.at, splat.turn), (Some(at), 0.5));

    // A new look replaces the look only.
    let again = keep(&dir, &mut store, &living, "look 2.spz", ModelKind::Splat);
    assert!(!PathBuf::from(&look).exists(), "the old look's files went");
    assert!(PathBuf::from(&shape).exists() && PathBuf::from(&again).exists());
    assert_eq!(store.models().unwrap().len(), 2);

    // Taking one away leaves the other; the last takes the folder with it.
    store.remove_model(&living, ModelKind::Mesh).unwrap();
    assert!(!PathBuf::from(&shape).exists() && PathBuf::from(&again).exists());
    assert_eq!(store.models().unwrap()[0].kind, ModelKind::Splat);
    store.remove_model(&living, ModelKind::Splat).unwrap();
    assert!(store.models().unwrap().is_empty());
    assert!(!store.models_dir().join(&living).exists());
}

#[test]
fn a_splat_needs_its_kind_of_light_copy_and_a_room() {
    let (dir, mut store) = sample();
    let living = place(&store, PlaceKind::Room, "Living room");
    let cabinet = place(&store, PlaceKind::Furniture, "TV cabinet");
    let staged = store
        .stage_model(&export(&dir, "scan.spz", b"spz"))
        .unwrap();
    // A GLB isn't a splat's light copy.
    assert!(
        store
            .keep_model(&staged.id, &living, &glb(), splat_room())
            .is_err()
    );
    // Furniture takes meshes only.
    let piece = ModelFacts {
        outline: None,
        ceiling: None,
        ..splat_room()
    };
    let error = store
        .keep_model(&staged.id, &cabinet, &spz(), piece)
        .unwrap_err()
        .to_string();
    assert!(error.contains("goes on a room"), "{error}");
}

#[test]
fn a_ply_is_taken_only_when_its_a_splat() {
    let (dir, store) = sample();
    let staged = store
        .stage_model(&export(&dir, "room.ply", SPLAT_PLY))
        .unwrap();
    assert_eq!(staged.file_name, "room.ply");
    let mesh = b"ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\n\
property float y\nproperty float z\nelement face 1\nend_header\n";
    let error = store
        .stage_model(&export(&dir, "mesh.ply", mesh))
        .unwrap_err()
        .to_string();
    assert!(error.contains("isn't a splat"), "{error}");
}

#[test]
fn an_item_keeps_a_scan_and_a_new_one_replaces_it() {
    let (dir, mut store) = sample();
    let id = item(&store);
    assert!(store.item_model(&id).unwrap().is_none());

    let staged = store
        .stage_model(&export(&dir, "bike.spz", b"bike"))
        .unwrap();
    let kept = store
        .keep_item_model(&staged.id, &id, &spz(), thing(ModelKind::Splat))
        .unwrap();
    assert_eq!(kept.item_id, id);
    assert_eq!(kept.kind, ModelKind::Splat);
    assert_eq!(kept.file_name, "bike.spz");
    assert_eq!(fs::read(&kept.original).unwrap(), b"bike");
    let first = PathBuf::from(&kept.light);

    let staged = store
        .stage_model(&export(&dir, "bike.glb", b"glTF bike"))
        .unwrap();
    let kept = store
        .keep_item_model(&staged.id, &id, &glb(), thing(ModelKind::Mesh))
        .unwrap();
    assert_eq!(kept.kind, ModelKind::Mesh);
    assert!(!first.exists(), "the old scan's files went");
    assert_eq!(
        store.item_model(&id).unwrap().unwrap().file_name,
        "bike.glb"
    );

    store.remove_item_model(&id).unwrap();
    assert!(store.item_model(&id).unwrap().is_none());
    assert!(!PathBuf::from(&kept.light).exists());
}

#[test]
fn an_items_scan_goes_with_it() {
    let (dir, mut store) = sample();
    let id = item(&store);
    let staged = store.stage_model(&export(&dir, "a.spz", b"a")).unwrap();
    let kept = store
        .keep_item_model(&staged.id, &id, &spz(), thing(ModelKind::Splat))
        .unwrap();
    store.delete_item(&id).unwrap();
    assert!(store.item_model(&id).unwrap().is_none());
    store.sweep_item_models();
    assert!(!PathBuf::from(&kept.light).exists());
}

#[test]
fn the_vault_keeps_no_scan() {
    let (dir, mut store) = sample();
    let id = item(&store);
    let staged = store.stage_model(&export(&dir, "a.spz", b"a")).unwrap();
    let kept = store
        .keep_item_model(&staged.id, &id, &spz(), thing(ModelKind::Splat))
        .unwrap();
    let (mut vault, _recovery) = store.create_vault("copper kettle stairs").unwrap();
    store.move_into_vault(&mut vault, &id).unwrap();
    assert!(store.item_model(&id).unwrap().is_none());
    assert!(!PathBuf::from(&kept.original).exists());
    assert!(!PathBuf::from(&kept.light).exists());
}

#[test]
fn an_item_scan_is_checked_before_its_kept() {
    let (dir, mut store) = sample();
    let id = item(&store);
    let staged = store.stage_model(&export(&dir, "a.spz", b"a")).unwrap();
    // Not its kind of light copy, no such item, or a size that's wrong.
    assert!(
        store
            .keep_item_model(&staged.id, &id, &glb(), thing(ModelKind::Splat))
            .is_err()
    );
    let nobody = "00000000-0000-0000-0000-000000000000";
    assert!(
        store
            .keep_item_model(&staged.id, nobody, &spz(), thing(ModelKind::Splat))
            .is_err()
    );
    let wrong = ModelFacts {
        height: -1.0,
        ..thing(ModelKind::Splat)
    };
    assert!(
        store
            .keep_item_model(&staged.id, &id, &spz(), wrong)
            .is_err()
    );
    assert!(fs::metadata(&staged.path).is_ok(), "it still waits");
}
