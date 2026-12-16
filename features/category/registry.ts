import type { ComponentType } from "react";
import CategoryStructurePage from "./categories/sections/category-structure/CategoryStructurePage";
import CategoryMappingsPage from "./mappings/CategoryMappingsPage";
import MissingOsmTagsPage from "./osm-tags/MissingOsmTagsPage";
import OsmImportPage from "./osm-import/OsmImportPage";
import NewCategoryPage from "./categories/sections/add-category-form/NewCategoryPage";

export const pages = {
  "category-structure": CategoryStructurePage,
  "new-category": NewCategoryPage,
  "osm-import": OsmImportPage,
  "osm-tags": MissingOsmTagsPage,
  "category-mappings": CategoryMappingsPage,
} satisfies Record<string, ComponentType>;

export type PageId = keyof typeof pages;
