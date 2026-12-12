//! Mandatory-update policy.
//!
//! Every release publishes `channel.json` next to `latest.json` (see
//! `tools/build-update-manifest.mjs`). Its `minimum` field is the oldest
//! version still allowed to run. When the installed version is below it, the
//! UI blocks the whole app behind an "Update required" screen until the update
//! is installed.
//!
//! The policy is fetched here, in Rust, rather than from the webview: the
//! release-download redirect does not send CORS headers, and the window's CSP
//! only allows IPC.
//!
//! Offline behaviour: the last policy seen is cached in the data directory. A
//! workstation that once learned it is out of date stays blocked while offline,
//! so pulling the network cable does not bypass the requirement. A machine that
//! has never fetched a policy, and cannot fetch one now, is allowed to run:
//! clinics work offline, and locking them out over a failed request would be
//! worse than letting an old build record one more session.

use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::paths;

/// Published by `.github/workflows/desktop-release.yml` with every release.
const CHANNEL_URL: &str =
    "https://github.com/1ilshi/pilates-ai/releases/latest/download/channel.json";

/// Last policy fetched successfully, kept for offline starts.
const CACHE_FILENAME: &str = "update-policy.json";

/// The subset of `channel.json` the app needs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Channel {
    pub latest: String,
    pub minimum: String,
    /// Updater platform keys this release can install (`windows-x86_64`,
    /// `darwin-aarch64`, ...). Absent in schema 1, which means "all".
    #[serde(default)]
    pub platforms: Vec<String>,
}

/// What the UI receives from `update_policy`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UpdatePolicy {
    /// Version of this build.
    pub current: String,
    /// Newest published version, when known.
    pub latest: Option<String>,
    /// Oldest version still allowed to run, when known.
    pub minimum: Option<String>,
    /// True when `current` is below `minimum`: the app must not be used.
    pub required: bool,
    /// Where the policy came from: `network`, `cache` or `none`.
    pub source: &'static str,
}

/// Parse `MAJOR.MINOR.PATCH`, tolerating a leading `v`, missing trailing
/// parts and pre-release or build suffixes (`2.5.0-beta.1+abc` → 2.5.0).
pub fn parse_version(raw: &str) -> Option<(u64, u64, u64)> {
    let trimmed = raw.trim();
    let core = trimmed.strip_prefix('v').unwrap_or(trimmed);
    let core = core.split(['-', '+']).next()?;
    if core.is_empty() {
        return None;
    }
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = match parts.next() {
        Some(part) => part.parse().ok()?,
        None => 0,
    };
    let patch = match parts.next() {
        Some(part) => part.parse().ok()?,
        None => 0,
    };
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

/// True only when both versions parse and `current` is strictly older.
///
/// An unreadable version never blocks the app: a typo in `channel.json` must
/// not lock every clinic out.
pub fn is_below_minimum(current: &str, minimum: &str) -> bool {
    match (parse_version(current), parse_version(minimum)) {
        (Some(current), Some(minimum)) => current < minimum,
        _ => false,
    }
}

/// The updater's platform prefix for this OS (`darwin` for macOS).
fn os_key() -> &'static str {
    match std::env::consts::OS {
        "macos" => "darwin",
        other => other,
    }
}

/// Does the release ship an installer for `os`? A release that lists no
/// platforms (schema 1) is taken to cover every OS.
///
/// Without this, a Windows-only release would block every Mac behind an
/// "Update required" screen with nothing to install.
pub fn release_covers(platforms: &[String], os: &str) -> bool {
    platforms.is_empty()
        || platforms
            .iter()
            .any(|key| key.split('-').next() == Some(os))
}

/// Combine this build's version with whatever policy is available.
pub fn evaluate(current: &str, channel: Option<&Channel>, source: &'static str) -> UpdatePolicy {
    evaluate_for(current, channel, source, os_key())
}

fn evaluate_for(
    current: &str,
    channel: Option<&Channel>,
    source: &'static str,
    os: &str,
) -> UpdatePolicy {
    match channel {
        Some(channel) => UpdatePolicy {
            current: current.to_string(),
            latest: Some(channel.latest.clone()),
            minimum: Some(channel.minimum.clone()),
            required: is_below_minimum(current, &channel.minimum)
                && release_covers(&channel.platforms, os),
            source,
        },
        None => UpdatePolicy {
            current: current.to_string(),
            latest: None,
            minimum: None,
            required: false,
            source: "none",
        },
    }
}

fn cache_path() -> PathBuf {
    paths::data_dir().join(CACHE_FILENAME)
}

fn read_cache() -> Option<Channel> {
    let text = std::fs::read_to_string(cache_path()).ok()?;
    serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()
}

fn write_cache(channel: &Channel) {
    let path = cache_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string_pretty(channel) {
        if let Err(error) = std::fs::write(&path, text) {
            eprintln!("[pilates] could not cache the update policy: {error}");
        }
    }
}

fn fetch_channel() -> Result<Channel, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(10))
        .user_agent(concat!("pilates-desktop/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| e.to_string())?;
    let response = client.get(CHANNEL_URL).send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("channel.json returned HTTP {}", response.status()));
    }
    response.json::<Channel>().map_err(|e| e.to_string())
}

/// Fetch the policy (blocking), falling back to the cached copy when offline.
pub fn resolve(current: &str) -> UpdatePolicy {
    match fetch_channel() {
        Ok(channel) => {
            write_cache(&channel);
            evaluate(current, Some(&channel), "network")
        }
        Err(error) => {
            eprintln!("[pilates] update policy unavailable ({error}); using the cached copy");
            let cached = read_cache();
            evaluate(current, cached.as_ref(), "cache")
        }
    }
}

/// Is this build still allowed to run? Never fails.
#[tauri::command]
pub async fn update_policy(app: tauri::AppHandle) -> UpdatePolicy {
    let current = app.package_info().version.to_string();
    let fallback = current.clone();
    tauri::async_runtime::spawn_blocking(move || resolve(&current))
        .await
        .unwrap_or_else(|_| evaluate(&fallback, None, "none"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn channel(minimum: &str) -> Channel {
        Channel {
            latest: "2.6.0".to_string(),
            minimum: minimum.to_string(),
            platforms: Vec::new(),
        }
    }

    #[test]
    fn versions_parse_leniently() {
        assert_eq!(parse_version("2.4.5"), Some((2, 4, 5)));
        assert_eq!(parse_version("v2.5.0"), Some((2, 5, 0)));
        assert_eq!(parse_version("2.5"), Some((2, 5, 0)));
        assert_eq!(parse_version("3"), Some((3, 0, 0)));
        assert_eq!(parse_version("2.5.0-beta.1+abc"), Some((2, 5, 0)));
        assert_eq!(parse_version(""), None);
        assert_eq!(parse_version("latest"), None);
        assert_eq!(parse_version("2.5.0.1"), None);
    }

    #[test]
    fn versions_compare_numerically_not_as_text() {
        assert!(is_below_minimum("2.4.5", "2.5.0"));
        assert!(is_below_minimum("2.9.0", "2.10.0"));
        assert!(!is_below_minimum("2.10.0", "2.9.0"));
        assert!(!is_below_minimum("2.5.0", "2.5.0"));
        assert!(!is_below_minimum("3.0.0", "2.5.0"));
    }

    #[test]
    fn an_unreadable_minimum_never_blocks() {
        assert!(!is_below_minimum("2.4.5", "not-a-version"));
        assert!(!is_below_minimum("garbage", "2.5.0"));
    }

    #[test]
    fn an_outdated_build_is_required_to_update() {
        let policy = evaluate("2.4.5", Some(&channel("2.5.0")), "network");
        assert!(policy.required);
        assert_eq!(policy.minimum.as_deref(), Some("2.5.0"));
        assert_eq!(policy.source, "network");
    }

    #[test]
    fn a_current_build_runs() {
        assert!(!evaluate("2.5.0", Some(&channel("2.5.0")), "cache").required);
    }

    #[test]
    fn a_release_without_an_installer_for_this_os_does_not_block_it() {
        let mut windows_only = channel("2.5.0");
        windows_only.platforms = vec!["windows-x86_64".to_string()];
        assert!(evaluate_for("2.4.5", Some(&windows_only), "network", "windows").required);
        assert!(!evaluate_for("2.4.5", Some(&windows_only), "network", "darwin").required);
        assert!(!evaluate_for("2.4.5", Some(&windows_only), "network", "linux").required);
    }

    #[test]
    fn a_schema_1_channel_covers_every_os() {
        let parsed: Channel =
            serde_json::from_str(r#"{"schema_version":1,"latest":"2.6.0","minimum":"2.5.0"}"#)
                .unwrap();
        assert!(parsed.platforms.is_empty());
        assert!(evaluate_for("2.4.5", Some(&parsed), "network", "darwin").required);
    }

    #[test]
    fn no_policy_means_no_block() {
        let policy = evaluate("2.4.5", None, "cache");
        assert!(!policy.required);
        assert_eq!(policy.source, "none");
    }

    #[test]
    fn the_cache_round_trips_and_tolerates_a_bom() {
        let original = channel("2.5.0");
        let text = format!("\u{feff}{}", serde_json::to_string(&original).unwrap());
        let parsed: Channel = serde_json::from_str(text.trim_start_matches('\u{feff}')).unwrap();
        assert_eq!(parsed, original);
    }
}
