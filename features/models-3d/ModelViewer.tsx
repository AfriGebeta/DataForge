"use client";

// A small 3D look at a model before it goes on the map: turn it with the mouse. The red arrow points
// north, as the map will show it (the model's -Z), so a wrongly turned model is easy to spot.

import { useEffect, useRef, useState } from "react";
import type { Material, Mesh, Texture } from "three";

export default function ModelViewer({ glb, bearing = 0 }: { glb: ArrayBuffer | Uint8Array | null; bearing?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef<(deg: number) => void>(() => {});
  const reset = useRef<() => void>(() => {});
  const refitNext = useRef<() => void>(() => {});
  const [big, setBig] = useState(false);

  useEffect(() => {
    if (!big) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { refitNext.current(); setBig(false); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [big]);

  useEffect(() => {
    const el = host.current;
    if (!el || !glb) return;
    let disposed = false;
    let cleanup = () => {};
    setError(null);
    (async () => {
      const THREE = await import("three");
      const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
      const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
      const { MeshoptDecoder } = await import("three/examples/jsm/libs/meshopt_decoder.module.js");
      if (disposed) return;
      const w = el.clientWidth || 320, h = el.clientHeight || 240;
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
      renderer.setSize(w, h);
      el.appendChild(renderer.domElement);
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xdde8ff, 0x6b6151, 1.6));
      const sun = new THREE.DirectionalLight(0xffffff, 2.2);
      sun.position.set(-60, 120, 80);
      scene.add(sun);
      const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 20000);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;

      const holder = new THREE.Group();
      scene.add(holder);
      const bytes = glb instanceof Uint8Array ? glb.slice().buffer : glb.slice(0);
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      let gltf;
      try {
        gltf = await loader.parseAsync(bytes, "");
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        renderer.dispose();
        el.removeChild(renderer.domElement);
        return;
      }
      if (disposed) return;
      holder.add(gltf.scene);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const size = box.getSize(new THREE.Vector3());
      const span = Math.max(size.x, size.z, size.y, 1);
      const grid = new THREE.GridHelper(Math.ceil((span * 1.6) / 10) * 10, Math.ceil((span * 1.6) / 10), 0x888888, 0x444444);
      (grid.material as Material).transparent = true;
      (grid.material as Material).opacity = 0.35;
      scene.add(grid);
      const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0.2, 0), span * 0.75, 0xe11d48, span * 0.08, span * 0.05);
      scene.add(arrow);
      // fit the whole model (tall towers too) from a three-quarter view, for the viewer's current shape
      const centre = box.getCenter(new THREE.Vector3());
      const radius = Math.max(size.length() / 2, 1);
      reset.current = () => {
        const vFov = (camera.fov * Math.PI) / 180;
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
        const dist = (radius / Math.sin(Math.min(vFov, hFov) / 2)) * 1.05;
        const dir = new THREE.Vector3(0.6, 0.45, 0.75).normalize();
        controls.target.copy(centre);
        camera.position.copy(centre).addScaledVector(dir, dist);
        camera.updateProjectionMatrix();
        controls.update();
      };
      reset.current();
      turn.current = (deg) => { holder.rotation.y = (-deg * Math.PI) / 180; };
      turn.current(bearing);

      let raf = 0;
      let refit = false;
      refitNext.current = () => { refit = true; };
      const loop = () => {
        controls.update();
        renderer.render(scene, camera);
        raf = requestAnimationFrame(loop);
      };
      loop();
      const ro = new ResizeObserver(() => {
        const W = el.clientWidth, H = el.clientHeight;
        if (!W || !H) return;
        renderer.setSize(W, H);
        camera.aspect = W / H;
        camera.updateProjectionMatrix();
        if (refit) { refit = false; reset.current(); }
      });
      ro.observe(el);
      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        controls.dispose();
        scene.traverse((o) => {
          const mesh = o as Mesh;
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
          for (const m of mats) {
            for (const v of Object.values(m)) if (v instanceof THREE.Texture) (v as Texture).dispose();
            m.dispose();
          }
        });
        renderer.dispose();
        if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
      };
    })();
    return () => {
      disposed = true;
      turn.current = () => {};
      reset.current = () => {};
      refitNext.current = () => {};
      cleanup();
    };
    // the bearing is applied below without reloading
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glb]);

  useEffect(() => turn.current(bearing), [bearing]);

  const btn = "rounded-md border border-[color:var(--border)] bg-[color:var(--surface)]/90 px-2 py-1 text-[11px] text-[color:var(--text)] hover:bg-[color:var(--surface)]";
  return (
    <>
      {big && <div className="fixed inset-0 z-[1999] bg-black/60" onClick={() => { refitNext.current(); setBig(false); }} />}
      <div
        className={
          big
            ? "fixed inset-4 z-[2000] overflow-hidden rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-2)] shadow-2xl md:inset-10"
            : "relative h-full w-full overflow-hidden rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-2)]"
        }
      >
        <div ref={host} className="h-full w-full" />
        {!glb && <div className="absolute inset-0 flex items-center justify-center text-[11px] text-[color:var(--text-muted)]">Loading model…</div>}
        {error && <div className="absolute inset-0 flex items-center justify-center p-3 text-center text-[11px] text-red-400">Could not show it: {error}</div>}
        {glb && !error && (
          <div className="absolute right-2 top-2 flex gap-1.5">
            <button type="button" className={btn} onClick={() => reset.current()} title="Back to the starting view">
              <i className="ti ti-focus-centered" /> Reset view
            </button>
            <button type="button" className={btn} onClick={() => { refitNext.current(); setBig((b) => !b); }} title={big ? "Close (Esc)" : "See it bigger"}>
              <i className={big ? "ti ti-minimize" : "ti ti-maximize"} /> {big ? "Close" : "Expand"}
            </button>
          </div>
        )}
        <div className="pointer-events-none absolute bottom-1.5 left-2 text-[10px] text-[color:var(--text-muted)]">
          red arrow = north · drag to turn · scroll to zoom · right-drag to move{big ? " · Esc to close" : ""}
        </div>
      </div>
    </>
  );
}
