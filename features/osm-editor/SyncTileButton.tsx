"use client";

import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchCurrentAdmin } from "@/features/verification/verification-queue/api";
import { fetchTileBuild, requestTileBuild, type TileBuildInfo } from "./tileSyncApi";

type Props = {
  className: string;
  activeClassName: string;
  flash: (message: string) => void;
};

const POLL_ACTIVE_MS = 5_000;
const POLL_IDLE_MS = 60_000;

function ago(iso: string | undefined, now: number): string {
  if (!iso) return "never";
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

/**
 * "Sync tile" — builds the map tiles from the current map data and pushes them to the tile-go
 * server. The build runs in the tile worker on the tile host; this button only requests it and
 * shows the worker's progress. ADMIN only (the endpoint enforces it too).
 */
export default function SyncTileButton({ className, activeClassName, flash }: Props) {
  const [isAdmin, setIsAdmin] = useState(false);
  const [info, setInfo] = useState<TileBuildInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0); // kept in state: render must stay pure
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const next = await fetchTileBuild();
      if (alive.current) {
        setInfo(next);
        setNow(Date.now());
      }
    } catch {
      // keep the last known state; the next poll retries
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void fetchCurrentAdmin().then((me) => {
      if (alive.current) setIsAdmin(me?.permissionLevel === "ADMIN");
    });
    return () => {
      alive.current = false;
    };
  }, []);

  const state = info?.status?.state;
  const active = !!info && (info.pending || state === "building" || state === "pushing");

  useEffect(() => {
    if (!isAdmin) return;
    const first = setTimeout(() => void refresh(), 0);
    const timer = setInterval(() => void refresh(), active ? POLL_ACTIVE_MS : POLL_IDLE_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [isAdmin, active, refresh]);

  if (!isAdmin) return null;

  const onClick = async () => {
    if (active || busy) return;
    const ok = window.confirm(
      "Build the map tiles from the current map data and push them to the tile server?\n\nThis can take several minutes. Edits that are not saved to the server are not included.",
    );
    if (!ok) return;
    setBusy(true);
    try {
      setInfo(await requestTileBuild());
      setNow(Date.now());
      flash("Tile sync requested");
    } catch (e) {
      flash(e instanceof Error ? e.message : "Could not request a tile sync");
    } finally {
      setBusy(false);
    }
  };

  let label = "Sync tile";
  let title = `Build the map tiles and push them to the tile server. Last successful build: ${ago(info?.status?.lastSuccessAt, now)}.`;
  if (info?.status?.unchanged) title += ` Last check ${ago(info.status.lastCheckAt, now)}: no map changes.`;
  if (info?.pending && state !== "building" && state !== "pushing") {
    label = "Sync requested…";
    title = "Waiting for the tile worker to pick the request up.";
  } else if (state === "building") {
    label = "Building tiles…";
    title = `Building (started ${ago(info?.status?.startedAt, now)}).`;
  } else if (state === "pushing") {
    label = "Pushing tiles…";
    title = "Copying the new tiles to the tile server.";
  } else if (state === "failed" || state === "push_failed") {
    label = state === "failed" ? "Sync failed — retry" : "Push failed — retry";
    title = `${info?.status?.error ?? "The last sync failed."} Last successful build: ${ago(info?.status?.lastSuccessAt, now)}.`;
  }
  const stale = !!info?.pending && !!info.requestedAt && now > 0 && now - new Date(info.requestedAt).getTime() > 10 * 60_000;
  if (stale) title += " The worker has not picked this up for over 10 minutes — is it running?";

  return (
    <button
      type="button"
      onClick={() => void onClick()}
      disabled={active || busy}
      className={active || state === "failed" || state === "push_failed" ? activeClassName : className}
      title={title}
    >
      <RefreshCw className={`h-3.5 w-3.5 ${active || busy ? "animate-spin" : ""}`} />
      {label}
    </button>
  );
}
