//! Polices installées sur la machine (même règles que `export/fontScan.ts` de SPEC) : on ne garde que les fichiers
//! TrueType / OpenType simples (.ttf, .otf). Les collections (.ttc), le WOFF2 et les polices VARIABLES sont écartés
//! (pdf-lib ne sait pas les incorporer, ou l'écran et le PDF ne couperaient pas les lignes au même endroit).
//!
//! Les fichiers sont projetés en mémoire (mmap) : seules les tables lues (`name`, `OS/2`, `post`) sont chargées.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use ttf_parser::{name_id, Face, PlatformId};

#[derive(Serialize)]
pub struct FaceFile {
    path: String,
    family: String,
    style: String,
    weight: u16,
    italic: bool,
    mono: bool,
    variable: bool,
}

/// Dossiers de polices du système et de l'utilisateur.
#[tauri::command]
pub fn system_font_dirs() -> Vec<String> {
    let mut out: Vec<PathBuf> = vec![];
    if cfg!(windows) {
        let win = std::env::var("WINDIR").unwrap_or_else(|_| "C:\\Windows".into());
        out.push(Path::new(&win).join("Fonts"));
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            out.push(Path::new(&local).join("Microsoft").join("Windows").join("Fonts"));
        }
    } else if cfg!(target_os = "macos") {
        out.push("/System/Library/Fonts".into());
        out.push("/Library/Fonts".into());
        if let Ok(h) = std::env::var("HOME") {
            out.push(Path::new(&h).join("Library/Fonts"));
        }
    } else {
        out.push("/usr/share/fonts".into());
        out.push("/usr/local/share/fonts".into());
        if let Ok(h) = std::env::var("HOME") {
            out.push(Path::new(&h).join(".local/share/fonts"));
            out.push(Path::new(&h).join(".fonts"));
        }
    }
    out.into_iter().map(|p| p.to_string_lossy().into_owned()).collect()
}

fn walk(dir: &Path, depth: u32, out: &mut Vec<PathBuf>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
        if is_dir {
            if depth > 0 {
                walk(&p, depth - 1, out);
            }
        } else if matches!(
            p.extension().and_then(|x| x.to_str()).map(|x| x.to_ascii_lowercase()).as_deref(),
            Some("ttf" | "otf")
        ) {
            out.push(p);
        }
    }
}

/// Premier nom de chaque identifiant : Windows anglais, puis Windows, puis Mac.
fn best_name(face: &Face, ids: &[u16]) -> Option<String> {
    for &id in ids {
        let mut best: Option<(u8, String)> = None;
        for n in face.names() {
            if n.name_id != id {
                continue;
            }
            let rank = match n.platform_id {
                PlatformId::Windows if n.language_id == 0x409 => 3,
                PlatformId::Windows => 2,
                PlatformId::Macintosh if n.language_id == 0 => 1,
                _ => 0,
            };
            if rank == 0 || best.as_ref().is_some_and(|(r, _)| *r >= rank) {
                continue;
            }
            if let Some(s) = n.to_string() {
                best = Some((rank, s));
            }
        }
        if let Some((_, s)) = best {
            let s = s.trim().to_string();
            if !s.is_empty() {
                return Some(s);
            }
        }
    }
    None
}

fn weight_from_style(style: &str) -> u16 {
    let s = style.to_ascii_lowercase().replace(' ', "");
    if s.contains("black") || s.contains("heavy") {
        900
    } else if s.contains("extrabold") {
        800
    } else if s.contains("semibold") || s.contains("demi") {
        600
    } else if s.contains("bold") {
        700
    } else if s.contains("medium") {
        500
    } else if s.contains("light") {
        300
    } else {
        400
    }
}

fn read_face(path: &Path) -> Option<FaceFile> {
    let file = fs::File::open(path).ok()?;
    // SAFETY : projection en lecture seule ; un fichier de police modifié pendant l'analyse donne au pire une
    // lecture incohérente, que ttf-parser rejette (il valide toutes les bornes).
    let map = unsafe { memmap2::Mmap::map(&file) }.ok()?;
    let face = Face::parse(&map, 0).ok()?;
    let family = best_name(&face, &[name_id::TYPOGRAPHIC_FAMILY, name_id::FAMILY])?;
    let style = best_name(&face, &[name_id::TYPOGRAPHIC_SUBFAMILY, name_id::SUBFAMILY]).unwrap_or_else(|| "Regular".into());
    let mut weight = face.tables().os2.map(|t| t.weight().to_number()).unwrap_or(0);
    if weight == 0 || weight > 1000 {
        weight = weight_from_style(&style);
    }
    let lower = style.to_ascii_lowercase();
    let italic = face.is_italic() || face.is_oblique() || lower.contains("italic") || lower.contains("oblique");
    Some(FaceFile {
        path: path.to_string_lossy().into_owned(),
        family,
        style,
        weight,
        italic,
        mono: face.is_monospaced(),
        variable: face.is_variable(),
    })
}

/// Toutes les faces lisibles des dossiers donnés (sous-dossiers compris, profondeur 4). Le regroupement en familles
/// et le choix des faces restent côté TypeScript (code partagé avec SPEC).
#[tauri::command]
pub async fn scan_fonts(dirs: Vec<String>) -> Vec<FaceFile> {
    let mut files = vec![];
    for d in &dirs {
        walk(Path::new(d), 4, &mut files);
    }
    files.iter().filter_map(|p| read_face(p)).collect()
}
