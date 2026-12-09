import { apiFetch } from "@/lib/api-fetch";
import { API_BASE_URL } from "@/lib/api-config";

const ENDPOINT = `${API_BASE_URL}/api/v1/building-cleanup`;

export type CandidateStatus = "auto_approved" | "pending" | "approved" | "rejected";

export interface CleanupRun {
  id: number;
  area: string;
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
  autoApproveScore: number;
  note: string;
  status: "review" | "applied";
  appliedAt: string | null;
  appliedByName: string | null;
  createdByName: string | null;
  createdAt: string;
  autoApproved: number;
  pending: number;
  approved: number;
  rejected: number;
}

export interface CleanupCandidate {
  id: number;
  runId: number;
  key: string;
  layer: "flat" | "3d";
  reason: "on_road" | "roundabout";
  score: number;
  details: {
    onMainRoad?: number;
    looksLikeRoad?: number | null;
    inRoundabout?: number;
    areaM2?: number;
    tile?: string;
  };
  lat: number;
  lon: number;
  status: CandidateStatus;
  hasImages: boolean;
  reviewedByName: string | null;
  reviewedAt: string | null;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const b = await res.json();
      if (b?.error) msg = b.error;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export async function listRuns(): Promise<CleanupRun[]> {
  return json(await apiFetch(`${ENDPOINT}/runs`));
}

export async function listCandidates(
  runId: number,
  q: { status?: CandidateStatus[]; reason?: string; layer?: string; sort?: string; limit: number; offset: number },
): Promise<{ items: CleanupCandidate[]; total: number }> {
  const p = new URLSearchParams({ limit: String(q.limit), offset: String(q.offset) });
  if (q.status?.length) p.set("status", q.status.join(","));
  if (q.reason) p.set("reason", q.reason);
  if (q.layer) p.set("layer", q.layer);
  if (q.sort) p.set("sort", q.sort);
  return json(await apiFetch(`${ENDPOINT}/runs/${runId}/candidates?${p}`));
}

export async function reviewCandidates(runId: number, ids: number[], status: "approved" | "rejected" | "pending"): Promise<{ updated: number }> {
  return json(
    await apiFetch(`${ENDPOINT}/runs/${runId}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, status }),
    }),
  );
}

export async function markApplied(runId: number, force = false): Promise<CleanupRun> {
  return json(await apiFetch(`${ENDPOINT}/runs/${runId}/applied${force ? "?force=true" : ""}`, { method: "POST" }));
}

export async function deleteRun(runId: number): Promise<void> {
  await json(await apiFetch(`${ENDPOINT}/runs/${runId}`, { method: "DELETE" }));
}

/** Downloads what applying the run removes from the tiles, as GeoJSON (for the apply script without API access). */
export async function downloadRemovals(runId: number): Promise<void> {
  const res = await apiFetch(`${ENDPOINT}/runs/${runId}/removals.geojson`);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `building-cleanup-${runId}-removals.geojson`;
  a.click();
  URL.revokeObjectURL(url);
}

/** <img> can't send the Authorization header, so the picture route takes the token in the query. */
export function candidateImageUrl(id: number, which: "before" | "after"): string {
  const m = typeof document === "undefined" ? null : document.cookie.match(/(?:^|; )gebeta_token=([^;]*)/);
  return `${ENDPOINT}/candidates/${id}/images/${which}?token=${encodeURIComponent(m ? decodeURIComponent(m[1]) : "")}`;
}
