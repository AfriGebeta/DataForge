import { apiFetch } from "@/lib/api-fetch";
import { API_BASE_URL } from "@/lib/api-config";

const ENDPOINT = `${API_BASE_URL}/api/v1/tile-build`;

/** Written by the tile worker (tileworker/status.go); every field is optional before its first build. */
export type TileWorkerStatus = {
  state: "idle" | "building" | "pushing" | "failed" | "push_failed";
  trigger?: "manual" | "schedule";
  buildId?: string;
  startedAt?: string;
  finishedAt?: string;
  lastSuccessAt?: string;
  lastBuildId?: string;
  lastPushedId?: string;
  error?: string;
  handledRequestAt?: string;
  /** Last scheduled check, and whether it found no map changes (so nothing was built). */
  lastCheckAt?: string;
  unchanged?: boolean;
  updatedAt?: string;
};

export type TileBuildInfo = {
  intervalHours: number;
  requestedAt?: string;
  /** Requested, but the worker has not picked it up yet. */
  pending: boolean;
  status: TileWorkerStatus | null;
};

async function readError(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (body?.error) return body.error;
    if (body?.message) return body.message;
  } catch {
    // non-JSON body
  }
  return `Request failed with status ${res.status}`;
}

export async function fetchTileBuild(): Promise<TileBuildInfo> {
  const res = await apiFetch(ENDPOINT);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

/** "Sync tile": asks the tile worker to build now and push to the tile-go server (ADMIN only). */
export async function requestTileBuild(): Promise<TileBuildInfo> {
  const res = await apiFetch(ENDPOINT, { method: "POST" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}
