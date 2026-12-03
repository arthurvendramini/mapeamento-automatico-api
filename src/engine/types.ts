export type RGB = [number, number, number] | null;
export type Rect = [number, number, number, number];
export interface Span { text: string; bbox: Rect; font: string; size: number; color: RGB; flags: number }
export interface Box { bbox: Rect; fill: RGB; stroke: RGB; strokeWidth: number; type: string }
export interface Page { number: number; width: number; height: number; spans: Span[]; boxes: Box[]; images?: Rect[] }
export interface Extracted { pages: Page[] }
export interface Topic { id: string; parentId: string | null; title: string; name: string; type: 'topic' | 'subtopic'; startPage: number; endPage: number; order: number; bbox: Rect; confidence: number; needsReview: boolean; warnings: string[]; source: 'automatic' | 'manual'; reviewed: boolean; excluded?: boolean }
export interface Diagnostic { page: number; bbox: Rect; text: string; classification: string; reasons: string[]; fill: RGB; stroke: RGB; confidence: number }
export interface Mapping { totalPages: number; topics: Topic[]; warnings: string[]; diagnostics: Diagnostic[] }
