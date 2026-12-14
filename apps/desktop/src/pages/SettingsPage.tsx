import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, Check, Film, RefreshCw } from "lucide-react";
import {
  Button,
  Card,
  cn,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@pilates/ui";
import { UpdateBanner } from "../components/UpdateBanner";
import type { UpdateState } from "../hooks/useUpdate";
import {
  isTauri,
  listCameras,
  type CameraDescriptor,
  type EngineStatus,
} from "../lib/ipc";
import {
  getDemoVideoFile,
  getSelectedCameraSource,
  setDemoVideoFile,
  setSelectedCameraSource,
  type CameraSourcePreference,
} from "../lib/cameraPreference";
import { enumerateWebCameras, type WebCameraDescriptor } from "../lib/externalVideo";

export interface SettingsPageProps {
  update: UpdateState;
  /** Live engine health polled in App; null in browser mode or before the first poll. */
  engine: EngineStatus | null;
}

/** A card with a hairline-separated header, matching the patient roster panel. */
function Panel({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Card className="max-w-3xl gap-0 overflow-hidden py-0">
      <div className="border-b border-border/60 px-5 py-4">
        <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
          {title}
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="space-y-4 px-5 py-4">{children}</div>
    </Card>
  );
}

export function SettingsPage({ update, engine }: SettingsPageProps) {
  const native = isTauri();
  const [cameras, setCameras] = useState<CameraDescriptor[]>([]);
  const [webCameras, setWebCameras] = useState<WebCameraDescriptor[]>([]);
  const [selected, setSelected] = useState<CameraSourcePreference>(() => getSelectedCameraSource());
  const [demoFileName, setDemoFileName] = useState<string | null>(
    () => getDemoVideoFile()?.name ?? null,
  );
  const [checking, setChecking] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const checkCameras = useCallback(
    async (requestPermission = false) => {
      if (!native) return;
      setChecking(true);
      setCameraError(null);
      try {
        const nativeDevices = await listCameras().catch((error) => {
          setCameraError(String(error));
          return [] as CameraDescriptor[];
        });
        const virtualDevices = await enumerateWebCameras(nativeDevices, { requestPermission });
        setCameras(nativeDevices);
        setWebCameras(virtualDevices);
      } catch (error) {
        setCameraError(String(error));
      } finally {
        setChecking(false);
      }
    },
    [native],
  );

  useEffect(() => {
    void checkCameras(false);
  }, [checkCameras]);

  const totalCameras = cameras.length + webCameras.length;
  const externalCount = cameras.filter((camera) => !camera.is_default).length + webCameras.length;
  const selectedValue =
    selected.kind === "default"
      ? "default"
      : selected.kind === "native"
        ? `native:${selected.index}`
        : selected.kind === "media"
          ? `media:${selected.deviceId}`
          : "video";

  const activeLabel =
    selected.kind === "video"
      ? demoFileName
        ? `Local video: ${demoFileName}`
        : `Local video (${selected.fileName || "choose a file"})`
      : selected.kind === "media"
        ? webCameras.find((cam) => cam.deviceId === selected.deviceId)?.label ?? selected.label
        : selected.kind === "native"
          ? cameras.find((cam) => cam.index === selected.index)?.human_name ??
            `camera ${selected.index}`
          : cameras.find((cam) => cam.is_default)?.human_name ?? "the engine's default camera";

  // About-panel facts, mirroring the top-bar engine dot in App.tsx.
  const engineReady = !!engine?.runtime_found && !!engine?.inference_available;
  const engineLabel = !native
    ? "Browser mode"
    : !engine
      ? "Status unavailable"
      : engineReady
        ? `Ready · ${engine.provider}`
        : "Not ready";
  const engineTone: "ready" | "down" | "muted" =
    native && engine ? (engineReady ? "ready" : "down") : "muted";
  const cloudSyncLabel = !native
    ? "Unavailable"
    : engine
      ? engine.cloud_sync_enabled
        ? "Enabled"
        : "Local only"
      : "Status unavailable";

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
          Settings
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Camera, updates and workstation details.
        </p>
      </div>

      <Panel title="Camera" description="Choose the camera used for preview and recording.">
        {!native && (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
            Camera settings require the native workstation. Run the app with Tauri
            to detect and select devices.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void checkCameras(true)}
            disabled={!native || checking}
            loading={checking}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Check cameras
          </Button>
          <span className="text-xs text-muted-foreground">
            {checking
              ? "Looking for devices…"
              : totalCameras === 0
                ? "No camera detected (you can still pick a local video file)"
                : `${totalCameras} camera${totalCameras === 1 ? "" : "s"} detected${externalCount > 0 ? ` · ${externalCount} external/virtual` : ""}`}
          </span>
        </div>

        {cameraError && (
          <p className="text-xs text-red-300" title={cameraError}>
            Could not list native cameras — {cameraError}
          </p>
        )}

        {native && (
          <div className="space-y-2">
            <label htmlFor="settings-camera" className="text-xs font-medium text-foreground">
              Input device
            </label>
            <Select
              value={selectedValue}
              onValueChange={(value) => {
                if (value === "default") {
                  const next: CameraSourcePreference = { kind: "default" };
                  setSelectedCameraSource(next);
                  setSelected(next);
                  return;
                }
                if (value.startsWith("native:")) {
                  const index = Number(value.slice("native:".length));
                  const cam = cameras.find((item) => item.index === index);
                  const next: CameraSourcePreference = {
                    kind: "native",
                    index,
                    label: cam?.human_name,
                  };
                  setSelectedCameraSource(next);
                  setSelected(next);
                  return;
                }
                if (value.startsWith("media:")) {
                  const deviceId = value.slice("media:".length);
                  const cam = webCameras.find((item) => item.deviceId === deviceId);
                  const next: CameraSourcePreference = {
                    kind: "media",
                    deviceId,
                    label: cam?.label ?? "Virtual camera",
                  };
                  setSelectedCameraSource(next);
                  setSelected(next);
                  return;
                }
                if (value === "video") {
                  const next: CameraSourcePreference = {
                    kind: "video",
                    fileName: demoFileName ?? "",
                  };
                  setSelectedCameraSource(next);
                  setSelected(next);
                  if (!demoFileName) {
                    fileInputRef.current?.click();
                  }
                }
              }}
            >
              <SelectTrigger id="settings-camera" className="max-w-md">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">Default camera</SelectItem>
                {cameras.map((camera) => (
                  <SelectItem key={`native:${camera.index}`} value={`native:${camera.index}`}>
                    {camera.human_name || `Camera ${camera.index}`}
                    {camera.description ? ` — ${camera.description}` : ""}
                  </SelectItem>
                ))}
                {webCameras.map((camera) => (
                  <SelectItem key={`media:${camera.deviceId}`} value={`media:${camera.deviceId}`}>
                    {camera.label}
                    {camera.isVirtual ? " — Virtual camera" : " — WebView camera"}
                  </SelectItem>
                ))}
                <SelectItem value="video">
                  {demoFileName ? `Local video file — ${demoFileName}` : "Local video file (.mp4 / .webm)"}
                </SelectItem>
              </SelectContent>
            </Select>

            <input
              ref={fileInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                event.target.value = "";
                if (!file) return;
                const loaded = setDemoVideoFile(file);
                if (loaded) {
                  setDemoFileName(loaded.name);
                  const next: CameraSourcePreference = { kind: "video", fileName: loaded.name };
                  setSelectedCameraSource(next);
                  setSelected(next);
                }
              }}
            />

            {selected.kind === "video" && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Film className="size-4" aria-hidden="true" />
                  {demoFileName ? "Change video file" : "Choose video file…"}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {demoFileName
                    ? `Ready: ${demoFileName} (loops automatically at 30 FPS)`
                    : "Pick an .mp4 (recommended on macOS) or .webm clip to run pose detection on."}
                </span>
              </div>
            )}

            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Camera className="size-3.5" aria-hidden="true" />
              Using {activeLabel}
              {" · takes effect when the next preview starts"}
            </p>
          </div>
        )}
      </Panel>

      <Panel
        title="Updates"
        description="Current version and release channel."
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            <span className="text-muted-foreground">Current version</span>
            <span className="ml-2 font-mono text-foreground">
              {update.currentVersion ?? "…"}
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void update.checkNow()}
            disabled={update.checking || update.installing}
          >
            {update.checking ? "Checking…" : "Check for updates"}
          </Button>
        </div>

        {update.upToDate && (
          <p className="flex items-center gap-1.5 text-xs text-emerald-400">
            <Check className="size-3.5" aria-hidden="true" />
            Up to date
          </p>
        )}
        {update.error && (
          <p className="text-xs text-red-300" title={update.error}>
            Update check failed — {update.error}
          </p>
        )}

        <UpdateBanner
          update={update}
          className="rounded-xl border border-primary/30 bg-primary/10 sm:px-4"
        />

        <p className="text-xs text-muted-foreground">
          Updates are checked automatically. If you skip one, you can check again
          any time here in Settings → Updates.
        </p>
      </Panel>

      <Panel title="About" description="Workstation build and engine health.">
        <dl className="divide-y divide-border/40">
          <div className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
            <dt className="text-sm text-muted-foreground">App version</dt>
            <dd className="font-mono text-sm text-foreground">
              {update.currentVersion ?? "—"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
            <dt className="text-sm text-muted-foreground">Engine</dt>
            <dd className="flex items-center gap-2 text-sm text-foreground">
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 rounded-full",
                  engineTone === "ready" && "bg-emerald-500",
                  engineTone === "down" && "bg-red-500",
                  engineTone === "muted" && "bg-muted-foreground/40",
                )}
              />
              {engineLabel}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
            <dt className="text-sm text-muted-foreground">Cloud sync</dt>
            <dd className="text-sm text-foreground">{cloudSyncLabel}</dd>
          </div>
        </dl>
      </Panel>
    </div>
  );
}
