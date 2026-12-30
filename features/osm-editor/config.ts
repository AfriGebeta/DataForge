import type { PageConfig } from "@/features/shared/types";

export const pageConfig = {
  id: "osm-editor",
  label: "Map Editor",
  title: "OSM Map Editor",
  icon: "ti-map-2",
  slug: "osm-editor",
  path: "/osm-editor",
  apiEndpoint: "/api/v1/osm",
} satisfies PageConfig;

export const historyPageConfig = {
  id: "osm-history",
  label: "Edit History",
  title: "OSM Edit History",
  icon: "ti-history",
  slug: "osm-editor/history",
  path: "/osm-editor/history",
  apiEndpoint: "/api/v1/osm/changesets",
} satisfies PageConfig;

export const tasksPageConfig = {
  id: "osm-tasks",
  label: "Edit Tasks",
  title: "Edit Tasks",
  icon: "ti-checklist",
  slug: "osm-editor/tasks",
  path: "/osm-editor/tasks",
  apiEndpoint: "/api/v1/edit-tasks",
} satisfies PageConfig;

export const cleanupPageConfig = {
  id: "building-cleanup",
  label: "Building Cleanup",
  title: "Building Cleanup",
  icon: "ti-building",
  slug: "osm-editor/building-cleanup",
  path: "/osm-editor/building-cleanup",
  apiEndpoint: "/api/v1/building-cleanup",
} satisfies PageConfig;

export const roadWidthsPageConfig = {
  id: "road-widths",
  label: "Road Widths",
  title: "Road Widths",
  icon: "ti-road",
  slug: "osm-editor/road-widths",
  path: "/osm-editor/road-widths",
  apiEndpoint: "/api/v1/road-widths",
} satisfies PageConfig;

export const models3dPageConfig = {
  id: "3d-models",
  label: "3D Models",
  title: "3D Models",
  icon: "ti-building-skyscraper",
  slug: "osm-editor/3d-models",
  path: "/osm-editor/3d-models",
  apiEndpoint: "/api/v1/3d-models",
} satisfies PageConfig;
