# Changelog

## 2.5.1 — 2026-12-14

- **macOS camera permission & OS compatibility.** Initialize macOS AVFoundation
  camera authorization via `nokhwa_initialize` before enumerating or opening
  devices, raise `minimumSystemVersion` to 14.0 to match the bundled ONNX
  Runtime wheel, report CPU truthfully when CoreML falls back, and surface
  macOS camera-permission recovery guidance after updates.
- **Capture stability & clean teardown.** Fix a preview-loop thread leak when
  starting a recording from live preview by giving each loop its own stop flag
  and joining it on shutdown, stop native camera preview on leaving the Capture
  tab, block switching tabs mid-recording, roll back session start if camera
  open fails, and only probe WebView `getUserMedia` labels when clicking
  **Check cameras** in Settings.
- **Windows browser launch & runtime hints.** Open external/portal links on
  Windows via `ShellExecuteW` directly (eliminating the `cmd.exe` console flash
  and `&` URL truncation) and add an actionable Visual C++ Redistributable hint
  when ONNX Runtime fails to initialize.
- **Window chrome & UI responsiveness.** Add the custom title bar to the
  startup, sign-in, and pairing screens, move blocking camera, model-load,
  auth, and sync commands off Tauri's main thread, and update Vite build env
  detection for Tauri v2.

## 2.5.0 — 2026-12-12

- **Mandatory update enforcement.** Releases now publish a `channel.json` policy
  (schema v2) recording `minimum` and supported `platforms`, with releases
  mandatory by default (`UPDATE_POLICY=optional` or `MINIMUM_VERSION` can
  override this in repository variables). When a workstation build is older
  than `minimum` for its platform, a blocking "Update required" screen replaces
  the app until it updates, cached locally so offline starts stay blocked while
  never interrupting an active capture session.
- **Multi-OS release packaging.** Re-enabled macOS (`macos-arm64`) and Linux
  (`linux-x64`) builds alongside Windows (`windows-x64`) in the desktop release
  workflow.

## 2.4.5 — 2026-12-11

- **Virtual cameras and local video files are supported for capture.**
  Settings → Camera now discovers WebView-visible virtual cameras (such as OBS
  Virtual Camera on Windows, which MediaFoundation previously skipped) and lets
  clinicians or presenters load a local `.mp4`/`.webm` video file directly into
  the 30 Hz pose-detection pipeline.
- **Windows-only release packaging.** The desktop release workflow builds the
  Windows NSIS `.exe` and `.msi` installers.

## 2.4.4 — 2026-11-30

- **The macOS app launches again.** 2.4.3 ad-hoc signed the bundle, but Tauri
  also turned on the hardened runtime by default, which enables library
  validation and refuses the separately shipped `libonnxruntime.dylib`. The
  app aborted at startup with "Failed to load ONNX Runtime dylib". The
  hardened runtime is now disabled for the ad-hoc build, so the bundle loads
  ONNX Runtime and starts normally. Notarized builds will need it back,
  together with the library-validation entitlement.

## 2.4.3 — 2026-11-29

- **The complete macOS app bundle is ad-hoc signed.** This free, internal-use
  signing option requires no Apple Developer certificate. It does not notarize
  the app or remove Gatekeeper warnings.

## 2.4.2 — 2026-11-27

- **The window controls sit at the right edge of the title bar.** In 2.4.1 they
  rendered next to the app name because the title-bar strip had no spacer
  between the brand and the controls; the brand block now fills the leftover
  width and the strip still drags everywhere outside the buttons.

## 2.4.1 — 2026-11-27

- **The window is draggable again.** 2.4.0 replaced the native title bar with
  the tab header, whose stretchy tabs covered nearly every pixel of it — there
  was nowhere to grab and move the window. A dedicated ~32px strip above the
  tab bar now provides the grab area: logo and app name on the left, minimize,
  maximize/restore and close on the right, drag anywhere else, double-click to
  maximize. The strip uses the app's dark palette, so the title bar stays
  colour-matched to the content.

## 2.4.0 — 2026-11-26

- **The window title bar is drawn by the app and matches the dark theme.** The
  native decorations are replaced by the workstation's own top bar, so the strip
  above the content no longer shows the OS's contrasting title-bar colour.
  Minimize, maximize/restore and close sit at the right edge, the header drags
  the window anywhere (double-click toggles maximize) and a compact logo +
  wordmark stand in for the removed native title.
- **Analysis asks before leaving the workstation.** The Analysis tab now opens
  a confirmation dialog before handing off to the clinical portal in the
  browser, and it no longer shows the active-tab underline — it is an exit, not
  a view that lives in this app.

## 2.3.1 — 2026-11-26

- **The Settings screen is redesigned around a single centred column.** The
  title, panels and edges now share one axis on wide windows instead of hugging
  the top-left corner, matching the centred patient roster.
- **A new About panel rounds out the page.** It lists the app version, engine
  readiness with its provider (mirroring the top-bar dot) and whether cloud
  sync is enabled.
- **The update banner sits flush inside the Updates panel.** Its extra padding
  and stray border inside the card are gone.

## 2.3.0 — 2026-11-25

- **The workstation and portal share a calibrated dark neutral theme.** Surfaces
  are neutral slate/charcoal with a restrained white-accent primary, an 8px base
  radius, the system UI font and quiet, theme-matched scrollbars. Content colors
  (charts, pose/phase) are unchanged.
- **The workstation navigation is now a horizontal tab bar.** Pose Capture,
  Patients and Analysis sit as icon + label tabs with a thin active underline;
  the logo and wordmark were removed from the top bar to give the tabs more room.
- **The workstation patient roster is centred and capped at the portal's width**
  instead of stretching across the full window.
- **The portal's active destination is marked with a white indicator line**
  rather than a filled highlight.

## 2.2.1 — 2026-11-25

- **Engine readiness dot is green on launch.** The workstation no longer shows a
  red dot until a recording starts: the pose model is now loaded during the
  initial engine status check, so the indicator reflects actual readiness.

## 2.2.0 — 2026-11-18

- **The patient roster has a new table layout in both the workstation and the
  portal.** Rows are framed in a single panel with a header, search and paging
  footer; names, scores and status read at a glance with an inline accuracy
  meter, and the workstation scrollbar now matches the dark theme.
- **The workstation top bar is thicker and quieter.** The version strip beneath
  it is gone; engine health is a small green/red dot and sync is a single icon
  with a centre tick or cross, both with the full detail on hover.
- **A Settings screen is reachable from the gear beside Sign out.** It lists and
  checks cameras, remembers the chosen input device for every later capture,
  and shows the current version with a manual update check.
- **Updates now prompt once per detected version.** "Update now" opens Settings
  and installs there; "Later" dismisses, and the prompt points to
  Settings → Updates for a later check.
- **The portal sidebar expands from its logo** to show full destination names,
  email and Sign out; sign-out asks for confirmation as it does on the
  workstation.

## 2.1.1 — 2026-11-18

- **Pose Capture, Patients and Analysis now sit together in the centre of the
  workstation header.** The selected destination is a solid teal pill, the same
  treatment as the portal's active navigation.
- **Deleting a patient asks for a second, explicit approval.** The confirmation
  names the patient and explains that the record and its session history are
  hidden and queued for sync, so a misclicked trash icon can no longer remove a
  patient from the list.

## 2.1.0 — 2026-11-18

- **A warm studio redesign across the workstation and the portal.** The
  captures, charts, patient pages and navigation use the same semantic design
  tokens and typography now. This release is otherwise behaviour-for-behaviour
  identical to 2.0.12: camera, inference, recording, offline sync, pairing,
  sign-in and update handling are unchanged.
- **The portal can download native Excel workbooks** from Analysis. Each chart
  is an editable Excel chart with its source data in the workbook, either on
  the chart sheet or on a hidden sheet. The export covers the displayed cohort
  filters and offers cohort-only or all-chart scope.
- **Sign-out is reachable again on phone-sized portal viewports**, and the
  workstation's New patient dialog no longer saves when Enter is pressed in a
  field.
- **Export is safer on large clinics.** All charts are written in one workbook
  pass instead of re-zipping once per chart, closing the dialog cancels an
  in-flight download, and the workbook writer now has automated package and
  cancellation tests.

## 2.0.12 — 2026-11-18

- **The five poses are renamed** in every place they are shown — the desktop
  pose picker, session records and the patient portal:
  - The Hundred → Supine marching
  - Roll Up → Clamshell
  - Single Leg Stretch → Supine stretch forward
  - Side Leg Lift → Supine twist
  - Swimming → Lunges

  Only the display names change: the pose identities (`pose1`…`pose5`), the
  models, the joint-angle configuration and the stored session data are
  untouched, so existing records, rep counts and analytics remain valid.

## 2.0.11 — 2026-11-18

- **Cameras without exactly MJPEG 640x480@30 now open instead of failing with
  "Could not initialize Mediafoundation: failed to fulfill request format".**
  The engine asks for the ideal format first and otherwise opens the device at
  its default format, then picks the best mode it actually supports — closest
  to 640x480 at 30 FPS, cheapest codec first (MJPEG, YUYV, NV12). Previously
  one hard-coded format request was made with no fallback, so any camera whose
  modes didn't contain that exact combination was refused outright.
- **A failed camera open says what was tried** and points at the two usual
  environmental causes: another app holding the camera and camera privacy
  settings.
- **The bundled ONNX Runtime now comes from PyPI.** The `microsoft/onnxruntime`
  GitHub repository and all of its release assets went dark on 18 November
  2026, which failed every release build at "Fetch ONNX Runtime". PyPI still
  hosts the same official Microsoft 1.31.1 builds, so installers are
  unchanged in content — this only repairs the build pipeline.

## 2.0.10 — 2026-11-13

- **Signing in now enables archive upload immediately.** The telemetry bucket is
  refreshed whenever the cloud configuration changes, so the "no telemetry
  bucket" banner clears without a restart and the next session records its
  Parquet archive. Previously the bucket was read once at launch, before
  sign-in, and stayed empty for the rest of that run.
- **A clearer update banner.** It shows the version transition, the release
  notes, download progress and a manual **Check for updates** control in the
  sidebar. Installing is still a click, and never happens during a recording.
- **Update notes now come from this changelog**, so the banner says what
  actually changed instead of repeating the version number.

## 2.0.9 — 2026-11-13

- **The "Firebase rejected the clinic credentials" banner is gone.** Sync now
  uses only the stored sign-in; the legacy `cloud.json` password fallback was
  removed. A refused sign-in produces one persistent *"Sign in to resume
  syncing"* banner instead of a password error that appeared and vanished as
  retries alternated between the two paths.
- **Signing in drops the previous account's cached token** and starts a sync
  immediately, so switching accounts takes effect at once.
- **Sign out now asks for confirmation**, with the queued-session reassurance
  spelled out; Escape or Cancel returns without signing out.
- **The desktop patient list says "Mean accuracy"**, not "Mean score".
- **Analysis still hands the portal a one-time code**; it now works as soon as
  the workstation has a valid sign-in, which the fixed credential path
  guarantees.

## 2.0.8 — 2026-11-13

- **Sign out in the workstation.** A bordered **Sign out** button in the sidebar
  footer removes the credential and returns to the sign-in screen. It is
  disabled while a recording is open, so a session is never stranded.
- **One logo everywhere.** The product mark now lives in the shared design
  system, so the portal header, sign-in screen, analysis handoff and the
  desktop workstation render the same asset.

## 2.0.7 — 2026-11-13

- **A credential written by 2.0.6 or earlier must be confirmed once.** Upgrading
  shows the sign-in screen, so no machine keeps syncing as an account nobody
  chose in this version. After that, sign-in persists as before.
- **`cloud.json` is no longer a credential.** A pre-pairing install cannot skip
  sign-in with a stored email and password; only `auth.json` counts.
- **A missing, stale or unreadable `auth.json` now shows the sign-in screen**
  instead of opening the patient list.
- **Portal fits phones and tablets:** the repetition accuracy distribution spans
  the full row, the cohort controls wrap, patient and session views use their
  mobile layouts, and dialogs scroll instead of overflowing.
- **Hold time uses `avg_hold_duration_sec`** in the session header, rep table
  and mobile rep card, not the whole repetition duration.
- **Remaining "Score" / "Form" labels** in the patient and session views now
  read "Accuracy".

## 2.0.6 — 2026-11-13

- **Sign-in replaces pairing for personal laptops.** Install, enter the clinic
  email and password, record. The password is used once and never stored; a
  refresh token keeps the workstation signed in until **Switch account**.
- **Any account created in Firebase Auth can use the app.** The `clinic` custom
  claim is no longer required, so a newly created account works immediately.
  New-user sign-up must stay disabled in the Firebase console.
- **Analysis opens the portal already signed in.** The workstation hands the
  browser a one-time code (60 seconds, single use) and the portal exchanges it
  for a session as the same account.
- **"Form score" is now "pose accuracy"** throughout the interface and docs.
- **New cohort chart: hold time per repetition vs pose accuracy**, one dot per
  repetition, with a trend line per cohort.
- **Hold-time charts use the actual hold duration** (`avg_hold_duration_sec`)
  rather than the whole repetition duration.
- **Cloud sync starts immediately after sign-in**, without restarting the app.
- **Switch account** in the sidebar footer removes the credential so a shared
  laptop can be handed to the next person.
