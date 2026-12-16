import { apiFetch } from "@/lib/api-fetch";
import { API_BASE_URL } from "@/lib/api-config";

const ENDPOINT = `${API_BASE_URL}/api/v1/osm-import`;

export type MapSource = "osm" | "both" | "forge";

export type OsmImportStatus = {
  pending: number;
  imported: number;
  duplicateCheckOk: boolean;
  duplicateCheckError?: string;
  running: boolean;
  /** Records being worked on right now. */
  processing: number;
  job?: {
    id: string;
    status: string;
    total_records: number;
    processed_records: number;
    committed_records: number;
    failed_records: number;
    decision_counts: Record<string, number>;
  };
  mapSource: MapSource;
  rebuildHours: number;
  unmatched: { key: string; term: string; places: number }[];
};

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(url, init);
  if (!res.ok) {
    let message = `Request failed with status ${res.status}`;
    try {
      const body = await res.json();
      if (typeof body?.error === "string") message = body.error;
      else if (body?.error?.message) message = body.error.message;
    } catch {
      // non-JSON body
    }
    throw new Error(message);
  }
  return res.json();
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const fetchOsmImport = () => request<OsmImportStatus>(ENDPOINT);

/** limit 0 = everything not imported yet. */
export const startOsmImport = (limit: number) => request<unknown>(ENDPOINT, json("POST", { limit }));

export const cancelOsmImport = (jobId: string) =>
  request<unknown>(`${API_BASE_URL}/api/v1/ingests/bulk-file/${jobId}/cancel`, { method: "POST" });

export const matchOsmCategory = (term: string, categoryId: string) =>
  request<{ placesUpdated: number }>(`${ENDPOINT}/match`, json("POST", { term, categoryId }));

export const setMapSource = (source: MapSource) =>
  request<unknown>(`${ENDPOINT}/map-source`, json("PUT", { source }));

export type UnmatchedPlace = { id: number; name: string; lat: number; lng: number; visible: boolean };

export const fetchUnmatched = () => request<OsmImportStatus["unmatched"]>(`${ENDPOINT}/unmatched`);

export const fetchUnmatchedPlaces = (key: string) =>
  request<UnmatchedPlace[]>(`${ENDPOINT}/unmatched/places?key=${encodeURIComponent(key)}`);
