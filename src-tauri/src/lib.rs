//! Coque native de Fabric : la plus mince possible. Les outils (SPEC, cellules CMOS, …) sont écrits en TypeScript et
//! tournent dans la WebView ; le côté Rust ne fournit que ce que le navigateur ne sait pas faire :
//! fichiers (`files`), polices de la machine (`fonts`), requêtes vers les sites d'offres d'emploi (`http`),
//! ouverture dans le système et arguments de lancement.

mod calendar;
mod files;
mod fonts;
mod http;

use std::path::PathBuf;

/// Fichiers passés en argument au lancement (`fabric.exe doc.spec.json`, « Ouvrir avec… »).
#[tauri::command]
fn startup_files() -> Vec<String> {
    let cwd = std::env::current_dir().unwrap_or_default();
    std::env::args()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .map(|a| {
            let p = PathBuf::from(&a);
            if p.is_absolute() { p } else { cwd.join(p) }
        })
        .filter(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

/// Dossier des documents : `data/` dans les sources de Fabric (chemin fixé à la construction).
#[tauri::command]
fn data_dir() -> String {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).with_file_name("data").to_string_lossy().into_owned()
}

/// Vide le bin et les versions de ses documents. Aucun chemin ne vient de la page.
#[tauri::command]
async fn empty_bin() -> Result<(), String> {
    files::empty_bin(&PathBuf::from(data_dir()))
}

/// Ouvre un fichier avec l'application par défaut du système.
#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(|e| e.to_string())
}

/// Montre un fichier dans l'explorateur.
#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            startup_files,
            data_dir,
            empty_bin,
            open_path,
            reveal_path,
            files::read_text,
            files::write_text,
            files::read_bytes,
            files::write_bytes,
            files::exists,
            files::mkdir,
            files::rename,
            files::list_dir,
            files::mtimes,
            fonts::system_font_dirs,
            fonts::scan_fonts,
            http::http_fetch,
            calendar::master_calendar,
        ])
        .run(tauri::generate_context!())
        .expect("Fabric n'a pas pu démarrer");
}
