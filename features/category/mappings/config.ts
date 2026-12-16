import type { PageConfig } from "@/features/shared/types";

export const pageConfig = {
  id: "category-mappings",
  label: "Category Mappings",
  title: "Category Mappings",
  icon: "ti-arrows-exchange",
  slug: "category-mappings",
  path: "/category/mappings",
  apiEndpoint: "/api/v1/categories/aliases",
} satisfies PageConfig;
