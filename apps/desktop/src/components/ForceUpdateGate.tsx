import { useState } from "react";
import { Download, ExternalLink, RefreshCw, ShieldAlert } from "lucide-react";
import { Button, Card } from "@pilates/ui";
import type { UpdateState } from "../hooks/useUpdate";
import { RELEASES_URL, isTauri, openExternal } from "../lib/ipc";
import { Logo } from "./Logo";
import { TitleBar } from "./TitleBar";

interface ForceUpdateGateProps {
  update: UpdateState;
}

/**
 * Full-screen "Update required" block.
 *
 * Shown instead of the whole app when this build is older than the minimum
 * version in the latest release's `channel.json`. There is no "Later": the only
 * ways forward are installing the update or downloading an installer by hand.
 *
 * It never appears mid-recording: the update check is paused on the capture
 * tab, so a session in progress is always finished and saved first. Recorded
 * sessions stay in the local database and sync after the update.
 */
export function ForceUpdateGate({ update }: ForceUpdateGateProps) {
  const [openError, setOpenError] = useState<string | null>(null);
  const percent =
    update.progress === null ? null : Math.round(update.progress * 100);
  const target = update.version ?? update.latest;

  const openReleases = async () => {
    setOpenError(null);
    try {
      await openExternal(RELEASES_URL);
    } catch (cause) {
      setOpenError(String(cause));
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col bg-background font-sans text-foreground">
      {isTauri() && <TitleBar />}
      <main className="flex flex-1 items-center justify-center p-6">
        <Card className="w-full max-w-md gap-0 p-8" role="alertdialog" aria-labelledby="force-update-title" aria-describedby="force-update-body">
          <div className="mb-6 flex items-center gap-3">
            <Logo className="h-8 w-8" />
            <span className="rounded-full bg-amber-500/15 p-1.5 text-amber-500">
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>

          <h1 id="force-update-title" className="text-xl font-semibold">
            Update required
          </h1>
          <p id="force-update-body" className="mt-2 text-sm text-muted-foreground">
            This version
            {update.currentVersion ? ` (${update.currentVersion})` : ""} is no longer
            supported. Install
            {target ? ` version ${target}` : " the latest version"} to keep using
            Pilates AI. Your recorded sessions are kept and will sync after the
            update.
          </p>

          {update.notes && (
            <p className="mt-4 max-h-32 overflow-y-auto whitespace-pre-line rounded-md bg-secondary/50 p-3 text-xs text-muted-foreground">
              {update.notes}
            </p>
          )}

          {update.installing && (
            <div className="mt-5 flex items-center gap-2 text-xs">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${percent ?? 10}%` }}
                />
              </div>
              <span className="text-muted-foreground">
                {percent !== null ? `${percent}%` : "Downloading…"}
              </span>
            </div>
          )}

          {update.error && (
            <p className="mt-4 text-xs text-rose-400" title={update.error}>
              Update failed: {update.error}
            </p>
          )}
          {openError && (
            <p className="mt-2 text-xs text-rose-400">
              Could not open the browser. Download from {RELEASES_URL}
            </p>
          )}

          <div className="mt-6 flex flex-col gap-2">
            {update.version ? (
              <Button onClick={() => void update.install()} disabled={update.installing}>
                <Download className="h-4 w-4" aria-hidden="true" />
                {update.installing ? "Installing…" : "Install and restart"}
              </Button>
            ) : (
              <Button onClick={() => void openReleases()}>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                Download the installer
              </Button>
            )}
            <Button
              variant="ghost"
              onClick={() => void update.checkNow()}
              disabled={update.installing || update.checking}
            >
              <RefreshCw
                className={update.checking ? "h-4 w-4 animate-spin" : "h-4 w-4"}
                aria-hidden="true"
              />
              {update.checking ? "Checking…" : "Check again"}
            </Button>
          </div>

          {update.minimum && (
            <p className="mt-6 text-center text-xs text-muted-foreground">
              Minimum supported version: {update.minimum}
            </p>
          )}
        </Card>
      </main>
    </div>
  );
}
