import { pageConfig as OsmTagsConfig } from "./osm-tags/config";
import { pageConfig as MappingsConfig } from "./mappings/config";
import { pageConfig as OsmImportConfig } from "./osm-import/config";
import { categoryConfig } from "./config";
import { pageConfig as CategoryStructureConfig } from "./categories/sections/category-structure/config";
import { pageConfig as NewCategoryConfig } from "./categories/sections/add-category-form/config";
import type { FeatureNavGroup } from "@/features/shared/types";

const items = [
  CategoryStructureConfig,
  NewCategoryConfig,
  OsmImportConfig,
  MappingsConfig,
  OsmTagsConfig,
];

export const navGroup: FeatureNavGroup = {
  ...categoryConfig,
  items,
};
