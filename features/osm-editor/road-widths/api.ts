import { apiFetch } from "@/lib/api-fetch";
import { API_BASE_URL } from "@/lib/api-config";

const ENDPOINT = `${API_BASE_URL}/api/v1/road-widths`;

export type RoadStatus = "unreviewed" | "verified" | "corrected";
export type RoadSource = "measured" | "estimated" | "none";

export interface RoadPiece {
  id: string;
  osmWayId: number | null;
  name: string;
  highway: string;
  direction: string;
  seenBothWays: boolean;
  coords: [number, number][]; // [lon, lat]
  source: RoadSource;
  confidence: string;
  imagesUsed: number;
  imagesTried: number;
  origWidthM: number | null;
  origLanes: number | null;
  widthM: number | null;
  lanes: number | null;
  status: RoadStatus;
  note: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  assignedToId: string | null;
  assignedToName: string | null;
  /** Width and lanes written on the road itself in the map editor; null = not there. */
  mapWidth?: string | null;
  mapLanes?: string | null;
}

/** "yes" = the road on the Forge map already has a width, "no" = it does not, "" = both. */
export type Mapped = "" | "yes" | "no";

export interface RoadFilter {
  bbox?: [number, number, number, number]; // minLon,minLat,maxLon,maxLat
  sources?: string[];
  statuses?: string[];
  highways?: string[];
  mapped?: Mapped;
  q?: string;
  /** "" = anyone, "me", "unassigned", or an admin user id. */
  assigned?: string;
  limit?: number;
}

export interface WorkRow {
  workerId: string | null;
  workerName: string | null;
  total: number;
  done: number;
}

export interface SummaryCount {
  source: RoadSource;
  status: RoadStatus;
  count: number;
}

async function json<T>(res: Response): Promise<T> {
  // Only a failed (non-2xx) response may have an unreadable body. A cancelled request must throw
  // (AbortError), never come back as an empty object that the page would treat as data.
  const body = res.ok ? await res.json() : await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((typeof body?.error === "string" ? body.error : body?.error?.message) || `Request failed (${res.status})`);
  return body as T;
}

export async function listRoads(f: RoadFilter, signal?: AbortSignal) {
  const q = new URLSearchParams({ limit: String(f.limit ?? 6000) });
  if (f.bbox) q.set("bbox", f.bbox.join(","));
  if (f.sources?.length) q.set("source", f.sources.join(","));
  if (f.statuses?.length) q.set("status", f.statuses.join(","));
  if (f.highways?.length) q.set("highway", f.highways.join(","));
  if (f.mapped) q.set("mapped", f.mapped);
  if (f.q) q.set("q", f.q);
  if (f.assigned) q.set("assigned", f.assigned);
  return json<{ data: RoadPiece[]; total: number }>(await apiFetch(`${ENDPOINT}?${q}`, { signal }));
}

/** Over all pieces: how many are on a road that has a width on the Forge map, and how many are not. */
export interface MappedCounts {
  yesPieces: number;
  yesRoads: number;
  noPieces: number;
  noRoads: number;
}

export async function fetchSummary() {
  return json<{ counts: SummaryCount[]; highways: string[]; work: WorkRow[]; mapped?: MappedCounts }>(await apiFetch(`${ENDPOINT}/summary`));
}

export interface SaveBody {
  widthM: number | null;
  lanes: number | null;
  status: RoadStatus;
  note: string;
  wholeWay: boolean;
}

export async function saveRoad(id: string, body: SaveBody) {
  return json<{ segment: RoadPiece; changed: number }>(
    await apiFetch(`${ENDPOINT}/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  );
}

export async function resetRoad(id: string) {
  return json<{ segment: RoadPiece }>(await apiFetch(`${ENDPOINT}/${encodeURIComponent(id)}/reset`, { method: "POST" }));
}

export async function verifyMany(ids: string[]) {
  return json<{ changed: number }>(
    await apiFetch(`${ENDPOINT}/bulk`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, status: "verified" }) }),
  );
}

/** Give many pieces the same width and/or lanes. A value left out stays as it is on each piece. */
export async function correctMany(ids: string[], v: { widthM: number | null; lanes: number | null; note: string }) {
  const body: Record<string, unknown> = { ids };
  if (v.widthM != null) body.widthM = v.widthM;
  if (v.lanes != null) body.lanes = v.lanes;
  if (v.note.trim()) body.note = v.note.trim();
  return json<{ changed: number }>(
    await apiFetch(`${ENDPOINT}/bulk`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  );
}

// The export route needs the auth header, so fetch it and hand the browser a blob.
export async function downloadExport(format: "csv" | "geojson") {
  const res = await apiFetch(`${ENDPOINT}/export?format=${format}`);
  if (!res.ok) throw new Error(`Export failed (${res.status})`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `road_widths.${format}`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Which pieces to hand out: the same filters as the map, optionally limited to an area. */
export interface Selection {
  source?: string[];
  status?: string[];
  highway?: string[];
  mapped?: Mapped;
  bbox?: [number, number, number, number];
  q?: string;
}

export async function assignRoads(sel: Selection, workerIds: string[], onlyUnassigned: boolean) {
  return json<{ total: number; perWorker: Record<string, number> }>(
    await apiFetch(`${ENDPOINT}/assign`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...sel, workerIds, onlyUnassigned }) }),
  );
}

export async function unassignRoads(sel: Selection, workerId = "") {
  return json<{ unassigned: number }>(
    await apiFetch(`${ENDPOINT}/unassign`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...sel, workerId }) }),
  );
}
