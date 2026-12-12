# HANDOFF — Pilates AI

Complete orientation document for anyone taking over this project: what it is, how it
is built, how it runs, how it makes money (or doesn't yet), what is broken, and what to
do next.

- **Repository:** <https://github.com/1ilshi/pilates-ai> — **public**, no licence file, no description set
- **Default branch:** `v2.x.x` · **Latest release:** `v2.4.4` (2026-11-30)
- **Production portal:** <https://pilates-ai.web.app>
- **Firebase project:** `pilates-ai` · Firestore + Functions in `asia-east2`
- **Document written:** 2026-12-08 against `v2.x.x` @ `8741820`

---

## 1. Read this first — the five things that will bite you

| # | Issue | Why it matters | What to do |
| :-- | :--- | :--- | :--- |
| 1 | **A Firebase admin service-account private key is committed to a public repo** | It is live at the tip of the `v1` branch (`config/firebase-sdk.json`) and reachable from `v2.x.x` history via commit `7b4feba`. Key id `c3c39d1e…`, account `firebase-adminsdk-i3ak4@pilates-ai.iam.gserviceaccount.com`. Admin credentials bypass **all** Firestore and Storage rules — full read/write/delete of every patient record. This is a reportable PHI breach if the repo was ever shared. | **Rotate the key in GCP IAM first**, then review Cloud Audit Logs for its lifetime, then purge history (`git filter-repo --path config/firebase-sdk.json --invert-paths`, force-push, invalidate clones/forks). Add `gitleaks` to a pre-commit hook and a CI job. |
| 2 | **Keypoint labels are `provisional`** | `config/pose-definitions.json` → `"label_source": "provisional"`. The five YOLO-pose models were trained without persisting keypoint *names*; the labels are a clinically coherent guess. Every angle, chart and score derives from them. | Confirm labels against the original training dataset with the clinical instructor, then flip `label_source` to verified. No code change needed — all consumers read the JSON. |
| 3 | **There is no authoritative specification** | The QA audit measured the system against `final.pdf` (a 34-page paper describing the *previous* PyQt6 + FlutterFlow architecture). `final.pdf` is gitignored and **not in the repo at all**. The audit found the clinical claims in the paper (78.1 % accuracy, 67 ms latency) cannot be traced to this code. | Write an ADR/spec that supersedes the paper's §3.1–3.4, or re-validate the clinical claims against the code as built. |
| 4 | **Every push to `v2.x.x` deploys to production** | `web-ci.yml` deploys Firestore rules, indexes, Storage rules, Cloud Functions **and** Hosting on any push to the default branch. There is no staging environment and no manual approval gate. | Gate the deploy steps on an environment/approval, or add a staging Firebase project. |
| 5 | **Installers are unsigned; macOS and Linux were never run on real hardware** | Windows shows SmartScreen on every machine; macOS needed right-click → Open until 2.4.3 added ad-hoc signing; the DMG and AppImage have never been opened on a physical device. | Buy signing certificates (see §16), and run the first-install test in `docs/DEPLOYMENT_CHECKLIST.md` §5 once per platform before a clinic sees it. |

Secondary but worth knowing: `docs/DEPLOYMENT_CHECKLIST.md` is **stale** (written for
2.0.10, before macOS ad-hoc signing), `.changeset/config.json` still names `master` as
the base branch, and the two composite Firestore indexes appear unused.

---

## 2. What the product is

**Pilates AI** is a clinical workstation plus a web portal for recording and analysing
Pilates exercise performance using on-device computer vision.

A clinician points a webcam at a patient, picks one of five exercises, and records a
session. The desktop app runs a YOLO-pose ONNX model locally, tracks repetitions, scores
form, and writes a durable local record. **Video never leaves the workstation** — only
derived numbers do. Sessions then sync to Firestore (summaries plus a 2 Hz kinematic
curve) and Cloud Storage (full 30 Hz trajectories as Snappy Parquet, for research). The
web portal gives the clinic a read-only dashboard over that data: roster, per-patient
history, per-session analysis, cohort comparison, and a native Excel export.

**Origin.** A university project: *"Developed AI Exercise Application improved health and
well-being for Physical therapy"*. The original team (per `docs/README.md` credits) was
Muhammadrasheed (backend, data collection, data structuring), Bilal (model training, data
visualisation in FlutterFlow) and Phumin (data visualisation in FlutterFlow). The `v1`
branch still holds that PyQt6/OpenCV + FlutterFlow implementation. `v2.x.x` is a
deliberate re-architecture into Tauri + Rust + ONNX + Parquet + React.

**Current state in one line:** the engineering plumbing is genuinely good — local-first
SQLite outbox, WAL, versioned migrations, idempotent aggregation, tested Parquet
round-trip — but the clinical and compliance layer is not finished, and it has not been
used with real patients.

---

## 3. Quick orientation

### 3.1 Repository map

```
pilates-ai/
├── apps/
│   ├── desktop/              Tauri 2 workstation — React 19 UI + Rust engine
│   │   └── src-tauri/        Rust: camera, ONNX inference, biomechanics, SQLite, sync
│   └── web/                  Clinical portal — React 19 + Vite, deployed to Firebase Hosting
├── packages/
│   ├── types/                Shared domain contract (generated pose definitions included)
│   ├── ui/                   Design system: Tailwind v4 tokens + shadcn/ui primitives
│   ├── viz/                  Clinical visualisations (skeleton canvas, gauges, charts)
│   └── patient-view/         Patient + session screens shared by desktop and portal
├── functions/                Firebase Cloud Functions (Node 22, npm — NOT in the pnpm workspace)
├── config/
│   ├── models/               pose1..pose5.onnx (6.1–6.4 MB each, tracked in git)
│   ├── model-manifest.json   Model metadata, class names, SHA-256
│   ├── pose-definitions.json Single source of truth for joints, angles, ROM, rep detection
│   └── verification-report.json  ONNX-vs-PyTorch parity results
├── tools/                    Python + Node tooling (ONNX export/verify, ORT fetch, manifests)
├── docs/                     README, TESTING, DEPLOYMENT_CHECKLIST, CHANGELOG, MOBILE_EXPANSION
│   └── history/              Point-in-time audits (QA audit, deployment readiness, master plan)
├── rules-tests/              Firestore + Storage rules tests against the emulators
├── .github/workflows/        web-ci.yml (build + deploy), desktop-release.yml (3-OS release)
├── firestore.rules · firestore.indexes.json · storage.rules · firebase.json · .firebaserc
└── package.json · pnpm-workspace.yaml · turbo.json · tsconfig.base.json
```

220 tracked files. No `dist/` is tracked. The ONNX models **are** tracked (~32 MB);
the PyTorch weights are not (see §4).

### 3.2 Versions

| Thing | Version | Where |
| :--- | :--- | :--- |
| Desktop app | **2.4.4** | `apps/desktop/package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `Cargo.lock` (kept in step by `tools/set-version.mjs`) |
| Web portal | 1.0.0 | `apps/web/package.json` |
| Shared packages | 1.0.0 | `packages/*/package.json` |
| Cloud Functions | unversioned | `functions/package.json` (Node 22 engine) |
| Model manifest | 2.0.0 | `config/model-manifest.json` |
| Pose-definition schema | 1.0.0 | `config/pose-definitions.json` |
| Session document | `schema_version: 1` | `session.rs` `SESSION_SCHEMA_VERSION` |
| Local SQLite | `SCHEMA_VERSION = 5` | `outbox.rs` (migrations v1→v5) |
| Workstation credential | `CREDENTIAL_SCHEMA_VERSION = 2` | `pairing.rs` |
| Minimum supported client | 2.0.0 | `channel.json`, published per release |

### 3.3 Branches

| Branch | Last commit | What it is |
| :--- | :--- | :--- |
| `v2.x.x` | 2026-11-30 | **Default.** Current product. |
| `v1` | 2025-04-21 | Frozen legacy Python/PyQt6 + FlutterFlow app. **Still contains the admin key and the only copy of the trained `.pt` weights.** |
| `v2` | 2026-11-18 | Older v2 line. |
| `v2-export` | 2026-11-18 | Native Excel export branch (merged into `v2.x.x`). |
| `fix/macos-hardened-runtime` | 2026-11-30 | Merged via PR #1. |

92 commits on `v2.x.x`. Contributors: `reedsha` (73), Muhammadrasheed Rida Ahmad Unus
Ahmad Samadi (13), `Your Name` (9), `mora` (1).

### 3.4 Live endpoints

| Service | URL |
| :--- | :--- |
| Portal | `https://pilates-ai.web.app` |
| Cloud Functions | `https://asia-east2-pilates-ai.cloudfunctions.net/{pairStart,pairPoll,pairApprove,portalLoginStart,portalLoginExchange}` |
| Firestore | `https://firestore.googleapis.com/v1/projects/pilates-ai/databases/(default)/documents` |
| Cloud Storage | `https://firebasestorage.googleapis.com/v0/b/pilates-ai.firebasestorage.app/o` |
| Updater manifest | `https://github.com/1ilshi/pilates-ai/releases/latest/download/latest.json` |
| Releases | <https://github.com/1ilshi/pilates-ai/releases/latest> |

---

## 4. Architecture

### 4.1 Data flow

```
  WEBCAM (640×480 @ 30 fps, MJPEG preferred)
      │  nokhwa — MediaFoundation / AVFoundation / V4L2
      ▼
  camera.rs  "pilates-camera" thread
      │  ArcSwapOption<Frame>  (lock-free, latest-wins)
      ▼
  commands.rs::preview_loop  "pilates-preview" thread (33 ms)
      │
      ├─► inference.rs      letterbox 640×640 → ONNX Runtime → decode → per-class NMS
      │                     (CoreML→CPU on macOS, CPU elsewhere)
      ├─► session.rs        primary/secondary joint angle from keypoints (pixel-space)
      ├─► biomechanics.rs   RepFsm  → phase, angle deviation, instantaneous form score
      ├─► rep_tracker.rs    DetectionRepTracker → AUTHORITATIVE rep count
      └─► telemetry.rs      TelemetryRecorder → in-memory Arrow batch
      │
      ├─► emit "telemetry-frame" @ 30 Hz  ──►  React HUD + SkeletalCanvas overlay
      └─► preview_frame()  320×240 RGB over binary IPC @ ~15 Hz  ──►  LivePreview canvas

  stop_session
      ▼
  session.rs::finish
      ├─► Parquet (Snappy, 11 columns, 30 Hz, every frame) + SHA-256
      └─► ClinicalSessionDocument (summary, reps, 2 Hz curve capped at 3000 points)
      ▼
  outbox.rs  SQLite (WAL) — one transaction: session row + Parquet BLOB + queue entry
      ▼
  cloud_sync.rs::flush   (retry, dead-letter after 5 attempts)
      ├─► Cloud Storage  telemetry/{patientId}/{sessionId}.parquet   (uploaded FIRST)
      └─► Firestore      patients/{patientId}/sessions/{sessionId}  (create-only, 409 = ok)
      ▼
  functions/index.js::onSessionCreated  (asia-east2, retry: true)
      ├─► aggregation.js  sessionLedger/{sessionId} guard → patients/{id} running mean
      └─► syncState/current  revision++ (change marker for other workstations)
      ▼
  apps/web  read-only portal — onSnapshot listeners over patients / sessions / comments
```

### 4.2 The three data tiers

| Tier | Store | Contents | Why |
| :--- | :--- | :--- | :--- |
| **0 — local** | SQLite `pilates-desktop.db` (WAL) | Patients, sessions, **Parquet BLOBs**, sync queue, watermarks | Source of truth until uploaded. Survives uninstall (data dir is outside the install directory). |
| **1 — hot** | Firestore | Session summary, per-rep records, 2 Hz `kinematic_curve` (≤ 3000 points) | Instant queries for the portal and cross-workstation sync. |
| **2 — cold** | Cloud Storage | Full 30 Hz `KinematicFrameRecord` trajectories as Snappy Parquet | Research. Write-once, never rewritten, never deleted. |

### 4.3 Design principles worth preserving

- **Local-first, durable-before-network.** `stop_session` commits the session row *and*
  the Parquet blob *and* the queue entry in one local transaction before any HTTP call.
- **Archive before pointer.** The Parquet object is uploaded before the Firestore session
  document, so a pointer is never dangling. `push_session` refuses to write the document
  without a staged archive.
- **Field ownership.** The desktop writes only `OWNED_PATIENT_FIELDS` via an explicit
  `updateMask`; `total_sessions`, `lifetime_avg_score` and `last_active` belong to the
  Cloud Function and are never sent by a client. Firestore rules enforce this.
- **Idempotency everywhere.** `sessionLedger/{sessionId}` makes aggregation safe under
  at-least-once trigger redelivery; session writes are create-only (409 = success);
  queue entries are idempotent.
- **Optimistic concurrency.** `patient_sync_meta.remote_update_time` is the Firestore
  `updateTime` last seen; it is sent as `currentDocument.updateTime`, and a 409 parks the
  queue entry as `conflict` rather than clobbering.
- **Soft deletes.** Patients are tombstoned (`local_state = 'tombstone'`), never hard
  deleted, so a deletion can be synced and reconciled.
- **Degrade, never block.** A missing ONNX Runtime, an unreadable model manifest, a
  rejected credential or a dead camera must never prevent recording or lose data.

---

## 5. Technology stack

| Layer | Choice | Version (locked) |
| :--- | :--- | :--- |
| Monorepo | pnpm workspaces + Turborepo | pnpm 12.16.1, turbo 2.11.10 |
| Language | TypeScript (strict, `noUnusedLocals/Parameters`) | 5.9.3 |
| UI framework | React | 19.3.1 |
| Build | Vite | 5.4.21 |
| Styling | Tailwind CSS v4 (`@tailwindcss/vite`, CSS-variable tokens, no `tailwind.config.js`) | 4.3.4 |
| Components | shadcn/ui `new-york` on `radix-ui` (unified package) + `class-variance-authority` | radix-ui 1.8.1 |
| Icons | `lucide-react` | 0.453.0 (pinned) |
| Charts | Recharts (2 charts) + hand-rolled SVG (everything else) | recharts 2.15.4 |
| Toasts | `sonner` | 2.0.8 |
| Desktop shell | Tauri | 2.12.5 (wry 0.57.1, tao 0.37.2) |
| Rust | 2021 edition | stable toolchain |
| Inference | ONNX Runtime via `ort` (`load-dynamic`, `coreml`) | ort 2.0.0-rc.15 / ORT **1.31.1** |
| Camera | `nokhwa` (`input-native`) | 0.10.11 / nokhwa-core 0.1.9 |
| Vectors | `glam` (SIMD) | 0.29.3 |
| Columnar | Apache Arrow + Parquet | 53.4.1 |
| Local DB | SQLite via `rusqlite` (`bundled`) | 0.32.1 |
| HTTP | `reqwest` (blocking) | 0.12.28 |
| Async | `tokio` (full) | 1.54.1 |
| Auth/DB (web) | Firebase JS SDK | 11.10.0 |
| Cloud Functions | `firebase-functions` v2 + `firebase-admin` | 6.3.2 / ^12.6.0 |
| Excel export | `exceljs` + `chartsheet` + `jszip` | 4.4.0 / 0.3.2 / 3.10.2 |
| Fonts | Outfit Variable, Geist Mono Variable (via `@fontsource-variable`) | 5.3.0 |
| Python tooling | 3.12 in CI (3.13 locally available); `polars` for Parquet verification | — |

`Cargo.lock` resolves 629 crates. `functions/` is **outside** the pnpm workspace and uses
npm with its own `package-lock.json`.

---

## 6. Desktop application (`apps/desktop`)

Product name **Pilates AI**, identifier `com.pilatesai.workstation`, bundle category
`Medical`, licence `Proprietary`, copyright "Copyright © 2026 Pilates AI".

### 6.1 Rust engine — 15 modules

| Module | Lines | Responsibility |
| :--- | ---: | :--- |
| `main.rs` | 180 | Bootstrap: resolve resource + data dirs, load pose definitions (hard fail), open the outbox, one-time legacy import, read the bucket, build `AppState`, register 3 plugins and **35 IPC commands**. Release builds have no console, so startup failures are appended to `<data_dir>/startup-error.log`. |
| `state.rs` | 75 | `AppState` — every mutable handle behind a `Mutex`: outbox, camera, engine, session, active pose, cloud client, bucket, preview flags. |
| `error.rs` | 84 | `EngineError` (Camera/Inference/Telemetry/Storage/Sync/Auth/Conflict/Config/Invalid/Io/Json/Sqlite). Serialises to **just its `to_string()`** — the UI never sees a backtrace. |
| `paths.rs` | 103 | `data_dir()` precedence: `PILATES_AI_DATA_DIR` → Windows `%LOCALAPPDATA%\PilatesAI` → Tauri `app_data_dir` → `$HOME/.pilates-ai`. Windows is pinned deliberately: 2.0.0 already wrote its DB there. |
| `pose_config.rs` | 565 | Loads/validates `pose-definitions.json`; derives FSM tuning; resolves config files across Tauri `_up_` resource layouts (depth 1–4), walk-up paths, and **strips UTF-8 BOMs** (Windows editors write them). Validation demands exactly 5 poses. |
| `biomechanics.rs` | 581 | `calculate_joint_angle`, `MovementPhase`, `RepFsm` (phase + form score), and the form-score formula. |
| `rep_tracker.rs` | 503 | `DetectionRepTracker` — the **authoritative** rep counter, driven by model class labels. |
| `inference.rs` | 1033 | Dynamic ONNX Runtime loading, execution-provider chain, letterbox, YOLO-pose decode, per-class NMS. |
| `camera.rs` | 460 | `nokhwa` capture thread, format negotiation, lock-free frame slot, error surfacing. |
| `telemetry.rs` | 490 | `TelemetryRecorder`, Arrow schema, Snappy Parquet encode, 2 Hz downsample, document-size cap, SHA-256. |
| `session.rs` | 746 | `CaptureSession` — per-frame pipeline and `ClinicalSessionDocument` assembly. |
| `outbox.rs` | 2092 | SQLite store, migrations v1→v5, queue, tombstones, legacy import, ~30 tests. |
| `cloud_sync.rs` | 1985 | Firestore + Cloud Storage REST sync: push, pull, watermarks, change marker, conflicts, comments. |
| `pairing.rs` | 824 | Workstation credentials: device-code pairing, email/password sign-in, token refresh, `auth.json`. |
| `mock_source.rs` | 271 | Scripted synthetic camera + detections so the whole pipeline is testable without hardware. |
| `commands.rs` | 1682 | IPC adapters, DTOs, the preview loop, portal handoff, live-preview downscaling. |

### 6.2 Key engine behaviours

**Camera.** Targets 640×480 @ 30 fps. Three open attempts: `Closest(640×480, MJPEG, 30)`
→ device default plus best-of-capability-list → `AbsoluteHighestResolution`. Format
selection minimises `(resolution distance, fps distance, decode cost)` with MJPEG
preferred. `nokhwa::Camera` is not `Send`, so it is constructed *inside* the capture
thread and reports readiness over an `mpsc` channel; `start()` fails after a 10 s
timeout. Grab failures back off 250 ms and record `camera_error`, which now reaches the
UI (`capture_status` → `ActiveCapturePage` banner) so a frozen preview no longer claims
"Live". `latest()` is a lock-free `ArcSwapOption` load, so slow consumers never stall
capture. `Drop` joins the thread.

**Inference.** `INPUT_SIZE = 640`, `PAD_VALUE = 114`, `DETECTION_THRESHOLD = 0.10`
(deliberately low — the rep tracker applies the stricter 0.25), `IOU_THRESHOLD = 0.45`,
`MAX_DETECTIONS = 32`. Letterbox to NCHW f32 in [0,1], nearest-neighbour, centred.
Decode assumes YOLO-pose `(1, 4 + nc + nk*3, N)` channel-major; `best_class_score` is
recorded even below the display threshold. Greedy **per-class** NMS.

**Runtime loading.** `ort` is built with `load-dynamic` because pyke.io publishes
prebuilt ORT binaries only for `x86_64-pc-windows-msvc`. Search order:
`ORT_DYLIB_PATH` → `PILATES_ORT_DYLIB` → `$TAURI_RESOURCE_DIR[/resources]` → exe dir
`[/resources]` → cwd `[/src-tauri/resources | /resources]`; unversioned names preferred,
then versioned sonames. Exactly **one** `ort::Environment` per process (`OnceLock`) — a
second one makes later pose loads silently fail. Provider chain: macOS `CoreML → CPU`,
everything else `CPU`. **There is no DirectML tier** — no DirectML-enabled ORT exists for
the 1.31 API. Measured CPU inference is 20–35 ms/frame, inside the 30 fps budget.

**Preview loop.** A dedicated `pilates-preview` thread at 33 ms. On inference failure it
emits `engine-error` once per distinct message and substitutes an empty output —
**recording must not stop when the model is unavailable**. It keeps one `RepFsm` per
pose, feeds the active `CaptureSession`, then overwrites `rep_count` and
`hold_duration_sec` from the detection tracker before emitting `telemetry-frame`.

**Live preview.** Frames cross IPC downscaled to **320×240** (`downscale_rgb`,
nearest-neighbour) because a 640×480 RGB frame is 921 KB. `preview_frame()` returns a
`tauri::ipc::Response` (binary channel). The React `LivePreview` polls it at 66 ms
(~15 fps) while a separate `SkeletalCanvas` overlay updates at the full 30 Hz.

### 6.3 Two rep counters — know which is which

| | `RepFsm` (`biomechanics.rs`) | `DetectionRepTracker` (`rep_tracker.rs`) |
| :--- | :--- | :--- |
| Input | Joint angle vs target band | Model class label (`end` / `start`) |
| Supplies | `phase`, `primary_angle`, `angle_deviation`, `hold_duration_sec`, `in_target_band`, `instantaneous_form_score` | **`rep_count`, `attempts`, `rejected_reps`, per-rep `form_score` / `peak_rom_angle` / `stability_variance`** |
| Used for the session? | **No** — phases and scores only | **Yes — authoritative** |

`RepFsm::completed_reps()` and `reset_motion()` are effectively dead in production.

### 6.4 IPC surface

35 registered commands. The ones actually called by the UI:

`list_cameras` · `capture_status` · `engine_status` · `start_preview` · `stop_preview` ·
`set_preview_pose` · `preview_frame` · `start_session` · `stop_session` ·
`list_patients` · `save_patient` · `delete_patient` · `list_sessions` ·
`list_comments` · `add_comment` · `delete_comment` · `sync_now` ·
`sync_pull_patients` · `sync_check_remote` · `auth_sign_in` · `auth_sign_out` ·
`pairing_status` · `pairing_start` · `pairing_poll` · `open_portal` · `open_external`

Registered but **never called by any page**: `capture_tick`, `list_all_sessions`,
`get_session_document`, `outbox_stats`, `movement_phases`. Registered with **no TS
wrapper at all**: `get_pose_definitions`, `sync_status` (aliases `outbox_stats`),
`preview_dimensions`.

Events: Rust → TS `telemetry-frame`, `engine-error`. TS-internal window events:
`pilates:sync-now` (local write → debounced sync), `pilates:data-changed` (refresh
lists).

`open_external` exists in Rust because the frontend's earlier use of the shell plugin's
`open` had no `shell:allow-open` capability — the ACL rejected it and the promise was
swallowed. It accepts **https:// only**.

### 6.5 React frontend

`App.tsx` (609 lines) is a hand-rolled view stack, not a router:
`Tab = capture | patients | patient | session | settings` plus a `history: View[]` stack.
`session` is deliberately not in the nav — a session is opened from a patient's history.

- **Access gate** — `pairingStatus()` on mount; `AccessGate` offers email/password
  sign-in by default with "Pair it with a code instead" for shared machines. A status
  failure sets `ready` — the app is never blocked on a status call.
- **Engine dot** — green when `runtime_found && inference_available`, polled every 10 s.
- **Sync icon** — `syncLabel` distinguishes "Syncing…", "Offline — queued locally",
  "Sign in to resume syncing", "Account cannot access this clinic",
  "Cloud sync off — not configured", "Sync failed — retrying", "Synced <relative>".
- **Analysis is an exit, not a tab** — a confirm dialog, then `openPortal()`; on success
  it gets a text-only highlight, never the active-tab underline.
- **Updates are suppressed while the capture tab is open**, so a restart can never
  interrupt a recording. Sign-out is likewise disabled during capture.

Pages: `PatientListPage` (609 lines — roster, search, sort, pagination, create/delete),
`PatientDetailPage` + `SessionDetailPage` (thin adapters over `@pilates/patient-view`),
`ActiveCapturePage` (505 lines — full-bleed camera, floating HUD, rep chime at 880→1320 Hz,
`JointAngleGauge`, phase/accuracy/repetition cards), `SettingsPage` (Camera / Updates /
About). Components: `AccessGate`, `PairingGate` (polls every 2000 ms, 1 s countdown),
`LivePreview`, `TitleBar`, `WindowControls`, `UpdateBanner`, `Logo` (re-exported from
`@pilates/ui`).

Hooks: `useAutoSync` (2 s local-write debounce, 10 s change-marker poll, 60 s full sweep,
`online` listener), `useTauriCapture` (owns preview lifecycle; **surfaces listener
registration failures**, because a denied `listen` looks exactly like "the engine
produces nothing"), `useUpdate` (check-only, auto-check once 4 s after enable).

Camera preference persists in `localStorage["pilates:selected-camera"]`; last email in
`localStorage["pilates.last-email"]`.

### 6.6 Window and shell config

`tauri.conf.json`: 1280×850, min 960×640, **`decorations: false`** (the app draws its own
title bar), strict CSP (`default-src 'self'; script-src 'self'; … connect-src 'self' ipc:
http://ipc.localhost; frame-ancestors 'none'`), updater endpoint + minisign pubkey,
`createUpdaterArtifacts: true`.

Platform overlays: macOS `targets: ["app","dmg"]`, `minimumSystemVersion: "12.0"`,
custom `Info.plist` (`NSCameraUsageDescription` is mandatory — macOS **terminates** the
process without it); Windows `targets: ["nsis","msi"]`, `webviewInstallMode:
embedBootstrapper`, NSIS `installMode: "both"` + lzma; Linux `targets: ["deb","appimage"]`.

`capabilities/default.json`: `core:default`, `core:window:allow-start-dragging`,
`allow-minimize`, `allow-toggle-maximize`, `allow-close`, `updater:default`,
`process:default`. `core:default` is required or `listen()` for telemetry is denied and
the live overlay silently never receives data. **No `shell:allow-open`.**

⚠️ `src-tauri/gen/schemas/capabilities.json` is **stale** — it omits the four
`core:window:*` entries. `capabilities/default.json` is the source of truth.

### 6.7 Data directory contents

| File | Purpose |
| :--- | :--- |
| `pilates-desktop.db` (+ `-wal`, `-shm`) | The SQLite outbox |
| `cloud.json` | `project_id`, `api_key`, `bucket`, `email`, `password` (blanked after sign-in). **Never a credential.** |
| `auth.json` | `{schema_version: 2, refresh_token, paired_at, instance_id}`. Deleting it forces a fresh sign-in. |
| `instance-id` | Stable UUID v4 for this install, written onto every document as `last_origin` / `updated_by` |
| `startup-error.log` | Appended on startup failure (release builds have no console) |
| `pilates.db` | Legacy Python DB — **read-only import source only** |

---

## 7. Machine learning pipeline

### 7.1 Models

`config/model-manifest.json`: format ONNX, precision **FP16**, input `[1,3,640,640]`,
opset 17, exported from Ultralytics YOLO-pose with `{half: true, dynamic: false,
imgsz: 640, simplify: true}`.

| Pose | Display name | Classes | Keypoints | Class names | Size | SHA-256 (first 16 = `model_version`) |
| :--- | :--- | ---: | ---: | :--- | ---: | :--- |
| `pose1` | Supine marching | 2 | 3 | `end`, `start` | 6.08 MB | `b507b311c4309a7a` |
| `pose2` | Clamshell | 2 | 3 | `end`, `start` | 6.08 MB | `cb14733c5a7bca7b` |
| `pose3` | Supine stretch forward | 2 | 5 | `End`, `start` | 6.08 MB | `c47bfaa7bca6016f` |
| `pose4` | Supine twist | 3 | 7 | `end left`, `end right`, `start` | 6.13 MB | `fd27809610a59949` |
| `pose5` | Lunges | 2 | 15 | `End`, `start` | 6.41 MB | `aaa89705ee2cc69a` |

The model is loaded lazily per pose (`ensure_engine` drops the old engine *before*
loading the new one, so a failed load cannot leave the previous pose running) and warmed
eagerly on the first `engine_status` call. `model_version` on a session is the first 16
hex chars of the manifest SHA-256 — or the literal `"unknown"` if the manifest is
unreadable, because a fabricated `"2.0.0"` would look like real provenance.

### 7.2 Trained weights are gone from `v2.x.x`

`assets/models/poseN/best.pt` is gitignored and was removed in commit `5237779`
("Remove the trained PyTorch weights from the repository", 31 MB). **The only copies left
in the repo are on the `v1` branch** at `src/models/poseN/best.pt` (~6.4 MB each).
`tools/export_onnx.py` cannot run without them.

> **Action:** archive the `v1` weights somewhere durable and private. They are the
> provenance of the shipped models and cannot be regenerated.

### 7.3 Pose definitions (`config/pose-definitions.json`)

Single source of truth. `tools/generate-pose-definitions.mjs` generates
`packages/types/src/pose-definitions.generated.ts` (with an embedded SHA-256; CI enforces
sync via `--check`), and the JSON is also bundled as a Tauri resource for the Rust engine.

Document level: `label_source: "provisional"`, `confidence_bands {high: 0.8, medium: 0.5}`,
`default_hold_seconds: 3.0`.

| Pose | Keypoint labels | Primary angle (a,b,c) | Secondary angle | Target ROM | Hold |
| :--- | :--- | :--- | :--- | :--- | ---: |
| `pose1` | hip, knee, ankle | `knee_flexion` (0,1,2) | — | 0–140, target **90** | 3.0 s |
| `pose2` | shoulder, elbow, wrist | `elbow_flexion` (0,1,2) | — | 0–150, target **90** | 3.0 s |
| `pose3` | shoulder, elbow, wrist, hip, knee | `elbow_flexion` (0,1,2) | `hip_flexion` (0,3,4) | 0–145, target **90** | 3.0 s |
| `pose4` | shoulder_l, elbow_l, wrist_l, shoulder_r, elbow_r, wrist_r, head | `elbow_flexion_l` (0,1,2) | `elbow_flexion_r` (3,4,5) | 0–150, target **90** | 3.0 s |
| `pose5` | head, neck, shoulder_l/r, elbow_l/r, wrist_l/r, hip_l/r, knee_l/r, ankle_l/r, spine | `knee_flexion_l` (8,9,10) | `knee_flexion_r` (11,12,13) | 0–140, target **90** | 3.0 s |

Every pose shares identical detection parameters: `start_class "start"`, `end_class
"end"`, `min_confidence 0.25`, `confirm_frames 3`, `min_hold_sec 2.5`, `max_hold_sec
60.0`, `grace_sec 0.6`.

Derived FSM tuning (`pose_config::fsm_config`): `tolerance_deg = max(span × 0.12, 5.0)`
→ **16.8°** (pose1/pose5), **18.0°** (pose2/pose4), **17.4°** (pose3);
`min_hold_sec 3.0`; `min_rep_duration_sec 0.5`; `smoothing 0.35`; `min_confidence 0.5`.

### 7.4 Rep counting (authoritative)

In every model, class `end` is the exercise position being held and `start` is neutral.
**A rep is a hold of `end`.** Per frame, the highest-confidence detection's label is
classified (`end` tested before `start`, lowercased substring, so `end left` / `end right`
/ `End` all map to `End`) and debounced over `confirm_frames = 3` consecutive frames:

- `End` confirmed → open or extend a hold (`attempts += 1`).
- `Start` confirmed, **or** no detection for more than `grace_sec = 0.6 s`, **or** session
  stop → close the hold.
- A closed hold counts iff `duration >= min_hold_sec = 2.5`; otherwise it is rejected and
  `rejected_reps` increments. Duration is capped at `max_hold_sec = 60.0` — **capping does
  not close the hold or fabricate reps**.
- Per counted rep: `form_score` = mean of per-frame `instantaneous_form_score` during the
  hold, `peak_rom_angle` = max finite primary angle, `stability_variance` = population
  variance of detection confidence, `avg_hold_duration_sec` = the hold duration itself.
- `completion_rate = total_reps / attempts × 100` (clamped, 0 when `attempts == 0`);
  `mean_form_score` = mean of counted reps' scores; `total_hold_time_sec` = Σ counted
  rep durations.

### 7.5 Form score — exact formula

```
tolerance       = max(tolerance_deg, 1.0)          # 16.8 / 17.4 / 18.0 per pose
deviation       = |angle - target_angle|
angle_accuracy  = deviation <= tolerance
                    ? 100
                    : clamp(100 * (1 - (deviation - tolerance) / (tolerance * 2)), 0, 100)
stability       = clamp(100 - |angle - previous_angle| * 8, 0, 100)   # 100 when no previous
detection       = clamp(confidence, 0, 1) * 100
form_score      = clamp(0.50*angle_accuracy + 0.30*stability + 0.20*detection, 0, 100)
```

Full credit inside the band, **zero at 3× tolerance**. Weights
`WEIGHT_ANGLE = 0.50`, `WEIGHT_STABILITY = 0.30`, `WEIGHT_CONFIDENCE = 0.20`
(`biomechanics.rs:58-60`).

> **Clinical caveat.** This is *not* the paper's formula. The paper specifies a
> four-joint reference template Θ = {trunk, hip, knee, shoulder} with per-joint
> tolerances (±8/±10/±12/±10°) and a continuous score
> `s = 1 − (1/|Θ|) Σ min(|θᵢ − θ_refᵢ| / Δᵢ, 1)` with 0.85 / 0.70 bands, plus a
> five-consecutive-frame rule. This implementation uses one primary angle (plus an
> optional secondary), a 12 %-of-ROM tolerance, a weighted 0–100 blend, and a 2.5 s hold.
> Either implement the paper's method or formally document the deviation and re-validate.

### 7.6 Telemetry written

- **Parquet (cold):** 11 non-nullable columns — `timestamp_ms Int64`, `frame_index Int32`,
  `phase Utf8`, `primary_angle Float32`, `secondary_angle Float32`, `form_score Float32`,
  `keypoint_ids List<Int8>`, `keypoint_x List<Float32>`, `keypoint_y List<Float32>`,
  `keypoint_conf List<Float32>`, `model_class Int8`. Snappy. One row per captured frame,
  **including detection-less frames** (non-finite angles coerced to 0.0). Must stay
  aligned with `KinematicFrameRecord` in `packages/types/src/telemetry.ts`. Encoding
  refuses an empty session.
- **Firestore (hot):** `kinematic_curve` = `cap_for_document(downsample(2.0 Hz))`, capped
  at `MAX_DOCUMENT_CURVE_POINTS = 3000` by **striding** (not truncating) so the whole
  session stays visible. A full hour at 2 Hz (~7,200 points) would otherwise exceed
  Firestore's 1 MiB document limit.
- `dropped_frames = camera_frames − session_frames`.

### 7.7 ONNX verification — and its gap

`config/verification-report.json`: all five models pass raw-tensor parity against
PyTorch on identical preprocessed input (criteria: keypoint distance ≤ 1.5 px, class
probability diff ≤ 0.01). Measured keypoint max error 0.51–0.97 px; ONNX inference
24.7–30.4 ms vs PyTorch 116–204 ms.

⚠️ **`detection_relevant_anchors: 0` for every model.** The benchmark image is
Ultralytics' `zidane.jpg`, on which these pose models detect nothing — so the
detection-relevant parity metrics are all `null`. Parity has been proven on tensors, not
on real pose detections. Also note the benchmark paths are absolute Windows paths from
the original author's machine.

---

## 8. Web portal (`apps/web`)

React 19 + Vite 5 + Tailwind v4, `BrowserRouter`, deployed to Firebase Hosting with an
SPA catch-all rewrite. **Read-only** — there is no `setDoc`/`addDoc`/`updateDoc`/
`deleteDoc`/`writeBatch`/`uploadBytes` anywhere in `apps/web/src`; the only Storage calls
are `getDownloadURL` and `getMetadata`.

### 8.1 Routes

| Path | Page | Purpose |
| :--- | :--- | :--- |
| `/` | `OverviewPage` | Hero stats, "needs attention" triage, improvement ranking, activity heatmap |
| `/patients` | `PatientsPage` | Live roster — search, sort, paginate, accuracy meter, legacy badge |
| `/analysis` | `AnalysisPage` | Cohort comparison + whole-clinic analysis + Excel export (1287 lines) |
| `/patients/:id` | `PatientPage` | Adapter over `PatientView` from `@pilates/patient-view` |
| `/patients/:patientId/sessions/:sessionId` | `SessionPage` | Adapter over `SessionView` + Parquet archive download |
| `/pair` | `PairingPage` | Approve a workstation's device code |
| `/auth` | `AuthBridgePage` | Desktop → browser sign-in handoff (short-circuits before the auth gate) |
| `*` | `OverviewPage` | Catch-all |

Chrome: collapsible desktop sidebar rail (`w-[68px]` ↔ `w-56`), phone header + fixed
bottom bar, sign-out confirmation dialog, `Toaster` bottom-right. Dark-only
(`<html class="dark">`).

### 8.2 Data layer

All reads are Firestore `onSnapshot` listeners — no polling.
`useClinicData()` holds exactly **two** subscriptions (`listenPatients` +
`listenClinicSessions`) and only clears `loading` when both have delivered; errors keep
the last good data on screen with a "Showing the last successful read" banner.

`clinicSessionsQuery()` is a collection-group query:
`collectionGroup(db,"sessions") + orderBy("completed_at","desc") + limit(500)`
(`CLINIC_SESSION_LIMIT`). Sorting is re-done client-side (`byRecency`) to avoid needing
a composite index. `toPortalSession` falls back to `entry.ref.parent.parent?.id` when a
collection-group hit lacks `patient_id`.

`isVisible(patient)` = has a name **and** `localState !== "tombstone"` — soft deletes are
honoured.

### 8.3 Derived analytics

- **`analytics.ts`** — `buildCohort` groups sessions per patient (ascending by
  `completed_at`), computes `meanScore` over scores > 0 and `reps` = Σ `total_reps`.
  `bmiOf` **rejects** weight outside 20–300 kg or height outside 50–250 cm as data-entry
  errors. `poseDifficulty` sorts hardest-first. `improvement` needs ≥ 2 sessions.
  `adherence` reports median gap in days.
- **`attention.ts`** — triage, not a chart. Precedence: **Lapsed** (> 21 days, severity
  `1000 + days`), **Declining** (last ≤ previous − 10 points, severity `500 + drop`),
  **Stalled** (≥ 3 sessions and last ≤ first + 1, severity `100 + sessions`).
- **`cohorts.ts`** — the portal's only patient-selection concept, persisted in
  `localStorage["pilates.portal.cohorts.v1"]`. Max 4 cohorts, fixed colours
  `#2dd4bf / #60a5fa / #f472b6 / #34d399`, filters on age / BMI / weight / height /
  gender. A missing measurement **fails** an active numeric filter. Uses
  `rep.avg_hold_duration_sec` (time in target position), not `duration_sec`.

### 8.4 Analysis page and Excel export

`AnalysisPage` has 8 charts with per-chart pose filters and view toggles
(mean/scatter, rep/session basis, count/scatter): cohort score, cohort hold, hold-vs-
accuracy relation, sessions by cohort, repetition-accuracy histogram, pose difficulty,
BMI vs accuracy, adherence.

`buildExportCharts()` flattens the **current on-screen toggle state** into workbook
tables, so a download can never contradict the view.

`AnalysisExportDialog` offers two choices — scope (`cohort` charts only / `all`) and
content (`Graphs only` with data on a hidden sheet / `Graphs + tables`). Defaults:
`cohort` + `tables`. An `AbortController` cancels an in-flight export when the dialog
closes, so there is no late download and no `setState` on a hidden dialog.

**Export pipeline** (`analysisExport.ts`, 588 lines, + `exportChartsBatch.ts`, 154 lines):

1. `exceljs` builds the workbook — a `Summary` sheet, then one sheet per chart, with
   styled tables (teal header `FF0F766E`, zebra rows `FFF1F5F9`, thin borders).
   `null`/`undefined` stay **blank cells** because the native chart reads the same range
   and a zero would be a lie.
2. `chartsheet`'s public `addChart` re-zips the whole `.xlsx` per chart (N full zip
   round-trips, frozen tab). `exportChartsBatch.ts` instead uses chartsheet's internal
   OOXML helpers so **all charts land in a single ZIP pass**. The internal import paths
   are pinned by the lockfile to `chartsheet@0.3.2`.
3. Scatter charts are rewritten from `scatterStyle val="lineMarker"` to `val="marker"`
   so points read as markers, not lines.
4. If the batch pass throws anything other than `ExportCancelledError`, it falls back to
   chartsheet's public `addChart` per chart — "if chartsheet's internals drift, keep
   working via its public API."
5. Filename `pilates-analysis-{cohort-charts|all-charts}-YYYY-MM-DD.xlsx`; the object
   URL is revoked after 1000 ms because Safari needs it alive past the click.

`buffer` is dynamically imported and assigned to `globalThis.Buffer` — chartsheet's
browser build needs it for its zip round-trip.

Test: `apps/web/test/analysisExport.test.ts` (2 tests, `node --experimental-strip-types`)
asserts one `xl/charts/chartN.xml` per spec, the marker-only scatter rewrite, unique
anchor ids, `chartsheet.validate()` reporting no errors, and that a pre-aborted signal
rejects with `ExportCancelledError`.

---

## 9. Shared packages

Dependency direction: `types` (leaf) → `ui` → `viz` → `patient-view` → `apps/web` +
`apps/desktop`. All four are `private: true`, consumed via `workspace:*` (resolved as
`link:`), built with plain `tsc` into `dist/` with declaration maps. Turborepo's
`build.dependsOn: ["^build"]` handles ordering.

### 9.1 `packages/types` — the shared contract

`patient.ts` · `biomechanics.ts` · `session.ts` · `telemetry.ts` ·
`pose-definitions.ts` · `pose-definitions.generated.ts` (auto-generated).

Highlights:

- `Patient` — `age`/`weight`/`height` are **strings** (free text), `gender` is
  `"Male" | "Female" | "Other" | (string & {})`. `revision` starts at 1.
- `MovementPhase` — `idle | start_position | eccentric | holding | concentric |
  rep_completed`. **Must match `biomechanics.rs` exactly.**
- `LiveTelemetryFrame` — the `telemetry-frame` payload shape.
- `ClinicalSessionDocument` — `session_id, patient_id, pose_id, model_version,
  started_at, completed_at, duration_seconds, summary, attempts?, rejected_reps?,
  dropped_frames?, reps, kinematic_curve, schema_version?, research_telemetry?`.
- `KinematicFrameRecord` — the Parquet row schema (columnar arrays).
- `poseDisplayLabel(poseId)` → `"Supine marching (Pose 1)"`, `"—"` for null.

`packages/types` has **no `exports` field** (only `main`/`types`), unlike the other three.

### 9.2 `packages/ui` — design system

shadcn/ui `new-york` on the unified `radix-ui` package, with local clinical additions.

- **Tokens** live as CSS variables in `src/styles.css` (313 lines) and are consumed from
  **source**, not `dist` (`exports["./styles.css"] = "./src/styles.css"`).
- **Dark-only by design**: `@custom-variant dark (&:is(.dark *))` and `.dark` is the
  default state, never opt-in.
- Palette: `--background #0f1113`, `--card #14171a`, `--foreground #e7e9ea`,
  `--primary #e3e5e6` (a "white accent"), `--border #262b2f`,
  `--destructive #b3463f`, chart colours `#2dd4bf / #60a5fa / #f472b6 / #fbbf24 /
  #a78bfa`, plus `--color-pose-high/medium/low` and `--color-phase-*`.
- Radii and shadows: `--radius 0.5rem`, `--radius-card 1.25rem`,
  `--radius-control 999px`, `--shadow-card`, `--shadow-lift`.
- Fonts: `--font-display "Outfit Variable", "Inter Variable", …`,
  `--font-mono "Geist Mono Variable", …`, `--font-sans` system-only.
  ⚠️ `@fontsource-variable/inter` is a dependency but **never imported** — it only
  appears by name in the `--font-display` fallback stack.
- Components exported: button, badge, card, dialog, alert-dialog, table, input, label,
  textarea, select, checkbox, switch, dropdown-menu, tabs, tooltip, separator, skeleton,
  scroll-area, popover, progress, avatar, sheet, sonner — plus `Logo` and `lib/utils`.
- Local API additions: `Button` has `loading` + `fullWidth` and legacy `primary`/`md`
  aliases; `Badge` has clinical `success`/`warning`/`danger` + `dot`; `AlertDialogContent`
  has `size` and `onOutsideDismiss` (Radix blocks outside dismissal, so the overlay click
  is re-wired for 2.0.12 parity); `Table` has `containerClassName`; `SelectTrigger` has
  `size`.
- ⚠️ Every component under `src/components/ui/` imports `cn` from the **`cn` npm package
  (0.5.2)** — shadcn's drop-in for clsx + tailwind-merge — *not* from `lib/utils`. The
  rest of the monorepo uses `lib/utils`' `cn`. There is no collision only because the
  component modules never re-export `cn`.

### 9.3 `packages/viz` — visualisations

Recharts for two components; hand-rolled SVG for the rest.

| Export | Renders |
| :--- | :--- |
| `SkeletalCanvas` | Imperative 2D canvas skeleton — bones, band-coloured keypoints, detection boxes, primary-angle arc. DPR-aware. Used by desktop live capture. |
| `JointAngleGauge` | 270° SVG arc gauge with target band, `role="meter"`. |
| `RepTimelineChart` | Angle trajectory + shaded hold ranges + optional right-axis score. `deriveHoldRanges` drops zero-length ranges. |
| `FormScoreRadar` | Four fixed axes: angle accuracy, stability, speed, detection. |
| `SessionTrendCard` | Headline delta + sparkline. |
| `PoseMetricsChart` | Three independently-scaled rows (accuracy %, hold s, reps). |
| `SessionMetricChart` | Discrete bar per session — **never a line**, because sessions are days apart and a line would assert continuity never measured. |
| `RepProfileChart` | Accuracy polyline above aligned hold-duration bars, with a fatigue verdict. |
| `HoldQualityScatter` | Per-rep hold vs accuracy with a least-squares slope and a **descriptive** trend only. |
| `ConsistencyChart` | Min–max whisker + mean dot per session. |
| `AnalysisCharts` | `PoseDifficultyChart`, `ImprovementRankingChart`, `BmiScoreChart`, `SegmentComparisonChart`, `AdherenceChart`, `ActivityHeatmap`, `CohortHistogram`, `CohortStripPlot`, `CohortScatterPlot`, `CohortRepScatter`. |

`geometry.ts` mirrors the Rust `calculate_joint_angle` and `confidenceBand` (non-finite →
`low`, ≥ 0.8 → `high`, ≥ 0.5 → `medium`).

**Smoke harness:** `pnpm --filter @pilates/viz smoke` bundles `smoke/smoke.tsx` with
esbuild and renders to static markup — 7 sections covering joint-angle math, confidence
bands, pose-definition integrity, `deriveHoldRanges`, `computePrimaryAngle`, UI
primitives, and viz components. Runs in CI on all three OSes.

### 9.4 `packages/patient-view` — shared screens

`PatientView.tsx` (1120 lines) and `SessionView.tsx` (358 lines), consumed by **both**
apps. `PatientView` takes `editable`, `onAddComment`, `onDeleteComment`, `onSaveProfile`,
`onStartSession` — the portal passes `editable={false}` and no callbacks, so *no edit
affordance is shown at all* rather than a disabled control that invites "why can't I?".
`SessionView` takes `onDownloadTelemetry` (portal only) and `onNewSession` (desktop
only). The view model (`types.ts`) is deliberately surface-agnostic
(`SessionLike`, `SessionDetailLike`, `PatientProfile`, `LegacySummary`).

`COMMENT_MAX_LENGTH = 4000` matches `firestore.rules`; the counter appears past 3500 and
turns amber at 3900.

---

## 10. Backend (`functions/`, rules, indexes)

Firebase project `pilates-ai`, Firestore and all functions in **`asia-east2`**, runtime
`nodejs22`. **No secrets and no params anywhere** — everything authenticates with the
default App Engine / Cloud Functions service account.

### 10.1 Cloud Functions (7)

| Export | Trigger | Config |
| :--- | :--- | :--- |
| `onSessionCreated` | `onDocumentCreated("patients/{patientId}/sessions/{sessionId}")` | `region: asia-east2`, **`retry: true`** |
| `onPatientWritten` | `onDocumentWritten("patients/{patientId}")` | `region: asia-east2`, no retry |
| `pairStart` | HTTPS `onRequest` | public, **no CORS** (called from Rust) |
| `pairApprove` | HTTPS `onRequest` | public, `cors: true` (called from the browser) |
| `pairPoll` | HTTPS `onRequest` | public, **no CORS** (called from Rust) |
| `portalLoginStart` | HTTPS `onRequest` | public, **no CORS** (called from Rust) |
| `portalLoginExchange` | HTTPS `onRequest` | public, `cors: true` (called from the browser) |

**`onSessionCreated`** → `applySessionAggregate(...)` then `recordChange(last_origin)`.
**`onPatientWritten`** → `recordChange(...)` only (handles create, edit **and** delete).
**`recordChange`** writes `syncState/current` with
`{revision: FieldValue.increment(1), last_origin, updated_at: serverTimestamp()}`.

**`aggregation.js`** (96 lines, no `firebase-admin` import — the DB handle is injected so
it is unit-testable without an emulator). Inside one `runTransaction`:

1. Guards: snapshot missing, `summary.mean_form_score` not finite, or missing ids → `false`.
2. `transaction.get(sessionLedger/{sessionId})` — if it exists → `false` (**idempotency**
   against at-least-once redelivery).
3. `transaction.get(patients/{patientId})` — if missing → `false`, and **no ledger entry
   is written**, so a deleted patient is never resurrected.
4. Running weighted mean: `lifetime_avg_score = (prev_avg × prev_count + meanScore) / (prev_count + 1)`.
5. `set(patientRef, {total_sessions, lifetime_avg_score, last_active}, {merge: true})` —
   merge preserves `address`, `note`, `tel_number`, legacy `pose{N}_*`.
6. `set(ledgerRef, {patientId, sessionId, meanScore, createdAt})` (camelCase here,
   unlike the snake_case patient fields).

Legacy per-metric triggers (`aggregatePoseData_pose1..5`) were removed — they scanned the
whole `patients` collection per write.

### 10.2 Device pairing (`pairing.js`, 383 lines)

| Constant | Value |
| :--- | :--- |
| `CODE_TTL_MS` | 10 minutes |
| `CODE_ALPHABET` | `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no I, O, 0, 1) |
| `CODE_LENGTH` | 8 (displayed `ABCD-EFGH`, **stored unpunctuated**) |
| Rate limits | start 10/10 min per IP · poll 120/10 min per IP · approve 30/10 min **per uid** |

- **`pairStart`** (unauthenticated): rate-limit, generate a 64-hex-char `secret`, `create`
  a doc at `devicePairings/{code}` (up to 4 attempts; `create` avoids a read-then-write
  race). Stores only `sha256(secret)`. Returns `{code, secret, expires_at}`.
- **`pairApprove`** (authenticated): verifies the ID token, rate-limits by uid, checks
  existence/expiry, is **idempotent** if already approved, mints
  `createCustomToken(uid)` — the workstation acts **as the approving clinician** — and
  records `approved_by {uid, email}`.
- **`pairPoll`** (unauthenticated): requires both `code` **and** `secret`; a wrong secret
  returns `404 unknown-code` (the same answer as an unknown code, so existence is never
  confirmed); `202 {status:"pending"}` while waiting; on approval it **deletes the record
  before responding** and returns the token once.

The plaintext custom token sits in `devicePairings/{code}` between approve and poll —
safe only because the collection is deny-all to clients and the record is deleted on
first successful poll. Rate-limit counters live in the **same collection** under
`rl_start_*` / `rl_approve_*` / `rl_poll_*` doc-id prefixes.

### 10.3 Portal sign-in handoff (`portal_login.js`, 210 lines)

- **`portalLoginStart`** (authenticated, from Rust): rate-limit 30/10 min **per uid**,
  generate a 32-char base64url code, store it at `portalLogins/{sha256(code)}` with a
  **60-second** TTL. The plaintext code is never stored.
- **`portalLoginExchange`** (unauthenticated + CORS, from the browser): rate-limit
  60/10 min per IP, then **read-and-delete in one transaction** so two concurrent
  exchanges cannot both win. Mints `createCustomToken(record.uid)` — the uid recorded at
  *start* time, never caller-supplied.

The desktop opens `{PORTAL_URL}/auth#code={code}`; the code travels in the **URL
fragment** so it stays out of server logs and history. `AuthBridgePage` reads the
fragment (falling back to the query string), exchanges, calls
`signInWithCustomToken`, then `window.location.replace("/")`. If the handoff service is
unreachable, the desktop falls back to the plain portal, which asks for a password.

### 10.4 `firestore.rules` — the complete security model

Helpers: `isSignedIn()` = **`request.auth != null`**.
`patientOwnedFields()` = `name, age, weight, height, gender, address, note, tel_number,
revision, local_state, updated_by, last_origin`.
`validName()` = string, 1–200 chars.

| Path | read | create | update | delete |
| :--- | :--- | :--- | :--- | :--- |
| `patients/{id}` | signed in | signed in **and** `validName()` **and** `keys().hasOnly(patientOwnedFields())` | signed in **and** `validName()` **and** `diff().affectedKeys().hasOnly(patientOwnedFields())` | **`false`** |
| `patients/{id}/sessions/{sid}` | signed in | signed in **and** `hasAll([session_id, patient_id, pose_id, started_at, completed_at, summary, reps, kinematic_curve])` **and** `session_id == sid` **and** `patient_id == patientId` **and** type checks | **`false`** | **`false`** |
| `patients/{id}/comments/{cid}` | signed in | signed in **and** `hasAll([text, created_at])` **and** text is a string 1–4000 chars | **`false`** | signed in |
| `{path=**}/sessions/{sid}` | signed in | — | — | — |
| `sessionLedger/{sid}` | **`false`** | **`false`** | **`false`** | **`false`** |
| `syncState/{doc}` | signed in | **`false`** | **`false`** | **`false`** |
| `devicePairings/{doc}` | **`false`** | **`false`** | **`false`** | **`false`** |
| `portalLogins/{doc}` | **`false`** | **`false`** | **`false`** | **`false`** |

Consequences worth internalising:

- Clients can **never** write `total_sessions`, `lifetime_avg_score`, `last_active`,
  `legacy_json`, `created_at`, `updated_at` or legacy `pose{N}_*`.
- A patient create carrying only `local_state` is refused (no `name`) — which is why the
  desktop's tombstone path GETs first and no-ops on 404.
- Sessions are an **immutable clinical record**. Extra keys *are* allowed on create (no
  `hasOnly`), which is how `model_version`, `attempts`, `rejected_reps`,
  `dropped_frames`, `schema_version`, `research_telemetry` and `last_origin` get in.
- Comments are append/delete-only, never edited.
- The collection-group read rule authorises the portal's `collectionGroup("sessions")`
  query and the desktop's `runQuery` with `allDescendants: true`.
- **Unmatched paths are denied by default** — notably the frozen legacy subcollections
  `patients/{id}/pose1..pose5`, which only out-of-band tooling with admin credentials
  can read.

**The security model in one sentence: access = "an account exists in Firebase Auth".**
There are no roles, no tenants, no clinic scoping — any signed-in account reads and
writes every patient. That is only safe because **new-user sign-up must stay disabled**
in the Firebase console (the web API key is public). Disabling or deleting an account
revokes access; the desktop stops syncing as soon as its token refresh is refused.

### 10.5 The `clinic` claim is dead code

`functions/scripts/set-clinic-claim.mjs` (150 lines), the root `npm run claim:clinic`
script and the `PILATES_CLINIC_ID` env var all still exist and work — but
`isSignedIn()` in **both** rule files is now just `request.auth != null`. The rules'
header comment explains the claim was removed "because provisioning it was a separate
CLI step that silently locked out every newly created account", and documents how to
restore it (`request.auth.token.clinic == '…'` in `isSignedIn()` + re-run the script).

> **Do not run `npm run claim:clinic` expecting it to change access.** It grants a claim
> nothing enforces.

The script's modes: `--list` (shows each account's claim), `--revoke <email…>`, default
`<email…>` (grant). It resolves the project from `PILATES_FIREBASE_PROJECT_ID` →
`GOOGLE_CLOUD_PROJECT` → `.firebaserc` → `"pilates-ai"`, uses `cert()` if
`GOOGLE_APPLICATION_CREDENTIALS` points at a real file and `applicationDefault()`
otherwise, and **must be run from `functions/`** so `firebase-admin` resolves.

### 10.6 `storage.rules`

| Path | read | create | update / delete |
| :--- | :--- | :--- | :--- |
| `telemetry/{patientId}/{fileName}` | signed in | signed in **and** `fileName.matches('.*\.parquet')` **and** `size < 200 MiB` | **`false`** |
| `{allPaths=**}` | **`false`** | **`false`** | **`false`** |

One immutable Parquet object per session at `telemetry/{patientId}/{sessionId}.parquet`.
Nothing ever deletes an archive: a corrupt upload is handled by deleting the Firestore
session document, never by rewriting the object. There is no `contentType` check.

### 10.7 `firestore.indexes.json`

Two composite indexes on `patients` — `(age ASC, height ASC)` and `(gender ASC, age ASC)`
— plus field overrides on `sessions.completed_at` for all four scope/order combinations
(which is what makes the two live cross-patient queries work without a composite index).

⚠️ **No current client code queries `patients` by age, height or gender** (the portal
sorts client-side; the desktop lists with `pageSize=300` and no `orderBy`). Both
composite indexes look like legacy cohort-query leftovers.

---

## 11. Data model

### 11.1 Firestore

**`patients/{patientId}`** — `patientId` is a UUID4 for desktop-created records, a legacy
Firestore auto-ID for the pre-existing roster (both accepted).

| Field | Type | Owner | Notes |
| :--- | :--- | :--- | :--- |
| `name` | string 1–200 | desktop | required; `validName()` on every write |
| `age`, `weight`, `height`, `gender` | string | desktop | free text |
| `address`, `note`, `tel_number` | string? | desktop | written **only when the workstation knows a value** — absent means "not mine to say", not "cleared" |
| `revision` | int | desktop | optimistic-concurrency counter, starts at 1 |
| `local_state` | string | desktop | `active` or `tombstone` |
| `last_origin`, `updated_by` | string | desktop | the workstation `instance-id`; consumed for echo suppression |
| `total_sessions` | int | **Cloud Function** | |
| `lifetime_avg_score` | double | **Cloud Function** | running weighted mean of `summary.mean_form_score` |
| `last_active` | ISO string or Timestamp | **Cloud Function** | `session.completed_at \|\| serverTimestamp()` |
| `legacy_json` | string (JSON) | **out-of-band only** | frozen FlutterFlow-era stats; clients cannot write it |
| legacy `pose{N}_avg`, `count_pose{N}` | number | legacy app | preserved by the narrow `updateMask` |

`created_at` / `updated_at` from `packages/types/src/patient.ts` exist **only in local
SQLite** — the rules would reject them on create.

**`patients/{patientId}/sessions/{sessionId}`** — the `ClinicalSessionDocument`, written
once by the desktop with `currentDocument.exists=false` (409 treated as success) after
the Parquet upload. Immutable.

**`patients/{patientId}/comments/{commentId}`** — `{text: string 1–4000, created_at:
RFC 3339}`. Cloud-only; never queued offline.

**`sessionLedger/{sessionId}`** — `{patientId, sessionId, meanScore, createdAt}`.
Presence means "already aggregated".

**`syncState/current`** — `{revision, last_origin, updated_at}`. Clients read, never write.

**`devicePairings/{id}`** — pairing docs (id = the 8-char code) and `rl_*` rate counters.

**`portalLogins/{id}`** — login docs (id = `sha256(code)`) and `rl_*` rate counters.

Both `devicePairings` and `portalLogins` are cleaned by a **console-configured Firestore
TTL policy on `expires_at_ts`** — not represented anywhere in this repo. It is
housekeeping only; sign-in works without it.

**Legacy frozen subcollections** — `patients/{id}/pose1..pose5`, one doc per 3-second
accuracy sample from the FlutterFlow era (~2,231 docs per `docs/TESTING.md`), plus a few
legacy comments. **No rules → denied to clients.** Read only by
`tools/materialize_legacy.py` to compute `legacy_json`.

### 11.2 Cloud Storage

`telemetry/{patientId}/{sessionId}.parquet` — Snappy Parquet of full-rate telemetry.
Uploaded by the desktop **before** the Firestore document; read by the portal
(`getDownloadURL` + `getMetadata`, with the button hidden when the object is missing).

### 11.3 Local SQLite (schema v5)

```sql
patients(id PK, name, age, weight, height, gender, revision CHECK >= 1,
         local_state CHECK IN ('active','tombstone'), created_at, updated_at,
         total_sessions, lifetime_avg_score, last_active,
         address, note, tel_number, legacy_json)          -- v2 added the last four
sessions(session_id PK, patient_id FK ON DELETE CASCADE, pose_id, document_json,
         parquet_sha256, parquet_bytes, parquet_blob BLOB, created_at,
         upload_state DEFAULT 'pending', last_error, attempts DEFAULT 0)  -- v5
sync_queue(id PK AUTOINCREMENT, kind, entity_id, state DEFAULT 'pending',
           attempts, last_error, created_at)
patient_sync_meta(patient_id PK FK, remote_update_time)   -- v3
sync_state(state_key PK, value)                            -- v4
```

Pragmas: `journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`,
`busy_timeout=5000`. Migrations run from `PRAGMA user_version`; a DB **newer** than
`SCHEMA_VERSION` fails loudly ("Update the application instead of downgrading the data").
`verify_schema()` asserts the 12 required `patients` columns and, on mismatch, emits an
actionable error naming `pilates-desktop.db` — this is how the legacy Python DB is
rejected.

### 11.4 Writer matrix

| Path | Desktop (Rust) | Web (React) | Functions | Out-of-band |
| :--- | :--- | :--- | :--- | :--- |
| `patients/{id}` owned fields | **write** (PATCH + `updateMask` + `updateTime` precondition), tombstone | read | read + merge aggregates | `legacy_json` |
| `patients/{id}/sessions/{sid}` | **create only** | read (per-patient + collection group) | read (trigger) | — |
| `patients/{id}/comments/{cid}` | **create / delete**, read | read | — | — |
| `sessionLedger/{sid}` | — | — | **write** | — |
| `syncState/current` | read | — | **write** | — |
| `devicePairings/*` | via `pairStart`/`pairPoll` | via `pairApprove` | **read/write** | — |
| `portalLogins/*` | via `portalLoginStart` | via `portalLoginExchange` | **read/write** | — |
| `telemetry/{pid}/{sid}.parquet` | **create** | read | — | — |

**The web portal performs no writes at all.**

---

## 12. Sync and offline behaviour

### 12.1 Outbox

- **Queue kinds:** `create_patient`, `update_patient`, `delete_patient`,
  `create_session`, `import_legacy_patients`. **Queue states:** `pending`, `done`,
  `conflict`, `dead`.
- **Session upload states:** `pending → uploading → synced | failed | dead`. `failed` is
  retried (`pending_sessions` selects `IN ('pending','failed')`); after
  `MAX_UPLOAD_ATTEMPTS = 5` it becomes `dead` — parked, archive retained, excluded from
  retries.
- **Blob reclamation:** `parquet_blob` is nulled **only** on `synced`, which is only
  reachable after the object is confirmed in Cloud Storage.
- **`enqueue`** first marks any existing `conflict` rows for that entity as `done` with
  `"superseded by a newer edit"`.
- **`upsert_remote_patient`** never enqueues an upload and never lowers a local revision.
  A local tombstone against an active remote doc → `KeptDeleted` and an idempotent
  re-queue of the delete.

### 12.2 Push

One `ensure_token()` up front; if it fails with `EngineError::Auth`, `auth_rejected` is
set and `flush` returns immediately rather than emitting a wall of identical failures.

**Phase 1 — patients.** Tombstone → `tombstone_patient_document` (GET first; 404 → `Ok`).
Otherwise read the `remote_update_time` precondition — **a failed baseline read skips the
entry rather than downgrading to an unconditional write.** Success stores the new
`updateTime`; `Conflict` parks the entry as `conflict` (not retried); other errors return
it to `pending`.

**Phase 2 — sessions.** Mark `uploading` (attempts+1) → upload Parquet → write the
document create-only → mark `synced`. Refuses without a bucket **and** without a staged
blob.

### 12.3 Pull

- **Patients:** `GET …/patients?pageSize=300` paged, with `mask.fieldPaths` for the 13
  `PATIENT_SYNC_FIELDS` (full docs including `legacy_json` only until
  `has_legacy_patients()` is true). Skips rows with a pending local queue entry. The
  `updateTime` baseline is refreshed **only when not `KeptDeleted`**.
- **Sessions:** one collection-group `runQuery` (`allDescendants: true`) filtered
  `completed_at >= watermark`, ascending, page 300. Watermark in
  `sync_state["sessions_watermark"]`, default `1970-01-01T00:00:00Z`. `>=` plus
  idempotent upsert means a boundary-sharing session is re-read, not skipped. Sweep
  throttled to once per 60 s. Sessions whose patient is absent locally are skipped (FK).

### 12.4 Change marker

`syncState/current` is read every 10 s. `remote_changed()` returns `true` only when the
revision advanced **and** `last_origin != patient_origin()` — echo suppression, so a
workstation does not react to its own writes. A 404 (function not deployed) is treated
as "no marker" and the 60 s sweep covers it.

### 12.5 Cadence

Local write → 2 s debounce · change marker → 10 s · full sweep → 60 s · plus an `online`
listener. `useAutoSync` **inspects the report** rather than trusting a resolved promise,
because `flush` records per-session failures inside it.

### 12.6 Known sync gaps

- **No bucket → nothing ever uploads.** Without `bucket` in `cloud.json` or
  `PILATES_FIREBASE_BUCKET`, sessions record and queue locally forever and `push_session`
  refuses. The UI shows a dedicated amber warning naming both options.
- **Stale `uploading` rows.** A crash mid-upload can strand a row in `uploading`, which
  `pending_sessions` (`IN ('pending','failed')`) never selects. The 2026-11-05 QA audit
  flagged this as C-05; I found no startup reset in the current tree.
- **Comments are cloud-only** — they are never queued offline, so they are unavailable
  without a connection.

---

## 13. Authentication and access

### 13.1 Provisioning (the normal path)

**Install, sign in, record.** One screen, one credential, no pairing code.

*Supervisor, once per person:* create the account in the Firebase console
(Authentication → Users) with an email and password, and hand the credentials over.
That is the entire provisioning step.

**New-user sign-up must stay disabled** (Authentication → Settings → User actions). If it
is enabled, anyone with the public API key can create an account and read every patient
record.

*The colleague, on their own laptop:* install, open, enter the email and password, press
**Sign in**. That is the last time they sign in — the app stores a refresh token in
`auth.json` and opens straight to the patient list thereafter, online or offline. The
internet is needed once; recording, the roster and the local queue all work offline.

### 13.2 Alternatives

- **Shared or unattended machines** — "Pair it with a code instead" on the sign-in
  screen. The machine shows an 8-character code; a signed-in clinician approves it at
  `https://pilates-ai.web.app/pair`. Nothing is typed on the shared device. The
  workstation then acts **as the approving clinician**.
- **Shared laptop, several students** — **Switch account** in the sidebar footer. It
  removes the credential and returns to the sign-in screen so each person's sessions are
  attributed to their own account. Disabled while a recording is open.
- **Lost or replaced laptop** — disable the account in the console, or revoke its refresh
  tokens (Authentication → user → Revoke tokens). **Switch account** on the machine has
  the same effect as deleting `auth.json`.

### 13.3 Credential mechanics

`auth.json` is `{schema_version: 2, refresh_token, paired_at, instance_id}`. Any file with
`schema_version < 2` (the pairing era) is treated as **stale** and forces a fresh sign-in
— that is why upgrading from 2.0.6 or earlier asks you to sign in once. `cloud.json`'s
`password` is blanked after sign-in and is no longer a credential.

`refresh_id_token` maps `>= 500` or `429` to `EngineError::Sync` (service unavailable,
retry) and any other non-success to `EngineError::Auth` ("Sign in again to resume
syncing"). Token TTL = `max(expires_in − 60, 30)`.

`sign_in_failure` maps Identity Toolkit codes to clinician-readable text
(`EMAIL_NOT_FOUND`/`INVALID_PASSWORD`/`INVALID_LOGIN_CREDENTIALS` → "Email or password is
incorrect.", plus `INVALID_EMAIL`, `USER_DISABLED`, `TOO_MANY_ATTEMPTS_TRY_LATER`, 429,
5xx). **Unrecognised codes never reach the user verbatim.** `post_json` returns only the
status on failure, never the body, which can echo a request value.

### 13.4 Known operational failure

`pairApprove` returning **500 `mint-failed`** means the functions service account lacks
`roles/iam.serviceAccountTokenCreator`.

---

## 14. CI/CD and release

### 14.1 `web-ci.yml` — "Web CI & Firebase Deploy"

Triggers: every push (no branch filter; `paths-ignore: **/*.md`), every PR,
`workflow_dispatch`.

**Job `rules`** (ubuntu-latest): Node 22 + Temurin Java 21 + `firebase-tools` →
`npm run test:rules`.

**Job `build-and-deploy`** (ubuntu-latest): `pnpm install --frozen-lockfile` →
`pnpm turbo run build --filter=@pilates/web...` → `pnpm --filter @pilates/web build` →
`npm --prefix functions ci && npm --prefix functions test` → **on the default branch
only**: authenticate with `secrets.FIREBASE_SERVICE_ACCOUNT_PILATES`, then
`firebase deploy --only firestore:rules,firestore:indexes,storage,functions --project
pilates-ai --non-interactive`, then `FirebaseExtended/action-hosting-deploy@v0`
(`channelId: live`).

Rules and indexes deploy **before** hosting — "a portal that ships against stale rules is
a portal whose reads start failing".

> The `...` in `--filter=@pilates/web...` is load-bearing: an earlier explicit filter list
> omitted `@pilates/patient-view` and the build failed on a clean runner.
> `pnpm/action-setup@v4` fails on this runner, so pnpm is installed from npm.

### 14.2 `desktop-release.yml` — "Desktop Release"

Triggers: every push, tags `v*`, every PR, `workflow_dispatch` (`paths-ignore: **/*.md`).

**Job `build-desktop`** — matrix, `fail-fast: false`:

| Name | Runner | Target | ONNX platform |
| :--- | :--- | :--- | :--- |
| `windows-x64` | `windows-latest` | `x86_64-pc-windows-msvc` | `windows-x64` |
| `macos-arm64` | `macos-latest` (Apple Silicon) | `aarch64-apple-darwin` | `macos-arm64` |
| `linux-x64` | **`ubuntu-22.04`** (pinned for the glibc floor) | `x86_64-unknown-linux-gnu` | `linux-x64` |

Steps: Linux apt deps (webkit2gtk-4.1, gtk-3, libsoup-3, javascriptcoregtk-4.1, librsvg2,
libappindicator3, libssl, pkg-config, libclang, clang, patchelf, file, build-essential) →
Node 22 → pnpm 12.16.1 → Python 3.12 → `dtolnay/rust-toolchain@stable` →
`Swatinem/rust-cache@v2` → `pnpm install --frozen-lockfile` →
`pnpm turbo run build --filter=@pilates/desktop...` →
`python tools/fetch_onnxruntime.py --platform <p>` → **verify a `.dll/.dylib/.so` exists
in `resources/`** → `cargo test --locked` →
`node tools/generate-pose-definitions.mjs --check` → `pnpm --filter @pilates/viz smoke` →
`pip install polars; python tools/verify_parquet.py` → upload
`target/parquet-fixture.parquet`.

**Bundling runs only for `refs/tags/v*`** — a three-OS install is ~38 minutes, so every
push runs the full test suite but only a tag pays for packaging. Guarded on
`TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, then
`pnpm --filter @pilates/desktop exec tauri build <args>`. `tauri-action` is deliberately
**not** used (its failures surface only as "npm run tauri build failed", and its Node 20
runtime is deprecated).

**Job `publish`** (tags only): download artifacts → `node tools/build-update-manifest.mjs
dist` → `latest.json` + `channel.json` → `gh release create/upload --clobber` → **verify
every manifest URL returns HTTP 200** (a manifest whose URLs 404 passes every build step,
and the app still shows "update available" — it just fails to download).

### 14.3 Release artifacts

| Platform | File | Self-updates | Notes |
| :--- | :--- | :--- | :--- |
| Windows | `Pilates.AI_<v>_x64-setup.exe` | ✅ | **Ship this to clinics.** UAC fires either way. |
| Windows (managed) | `…_x64_en-US.msi` | ❌ | For Intune/GPO. Re-deploy to update. |
| macOS (Apple Silicon) | `…_aarch64.dmg` | ✅ (via `Pilates.AI.app.tar.gz`) | Intel Macs unsupported. |
| Linux | `…_amd64.AppImage` | ✅ | Needs glibc ≥ 2.35. |
| Linux (managed) | `…_amd64.deb` | ❌ | For apt. |

Plus `latest.json`, `channel.json`, and `.sig` files that belong to the updater, not to
people. Current sizes (2.4.4): exe 40 MB, msi 46 MB, dmg 55 MB, app.tar.gz 56 MB,
AppImage 124 MB, deb 61 MB.

> **Windows ordering trap.** Tauri writes the updater `.sig` over the installer bytes.
> Signing the installer *afterwards* invalidates it and every client silently rejects the
> update. Either let Tauri sign during bundling (`certificateThumbprint` in
> `tauri.windows.conf.json`) or use `tools/sign-windows.ps1`, which regenerates the
> `.sig` and the manifests.

> **MSI vs NSIS.** The manifest points Windows at the `.exe`, so an MSI install will be
> offered an NSIS installer, which installs *alongside* it rather than upgrading — two
> entries in Apps & Features.

### 14.4 Versioning

`tools/set-version.mjs` writes one version into **four** files:
`apps/desktop/package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`,
`src-tauri/Cargo.lock`. `--check` verifies they agree (and is in the deployment
checklist). `--sync` copies `apps/desktop/package.json`'s version into the rest.

```bash
node tools/set-version.mjs 2.5.0            # write
node tools/set-version.mjs desktop-v2.5.0   # tag form, prefix stripped
node tools/set-version.mjs --check          # verify all four agree
```

⚠️ **Changesets is configured but unused.** `.changeset/config.json` exists and
`@changesets/cli` is a devDependency, and `npm run version` runs
`changeset version && node tools/set-version.mjs --sync` — but there are **no changeset
markdown files** in `.changeset/`, and its `baseBranch` is still `master` while the
default branch is `v2.x.x`. The real flow is manual: bump with `set-version.mjs`, add a
`docs/CHANGELOG.md` entry, tag `vX.Y.Z`, push the tag.

### 14.5 Release history

| Version | Date | Headline |
| :--- | :--- | :--- |
| 2.4.4 | 2026-11-30 | Disable the hardened runtime so the macOS app can load ONNX Runtime |
| 2.4.3 | 2026-11-29 | Ad-hoc sign the complete macOS app bundle |
| 2.4.2 | 2026-11-27 | Window controls at the right edge of the title bar |
| 2.4.1 | 2026-11-27 | Dedicated draggable title-bar strip |
| 2.4.0 | 2026-11-26 | App-drawn title bar; Analysis confirms before leaving |
| 2.3.1 | 2026-11-26 | Centred settings page with an About panel |
| 2.3.0 | 2026-11-25 | Neutral dark theme, tabbed workstation nav |
| 2.2.1 | 2026-11-25 | Engine readiness dot green on launch |
| 2.2.0 | 2026-11-18 | Restyled rosters, compact workstation bar, settings screen |
| 2.1.1 | 2026-11-18 | Centred workstation nav, confirmed patient deletion |
| 2.1.0 | 2026-11-18 | Warm studio UI, parity fixes, export hardening |
| 2.0.12 | 2026-11-18 | Renamed the five poses across desktop and portal |
| 2.0.11 | 2026-11-18 | Negotiate a camera format the device can deliver; fetch ORT from PyPI |
| 2.0.10 | 2026-11-13 | Three-OS installable + updatable |
| 2.0.6–2.0.9 | 2026-11-13 | Earlier 2.0 line |

Full detail in `docs/CHANGELOG.md`. Tags `v2.0.4` … `v2.4.4` exist; 20 releases are
published, the most recent 10 shown above.

---

## 15. Local development and testing

### 15.1 Prerequisites

| Tool | Version | Notes |
| :--- | :--- | :--- |
| Node | 22 | CI pins 22; the functions runtime is `nodejs22` |
| pnpm | **12.16.1** | `packageManager` field; install via `npm i -g pnpm@12.16.1` |
| Rust | stable | **Windows needs the MSVC toolchain and a Windows SDK** — the GNU toolchain has no `windres` |
| Python | 3.12 | ONNX fetch, Parquet verify, ONNX export/verify |
| Java | 21 | The Firestore emulator is a JVM program |
| Firebase CLI | latest | Rules tests, deploys |
| Linux extras | — | webkit2gtk-4.1, gtk-3, libsoup-3, librsvg2, libappindicator3, libssl, pkg-config, libclang, clang, patchelf |

> The environment this document was written in has **no `node`, `pnpm`, `npm`, `cargo`
> or `firebase` on `PATH`** (only Python 3.13 and `gh`), and `node_modules` is only
> partially populated. Nothing was built or tested while writing this handoff — all
> claims below about test *counts* and build health come from the docs and CI history,
> not from a fresh run.

### 15.2 Quick start

```bash
pnpm install
pnpm turbo run build
python tools/fetch_onnxruntime.py                 # ONNX Runtime shared library
pnpm --filter @pilates/desktop tauri dev
```

`fetch_onnxruntime.py` is **not optional**: the ORT binaries are gitignored, so a fresh
checkout has none, and without them the bundle ships with no inference engine and the app
silently degrades at runtime.

### 15.3 Test suites

| Suite | Command | Covers |
| :--- | :--- | :--- |
| Rust engine | `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml` | ~152 tests (per the deployment checklist). Hardware-free: `mock_source.rs` feeds scripted frames through the real capture path. One `#[ignore]`d live Firestore test. |
| Firestore + Storage rules | `npm run test:rules` | 18 Firestore tests in 5 groups + 8 Storage tests in 3 groups, against emulators on `demo-pilates`. |
| Cloud Functions | `npm --prefix functions ci && npm --prefix functions test` | 27 tests: pairing (12), portal login (7), aggregation (8). `node:test`, no framework, no emulator. |
| Web export | `pnpm --filter @pilates/web test` | 2 tests, `node --experimental-strip-types`. |
| Viz smoke | `pnpm --filter @pilates/viz smoke` | 7 sections, esbuild + `renderToStaticMarkup`. |
| Pose definitions | `node tools/generate-pose-definitions.mjs --check` | Fails if the generated TS is stale. |
| Parquet | `python tools/verify_parquet.py` | Independent reader (`polars`) over `target/parquet-fixture.parquet`. |
| Version manifests | `node tools/set-version.mjs --check` | All four manifests agree. |
| Update channel | see `docs/DEPLOYMENT_CHECKLIST.md` §6 | Every manifest URL must return 200. |

**Rules tests** use unsigned JWTs (`alg: none`) which the emulators decode without
verifying, and hit the emulator REST API with `fetch` — no test framework, no
`@firebase/rules-unit-testing`. Emulator ports are **8088** (Firestore) and **9199**
(Storage), not the defaults. The Storage suite uses `demo-pilates.appspot.com` while
production is `pilates-ai.firebasestorage.app`; the overwrite case is deliberately
untested because the emulator always reports `create`.

**Functions tests** include regression guards that `pairing.js` and `portal_login.js`
export their handlers and that `index.js` re-exports them — a `module.exports = {...}`
once silently discarded the handlers and the deploy created no functions.

### 15.4 Test-writing notes

- `functions/test/aggregation.test.js` uses a hand-rolled in-memory Firestore
  (`FakeFirestore`/`FakeRef`/`FakeSnapshot`) with `serverTimestamp: "SERVER_TS"`, because
  `aggregation.js` takes the DB handle as an argument.
- The functions tests `require("../index")`, so `firebase-admin` and `firebase-functions`
  must be installed or the whole suite fails at import.
- `apps/web/tsconfig.json` has `include: ["src"]`, so `test/` is **not** type-checked by
  `tsc` — the test file imports with an explicit `.ts` extension.

---

## 16. Configuration reference

### 16.1 Environment variables

| Variable | Used by | Purpose |
| :--- | :--- | :--- |
| `PILATES_AI_DATA_DIR` | desktop | Override the data directory (CI, kiosks, tests) |
| `PILATES_POSE_DEFINITIONS` | desktop | Explicit path to `pose-definitions.json` |
| `PILATES_CONFIG_DIR` | desktop | Directory to search for config files |
| `PILATES_ORT_DYLIB` | desktop | Exact path to the ONNX Runtime shared library |
| `ORT_DYLIB_PATH` | `ort` | Set by `inference.rs` if unset |
| `TAURI_RESOURCE_DIR` | desktop | Set by `main.rs` from `app.path().resource_dir()` |
| `PILATES_FIREBASE_PROJECT_ID` | desktop, `set-clinic-claim` | Project id |
| `PILATES_FIREBASE_API_KEY` | desktop | Web API key |
| `PILATES_FIREBASE_BUCKET` | desktop | Archive bucket (no default — see §12.6) |
| `PILATES_CLINIC_EMAIL` / `PILATES_CLINIC_PASSWORD` | desktop | **Accepted but no longer used** |
| `PILATES_CLINIC_ID` | `set-clinic-claim` | Claim value, default `pilates-ai` (enforced by nothing) |
| `GOOGLE_APPLICATION_CREDENTIALS` | `set-clinic-claim` | Service account JSON |
| `GOOGLE_CLOUD_PROJECT` | `set-clinic-claim`, rules tests | Project id |
| `FIRESTORE_EMULATOR_HOST` / `STORAGE_EMULATOR_HOST` / `GCLOUD_PROJECT` | rules tests | Emulator wiring |
| `VITE_FIREBASE_PROJECT_ID` / `VITE_FIREBASE_API_KEY` / `VITE_FIREBASE_STORAGE_BUCKET` | portal | Override the baked-in Firebase config |
| `VITE_CACHE_DIR` | both apps | Vite cache location |
| `TAURI_PLATFORM` / `TAURI_DEBUG` | desktop build | Build target and minify/sourcemap switches |

### 16.2 Baked-in public values (not secrets)

- Firebase project `pilates-ai`; web API key `AIzaSyA_FsX3RBj7bxjO9dMx5QOh2X_JnvBVToo`
  (in both `apps/web/src/lib/firebase.ts` and `pairing.rs`); bucket
  `pilates-ai.firebasestorage.app`.
- Updater minisign **public** key in `tauri.conf.json`. The matching **private** key
  (`~/.tauri/pilates-updater.key`) is a GitHub secret.

A Firebase web API key is public by design; it is only dangerous in combination with
enabled sign-up (see §13.1).

### 16.3 GitHub secrets

| Secret | Used by | Purpose |
| :--- | :--- | :--- |
| `FIREBASE_SERVICE_ACCOUNT_PILATES` | `web-ci.yml` | Deploy rules, indexes, Storage, functions, Hosting |
| `TAURI_SIGNING_PRIVATE_KEY` | `desktop-release.yml` | Updater artifact signing (required for tagged builds) |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | `desktop-release.yml` | Same |

**Not present, and needed for signed releases:** `APPLE_CERTIFICATE`,
`APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`,
`APPLE_TEAM_ID`, and a Windows Authenticode certificate. The workflow comments note that
an empty `APPLE_CERTIFICATE` makes the macOS bundler attempt a PKCS#12 import and fail
("Unable to decode the provided data") — which is why no `APPLE_*` variables are set at
all today.

### 16.4 Console-configured, not in the repo

- **Firestore TTL policy** on `devicePairings.expires_at_ts` and
  `portalLogins.expires_at_ts`. Housekeeping only.
- **Firebase Auth settings** — sign-up must be disabled.
- **IAM** — the functions service account needs
  `roles/iam.serviceAccountTokenCreator` or `pairApprove` returns 500 `mint-failed`.

---

## 17. Operations runbook

### 17.1 Deploying

```bash
# Everything (what CI does on the default branch)
firebase deploy --only firestore:rules,firestore:indexes,storage,functions,hosting \
  --project pilates-ai

# Rules and indexes only
npm run deploy:rules

# Functions only
npm --prefix functions run deploy
```

> ⚠️ **Deploy named functions only.** A bare `firebase deploy --only functions` deletes
> any function absent from the checkout. Deploying from an incomplete tree would break
> pairing and portal login. `docs/TESTING.md` warns about this.

### 17.2 Releasing a desktop version

```bash
# 1. Bump all four manifests
node tools/set-version.mjs 2.5.0

# 2. Add a docs/CHANGELOG.md entry

# 3. Verify
node tools/set-version.mjs --check
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml
node tools/generate-pose-definitions.mjs --check

# 4. Commit, tag, push the tag
git commit -am "Release 2.5.0: <headline>"
git tag v2.5.0
git push origin v2.x.x && git push origin v2.5.0
```

The tag triggers the three-OS matrix (~19 minutes end to end), publishes the GitHub
release, builds the manifests, and verifies every URL resolves.

**Every release is a mandatory update by default.** `channel.json`'s `minimum` is set to
the new version, and any desktop build below it (the first build to include enforcement, and every one
after it) shows a blocking "Update required" screen until it updates. The block never
interrupts a recording, and it only applies on an OS the release ships an installer for.
To change this for a release, set a repository variable before tagging (Settings → Secrets
and variables → Actions → Variables): `UPDATE_POLICY=optional` makes the update a prompt
again, and `MINIMUM_VERSION=2.5.0` blocks only builds older than that version.

### 17.3 Adding a user

1. Firebase console → Authentication → Users → Add user.
2. Hand over the credentials.
3. The user installs the app, signs in once, and never signs in again.

No claim step. No allow-list. (See §10.5 — the `clinic` claim is not enforced.)

### 17.4 Revoking access

Disable or delete the account in the console, or revoke its refresh tokens. The desktop
stops syncing as soon as the next token refresh is refused and shows a "Sync is paused —
this workstation's sign-in was rejected" banner with a **Sign in** button.

### 17.5 Recovering the trained weights

```bash
git fetch origin v1
git show origin/v1:src/models/pose1/best.pt > assets/models/pose1/best.pt   # …pose2..5
python tools/export_onnx.py
python tools/verify_onnx.py
```

Then archive them somewhere durable and private — `v1` is the only copy in the repo.

### 17.6 Emergency: the leaked admin key

1. GCP IAM → Service Accounts → `firebase-adminsdk-i3ak4@pilates-ai.iam.gserviceaccount.com`
   → **disable key `c3c39d1e…` now**.
2. Review Cloud Audit Logs and Firestore/Storage usage for the key's whole lifetime.
3. `git filter-repo --path config/firebase-sdk.json --invert-paths`, force-push **all**
   branches (including `v1`), and invalidate every clone/fork/backup.
4. Add `gitleaks` as a pre-commit hook and a CI job.
5. Only issue a new key if a server-side process genuinely needs one — the desktop
   deliberately does not.

---

## 18. Business context

### 18.1 What is and isn't there

**There is no commercial infrastructure in this repository.** Specifically, there is:

- **No pricing, billing, subscription, plan or payment code of any kind.** No Stripe, no
  in-app purchase, no licence-key validation, no usage metering.
- **No licence file**, even though the Tauri bundle declares `license: "Proprietary"` and
  `copyright: "Copyright © 2026 Pilates AI"`. The repository is **public** — so the
  source is publicly readable while the product is declared proprietary. That is a
  deliberate-or-accidental choice someone should make consciously.
- **No tenant or clinic model.** There is one Firebase project, one patient collection,
  and no organisation/clinic/role concept anywhere in the rules or the code. Every
  signed-in account sees every patient.
- **No compliance machinery.** No HIPAA, GDPR, data-processing, consent, retention,
  export-for-subject-access or right-to-erasure implementation. The only automated
  retention is the Firestore TTL policy on short-lived pairing and login codes.
- **No analytics, telemetry, crash reporting or feature flags.** Nothing phones home
  about usage. (`last_origin` on documents is sync bookkeeping, not analytics.)
- **No marketing site, docs site, support channel or issue templates.** GitHub Issues is
  enabled; Discussions, Wiki and Projects are off. The repo has no description and no
  homepage.

### 18.2 The value proposition

From the bundle's long description: *"Records and analyses pilates exercise sessions with
on-device pose detection. Video is processed locally and never leaves the workstation."*

That is the commercial core: **privacy-preserving motion capture for physiotherapy and
Pilates clinics, with no camera hardware and no video upload.** A clinic needs only a
Windows/Mac/Linux laptop and a webcam. The trade-off is that the clinical validity of the
scoring is unproven (see §7.5 and §19).

### 18.3 Who it is for

- **Physiotherapy and Pilates clinics** recording patient exercise sessions and tracking
  adherence and form over time.
- **University supervisors and students** — the origin is an academic project, and the
  provisioning model (a supervisor creates accounts, students sign in on their own
  laptops) is built for exactly that.
- **Researchers** — the 30 Hz Parquet tier exists specifically so full trajectories can
  be analysed outside the app.

### 18.4 Distribution and cost

| Cost centre | Current | Notes |
| :--- | :--- | :--- |
| Distribution | **Free** — GitHub Releases | No CDN, no download portal, no analytics on downloads |
| Firebase | Firestore + Storage + Functions + Hosting | Blaze plan implied by Cloud Functions. Storage grows ~unbounded: one Parquet object per session, never deleted. **There is no retention policy and no cost ceiling.** |
| GitHub Actions | ~19 min per desktop release (3 runners), ~1 min per web deploy | Free tier is probably sufficient at current volume |
| Windows code signing | **Not purchased** | ~$10/mo (Azure Trusted Signing) or an OV/EV certificate |
| Apple Developer Program | **Not purchased** | $99/year, required for notarization |
| ONNX Runtime | Free (MIT) | Fetched from PyPI wheels by `tools/fetch_onnxruntime.py` |
| Fonts, icons, UI libs | Free (OFL / MIT / Apache-2.0) | Outfit, Geist Mono, Lucide, Radix, Recharts |

### 18.5 Commercial blockers

1. **Unsigned installers** — SmartScreen on every Windows machine; Gatekeeper friction on
   macOS. A clinic IT department will not deploy either.
2. **No multi-tenancy** — one project serves everyone, so a second clinic cannot be
   onboarded without either sharing the patient database or standing up a second project
   (and a second build, since the project id and API key are baked in).
3. **Unverified clinical labels** — `label_source: "provisional"` (§1.2).
4. **No spec, no validation** — the paper's claims cannot be traced to this code (§1.3).
5. **A leaked admin key** in a public repo (§1.1).
6. **macOS and Linux have never run on real hardware.**

---

## 19. Known issues, tech debt and gotchas

### 19.1 Security and compliance

| Issue | Detail |
| :--- | :--- |
| **Admin key in a public repo** | §1.1. Highest priority. |
| **No authorisation model** | Any account in Firebase Auth reads and writes everything. Safe only while sign-up stays disabled. Restoring the `clinic` claim is documented in the rules but would need a provisioning step that cannot lock people out. |
| **No PHI safeguards** | No encryption at rest beyond Firebase defaults, no audit log of who read what, no retention policy, no subject-access export, no BAA. `legacy_json` and clinical notes are readable by every account. |
| **Custom token stored in plaintext** | `devicePairings/{code}` between approve and poll. Safe only because the collection is deny-all and the record is deleted on first poll. |
| **No secret scanning** | No `gitleaks`, no pre-commit hook, no CI secret-scan job. |
| **Unbounded Storage growth** | One Parquet object per session, never deleted, no lifecycle rule. |

### 19.2 Correctness and reliability

| Issue | Detail |
| :--- | :--- |
| **Stale `uploading` rows are never retried** | QA audit C-05. `pending_sessions` selects `IN ('pending','failed')`; a crash mid-upload strands the row forever. No startup reset found in the current tree. |
| **No session-size guard on the rep list** | The 3000-point curve cap exists, but `reps[]` is uncapped. A very long session could still push the document past 1 MiB. |
| **`capture_tick` is dead** | The preview loop feeds the active session; nothing calls `captureTick`. |
| **Two rep counters** | §6.3. Easy to instrument the wrong one. |
| **ONNX parity is tensor-only** | §7.7 — `detection_relevant_anchors: 0`. |
| **`total_hold_time_sec` from the FSM reads zero** | The angle FSM's accumulator is unused under the detection model; the summary uses Σ counted rep durations instead. |
| **No global error boundary** | QA audit H-10 flagged swallowed exceptions. Partly addressed (`engine-error` event, `camera_error` surfacing) but there is no React error boundary or global error channel. |

### 19.3 Stale artefacts

| Artefact | Problem |
| :--- | :--- |
| `docs/DEPLOYMENT_CHECKLIST.md` | Written for **2.0.10** (2026-11-14). Says macOS is unsigned and never launched — 2.4.3/2.4.4 changed that. Also says "Portal deploys on every `master` push" (the branch is `v2.x.x`). |
| `docs/history/QA_AUDIT_REPORT.md` | 2026-11-05, 50 findings against commit `f817fbb`. Several are now fixed (rules exist, auto-sync exists, camera errors surface, doc-size cap exists) — **but the report has no status column.** Re-triage before acting on it. |
| `docs/history/DESKTOP_DEPLOYMENT_READINESS.md` | Historical audit; B1–B19 are largely closed. |
| `.changeset/config.json` | `baseBranch: "master"`; no changeset files exist. |
| `src-tauri/gen/schemas/capabilities.json` | Missing the four `core:window:*` permissions. |
| `functions/.eslintrc.json` | `indent: 2` contradicts the 4-space source style; `eslint-config-google`, `@eslint/js` and `globals` are installed but unused. **Nothing runs ESLint** — no lint script, no CI step. |
| `config/verification-report.json` | Absolute Windows paths from the original author's machine. |
| `docs/README.md` | Accurate and useful, but the "Documentation" section does not link `MOBILE_EXPANSION.md`. |

### 19.4 Dead and duplicated code

- `apps/web/src/components/LegacyPanel.tsx` — exported, never imported (superseded by the
  inline legacy card in `PatientView`).
- `AnalysisPage.tsx` `chartControls()` `case "cohortScore"` — a misplaced page-level
  loading early-return renders an `h-64` spinner **inside the chart's control slot**.
- `apps/web/src/lib/legacy.ts` duplicates `LegacySummary`/`LegacyPoseSummary` from
  `packages/patient-view/src/types.ts`; `PatientPage` casts between them.
- `packages/ui` declares `@fontsource-variable/inter` but never imports it.
- `config/pose-definitions.json` has a `detection_note` key absent from
  `PoseDefinitionDocument`; it survives only via `as PoseDefinitionMap`.
- Unused Rust API: `state.preview_fsm()`, `CameraHandle::negotiated_format()`,
  `is_running()`, `Session::last_metrics()`, `RepFsm::completed_reps()`,
  `RepFsm::reset_motion()`.
- Unused TS wrappers: `captureTick`, `listAllSessions`, `getSessionDocument`,
  `outboxStats`, `movementPhases`.
- The two `patients` composite indexes appear unused by any client query.

### 19.5 Platform gotchas

| Platform | Gotcha |
| :--- | :--- |
| **Windows** | Data dir pinned to `%LOCALAPPDATA%\PilatesAI` (not Tauri's roaming dir) — moving it would orphan 2.0.0 data. NSIS `installMode: "both"` means **UAC fires on install *and* on every update**, even for "just me". WebView2 bootstrapper needs internet once; air-gapped clinics need `offlineInstaller` (+127 MB) or a GPO-pushed runtime. No DirectML GPU tier. |
| **macOS** | **Apple Silicon only** — ORT 1.31.1 publishes no x86_64 or universal2 artifact, so an Intel Mac cannot run inference. `NSCameraUsageDescription` is mandatory or the process is **terminated**, not denied. 2.4.4 disables the hardened runtime for the ad-hoc build — **notarized builds will need it back, plus the library-validation entitlement.** |
| **Linux** | glibc ≥ 2.35 (built on Ubuntu 22.04); will not start on 20.04 or Debian 11. Camera needs the `video` group: `usermod -aG video $USER`, then sign out and back in. The `.deb` cannot self-update; ship the AppImage as the update channel. |
| **All** | `nokhwa`'s `Closest` only resolves within one `FrameFormat` and matches frame rates against the requested resolution — hence the three-attempt open. Config files are read **BOM-tolerantly** (Windows editors write one). Tauri flattens `../../../config/x` into `_up_/_up_/_up_/config/x`, so `pose_config` probes `_up_` depth 1–4 for pre-2.1 installs. A 640×480 RGB frame is 921 KB, hence the 320×240 preview. |

---

## 20. Roadmap

### 20.1 Mobile (`docs/MOBILE_EXPANSION.md`, 44 KB)

A detailed Desktop → Mobile strategy document exists with an executive summary, a
portability audit, eight methodologies, six candidate paths, a scored comparison, a
phased plan and a risk register with kill criteria. Its structure:

- **§1–3** — what exists today, what "mobile" means here, portability audit
- **§4 Methodologies** — M1 extract the engine (ports and adapters) · M2 strangler-fig the
  UI · M3 spike-gated phases · M4 contract-first codegen · M5 capabilities instead of
  `isTauri()` · M6 golden-fixture conformance · M7 dual-track release · M8 decide
  distribution early
- **§5 Paths** — A Tauri 2 Android-first with a native camera plugin · B iOS after Android ·
  C React Native + Rust core via UniFFI · D Flutter + `flutter_rust_bridge` · E
  webview-only engine (ONNX Runtime Web / WASM / WebGPU) · F phone as a camera peripheral
  for the desktop · `MOBILE_EXPANSION.md` §5.1 (scoring)
- **§6 Recommendation** — Phase 0 spike programme (3 weeks, one engineer) → Phase 1 Android
  capture companion (6–8 weeks) → Phase 2 iOS + parity (4–6 weeks) → Phase 3 consolidation
- **§7–9** — target architecture after extraction, clinical equivalence across devices,
  performance/thermal/battery budgets
- **§10–14** — security/privacy/compliance, distribution and release engineering, risks and
  kill criteria, decisions needed before Phase 1, the first two weeks concretely
- **Appendices** — evidence index, estimate assumptions

**Two clinical-equivalence warnings from §8 that matter regardless of mobile:**
`confirm_frames` is a **cadence-dependent** parameter (3 frames means different things at
24 fps and 30 fps), and **form score is device-dependent** — so any new capture device
needs a conformance test and validation before clinical use.

### 20.2 Suggested priority order

**Now (before any patient contact)**
1. Rotate and purge the admin key; review audit logs (§17.6).
2. Add `gitleaks` to a pre-commit hook and CI.
3. Fix stale `uploading` rows (startup reset).
4. Confirm keypoint labels with the clinical instructor; flip `label_source`.
5. Gate production deploys behind an approval or a staging project.

**Before a pilot with staff**
6. Re-triage `docs/history/QA_AUDIT_REPORT.md` — mark each of the 50 findings fixed /
   open / accepted, and close or re-scope the rest.
7. Either implement the paper's multi-joint scoring, or formally document the deviation
   and re-validate the clinical claims.
8. Add a React error boundary and a global error channel.
9. Cap `reps[]` alongside the curve cap.
10. Buy signing certificates; run the first-install test on macOS and Linux hardware.

**Before general availability**
11. Decide the tenancy model — a `clinic` claim, a real organisation collection, or a
    project per customer.
12. Write a data-retention and subject-access policy, and implement it.
13. Publish an ADR/spec that supersedes the paper's §3.1–3.4.
14. Decide whether the public-repo / proprietary-licence combination is intentional, and
    add a `LICENSE` file either way.
15. Add Storage lifecycle rules so Parquet archives do not grow forever.
16. Add ESLint to CI (and fix `functions/.eslintrc.json`'s `indent` rule first).

---

## 21. Where to find things

| Question | Look here |
| :--- | :--- |
| What changed in version X? | `docs/CHANGELOG.md` |
| How do I test each layer? | `docs/TESTING.md` |
| What ships on each OS, and what is left? | `docs/DEPLOYMENT_CHECKLIST.md` (**stale** — see §19.3) |
| How do I set up a workstation? | `docs/README.md` § "Setting up a workstation" |
| What is the mobile plan? | `docs/MOBILE_EXPANSION.md` |
| What did the QA audit find? | `docs/history/QA_AUDIT_REPORT.md` (50 findings, no status column) |
| Why does the packaging look like this? | `docs/history/DESKTOP_DEPLOYMENT_READINESS.md` |
| What was the original architecture plan? | `docs/history/MASTER_EXECUTION_PLAN.md` |
| Where is the rep-counting logic? | `apps/desktop/src-tauri/src/rep_tracker.rs` (authoritative) |
| Where is the form score? | `apps/desktop/src-tauri/src/biomechanics.rs` (`compute_score`, `WEIGHT_*`) |
| Where is the sync logic? | `apps/desktop/src-tauri/src/cloud_sync.rs` + `outbox.rs` |
| Where are the Firestore rules? | `firestore.rules` (+ `rules-tests/firestore.rules.test.mjs`) |
| Where is the pose configuration? | `config/pose-definitions.json` (single source of truth) |
| Where are the models? | `config/models/*.onnx` + `config/model-manifest.json` |
| Where is the design system? | `packages/ui/src/styles.css` (tokens) + `packages/ui/src/components/ui/` |
| Where is the Excel export? | `apps/web/src/lib/analysisExport.ts` + `exportChartsBatch.ts` |
| How do I bump the version? | `tools/set-version.mjs` |

### Glossary

| Term | Meaning |
| :--- | :--- |
| **Workstation** | The desktop app installed on a clinic laptop. |
| **Portal** | The read-only web dashboard at `pilates-ai.web.app`. |
| **Outbox** | The local SQLite store plus its sync queue. |
| **Tier 0 / 1 / 2** | Local SQLite / Firestore summaries / Cloud Storage Parquet. |
| **Tombstone** | A soft-deleted patient (`local_state = 'tombstone'`). |
| **Origin / `last_origin`** | The workstation `instance-id`, used for sync echo suppression. |
| **Change marker** | `syncState/current`, whose `revision` tells workstations to re-sync. |
| **Pairing** | Device-code flow: the workstation shows a code, a clinician approves it in the portal. |
| **Handoff** | The 60-second one-time code that signs the browser into the portal as the workstation's account. |
| **`end` / `start`** | Model classes: `end` is the exercise position being held, `start` is neutral. **A rep is a hold of `end`.** |
| **Form score** | 0–100 blend of angle accuracy (0.50), stability (0.30) and detection confidence (0.20). |
| **`label_source`** | Whether the keypoint labels in `pose-definitions.json` are `provisional` or verified. |
| **Dead letter** | A session or queue entry parked after 5 failed upload attempts. |
| **Conflict** | A patient edit refused because another workstation changed the document; the queue entry is parked, not retried. |
