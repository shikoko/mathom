// Keeps a console window from opening next to the app on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::ExitCode;

fn main() -> ExitCode {
    // AI apps like Claude start `mathom mcp` to look things up in the library.
    if std::env::args_os().nth(1).is_some_and(|arg| arg == "mcp") {
        return mathom_lib::serve_ai_apps();
    }
    mathom_lib::run();
    ExitCode::SUCCESS
}
