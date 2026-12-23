//! Accès aux fichiers pour les outils. Toutes les commandes sont `async` : elles tournent hors du fil principal,
//! l'interface ne gèle jamais pendant une lecture ou une écriture.

use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::Path;
use std::time::UNIX_EPOCH;
use tauri::ipc::{InvokeBody, Request, Response};

fn err(e: std::io::Error, path: &str) -> String {
    format!("{path} : {e}")
}

/// Écriture atomique : fichier temporaire à côté, vidé sur le disque, puis renommé par-dessus la cible.
/// Une coupure pendant l'enregistrement laisse l'ancien fichier intact, jamais un fichier à moitié écrit.
fn write_atomic(path: &str, data: &[u8]) -> Result<(), String> {
    let target = Path::new(path);
    if let Some(dir) = target.parent() {
        if !dir.as_os_str().is_empty() {
            fs::create_dir_all(dir).map_err(|e| err(e, path))?;
        }
    }
    let tmp = target.with_file_name(format!(
        ".{}.fabric-tmp",
        target.file_name().map(|n| n.to_string_lossy()).unwrap_or_default()
    ));
    let result = (|| {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp, target)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result.map_err(|e| err(e, path))
}

#[tauri::command]
pub async fn read_text(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| err(e, &path))
}

#[tauri::command]
pub async fn write_text(path: String, text: String) -> Result<(), String> {
    write_atomic(&path, text.as_bytes())
}

/// Octets bruts (ArrayBuffer côté JS, sans passer par du JSON).
#[tauri::command]
pub async fn read_bytes(path: String) -> Result<Response, String> {
    fs::read(&path).map(Response::new).map_err(|e| err(e, &path))
}

/// Corps binaire brut ; le chemin voyage dans l'en-tête `x-path` (encodé façon `encodeURIComponent`).
#[tauri::command]
pub async fn write_bytes(request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("write_bytes : corps binaire attendu".into());
    };
    let path = request
        .headers()
        .get("x-path")
        .and_then(|v| v.to_str().ok())
        .map(percent_decode)
        .ok_or("write_bytes : en-tête x-path manquant")?;
    write_atomic(&path, data)
}

#[tauri::command]
pub async fn exists(path: String) -> bool {
    Path::new(&path).exists()
}

#[tauri::command]
pub async fn mkdir(path: String) -> Result<(), String> {
    fs::create_dir_all(&path).map_err(|e| err(e, &path))
}

/// Renomme ou déplace, sans rien écraser (un changement de casse seul est permis).
#[tauri::command]
pub async fn rename(from: String, to: String) -> Result<(), String> {
    if Path::new(&to).exists() && from.to_lowercase() != to.to_lowercase() {
        return Err(format!("{to} : existe déjà"));
    }
    fs::rename(&from, &to).map_err(|e| err(e, &from))
}

/// Supprime définitivement le contenu de `.corbeille` et celui de ses versions. Un lien n'est pas suivi.
pub fn empty_bin(data: &Path) -> Result<(), String> {
    for dir in [data.join(".corbeille"), data.join(".versions").join(".corbeille")] {
        if !fs::symlink_metadata(&dir).map(|m| m.is_dir()).unwrap_or(false) {
            continue;
        }
        for entry in fs::read_dir(&dir).map_err(|e| err(e, &dir.to_string_lossy()))?.flatten() {
            let path = entry.path();
            let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
            let gone = if is_dir { fs::remove_dir_all(&path) } else { fs::remove_file(&path) };
            gone.map_err(|e| err(e, &path.to_string_lossy()))?;
        }
    }
    Ok(())
}

#[derive(Serialize)]
pub struct Entry {
    name: String,
    dir: bool,
}

/// Contenu d'un dossier ; dossier absent → liste vide.
#[tauri::command]
pub async fn list_dir(path: String) -> Vec<Entry> {
    let Ok(rd) = fs::read_dir(&path) else { return vec![] };
    let mut out: Vec<Entry> = rd
        .flatten()
        .map(|e| Entry {
            name: e.file_name().to_string_lossy().into_owned(),
            dir: e.file_type().map(|t| t.is_dir()).unwrap_or(false),
        })
        .collect();
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out
}

/// Dates de modification (ms depuis 1970) ; null pour un fichier absent. Sert à surveiller les fichiers ouverts.
#[tauri::command]
pub async fn mtimes(paths: Vec<String>) -> Vec<Option<f64>> {
    paths
        .iter()
        .map(|p| {
            fs::metadata(p)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs_f64() * 1000.0)
        })
        .collect()
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::percent_decode;

    #[test]
    fn decode() {
        assert_eq!(percent_decode("C%3A%5CUsers%5Cdoc%20%C3%A9.png"), "C:\\Users\\doc é.png");
        assert_eq!(percent_decode("abc%"), "abc%");
    }
}
