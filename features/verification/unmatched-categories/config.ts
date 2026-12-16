import type { PageConfig } from "@/features/shared/types";

export const pageConfig = {
  id: "unmatched-categories",
  label: "Unmatched Categories",
  title: "Unmatched Categories",
  icon: "ti-category",
  slug: "unmatched-categories",
  path: "/verification/unmatched-categories",
  apiEndpoint: "/api/v1/osm-import/unmatched",
} satisfies PageConfig;
