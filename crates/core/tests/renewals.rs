use chrono::{NaiveDate, NaiveDateTime};
use mathom_core::{
    Every, EveryUnit, ItemFilter, ReminderSettings, RenewalInput, RenewalKind, RenewalVerb, Store,
};
use tempfile::TempDir;

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, 15).unwrap()
}

fn open() -> (TempDir, Store) {
    let dir = TempDir::new().unwrap();
    let store = Store::open(dir.path()).unwrap();
    (dir, store)
}

fn passport(date: &str) -> RenewalInput {
    RenewalInput {
        name: " Passport ".into(),
        kind: RenewalKind::Documents,
        date: date.into(),
        verb: RenewalVerb::Ends,
        every: Some(Every {
            n: 10,
            unit: EveryUnit::Year,
        }),
        remind_days: 90,
        place_id: None,
        item_id: None,
        note: Some("  ".into()),
    }
}

#[test]
fn a_renewal_is_kept_and_listed_soonest_first() {
    let (_dir, mut store) = open();
    store
        .create_renewal(passport("2027-02-17"), today())
        .unwrap();
    let mut boiler = passport("2027-01-05");
    boiler.name = "Boiler service".into();
    boiler.verb = RenewalVerb::Due;
    store.create_renewal(boiler, today()).unwrap();
    let list = store.renewals(today()).unwrap();
    let names: Vec<_> = list.iter().map(|r| r.name.as_str()).collect();
    assert_eq!(names, ["Boiler service", "Passport"]);
    assert_eq!(list[1].note, None, "a blank note is no note");
    assert!(!list[1].from_item);
}

#[test]
fn a_renewal_needs_a_name_and_a_real_date() {
    let (_dir, mut store) = open();
    let mut nameless = passport("2027-02-17");
    nameless.name = " ".into();
    assert!(store.create_renewal(nameless, today()).is_err());
    assert!(
        store
            .create_renewal(passport("17/02/2027"), today())
            .is_err()
    );
}

#[test]
fn renewing_moves_it_to_the_next_time_it_comes_round() {
    let (_dir, mut store) = open();
    let r = store
        .create_renewal(passport("2027-02-17"), today())
        .unwrap();
    let renewed = store.renew(&r.id, None, today()).unwrap();
    assert_eq!(renewed.date, "2037-02-17");
    assert_eq!(renewed.renewed_on.as_deref(), Some("2026-12-15"));
    let again = store
        .renew(&r.id, Some("2037-03-01".into()), today())
        .unwrap();
    assert_eq!(again.date, "2037-03-01");
}

#[test]
fn something_that_comes_once_needs_its_new_date() {
    let (_dir, mut store) = open();
    let mut once = passport("2027-02-17");
    once.every = None;
    let r = store.create_renewal(once, today()).unwrap();
    assert!(store.renew(&r.id, None, today()).is_err());
}

#[test]
fn what_renews_by_itself_shows_its_next_date_once_it_has() {
    let (_dir, mut store) = open();
    let mut cloud = passport("2026-10-03");
    cloud.name = "Cloud storage".into();
    cloud.verb = RenewalVerb::Renews;
    cloud.every = Some(Every {
        n: 1,
        unit: EveryUnit::Month,
    });
    store.create_renewal(cloud, today()).unwrap();
    assert_eq!(store.renewals(today()).unwrap()[0].date, "2027-01-03");
}

#[test]
fn warranties_on_items_are_listed_and_renewed_on_the_item() {
    let (_dir, mut store) = open();
    store.seed_sample(today()).unwrap();
    let list = store.renewals(today()).unwrap();
    let drill = list
        .iter()
        .find(|r| r.name == "Cordless drill warranty")
        .unwrap();
    assert!(drill.from_item);
    assert_eq!(drill.item_name.as_deref(), Some("Cordless drill"));
    assert!(drill.place_path.iter().any(|c| c.name == "Garage"));
    assert!(
        store
            .update_renewal(&drill.id, passport("2027-01-01"), today())
            .is_err()
    );
    let extended = store
        .renew(&drill.id, Some("2028-01-31".into()), today())
        .unwrap();
    assert_eq!(extended.date, "2028-01-31");
    let items = store.items(&ItemFilter::default()).unwrap();
    let item = items.iter().find(|i| i.name == "Cordless drill").unwrap();
    assert_eq!(item.warranty_until.as_deref(), Some("2028-01-31"));
}

#[test]
fn a_reminder_comes_once_on_its_days() {
    let (_dir, mut store) = open();
    let r = store
        .create_renewal(passport("2027-02-17"), today())
        .unwrap();
    // 64 days out, inside the 90 days it reminds from.
    let due = store.due_reminders(today()).unwrap();
    assert_eq!(due.len(), 1);
    assert_eq!((due[0].lead, due[0].days), (90, 64));
    store.reminder_shown(&r.id, &r.date, 90).unwrap();
    assert!(store.due_reminders(today()).unwrap().is_empty());
    // A week out it comes again, by the default settings.
    let week = NaiveDate::from_ymd_opt(2027, 2, 10).unwrap();
    assert_eq!(store.due_reminders(week).unwrap()[0].lead, 7);
    // Gone by, it comes once more.
    let after = NaiveDate::from_ymd_opt(2027, 2, 20).unwrap();
    assert_eq!(store.due_reminders(after).unwrap()[0].lead, -1);
}

#[test]
fn putting_a_reminder_off_brings_it_back_later() {
    let (_dir, mut store) = open();
    let r = store
        .create_renewal(passport("2027-02-17"), today())
        .unwrap();
    store.reminder_shown(&r.id, &r.date, 90).unwrap();
    store.snooze_renewal(&r.id, "2026-12-22", today()).unwrap();
    let soon = NaiveDate::from_ymd_opt(2026, 12, 20).unwrap();
    assert!(store.due_reminders(soon).unwrap().is_empty());
    let then = NaiveDate::from_ymd_opt(2026, 12, 22).unwrap();
    assert_eq!(store.due_reminders(then).unwrap().len(), 1);
}

#[test]
fn reminder_settings_are_kept_and_checked() {
    let (_dir, mut store) = open();
    assert_eq!(
        store.reminder_settings().unwrap(),
        ReminderSettings::default()
    );
    let set = ReminderSettings {
        notify: false,
        at: "8:30".into(),
        again: vec![0, 7, 7, 1],
        keep_running: true,
    };
    let saved = store.set_reminder_settings(set).unwrap();
    assert_eq!(saved.at, "08:30");
    assert_eq!(saved.again, [7, 1, 0]);
    assert!(saved.keep_running);
    assert_eq!(store.reminder_settings().unwrap(), saved);
    let wrong = ReminderSettings {
        at: "noon".into(),
        ..saved
    };
    assert!(store.set_reminder_settings(wrong).is_err());
}

#[test]
fn a_renewal_says_where_it_is_kept_and_can_be_deleted() {
    let (_dir, mut store) = open();
    store.seed_sample(today()).unwrap();
    let desk = store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.name == "Desk")
        .unwrap();
    let mut input = passport("2027-02-17");
    input.place_id = Some(desk.id.clone());
    let r = store.create_renewal(input, today()).unwrap();
    assert_eq!(r.place_path.last().map(|c| c.name.as_str()), Some("Desk"));
    store.delete_renewal(&r.id).unwrap();
    assert!(store.renewal(&r.id, today()).is_err());
}

#[test]
fn settings_saved_before_keep_running_read_as_off() {
    let old: ReminderSettings =
        serde_json::from_str(r#"{"notify":true,"at":"09:00","again":[7,0]}"#).unwrap();
    assert!(!old.keep_running);
}

#[test]
fn the_calendar_file_has_every_renewal_with_its_reminders() {
    let (_dir, mut store) = open();
    store.seed_sample(today()).unwrap();
    let desk = store
        .places()
        .unwrap()
        .into_iter()
        .find(|p| p.name == "Desk")
        .unwrap();
    let mut input = passport("2027-02-17");
    input.place_id = Some(desk.id);
    input.note = Some("Photos, form; the post office".into());
    let passport = store.create_renewal(input, today()).unwrap();
    // A warranty that ended ten days ago is left out.
    let laptop = store
        .renewals(today())
        .unwrap()
        .into_iter()
        .find(|r| r.name == "Laptop warranty")
        .unwrap();
    store
        .renew(&laptop.id, Some("2026-12-05".into()), today())
        .unwrap();
    let stamp = NaiveDateTime::parse_from_str("2026-12-15 20:46:00", "%Y-%m-%d %H:%M:%S").unwrap();
    let cal = store.renewals_calendar(today(), stamp).unwrap();

    assert!(cal.starts_with("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
    assert!(cal.ends_with("END:VCALENDAR\r\n"));
    assert!(cal.split("\r\n").all(|line| line.len() <= 75));
    let unfolded = cal.replace("\r\n ", "");
    let event = unfolded
        .split("BEGIN:VEVENT")
        .find(|e| e.contains(&format!("UID:{}@mathom", passport.id)))
        .unwrap();
    for line in [
        "DTSTAMP:20261215T204600Z",
        "DTSTART;VALUE=DATE:20270217",
        "DTEND;VALUE=DATE:20270218",
        "SUMMARY:Passport ends",
        "RRULE:FREQ=YEARLY;INTERVAL=10",
        // 90 days before, a week before and on the day, at 09:00.
        "TRIGGER:-P89DT15H",
        "TRIGGER:-P6DT15H",
        "TRIGGER:PT9H",
    ] {
        assert!(event.contains(&format!("{line}\r\n")), "{line} in {event}");
    }
    assert!(event.contains("Kept in "));
    assert!(event.contains("› Desk.\\nPhotos\\, form\\; the post office"));
    assert!(cal.contains("SUMMARY:Cordless drill warranty ends"));
    assert!(!cal.contains(&laptop.id));
}
