import { useCallback, useEffect, useRef, useState } from "react";
import type { UnlistenFn } from "@tauri-apps/api/event";
import {
  isTauri,
  listCameras,
  onEngineError,
  onTelemetryFrame,
  setPreviewPose,
  startExternalPreview,
  startPreview,
  stopPreview,
  type CameraDescriptor,
  type PreviewStatus,
  type TelemetryFrame,
} from "../lib/ipc";
import {
  getDemoVideoFile,
  getSelectedCameraSource,
  type CameraSourcePreference,
} from "../lib/cameraPreference";
import {
  enumerateWebCameras,
  prepareExternalVideoPump,
  type ExternalVideoPump,
  type WebCameraDescriptor,
} from "../lib/externalVideo";

export interface UseTauriCaptureResult {
  frame: TelemetryFrame | null;
  /** Number of telemetry events received — proves the engine loop is alive. */
  telemetryFrames: number;
  status: PreviewStatus | null;
  cameras: CameraDescriptor[];
  webCameras: WebCameraDescriptor[];
  engineError: string | null;
  busy: boolean;
  native: boolean;
  start: (sourceOrIndex?: number | CameraSourcePreference, poseId?: string) => Promise<void>;
  stop: () => Promise<void>;
  selectPose: (poseId: string) => Promise<void>;
  refreshCameras: () => Promise<void>;
}

/**
 * Owns the preview lifecycle and subscribes to the engine's 30 Hz telemetry
 * stream. Event subscriptions are torn down on unmount so hot reloads don't
 * leak listeners into the Tauri event bus.
 */
export function useTauriCapture(): UseTauriCaptureResult {
  const [frame, setFrame] = useState<TelemetryFrame | null>(null);
  const [telemetryFrames, setTelemetryFrames] = useState(0);
  const [status, setStatus] = useState<PreviewStatus | null>(null);
  const [cameras, setCameras] = useState<CameraDescriptor[]>([]);
  const [webCameras, setWebCameras] = useState<WebCameraDescriptor[]>([]);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  const pumpRef = useRef<ExternalVideoPump | null>(null);
  const native = isTauri();

  useEffect(() => {
    mounted.current = true;
    const subscriptions: Array<Promise<UnlistenFn>> = [
      onTelemetryFrame((payload) => {
        if (!mounted.current) return;
        setFrame(payload);
        setTelemetryFrames((count) => count + 1);
      }),
      onEngineError((message) => {
        if (mounted.current) setEngineError(message);
      }),
    ];

    // Surface registration failures instead of swallowing them: a denied
    // `listen` looks exactly like "the engine produces nothing".
    for (const subscription of subscriptions) {
      subscription.catch((error: unknown) => {
        if (mounted.current) {
          setEngineError(
            `Live telemetry unavailable: ${String(error)}. The overlay cannot update without it.`,
          );
        }
      });
    }

    return () => {
      mounted.current = false;
      pumpRef.current?.stop();
      pumpRef.current = null;
      for (const subscription of subscriptions) {
        subscription.then((unlisten) => unlisten()).catch(() => {});
      }
    };
  }, []);

  const refreshCameras = useCallback(async () => {
    if (!native) return;
    try {
      const devices = await listCameras();
      const virtualDevices = await enumerateWebCameras(devices);
      if (mounted.current) {
        setCameras(devices);
        setWebCameras(virtualDevices);
      }
    } catch (error) {
      if (mounted.current) setEngineError(String(error));
    }
  }, [native]);

  const start = useCallback(
    async (sourceOrIndex?: number | CameraSourcePreference, poseId?: string) => {
      setBusy(true);
      setEngineError(null);
      pumpRef.current?.stop();
      pumpRef.current = null;

      const source: CameraSourcePreference =
        typeof sourceOrIndex === "number"
          ? { kind: "native", index: sourceOrIndex }
          : (sourceOrIndex ?? getSelectedCameraSource());

      try {
        if (source.kind === "default" || source.kind === "native") {
          const next = await startPreview(
            source.kind === "native" ? source.index : undefined,
            poseId,
          );
          if (mounted.current) setStatus(next);
          return;
        }

        if (source.kind === "media") {
          const prepared = await prepareExternalVideoPump(
            { kind: "media", deviceId: source.deviceId },
            (message) => {
              if (mounted.current) setEngineError(message);
            },
          );
          try {
            const next = await startExternalPreview(
              source.label,
              "Virtual camera stream",
              poseId,
            );
            pumpRef.current = prepared.startPumping();
            if (mounted.current) setStatus(next);
          } catch (error) {
            prepared.cleanup();
            throw error;
          }
          return;
        }

        const demoVideo = getDemoVideoFile();
        if (!demoVideo) {
          throw new Error(
            "No local video file loaded for this session. Pick a video file in Settings → Camera.",
          );
        }
        const prepared = await prepareExternalVideoPump(
          { kind: "video", url: demoVideo.url },
          (message) => {
            if (mounted.current) setEngineError(message);
          },
        );
        try {
          const next = await startExternalPreview(demoVideo.name, "Local video file", poseId);
          pumpRef.current = prepared.startPumping();
          if (mounted.current) setStatus(next);
        } catch (error) {
          prepared.cleanup();
          throw error;
        }
      } catch (error) {
        if (mounted.current) setEngineError(String(error));
      } finally {
        if (mounted.current) setBusy(false);
      }
    },
    [],
  );

  const stop = useCallback(async () => {
    setBusy(true);
    pumpRef.current?.stop();
    pumpRef.current = null;
    try {
      const next = await stopPreview();
      if (mounted.current) {
        setStatus(next);
        setFrame(null);
      }
    } catch (error) {
      if (mounted.current) setEngineError(String(error));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, []);

  const selectPose = useCallback(async (poseId: string) => {
    try {
      await setPreviewPose(poseId);
    } catch (error) {
      if (mounted.current) setEngineError(String(error));
    }
  }, []);

  return {
    frame,
    telemetryFrames,
    status,
    cameras,
    webCameras,
    engineError,
    busy,
    native,
    start,
    stop,
    selectPose,
    refreshCameras,
  };
}
