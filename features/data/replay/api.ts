import { apiFetch } from "@/lib/api-fetch";
import { API_BASE_URL } from "@/lib/api-config";
import type { ReplayRequest, ReplayResult } from "./types";

// NOTE: PlaceForge has no replay endpoint yet. This is the contract the page
// expects; until it exists, runReplay throws and the page shows the error.
export const API_ENDPOINT = `${API_BASE_URL}/api/v1/replay`;

export async function runReplay(req: ReplayRequest): Promise<ReplayResult> {
  const res = await apiFetch(API_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!res.ok) throw new Error(`Replay failed with status ${res.status}`);
  return res.json();
}

import type { ApplyClusterResponse, DiscoverResponse, ReplaySelection } from "./types";

export async function discoverClusters(body: {
  selection: ReplaySelection;
  limit?: number;
  afterId?: number;
  minScore?: number;
}): Promise<DiscoverResponse> {
  const res = await apiFetch(`${API_ENDPOINT}/clusters`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Cluster scan failed with status ${res.status}`);
  return res.json();
}

/** Rerun one cluster. dryRun defaults to true on the server. */
export async function applyCluster(placeIds: number[], dryRun: boolean): Promise<ApplyClusterResponse> {
  const res = await apiFetch(`${API_ENDPOINT}/clusters/apply`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ placeIds, dryRun }),
  });
  if (!res.ok) throw new Error(`Cluster replay failed with status ${res.status}`);
  return res.json();
}
