//! Shared application state.
//!
//! All mutable engine handles live behind `Mutex`es inside a single managed
//! struct. The capture thread only ever touches the lock-free frame slot, so UI
//! commands can take these locks without stalling frame delivery.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

use crate::biomechanics::RepFsm;
use crate::camera::CameraHandle;
use crate::cloud_sync::CloudSync;
use crate::inference::InferenceEngine;
use crate::outbox::Outbox;
use crate::pose_config::PoseDefinitionDocument;
use crate::session::CaptureSession;

/// Handle to the running preview inference thread.
///
/// Each preview session allocates its own `running` flag so restarting or
/// switching sources never lets a previous thread see `true` again and keep
/// running alongside the new loop.
pub struct PreviewTask {
    pub running: Arc<AtomicBool>,
    pub handle: Option<JoinHandle<()>>,
}

impl PreviewTask {
    pub fn new(running: Arc<AtomicBool>, handle: JoinHandle<()>) -> Self {
        Self {
            running,
            handle: Some(handle),
        }
    }

    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::Relaxed)
    }

    /// Signal the preview thread to exit and wait for it to finish.
    pub fn stop(&mut self) {
        self.running.store(false, Ordering::SeqCst);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for PreviewTask {
    fn drop(&mut self) {
        self.stop();
    }
}

pub struct AppState {
    pub outbox: Mutex<Outbox>,
    pub pose_definitions: PoseDefinitionDocument,
    pub camera: Mutex<Option<CameraHandle>>,
    pub engine: Mutex<Option<InferenceEngine>>,
    pub session: Mutex<Option<CaptureSession>>,
    pub active_pose: Mutex<Option<String>>,
    pub cloud: Mutex<Option<CloudSync>>,
    /// Cloud Storage bucket for session archives, or empty when none is set.
    ///
    /// Behind a lock because sign-in can create `cloud.json` after launch: the
    /// value read at startup is not the value the first session should use.
    pub gcs_bucket: Mutex<String>,
    /// Active preview loop task, joined before starting another or stopping.
    pub preview_task: Mutex<Option<PreviewTask>>,
    /// Pose used by the preview loop (mirrors `active_pose` for lock-free read).
    pub preview_pose: Arc<Mutex<Option<String>>>,
}

impl AppState {
    pub fn new(outbox: Outbox, pose_definitions: PoseDefinitionDocument, gcs_bucket: String) -> Self {
        Self {
            outbox: Mutex::new(outbox),
            pose_definitions,
            camera: Mutex::new(None),
            engine: Mutex::new(None),
            session: Mutex::new(None),
            active_pose: Mutex::new(None),
            cloud: Mutex::new(None),
            gcs_bucket: Mutex::new(gcs_bucket),
            preview_task: Mutex::new(None),
            preview_pose: Arc::new(Mutex::new(None)),
        }
    }

    pub fn is_preview_running(&self) -> bool {
        self.preview_task
            .lock()
            .ok()
            .and_then(|guard| guard.as_ref().map(PreviewTask::is_running))
            .unwrap_or(false)
    }

    /// The archive bucket, or an empty string when none is configured.
    pub fn bucket(&self) -> String {
        self.gcs_bucket
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_default()
    }

    /// Replace the archive bucket after the configuration changes.
    pub fn set_bucket(&self, bucket: String) {
        if let Ok(mut guard) = self.gcs_bucket.lock() {
            *guard = bucket;
        }
    }

    /// FSM tuned for a pose, used by the preview loop.
    pub fn preview_fsm(&self, pose_id: &str) -> Option<RepFsm> {
        self.pose_definitions
            .fsm_config(pose_id)
            .ok()
            .map(RepFsm::new)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;
    use std::time::Duration;

    #[test]
    fn preview_task_stop_joins_old_thread_and_isolates_flag() {
        let count_a = Arc::new(AtomicUsize::new(0));
        let count_b = Arc::new(AtomicUsize::new(0));

        let flag_a = Arc::new(AtomicBool::new(true));
        let flag_a_loop = Arc::clone(&flag_a);
        let count_a_loop = Arc::clone(&count_a);
        let handle_a = std::thread::spawn(move || {
            while flag_a_loop.load(Ordering::SeqCst) {
                count_a_loop.fetch_add(1, Ordering::Relaxed);
                std::thread::sleep(Duration::from_millis(2));
            }
        });

        let mut task_a = PreviewTask::new(flag_a, handle_a);
        assert!(task_a.is_running());

        task_a.stop();
        assert!(!task_a.is_running());
        let stopped_a_count = count_a.load(Ordering::Relaxed);

        // Starting a second preview allocates a fresh flag; the stopped thread
        // cannot resume or increment after `stop()` has joined it.
        let flag_b = Arc::new(AtomicBool::new(true));
        let flag_b_loop = Arc::clone(&flag_b);
        let count_b_loop = Arc::clone(&count_b);
        let handle_b = std::thread::spawn(move || {
            while flag_b_loop.load(Ordering::SeqCst) {
                count_b_loop.fetch_add(1, Ordering::Relaxed);
                std::thread::sleep(Duration::from_millis(2));
            }
        });
        let mut task_b = PreviewTask::new(flag_b, handle_b);
        std::thread::sleep(Duration::from_millis(20));

        assert_eq!(count_a.load(Ordering::Relaxed), stopped_a_count);
        assert!(count_b.load(Ordering::Relaxed) > 0);

        task_b.stop();
        assert!(!task_b.is_running());
    }
}
