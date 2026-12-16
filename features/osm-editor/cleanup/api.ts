import { apiFetch } from "@/lib/api-fetch";
import { API_BASE_URL } from "@/lib/api-config";

const ENDPOINT = `${API_BASE_URL}/api/v1/building-cleanup`;

export type CandidateStatus = "auto_approved" | "pending" | "approved" | "rejected";
/** What applying the run did to a building ("" = not applied yet). */
export type CandidateResult = "" | "deleted" | "changed" | "gone" | "in_relation" | "failed" | "left_out";

export interface CleanupRun {
  id: number;
  area: string;
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
  autoApproveScore: number;
  note: string;
  /** editor: the buildings are map editor ways, deleted in a changeset. merged: they are footprints of
   *  the merged building data the tiles are built from (not in the map editor); applying puts them on
   *  the list the tile builds leave out. */
  source: "editor" | "merged";
  status: "review" | "applying" | "applied";
  /** Map editor changesets the deletions went into. */
  changesetIds: number[];
  /** Last sign of life of the apply, while applying. */
  applyingAt: string | null;
  /** Applying, but no sign of life for 10 minutes: the apply died. Applying again carries on. */
  stale: boolean;
  appliedAt: string | null;
  appliedByName: string | null;
  createdByName: string | null;
  createdAt: string;
  autoApproved: number;
  pending: number;
  approved: number;
  rejected: number;
  deleted: number;
  /** Merged run: on the list the tile builds leave out. */
  leftOut: number;
  /** Approved, but not deleted when applying (edited since the scan, already gone, in a relation). */
  skipped: number;
}

export interface CleanupCandidate {
  id: number;
  runId: number;
  key: string;
  /** The building's way in the map editor, and its version when scanned (null in a merged run). */
  osmWayId: number | null;
  osmVersion: number | null;
  reason: "on_road" | "roundabout";
  score: number;
  details: {
    onMainRoad?: number;
    looksLikeRoad?: number | null;
    inRoundabout?: number;
    areaM2?: number;
    tags?: Record<string, string>;
    /** Tags (name, address, amenity, ...) that show someone mapped it on purpose. */
    mappedOnPurpose?: string[];
    /** Merged run: the building's height in the data, metres. */
    heightM?: number;
  };
  lat: number;
  lon: number;
  status: CandidateStatus;
  result: CandidateResult;
  changesetId: number | null;
  hasImages: boolean;
  reviewedByName: string | null;
  reviewedAt: string | null;
  /** The reviewer this building was given to (null: anyone may review it). */
  assignedToId: string | null;
  assignedToName: string | null;
}

/** How far one reviewer is in a run (workerId null: buildings not given to anyone). */
export interface PersonProgress {
  workerId: string | null;
  workerName: string | null;
  pending: number;
  approved: number;
  rejected: number;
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
  q: { status?: CandidateStatus[]; reason?: string; result?: string; assigned?: string; sort?: string; limit: number; offset: number },
): Promise<{ items: CleanupCandidate[]; total: number }> {
  const p = new URLSearchParams({ limit: String(q.limit), offset: String(q.offset) });
  if (q.status?.length) p.set("status", q.status.join(","));
  if (q.reason) p.set("reason", q.reason);
  if (q.result) p.set("result", q.result);
  if (q.assigned) p.set("assigned", q.assigned);
  if (q.sort) p.set("sort", q.sort);
  return json(await apiFetch(`${ENDPOINT}/runs/${runId}/candidates?${p}`));
}

export async function reviewCandidates(runId: number, ids: number[], status: "approved" | "rejected" | "pending"): Promise<{ updated: number; notYours?: number }> {
  return json(
    await apiFetch(`${ENDPOINT}/runs/${runId}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, status }),
    }),
  );
}

/**
 * Deletes the approved buildings in the map editor: opens a changeset, deletes each one only if nobody
 * edited it since the scan, closes the changeset. force = go ahead while some still wait for review
 * (those are not deleted).
 */
export async function applyRun(runId: number, force = false): Promise<CleanupRun> {
  return json(await apiFetch(`${ENDPOINT}/runs/${runId}/apply${force ? "?force=true" : ""}`, { method: "POST" }));
}

/** Divide the buildings waiting for review equally between people, each a compact area (admin). */
export async function assignRun(runId: number, workerIds: string[], onlyUnassigned: boolean): Promise<{ total: number; perWorker: Record<string, number> }> {
  return json(
    await apiFetch(`${ENDPOINT}/runs/${runId}/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workerIds, onlyUnassigned }),
    }),
  );
}

/** Take back the buildings still waiting for review (everyone's, or one person's), so anyone may review them (admin). */
export async function unassignRun(runId: number, workerId = ""): Promise<{ unassigned: number }> {
  return json(
    await apiFetch(`${ENDPOINT}/runs/${runId}/unassign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workerId }),
    }),
  );
}

export async function runPeople(runId: number): Promise<PersonProgress[]> {
  return json(await apiFetch(`${ENDPOINT}/runs/${runId}/people`));
}

export async function deleteRun(runId: number): Promise<void> {
  await json(await apiFetch(`${ENDPOINT}/runs/${runId}`, { method: "DELETE" }));
}

/** <img> can't send the Authorization header, so the picture route takes the token in the query. */
export function candidateImageUrl(id: number, which: "before" | "after"): string {
  const m = typeof document === "undefined" ? null : document.cookie.match(/(?:^|; )gebeta_token=([^;]*)/);
  return `${ENDPOINT}/candidates/${id}/images/${which}?token=${encodeURIComponent(m ? decodeURIComponent(m[1]) : "")}`;
}
