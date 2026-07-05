// Shared types used by both client (page.tsx) and server (API routes)
// This file must NOT import any Node.js-only modules

export interface CompareItem<T = any> {
  name: string;
  type: 'table' | 'procedure' | 'function';
  status: 'equal' | 'modified' | 'missing_target' | 'missing_source';
  source?: T;
  target?: T;
  diffDetails?: string;
}
