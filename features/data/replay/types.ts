/** Which slice of existing places a replay covers. Set exactly one selector. */
export interface ReplaySelection {
  idFrom?: number;
  idTo?: number;
  /** [minLng, minLat, maxLng, maxLat] */
  bbox?: [number, number, number, number];
}

export interface ReplayRequest {
  selection: ReplaySelection;
  /** true = report only, nothing merged. */
  dryRun: boolean;
  /** Places per request (server default 50, max 200). */
  limit?: number;
  /** Resume: only places with id > afterId. */
  afterId?: number;
}

export type ReplayDecision = "auto_merge" | "queue" | "drop";

export interface ReplayPair {
  placeId: number;
  candidateId: number;
  score: number;
  distanceM: number | null;
  decision: ReplayDecision;
  reason: string;
}

export interface ReplayResult {
  checked: number;
  pairs: ReplayPair[];
  merged: number;
  skippedExisting: number;
  errors: number;
  /** Set when more places remain (or the run stopped early). */
  nextAfterId: number | null;
  stopped?: string;
  dryRun: boolean;
}

// ── Cluster replay ───────────────────────────────────────────────

export interface ClusterMember {
  id: number;
  name: string;
  lat: number;
  lng: number;
  placeRank: number;
  displayRank: number;
}

export interface ClusterEdge {
  a: number;
  b: number;
  score: number;
  distanceM: number | null;
  decision: "auto_merge" | "queue";
  reason: string;
}

export interface Cluster {
  id: number;
  members: ClusterMember[];
  edges: ClusterEdge[];
  fullyAuto: boolean;
  autoEdges: number;
  queueEdges: number;
}

export interface DiscoverResponse {
  checked: number;
  clusters: Cluster[];
  skippedExisting: number;
  errors: number;
  nextAfterId: number | null;
  stopped?: string;
}

export interface MergeStep {
  loser: number;
  winner: number;
  score: number;
  distanceM: number | null;
}

export interface ApplyClusterResponse {
  dryRun: boolean;
  merges: MergeStep[];
  merged: number;
  queued: ClusterEdge[];
  remaining: ClusterMember[];
}
