import type { PageConfig } from "@/features/shared/types";

export const pageConfig = {
  id: "osm-import",
  label: "Import OSM POIs",
  title: "Import OSM POIs",
  icon: "ti-database-import",
  slug: "osm-import",
  path: "/category/osm-import",
  apiEndpoint: "/api/v1/osm-import",
} satisfies PageConfig;
