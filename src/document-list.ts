import { db } from './db';
import type { Document, Processing, Row } from './service';
import { isIgnoredForReview } from './engine/review-visibility';

type ReviewRow = Pick<Row, 'processing_id' | 'review_status' | 'warnings'>;

export async function reviewCounts(ids: string[]) {
  const counts = new Map(ids.map(id => [id, { total: 0, reviewed: 0, correct: 0 }]));
  for (let start = 0; start < ids.length; start += 50) {
    const group = ids.slice(start, start + 50);
    let offset = 0;
    while (true) {
      const rows = await db<ReviewRow[]>('ma_topics', 'GET',
        `?select=processing_id,review_status,warnings&processing_id=in.(${group.join(',')})&order=processing_id.asc,id.asc&limit=1000&offset=${offset}`);
      for (const row of rows) {
        if (isIgnoredForReview(row.warnings ?? [])) continue;
        const count = counts.get(row.processing_id);
        if (!count) continue;
        count.total++;
        if (row.review_status !== 'pending') count.reviewed++;
        if (row.review_status === 'correct') count.correct++;
      }
      if (rows.length < 1000) break;
      offset += rows.length;
    }
  }
  return counts;
}

export async function listDocuments() {
  const [documents, processings] = await Promise.all([
    db<Document[]>('ma_documents', 'GET', '?order=created_at.desc'),
    db<Processing[]>('ma_processings', 'GET', '?order=created_at.desc,id.desc'),
  ]);
  const latest = new Map<string, Processing>();
  for (const processing of processings) {
    if (!latest.has(processing.document_id)) latest.set(processing.document_id, processing);
  }
  const counts = await reviewCounts([...latest.values()].filter(processing => processing.status === 'completed').map(processing => processing.id));
  return documents.map(document => {
    const processing = latest.get(document.id) ?? null;
    if (processing?.status !== 'completed') return { ...document, processing, review: null };
    return { ...document, processing, review: counts.get(processing.id)! };
  });
}
