//! Renewals: the commands the Renewals screen uses, and the reminders. While
//! MATHOM runs it looks now and then for reminders that are due and shows
//! each as the system's notification; one missed while it was closed comes
//! the next time it starts, after the time of day they're set for.

use std::fs;
use std::path::PathBuf;
use std::thread;
use std::time::Duration;

use chrono::{Local, NaiveTime};
use mathom_core::{DueReminder, ReminderSettings, Renewal, RenewalInput, RenewalVerb};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

use crate::AppState;
use crate::commands::{today, with};

type Result<T> = std::result::Result<T, mathom_core::Error>;

#[tauri::command]
pub async fn renewals(state: State<'_, AppState>) -> Result<Vec<Renewal>> {
    with(&state, |s| s.renewals(today()))
}

#[tauri::command]
pub async fn create_renewal(state: State<'_, AppState>, input: RenewalInput) -> Result<Renewal> {
    with(&state, |s| s.create_renewal(input, today()))
}

#[tauri::command]
pub async fn update_renewal(
    state: State<'_, AppState>,
    id: String,
    input: RenewalInput,
) -> Result<Renewal> {
    with(&state, |s| s.update_renewal(&id, input, today()))
}

#[tauri::command]
pub async fn delete_renewal(state: State<'_, AppState>, id: String) -> Result<()> {
    with(&state, |s| s.delete_renewal(&id))
}

#[tauri::command]
pub async fn renew(
    state: State<'_, AppState>,
    id: String,
    date: Option<String>,
) -> Result<Renewal> {
    with(&state, |s| s.renew(&id, date, today()))
}

#[tauri::command]
pub async fn snooze_renewal(
    state: State<'_, AppState>,
    id: String,
    until: String,
) -> Result<Renewal> {
    with(&state, |s| s.snooze_renewal(&id, &until, today()))
}

/// Copies files into the library with a renewal (onto the item, for a
/// warranty kept on its item). Returns the renewal.
#[tauri::command]
pub async fn add_renewal_files(
    state: State<'_, AppState>,
    id: String,
    paths: Vec<PathBuf>,
) -> Result<Renewal> {
    with(&state, |s| {
        for path in &paths {
            s.add_renewal_file(&id, path)?;
        }
        s.renewal(&id, today())
    })
}

/// Returns the renewal.
#[tauri::command]
pub async fn remove_renewal_file(
    state: State<'_, AppState>,
    id: String,
    file_id: String,
) -> Result<Renewal> {
    with(&state, |s| {
        s.remove_renewal_file(&id, &file_id)?;
        s.renewal(&id, today())
    })
}

/// Opens one of a renewal's files with the app the system uses for it.
#[tauri::command]
pub async fn open_renewal_file(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    file_id: String,
) -> Result<()> {
    let file = with(&state, |s| s.renewal_file(&id, &file_id))?;
    app.opener()
        .open_path(&file.path, None::<&str>)
        .map_err(|e| mathom_core::Error::Invalid(format!("Couldn't open {}: {e}", file.file_name)))
}

#[tauri::command]
pub async fn reminder_settings(state: State<'_, AppState>) -> Result<ReminderSettings> {
    with(&state, |s| s.reminder_settings())
}

/// Saves how reminders come, and puts MATHOM's icon in the tray or takes it
/// away as `keepRunning` says.
#[tauri::command]
pub async fn set_reminder_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: ReminderSettings,
) -> Result<ReminderSettings> {
    let saved = with(&state, |s| s.set_reminder_settings(settings))?;
    crate::tray::keep_running(&app, saved.keep_running);
    Ok(saved)
}

/// Asks where to save the calendar file of every renewal, and saves it
/// there. Says the file's name, or None when the user cancels.
#[tauri::command]
pub async fn save_calendar(
    app: AppHandle,
    state: State<'_, AppState>,
) -> std::result::Result<Option<String>, String> {
    let stamp = chrono::Utc::now().naive_utc();
    let text = with(&state, |s| s.renewals_calendar(today(), stamp)).map_err(|e| e.to_string())?;
    let Some(path) = app
        .dialog()
        .file()
        .add_filter("Calendar", &["ics"])
        .set_file_name("MATHOM renewals.ics")
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    fs::write(&path, text).map_err(|e| format!("The calendar couldn't be saved there: {e}"))?;
    Ok(path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned()))
}

/// Shows a notification like a reminder's, so you can see they get through.
#[tauri::command]
pub async fn test_reminder(app: AppHandle) -> std::result::Result<(), String> {
    notify(
        &app,
        "Reminders get through",
        "This is how MATHOM reminds you of a renewal.",
    )
}

fn notify(app: &AppHandle, title: &str, body: &str) -> std::result::Result<(), String> {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| format!("Couldn't show a notification: {e}"))
}

/// How often it looks for reminders that are due.
const EVERY: Duration = Duration::from_secs(10 * 60);
/// How long after starting it first looks, so the window is up first.
const FIRST: Duration = Duration::from_secs(20);
/// At most this many reminders show one by one; the rest share one more.
const AT_ONCE: usize = 3;

/// Looks for reminders that are due, now and then, for as long as MATHOM runs.
pub fn watch(app: AppHandle) {
    thread::spawn(move || {
        thread::sleep(FIRST);
        loop {
            remind(&app);
            thread::sleep(EVERY);
        }
    });
}

fn remind(app: &AppHandle) {
    let state = app.state::<AppState>();
    let due = with(&state, |s| {
        let settings = s.reminder_settings()?;
        let at = NaiveTime::parse_from_str(&settings.at, "%H:%M").unwrap_or_default();
        if !settings.notify || Local::now().time() < at {
            return Ok(Vec::new());
        }
        s.due_reminders(today())
    });
    let Ok(due) = due else { return };
    let (one_by_one, rest) = due.split_at(due.len().min(AT_ONCE));
    for reminder in one_by_one {
        let (title, body) = words(reminder);
        if notify(app, &title, &body).is_ok() {
            shown(app, reminder);
        }
    }
    if !rest.is_empty() {
        let names: Vec<&str> = rest.iter().map(|r| r.renewal.name.as_str()).collect();
        let title = format!("{} more renewals need you", rest.len());
        if notify(app, &title, &names.join(", ")).is_ok() {
            rest.iter().for_each(|r| shown(app, r));
        }
    }
}

fn shown(app: &AppHandle, reminder: &DueReminder) {
    let state = app.state::<AppState>();
    let r = &reminder.renewal;
    let _ = with(&state, |s| s.reminder_shown(&r.id, &r.date, reminder.lead));
}

/// "in 9 days", "tomorrow", "4 days ago".
pub fn when(days: i64) -> String {
    let n = days.abs();
    let (count, unit) = match n {
        0..14 => (n, "day"),
        14..120 => ((n + 3) / 7, "week"),
        120..730 => ((n * 10 + 152) / 304, "month"),
        _ => ((n + 182) / 365, "year"),
    };
    let words = format!("{count} {unit}{}", if count == 1 { "" } else { "s" });
    match days {
        0 => "today".into(),
        1 => "tomorrow".into(),
        -1 => "yesterday".into(),
        d if d < 0 => format!("{words} ago"),
        _ => format!("in {words}"),
    }
}

/// A reminder's title and body.
pub fn words(reminder: &DueReminder) -> (String, String) {
    let r = &reminder.renewal;
    let gone = reminder.days < 0;
    let verb = match (r.verb, gone) {
        (RenewalVerb::Ends, false) => "ends",
        (RenewalVerb::Ends, true) => "ended",
        (RenewalVerb::Renews, false) => "renews",
        (RenewalVerb::Renews, true) => "renewed",
        (RenewalVerb::Due, false) => "is due",
        (RenewalVerb::Due, true) => "was due",
    };
    let title = format!("{} {verb} {}", r.name, when(reminder.days));
    let what = match (r.verb, gone) {
        (_, true) => "Mark it done in MATHOM once it's sorted.",
        (RenewalVerb::Ends, _) => "Time to renew it.",
        (RenewalVerb::Renews, _) => "It renews by itself: check it still suits you.",
        (RenewalVerb::Due, _) => "Time to book it or do it.",
    };
    let body = match r.kept_in() {
        Some(place) => format!("{what} It's kept in {place}."),
        None => what.to_string(),
    };
    (title, body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_when_in_words() {
        assert_eq!(when(0), "today");
        assert_eq!(when(1), "tomorrow");
        assert_eq!(when(9), "in 9 days");
        assert_eq!(when(64), "in 9 weeks");
        assert_eq!(when(141), "in 5 months");
        assert_eq!(when(1460), "in 4 years");
        assert_eq!(when(-4), "4 days ago");
        assert_eq!(when(-1), "yesterday");
    }
}
