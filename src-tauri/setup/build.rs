// The installers the setup carries: Tauri's NSIS installers for the app, one installing just
// for the person running it (MATHOM_INSTALLER) and one for everyone on the PC
// (MATHOM_INSTALLER_ALL). The Build workflow sets both. Without them, the setup builds but
// has nothing to install: that's the uninstall window, and enough for working on the window.
fn main() {
    println!("cargo::rerun-if-env-changed=MATHOM_VERSION");
    for (variable, cfg) in [
        ("MATHOM_INSTALLER", "has_installer"),
        ("MATHOM_INSTALLER_ALL", "has_installer_all"),
    ] {
        println!("cargo::rerun-if-env-changed={variable}");
        let Some(path) = std::env::var_os(variable) else {
            continue;
        };
        let path = std::path::PathBuf::from(path);
        if path.is_file() {
            println!("cargo::rerun-if-changed={}", path.display());
            println!("cargo::rustc-cfg={cfg}");
        } else {
            println!(
                "cargo::warning={variable} doesn't name a file: {}",
                path.display()
            );
        }
    }
    tauri_build::build()
}
