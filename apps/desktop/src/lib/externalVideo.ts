import { pushPreviewFrame, type CameraDescriptor } from "./ipc";

export const EXTERNAL_FRAME_WIDTH = 640;
export const EXTERNAL_FRAME_HEIGHT = 480;
const PUMP_INTERVAL_MS = 33;

export interface WebCameraDescriptor {
  deviceId: string;
  label: string;
  isVirtual: boolean;
}

export interface ExternalVideoPump {
  stop: () => void;
}

const VIRTUAL_CAMERA_PATTERN =
  /virtual|obs|ndi|snap|manycam|splitcam|camtwist|iriun|droidcam|epoccam|xsplit|streamlabs/i;

function normalizeCameraName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function matchesNativeCamera(label: string, nativeCameras: CameraDescriptor[]): boolean {
  const normalized = normalizeCameraName(label);
  if (!normalized) return false;
  return nativeCameras.some((native) => {
    const candidate = normalizeCameraName(native.human_name);
    if (!candidate) return false;
    return (
      candidate === normalized ||
      (candidate.length >= 6 && normalized.includes(candidate)) ||
      (normalized.length >= 6 && candidate.includes(normalized))
    );
  });
}

/**
 * Discover cameras visible to the WebView media stack (including DirectShow
 * virtual cameras such as OBS Virtual Camera on Windows that MediaFoundation
 * skips), omitting devices already listed by the native Rust backend.
 */
export async function enumerateWebCameras(
  nativeCameras: CameraDescriptor[],
  options?: { requestPermission?: boolean },
): Promise<WebCameraDescriptor[]> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }

  let devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const hasBlankLabels = devices.some(
    (device) => device.kind === "videoinput" && !device.label,
  );

  // Browsers withhold device labels until `getUserMedia` has succeeded once.
  // Only probe on explicit user request so mounting Capture/Settings never
  // flashes the camera LED or races with native `nokhwa` capture.
  if (options?.requestPermission && hasBlankLabels && navigator.mediaDevices.getUserMedia) {
    try {
      const probe = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      for (const track of probe.getTracks()) track.stop();
      devices = await navigator.mediaDevices.enumerateDevices().catch(() => devices);
    } catch {
      // Permission denied or no accessible camera; proceed with unlabelled list if any.
    }
  }

  const seen = new Set<string>();
  const result: WebCameraDescriptor[] = [];
  let fallbackIndex = 1;

  for (const device of devices) {
    if (device.kind !== "videoinput" || !device.deviceId || seen.has(device.deviceId)) {
      continue;
    }
    seen.add(device.deviceId);
    const label = device.label.trim() || `WebView Camera ${fallbackIndex++}`;
    if (matchesNativeCamera(label, nativeCameras)) {
      continue;
    }
    result.push({
      deviceId: device.deviceId,
      label,
      isVirtual: VIRTUAL_CAMERA_PATTERN.test(label),
    });
  }

  return result;
}

export type ExternalPumpSource =
  | { kind: "media"; deviceId: string }
  | { kind: "video"; url: string };

/**
 * Open a WebView camera stream or local video file and prepare an aspect-fit
 * 640x480 RGBA frame pump into the Rust inference pipeline.
 *
 * Opening happens before `start` so permission or missing-device errors surface
 * cleanly without leaving an idle preview thread running in Rust.
 */
export async function prepareExternalVideoPump(
  source: ExternalPumpSource,
  onError: (message: string) => void,
): Promise<{ startPumping: () => ExternalVideoPump; cleanup: () => void }> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;

  let stream: MediaStream | null = null;
  if (source.kind === "media") {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Virtual camera access is unavailable in this WebView.");
    }
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        deviceId: { exact: source.deviceId },
        width: { ideal: EXTERNAL_FRAME_WIDTH },
        height: { ideal: EXTERNAL_FRAME_HEIGHT },
        frameRate: { ideal: 30 },
      },
      audio: false,
    });
    video.srcObject = stream;
  } else {
    video.loop = true;
    video.src = source.url;
  }

  const cleanup = () => {
    video.pause();
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    video.srcObject = null;
    video.removeAttribute("src");
  };

  try {
    await new Promise<void>((resolve, reject) => {
      if (video.readyState >= 1) {
        resolve();
        return;
      }
      const onReady = () => {
        detach();
        resolve();
      };
      const onFail = () => {
        detach();
        reject(new Error("Could not load video source."));
      };
      const detach = () => {
        video.removeEventListener("loadedmetadata", onReady);
        video.removeEventListener("error", onFail);
      };
      video.addEventListener("loadedmetadata", onReady);
      video.addEventListener("error", onFail);
    });
    await video.play();
  } catch (error) {
    cleanup();
    throw error;
  }

  const canvas = document.createElement("canvas");
  canvas.width = EXTERNAL_FRAME_WIDTH;
  canvas.height = EXTERNAL_FRAME_HEIGHT;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    cleanup();
    throw new Error("Could not create offscreen canvas for video capture.");
  }

  const payload = new Uint8Array(8 + EXTERNAL_FRAME_WIDTH * EXTERNAL_FRAME_HEIGHT * 4);
  const header = new DataView(payload.buffer);
  header.setUint32(0, EXTERNAL_FRAME_WIDTH, true);
  header.setUint32(4, EXTERNAL_FRAME_HEIGHT, true);
  const pixelBytes = payload.subarray(8);

  const startPumping = (): ExternalVideoPump => {
    let stopped = false;
    let inFlight = false;

    const tick = async () => {
      if (stopped || inFlight || video.readyState < 2) return;
      inFlight = true;
      try {
        const vw = video.videoWidth || EXTERNAL_FRAME_WIDTH;
        const vh = video.videoHeight || EXTERNAL_FRAME_HEIGHT;
        const scale = Math.min(EXTERNAL_FRAME_WIDTH / vw, EXTERNAL_FRAME_HEIGHT / vh);
        const drawW = Math.round(vw * scale);
        const drawH = Math.round(vh * scale);
        const offsetX = Math.floor((EXTERNAL_FRAME_WIDTH - drawW) / 2);
        const offsetY = Math.floor((EXTERNAL_FRAME_HEIGHT - drawH) / 2);

        context.fillStyle = "#000000";
        context.fillRect(0, 0, EXTERNAL_FRAME_WIDTH, EXTERNAL_FRAME_HEIGHT);
        context.drawImage(video, offsetX, offsetY, drawW, drawH);

        const image = context.getImageData(0, 0, EXTERNAL_FRAME_WIDTH, EXTERNAL_FRAME_HEIGHT);
        pixelBytes.set(image.data);
        await pushPreviewFrame(payload);
      } catch (error) {
        if (!stopped) onError(String(error));
      } finally {
        inFlight = false;
      }
    };

    void tick();
    const timer = window.setInterval(() => void tick(), PUMP_INTERVAL_MS);

    return {
      stop: () => {
        if (stopped) return;
        stopped = true;
        window.clearInterval(timer);
        cleanup();
      },
    };
  };

  return { startPumping, cleanup };
}
