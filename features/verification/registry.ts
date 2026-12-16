import type { ComponentType } from 'react';
import VerificationQueuePage from './verification-queue';
import GeographicValidationPage from './geographic-validation';
import UnmatchedCategoriesPage from './unmatched-categories/UnmatchedCategoriesPage';

export const pages = {
  'verification-queue': VerificationQueuePage,
  'geo-validation': GeographicValidationPage,
  'unmatched-categories': UnmatchedCategoriesPage,
} satisfies Record<string, ComponentType>;

export type PageId = keyof typeof pages;
