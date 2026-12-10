/** The camera or demo video source chosen in Settings, shared with the capture page.
 *
 * Stored locally so a clinician can pick an external webcam or virtual camera
 * once and have it used for every later preview/session, without re-picking it
 * each time. Local video files are kept in memory for the current app run.
 */
const KEY = "pilates:selected-camera";

export type CameraSourcePreference =
  | { kind: "default" }
  | { kind: "native"; index: number; label?: string }
  | { kind: "media"; deviceId: string; label: string }
  | { kind: "video"; fileName: string };

export interface DemoVideoSelection {
  file: File;
  url: string;
  name: string;
}

let activeDemoVideo: DemoVideoSelection | null = null;

export function getDemoVideoFile(): DemoVideoSelection | null {
  return activeDemoVideo;
}

export function setDemoVideoFile(file: File | null): DemoVideoSelection | null {
  if (activeDemoVideo) {
    URL.revokeObjectURL(activeDemoVideo.url);
    activeDemoVideo = null;
  }
  if (!file) return null;
  activeDemoVideo = {
    file,
    url: URL.createObjectURL(file),
    name: file.name,
  };
  return activeDemoVideo;
}

export function getSelectedCameraSource(): CameraSourcePreference {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return { kind: "default" };
    const asNumber = Number(raw);
    if (Number.isInteger(asNumber) && asNumber >= 0) {
      return { kind: "native", index: asNumber };
    }
    const parsed = JSON.parse(raw) as Partial<CameraSourcePreference> | null;
    if (!parsed || typeof parsed !== "object") return { kind: "default" };
    if (parsed.kind === "native" && typeof parsed.index === "number" && parsed.index >= 0) {
      return { kind: "native", index: parsed.index, label: parsed.label };
    }
    if (
      parsed.kind === "media" &&
      typeof parsed.deviceId === "string" &&
      parsed.deviceId.length > 0
    ) {
      return {
        kind: "media",
        deviceId: parsed.deviceId,
        label: typeof parsed.label === "string" && parsed.label ? parsed.label : "Virtual camera",
      };
    }
    if (parsed.kind === "video" && typeof parsed.fileName === "string") {
      return { kind: "video", fileName: parsed.fileName };
    }
    return { kind: "default" };
  } catch {
    return { kind: "default" };
  }
}

export function setSelectedCameraSource(source: CameraSourcePreference): void {
  try {
    if (source.kind === "default") {
      localStorage.removeItem(KEY);
    } else if (source.kind === "native" && !source.label) {
      localStorage.setItem(KEY, String(source.index));
    } else {
      localStorage.setItem(KEY, JSON.stringify(source));
    }
  } catch {
    // A blocked storage API must not stop capture; the engine falls back to default.
  }
}

export function getSelectedCamera(): number | null {
  const source = getSelectedCameraSource();
  return source.kind === "native" ? source.index : null;
}

export function setSelectedCamera(index: number | null): void {
  setSelectedCameraSource(index === null ? { kind: "default" } : { kind: "native", index });
}
