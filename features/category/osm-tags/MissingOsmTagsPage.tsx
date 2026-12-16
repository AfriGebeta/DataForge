"use client";

import { useCallback, useEffect, useState } from "react";
import { GlassCard } from "@/features/shared/GlassCard";
import { fetchMissingOsmTags, setOsmTag, type MissingOsmTags } from "./api";

const PAGE_SIZE = 50;

/** Categories with no OSM tag: their places are drawn on the map as plain points. */
export default function MissingOsmTagsPage() {
  const [page, setPage] = useState<MissingOsmTags | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setPage(await fetchMissingOsmTags(search, PAGE_SIZE, offset));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the categories.");
    }
  }, [search, offset]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  useEffect(() => {
    const handle = setTimeout(() => {
      setSearch(searchInput.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(handle);
  }, [searchInput]);

  const save = async (id: string, name: string, tag: string) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await setOsmTag(id, tag);
      setFeedback(tag ? `${name} is now ${tag}.` : `${name} marked as having no OSM equivalent.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the tag.");
    } finally {
      setBusy(false);
    }
  };

  const total = page?.total ?? 0;

  return (
    <div className="category-structure-page">
      <div className="page-header">
        <h2>Missing OSM Category</h2>
        <p>
          {page
            ? `${total} categories · ${page.places} places drawn as plain points. Pick the OSM tag for each, such as amenity=clinic.`
            : "Loading…"}
        </p>
      </div>

      {feedback ? <div className="category-feedback">{feedback}</div> : null}
      {error ? <div className="category-inline-error">{error}</div> : null}

      <datalist id="osm-tag-options">
        {page?.tags.map((tag) => <option key={tag} value={tag} />)}
      </datalist>

      <GlassCard flat className="card">
        <div style={{ padding: 16, display: "grid", gap: 10 }}>
          <input
            type="search"
            aria-label="Search categories"
            placeholder="Search by category…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          {page && !page.data.length ? <div>Nothing missing.</div> : null}
          {page?.data.map((c) => (
            <div
              key={c.id}
              style={{
                borderTop: "1px solid var(--surface-3)",
                paddingTop: 10,
                display: "flex",
                gap: 8,
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <span style={{ flex: 1, minWidth: 200 }}>{c.name}</span>
              <span style={{ minWidth: 90 }}>{c.places} places</span>
              <input
                list="osm-tag-options"
                aria-label={`OSM tag for ${c.name}`}
                placeholder="key=value"
                value={picked[c.id] ?? ""}
                onChange={(e) => setPicked((p) => ({ ...p, [c.id]: e.target.value }))}
              />
              <button
                type="button"
                className="btn sm"
                disabled={busy || !picked[c.id]?.trim()}
                onClick={() => void save(c.id, c.name, picked[c.id].trim())}
              >
                Save
              </button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void save(c.id, c.name, "")}>
                No OSM equivalent
              </button>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button
              type="button"
              className="btn sm"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              Previous
            </button>
            <span>{total ? `${offset + 1}–${Math.min(offset + PAGE_SIZE, total)} of ${total}` : ""}</span>
            <button
              type="button"
              className="btn sm"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              Next
            </button>
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
