// Gets a .glb ready for the map, in the browser, the way the 3D landmarks were done by hand so far
// (GebetaTiles: senior-landmarks-import prep.mjs + entries.py, gltf-transform optimize):
//   1. drop stray parts far from the model, then put the middle of its plot at the origin with its
//      base on the ground (y = 0); the shift moves its map position the same way;
//   2. draw its ground outline (every part of it, plazas included) in metres east/north, which says
//      which plain 3D buildings it stands in for;
//   3. compress it (meshopt, as the SDK loads it) and turn PNG/JPEG pictures into WebP.

import type { Document, Node as GltfNode } from "@gltf-transform/core";

export type Ring = [number, number][];

export interface Prepared {
  glb: Uint8Array;
  /** Ground outline: rings of [east, north] metres around the origin. */
  outline: Ring[];
  /** Metres from the base to the top. */
  height: number;
  /** [east, up, north] metres. */
  sizeM: [number, number, number];
  /** Where the old origin was, in the new frame: add it to an offset given for the old frame. */
  shift: { east: number; north: number; up: number };
  dropped: number;
  bytesIn: number;
}

export interface PrepareOptions {
  /** Centre on the plot and stand on the ground (default true). Off for models that already are. */
  recentre?: boolean;
  /** Meshopt-compress unless it already is (default true). */
  compress?: boolean;
  /** Turn PNG/JPEG pictures into WebP when smaller (default true; browsers only). */
  webp?: boolean;
}

const STRAY_M = 600;

type Mat4 = ArrayLike<number>;

function apply(m: Mat4, x: number, y: number, z: number): [number, number, number] {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

/** Every triangle of the scene in world space, as flat [x0,y0,z0,x1,...] per mesh node. */
function triangles(doc: Document, nodes: GltfNode[]): Float64Array[] {
  const out: Float64Array[] = [];
  const p = [0, 0, 0];
  for (const node of nodes) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue; // triangles only
      const pos = prim.getAttribute("POSITION");
      if (!pos) continue;
      const idx = prim.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      const t = new Float64Array(n * 3);
      for (let i = 0; i < n; i++) {
        pos.getElement(idx ? idx.getScalar(i) : i, p);
        const w = apply(m, p[0], p[1], p[2]);
        t[i * 3] = w[0];
        t[i * 3 + 1] = w[1];
        t[i * 3 + 2] = w[2];
      }
      out.push(t);
    }
  }
  void doc;
  return out;
}

function bounds(tris: Float64Array[]) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const t of tris)
    for (let i = 0; i < t.length; i += 3)
      for (let k = 0; k < 3; k++) {
        if (t[i + k] < min[k]) min[k] = t[i + k];
        if (t[i + k] > max[k]) max[k] = t[i + k];
      }
  return { min, max };
}

/** Mesh nodes whose middle lies more than STRAY_M from the middle of all of them (a part left far away). */
function strays(doc: Document): GltfNode[] {
  const nodes = doc.getRoot().listNodes().filter((n) => n.getMesh());
  if (nodes.length < 3) return [];
  const centres = nodes.map((n) => {
    const b = bounds(triangles(doc, [n]));
    return [(b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2];
  });
  const med = (k: number) => centres.map((c) => c[k]).filter(Number.isFinite).sort((a, b) => a - b)[centres.length >> 1];
  const mx = med(0), mz = med(1);
  return nodes.filter((_, i) => Math.hypot(centres[i][0] - mx, centres[i][1] - mz) > STRAY_M);
}

// ---- ground outline: rasterise every triangle seen from above, then trace the outer edges ----

const CELL = 0.5; // metres
/** Outline points may sit this far off the mesh edge: plenty to tell which buildings it covers. */
const SIMPLIFY_M = 1.0;
const MAX_CELLS = 6_000_000;

/** Outline of triangles (world space, x east, z south) in [east, north] metres. */
export function groundOutline(tris: Float64Array[]): Ring[] {
  const b = bounds(tris);
  if (!Number.isFinite(b.min[0])) return [];
  // east = x, north = -z
  const e0 = b.min[0], n0 = -b.max[2];
  const spanE = b.max[0] - b.min[0], spanN = b.max[2] - b.min[2];
  let cell = CELL;
  while (((spanE / cell + 6) * (spanN / cell + 6)) > MAX_CELLS) cell *= 1.5;
  const W = Math.ceil(spanE / cell) + 6, H = Math.ceil(spanN / cell) + 6;
  const ox = e0 - 3 * cell, oy = n0 - 3 * cell; // grid origin (cell 0,0 lower-left)
  const grid = new Uint8Array(W * H);
  const set = (e: number, n: number) => {
    const i = Math.floor((e - ox) / cell), j = Math.floor((n - oy) / cell);
    if (i >= 0 && j >= 0 && i < W && j < H) grid[j * W + i] = 1;
  };
  const line = (ae: number, an: number, be: number, bn: number) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(be - ae, bn - an) / (cell / 2)));
    for (let s = 0; s <= steps; s++) set(ae + ((be - ae) * s) / steps, an + ((bn - an) * s) / steps);
  };
  for (const t of tris) {
    for (let k = 0; k + 8 < t.length; k += 9) {
      const ax = t[k], an = -t[k + 2], bx = t[k + 3], bn = -t[k + 5], cx = t[k + 6], cn = -t[k + 8];
      // edges first: walls seen from above are lines
      line(ax, an, bx, bn);
      line(bx, bn, cx, cn);
      line(cx, cn, ax, an);
      // then the cells whose middle is inside
      const area = (bx - ax) * (cn - an) - (bn - an) * (cx - ax);
      if (Math.abs(area) < 1e-6) continue;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - ox) / cell));
      const i1 = Math.min(W - 1, Math.floor((Math.max(ax, bx, cx) - ox) / cell));
      const j0 = Math.max(0, Math.floor((Math.min(an, bn, cn) - oy) / cell));
      const j1 = Math.min(H - 1, Math.floor((Math.max(an, bn, cn) - oy) / cell));
      for (let j = j0; j <= j1; j++) {
        const py = oy + (j + 0.5) * cell;
        for (let i = i0; i <= i1; i++) {
          const px = ox + (i + 0.5) * cell;
          const w0 = (bx - ax) * (py - an) - (bn - an) * (px - ax);
          const w1 = (cx - bx) * (py - bn) - (cn - bn) * (px - bx);
          const w2 = (ax - cx) * (py - cn) - (an - cn) * (px - cx);
          if ((w0 >= 0 && w1 >= 0 && w2 >= 0) || (w0 <= 0 && w1 <= 0 && w2 <= 0)) grid[j * W + i] = 1;
        }
      }
    }
  }
  const closed = erode(dilate(grid, W, H), W, H); // fills gaps under ~1 m between parts
  return trace(closed, W, H)
    .map((r) => simplify(r.map(([i, j]) => [ox + i * cell, oy + j * cell] as [number, number]), Math.max(SIMPLIFY_M, cell)))
    .filter((r) => r.length >= 4 && ringArea(r) >= 2)
    .map((r) => r.map(([e, n]) => [Math.round(e * 100) / 100, Math.round(n * 100) / 100] as [number, number]));
}

function dilate(g: Uint8Array, W: number, H: number) {
  const o = new Uint8Array(g.length);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      if (!g[j * W + i]) continue;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const x = i + di, y = j + dj;
          if (x >= 0 && y >= 0 && x < W && y < H) o[y * W + x] = 1;
        }
    }
  return o;
}

function erode(g: Uint8Array, W: number, H: number) {
  const o = new Uint8Array(g.length);
  for (let j = 1; j < H - 1; j++)
    for (let i = 1; i < W - 1; i++) {
      let all = 1;
      for (let dj = -1; dj <= 1 && all; dj++) for (let di = -1; di <= 1; di++) if (!g[(j + dj) * W + i + di]) { all = 0; break; }
      o[j * W + i] = all;
    }
  return o;
}

/**
 * Outer boundaries of the filled cells, as rings of grid corners, counter-clockwise. Holes
 * (courtyards) are left out: the SDK takes each ring as a solid shape.
 */
function trace(g: Uint8Array, W: number, H: number): [number, number][][] {
  const filled = (i: number, j: number) => i >= 0 && j >= 0 && i < W && j < H && g[j * W + i] === 1;
  // Directed boundary edges with the filled cell on the left: key "x,y" of the start corner -> ends.
  const edges = new Map<number, number[]>();
  const K = W + 1;
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const k = y0 * K + x0;
    const list = edges.get(k);
    if (list) list.push(y1 * K + x1);
    else edges.set(k, [y1 * K + x1]);
  };
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      if (!filled(i, j)) continue;
      if (!filled(i, j - 1)) add(i, j, i + 1, j); // bottom, going east
      if (!filled(i + 1, j)) add(i + 1, j, i + 1, j + 1); // right, going north
      if (!filled(i, j + 1)) add(i + 1, j + 1, i, j + 1); // top, going west
      if (!filled(i - 1, j)) add(i, j + 1, i, j); // left, going south
    }
  const rings: [number, number][][] = [];
  for (const [start, ends] of edges) {
    while (ends.length) {
      const ring: [number, number][] = [];
      let from = start, to = ends.pop()!;
      ring.push([from % K, Math.floor(from / K)]);
      for (let guard = 0; to !== start && guard < 10_000_000; guard++) {
        ring.push([to % K, Math.floor(to / K)]);
        const next = edges.get(to);
        if (!next || next.length === 0) break;
        let pick = next.length - 1;
        if (next.length > 1) {
          // Two outlines meet at a corner: keep turning left so each stays one piece.
          const dx = (to % K) - (from % K), dy = Math.floor(to / K) - Math.floor(from / K);
          pick = next.findIndex((n) => {
            const nx = (n % K) - (to % K), ny = Math.floor(n / K) - Math.floor(to / K);
            return dx * ny - dy * nx > 0;
          });
          if (pick < 0) pick = next.length - 1;
        }
        from = to;
        to = next.splice(pick, 1)[0];
      }
      if (to === start && ring.length >= 4 && ringArea(ring) > 0) {
        ring.push(ring[0]);
        rings.push(ring);
      }
    }
  }
  return rings;
}

/** Signed area, counter-clockwise positive. */
export function ringArea(r: [number, number][]): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a / 2;
}

/** Douglas-Peucker on a closed ring (first point = last point). */
function simplify(r: [number, number][], tol: number): [number, number][] {
  if (r.length < 5) return r;
  const keep = new Uint8Array(r.length);
  keep[0] = keep[r.length - 1] = 1;
  // split the closed ring at its farthest point from the start, so both halves are open lines
  let far = 0, best = -1;
  for (let i = 1; i < r.length - 1; i++) {
    const d = Math.hypot(r[i][0] - r[0][0], r[i][1] - r[0][1]);
    if (d > best) { best = d; far = i; }
  }
  keep[far] = 1;
  const stack: [number, number][] = [[0, far], [far, r.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let idx = -1, max = tol;
    const [ax, ay] = r[a], [bx, by] = r[b];
    const len = Math.hypot(bx - ax, by - ay) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - r[i][1]) - (ax - r[i][0]) * (by - ay)) / len;
      if (d > max) { max = d; idx = i; }
    }
    if (idx >= 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return r.filter((_, i) => keep[i]);
}

// ---- pictures ----

async function toWebP(doc: Document): Promise<boolean> {
  if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") return false;
  let changed = false;
  for (const tex of doc.getRoot().listTextures()) {
    const type = tex.getMimeType();
    const image = tex.getImage();
    if (!image || (type !== "image/png" && type !== "image/jpeg")) continue;
    try {
      const bitmap = await createImageBitmap(new Blob([image as BlobPart], { type }));
      const s = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
      const canvas = new OffscreenCanvas(Math.round(bitmap.width * s), Math.round(bitmap.height * s));
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.85 });
      if (blob.type !== "image/webp" || (s === 1 && blob.size >= image.byteLength)) continue;
      tex.setImage(new Uint8Array(await blob.arrayBuffer())).setMimeType("image/webp");
      if (tex.getURI()) tex.setURI(tex.getURI().replace(/\.(png|jpe?g)$/i, ".webp"));
      changed = true;
    } catch {
      // keep the picture as it is
    }
  }
  return changed;
}

// ---- the whole step ----

type IO = { readBinary(b: Uint8Array): Promise<Document>; writeBinary(d: Document): Promise<Uint8Array> };

let ioPromise: Promise<IO> | null = null;

/** A glTF reader/writer that knows meshopt and the other extensions the map uses (browser). */
export function webIO(): Promise<IO> {
  ioPromise ??= (async () => {
    const [{ WebIO }, { ALL_EXTENSIONS }, { MeshoptDecoder, MeshoptEncoder }] = await Promise.all([
      import("@gltf-transform/core"), import("@gltf-transform/extensions"), import("meshoptimizer"),
    ]);
    await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
    return new WebIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder }) as unknown as IO;
  })();
  return ioPromise;
}

export async function prepare(bytes: Uint8Array, options: PrepareOptions = {}, io?: IO): Promise<Prepared> {
  const { recentre = true, compress = true, webp = true } = options;
  io ??= await webIO();
  const doc = await io.readBinary(bytes);
  const { Logger } = await import("@gltf-transform/core");
  doc.setLogger(new Logger(Logger.Verbosity.ERROR));
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene) throw new Error("the model has no scene");

  let dropped = 0;
  const shift = { east: 0, north: 0, up: 0 };
  if (recentre) {
    for (const n of strays(doc)) {
      n.dispose();
      dropped++;
    }
  }
  const sceneNodes = () => root.listNodes();
  let tris = triangles(doc, sceneNodes());
  if (tris.length === 0) throw new Error("the model has no triangles");
  let b = bounds(tris);
  if (recentre) {
    const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, y0 = b.min[1];
    if (Math.abs(cx) > 0.01 || Math.abs(cz) > 0.01 || Math.abs(y0) > 0.01) {
      const wrap = doc.createNode("landmark").setTranslation([-cx, -y0, -cz]);
      for (const child of scene.listChildren()) {
        scene.removeChild(child);
        wrap.addChild(child);
      }
      scene.addChild(wrap);
      tris = triangles(doc, sceneNodes());
      b = bounds(tris);
    }
    // a point given for the old frame is this far from the new origin: east = x, north = -z
    shift.east = cx;
    shift.north = -cz;
    shift.up = y0;
  }
  const outline = groundOutline(tris);
  const sizeM: [number, number, number] = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]]
    .map((v) => Math.round(v * 100) / 100) as [number, number, number];

  if (webp) {
    const changed = await toWebP(doc);
    if (changed) {
      const { EXTTextureWebP } = await import("@gltf-transform/extensions");
      doc.createExtension(EXTTextureWebP).setRequired(true);
    }
  }
  const already = root.listExtensionsUsed().some((e) => e.extensionName === "EXT_meshopt_compression");
  if (compress && !already) {
    const [{ dedup, flatten, join, weld, prune, meshopt }, { MeshoptEncoder }] = await Promise.all([
      import("@gltf-transform/functions"), import("meshoptimizer"),
    ]);
    await doc.transform(dedup(), flatten(), join(), weld(), prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  } else {
    const { prune } = await import("@gltf-transform/functions");
    await doc.transform(prune());
  }
  const glb = await io.writeBinary(doc);
  return { glb, outline, height: sizeM[1], sizeM, shift, dropped, bytesIn: bytes.byteLength };
}
