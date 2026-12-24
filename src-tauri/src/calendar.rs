//! Emploi du temps du master (cal.ufr-info-p6.jussieu.fr), équivalent de scripts/calendar.ts. Le site public se connecte
//! seul avec un compte de lecture écrit dans sa page de configuration ; on la relit à chaque fois, sans rien garder de ce
//! compte dans Fabric. Lecture seule, un seul serveur, chemins d'agenda vérifiés.

use std::time::Duration;

const SITE: &str = "https://cal.ufr-info-p6.jussieu.fr";

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new().timeout(Duration::from_secs(30)).redirects(0).build()
}

fn read(r: Result<ureq::Response, ureq::Error>) -> Result<String, String> {
    match r {
        // `into_string` s'arrête à 10 Mo : bien plus qu'une année d'emploi du temps.
        Ok(r) if r.status() < 300 => r.into_string().map_err(|e| e.to_string()),
        Ok(r) | Err(ureq::Error::Status(_, r)) => Err(format!("l'agenda du master répond {}", r.status())),
        Err(e) => Err(e.to_string()),
    }
}

/// Texte entre apostrophes qui suit `key`.
fn quoted<'a>(line: &'a str, key: &str) -> Option<&'a str> {
    let rest = &line[line.find(key)? + key.len()..];
    let from = rest.find('\'')? + 1;
    let len = rest[from..].find('\'')?;
    Some(&rest[from..from + len])
}

fn base64(bytes: &[u8]) -> String {
    const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for c in bytes.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            out.push(if i <= c.len() { ABC[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    out
}

/// En-tête d'identification du compte public, lu dans la page du site.
fn visitor() -> Result<String, String> {
    let page = read(agent().get(&format!("{SITE}/master/config.js")).call())?;
    page.lines()
        .filter(|l| l.contains("href:") && l.contains("/caldav.php/"))
        .find_map(|l| Some(format!("Basic {}", base64(format!("{}:{}", quoted(l, "userName:")?, quoted(l, "userPassword:")?).as_bytes()))))
        .ok_or_else(|| "la page de l'agenda a changé".to_string())
}

fn is_date(s: &str) -> bool {
    s.len() == 8 && s.bytes().all(|b| b.is_ascii_digit())
}

/// « SESI/M1_SESI » : deux noms simples, rien qui sorte du dossier des agendas.
fn is_calendar(s: &str) -> bool {
    let parts: Vec<&str> = s.split('/').collect();
    parts.len() == 2 && parts.iter().all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'))
}

/// Séances d'un agenda entre deux dates AAAAMMJJ, telles que le serveur les donne.
#[tauri::command]
pub async fn master_calendar(calendar: String, from: String, to: String) -> Result<String, String> {
    if !is_calendar(&calendar) || !is_date(&from) || !is_date(&to) {
        return Err("agenda inconnu".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let body = format!(
            r#"<?xml version="1.0" encoding="utf-8"?><C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><C:calendar-data/></D:prop><C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VEVENT"><C:time-range start="{from}T000000Z" end="{to}T000000Z"/></C:comp-filter></C:comp-filter></C:filter></C:calendar-query>"#
        );
        read(
            agent()
                .request("REPORT", &format!("{SITE}/caldav.php/{calendar}/"))
                .set("authorization", &visitor()?)
                .set("depth", "1")
                .set("content-type", "application/xml; charset=utf-8")
                .send_string(&body),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}
