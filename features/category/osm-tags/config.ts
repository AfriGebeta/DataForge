import type { PageConfig } from "@/features/shared/types";

export const pageConfig = {
  id: "osm-tags",
  label: "Missing OSM Category",
  title: "Missing OSM Category",
  icon: "ti-map-pin-question",
  slug: "osm-tags",
  path: "/category/osm-tags",
  apiEndpoint: "/api/v1/categories/missing-osm-tag",
} satisfies PageConfig;
