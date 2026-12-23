//! Requêtes web d'Elastic Search : la WebView refuse les sites carrières qui n'autorisent pas CORS (Workday, Phenom,
//! Talentsoft…). Seuls les hôtes de `job-hosts.json` (et leurs sous-domaines) sont joignables, en HTTPS, sans
//! redirection : un outil ne peut pas s'en servir pour atteindre un autre site.

use std::time::Duration;

use serde::Serialize;

#[derive(Serialize)]
pub struct Reply {
    status: u16,
    body: String,
}

fn allowed(url: &str) -> bool {
    let hosts: Vec<String> = serde_json::from_str(include_str!("../job-hosts.json")).unwrap_or_default();
    let Some(rest) = url.strip_prefix("https://") else { return false };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("").to_ascii_lowercase();
    // Pas d'identifiants ni de port : `https://hôte-permis@autre-site` ne passe pas.
    if host.is_empty() || host.contains('@') || host.contains(':') {
        return false;
    }
    hosts.iter().any(|h| host == *h || host.ends_with(&format!(".{h}")))
}

#[tauri::command]
pub async fn http_fetch(url: String, method: Option<String>, body: Option<String>) -> Result<Reply, String> {
    if !allowed(&url) {
        return Err(format!("hôte non autorisé : {url}"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let agent = ureq::AgentBuilder::new()
            .timeout(Duration::from_secs(30))
            .redirects(0)
            .user_agent("Mozilla/5.0 (Fabric)")
            .build();
        let res = if method.as_deref() == Some("POST") {
            agent
                .post(&url)
                .set("content-type", "application/json")
                .set("accept", "application/json")
                .send_string(body.as_deref().unwrap_or(""))
        } else {
            agent.get(&url).set("accept", "application/json, text/html;q=0.9, */*;q=0.8").call()
        };
        match res {
            Ok(r) => Ok(Reply { status: r.status(), body: r.into_string().map_err(|e| e.to_string())? }),
            // Un statut d'erreur (404, 429…) n'est pas une panne : l'outil le lit et décide.
            Err(ureq::Error::Status(status, r)) => Ok(Reply { status, body: r.into_string().unwrap_or_default() }),
            Err(e) => Err(e.to_string()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}
