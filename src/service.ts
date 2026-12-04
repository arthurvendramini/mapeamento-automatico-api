import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { db, load, removeFile, store } from './db';
import { extractPdf } from './engine/extract';
import { CONTEXT_ONLY_WARNING, mapPdf } from './engine/map';
import { isIgnoredQuestionTopic } from './engine/question-section';
import type { Topic } from './engine/types';
import { reviewCategories, type ReviewCategory } from './review-categories';

export interface Document { id: string; original_name: string; storage_path: string; sha256: string; page_count: number | null; created_at: string; updated_at: string }
export interface Processing { id: string; document_id: string; status: string; warnings: string[]; topic_count: number; subtopic_count: number; started_at: string | null; completed_at: string | null; error_message: string | null; duration_ms: number | null }
export interface Row { id: string; processing_id: string; parent_id: string | null; title: string; full_name: string; type: 'topic' | 'subtopic'; start_page: number; end_page: number; position: number; bbox: number[]; confidence: number; needs_review: boolean; reviewed: boolean; source: 'automatic' | 'manual'; warnings: string[]; review_status: 'pending' | 'correct' | 'incorrect'; error_category: ReviewCategory | null; error_note: string | null; excluded: boolean; parser_missed: boolean }
const maxBytes = Number(Bun.env.MAX_PDF_MB ?? 50) * 1024 * 1024;
const queue: string[] = []; let running = 0;
const concurrency = Math.max(1, Number(Bun.env.MAX_CONCURRENT_PROCESSINGS ?? 1));

export async function upload(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!file.name.toLowerCase().endsWith('.pdf') || bytes.length < 8 || bytes.length > maxBytes || new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw new Error('PDF inválido ou acima do limite');
  const hash = createHash('sha256').update(bytes).digest('hex');
  const id = crypto.randomUUID(), path = `${id}/${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  await store(path, bytes);
  const [document] = await db<Document[]>('ma_documents', 'POST', '', { id, original_name: file.name, storage_path: path, sha256: hash });
  const processing = await enqueue(id);
  return { document, processing };
}
export async function enqueue(documentId: string) {
  const [processing] = await db<Processing[]>('ma_processings', 'POST', '', { document_id: documentId, status: 'pending', algorithm_version: '0.5.0' });
  queue.push(processing.id); void drain();
  return processing;
}
async function drain() {
  while (running < concurrency && queue.length) {
    const id = queue.shift()!; running++;
    void run(id).finally(() => { running--; void drain(); });
  }
}
async function run(id: string) {
  const start = Date.now(); let dir = '';
  try {
    const [processing] = await db<Processing[]>('ma_processings', 'GET', `?id=eq.${id}`);
    if (!processing) throw new Error('Processamento não encontrado');
    const [doc] = await db<Document[]>('ma_documents', 'GET', `?id=eq.${processing.document_id}`);
    await db('ma_processings', 'PATCH', `?id=eq.${id}`, { status: 'processing', started_at: new Date().toISOString() });
    const response = await load(doc.storage_path);
    if (!response.ok) throw new Error('Falha ao baixar PDF');
    const bytes = new Uint8Array(await response.arrayBuffer());
    dir = await mkdtemp(join(tmpdir(), 'ma-pdf-')); const path = join(dir, 'source.pdf'); await writeFile(path, bytes);
    const extracted = await extractPdf(path, Number(Bun.env.EXTRACTION_TIMEOUT_MS ?? 180000));
    const mapping = mapPdf(extracted);
    await db('rpc/ma_complete_processing', 'POST', '', { p_processing_id: id, p_page_count: mapping.totalPages, p_topics: mapping.topics.map(t => ({ id: t.id, parent_id: t.parentId, title: t.title, full_name: t.name, type: t.type, start_page: t.startPage, end_page: t.endPage, position: t.order, bbox: t.bbox, confidence: t.confidence, needs_review: t.needsReview, warnings: t.warnings, excluded: t.excluded ?? false })), p_warnings: mapping.warnings, p_diagnostics: mapping.diagnostics, p_duration_ms: Date.now() - start });
  } catch (error) {
    await db('ma_processings', 'PATCH', `?id=eq.${id}`, { status: 'failed', error_message: String(error), completed_at: new Date().toISOString(), duration_ms: Date.now() - start }).catch(console.error);
  } finally { if (dir) await rm(dir, { recursive: true, force: true }); }
}
export async function recover() {
  if (!Bun.env.SUPABASE_URL) return;
  const stuck = await db<Processing[]>('ma_processings', 'GET', '?status=in.(pending,processing)');
  for (const p of stuck) await db('ma_processings', 'PATCH', `?id=eq.${p.id}`, { status: 'failed', error_message: 'Processamento interrompido por reinicialização', completed_at: new Date().toISOString() });
}
export async function topics(id: string): Promise<Row[]> {
  const rows: Row[] = [];
  while (true) {
    const page = await db<Row[]>('ma_topics', 'GET', `?processing_id=eq.${id}&order=position.asc&limit=1000&offset=${rows.length}`);
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}
export async function addTopic(processingId: string, input: unknown): Promise<Row> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Dados do tópico inválidos');
  const value = input as Record<string, unknown>;
  const title = typeof value.title === 'string' ? value.title.trim() : '';
  const type = value.type;
  const startPage = value.start_page, endPage = value.end_page;
  if (!title || title.length > 500 || (type !== 'topic' && type !== 'subtopic') || !Number.isInteger(startPage) || !Number.isInteger(endPage) || Number(startPage) < 1 || Number(endPage) < Number(startPage)) throw new Error('Título, tipo ou intervalo de páginas inválido');
  const [processing] = await db<Processing[]>('ma_processings', 'GET', `?id=eq.${processingId}`);
  if (!processing || processing.status !== 'completed') throw new Error('Processamento concluído não encontrado');
  const [document] = await db<Document[]>('ma_documents', 'GET', `?id=eq.${processing.document_id}`);
  if (!document || Number(endPage) > (document.page_count ?? 0)) throw new Error('Página excede o PDF');
  const rows = await topics(processingId);
  const parentId = type === 'subtopic' && typeof value.parent_id === 'string' ? value.parent_id : null;
  const parentIndex = rows.findIndex(row => row.id === parentId && row.type === 'topic' && (!row.excluded || row.error_category !== 'video_preview'));
  if (type === 'subtopic' && parentIndex < 0) throw new Error('Selecione um tópico pai válido');
  const prefix = parentIndex >= 0 ? `${rows[parentIndex].title} : ` : '';
  const normalizedTitle = prefix && title.toLocaleLowerCase().startsWith(prefix.toLocaleLowerCase()) ? title.slice(prefix.length).trim() : title;
  if (!normalizedTitle) throw new Error('Informe o nome do subtópico');
  const index = type === 'topic'
    ? rows.findIndex(row => row.start_page > Number(startPage))
    : rows.findIndex((row, i) => i > parentIndex && (row.type === 'topic' || row.start_page > Number(startPage)));
  const insertAt = index < 0 ? rows.length : index;
  const overlapWarning = type === 'topic' && rows.slice(0, insertAt).some(existing => existing.type === 'subtopic' && !existing.excluded && existing.end_page > Number(startPage))
    ? ['Um subtópico anterior termina depois do início deste tópico; revise os intervalos.'] : [];
  const row: Row = {
    id: crypto.randomUUID(), processing_id: processingId, parent_id: parentId, title: normalizedTitle, full_name: '', type,
    start_page: Number(startPage), end_page: Number(endPage), position: insertAt, bbox: [0, 0, 0, 0],
    confidence: 0, needs_review: overlapWarning.length > 0, reviewed: true, source: 'manual', warnings: overlapWarning,
    review_status: 'incorrect', error_category: 'parser_miss',
    error_note: reviewCategories.find(category => category.code === 'parser_miss')!.message,
    excluded: false, parser_missed: true,
  };
  rows.splice(insertAt, 0, row);
  rows.forEach((item, position) => { item.position = position; });
  await saveTopics(processingId, rows);
  return row;
}
export async function reviewTopic(id: string, status: unknown, category: unknown, note: unknown) {
  if (status !== 'correct' && status !== 'incorrect') throw new Error('Avaliação inválida');
  const selected = reviewCategories.find(item => item.code === category);
  if (status === 'incorrect' && !selected) throw new Error('Selecione uma categoria de erro');
  const errorNote = status === 'incorrect' ? (typeof note === 'string' && note.trim() ? note.trim() : selected?.message ?? null) : null;
  if (status === 'incorrect' && (!errorNote || errorNote.length > 5000)) throw new Error('Descreva o erro em até 5000 caracteres');
  const [existing] = await db<Row[]>('ma_topics', 'GET', `?id=eq.${id}`);
  if (!existing) throw new Error('Tópico não encontrado');
  const [row] = await db<Row[]>('ma_topics', 'PATCH', `?id=eq.${id}`, {
    review_status: status, error_category: status === 'incorrect' ? selected!.code : existing.error_category,
    error_note: status === 'incorrect' ? errorNote : existing.error_note, reviewed: true,
    needs_review: status === 'incorrect', excluded: status === 'correct' ? existing.excluded && (isIgnoredQuestionTopic(existing.warnings ?? []) || (existing.warnings ?? []).includes(CONTEXT_ONLY_WARNING)) : existing.excluded || selected?.code === 'video_preview' || selected?.code === 'false_subtopic', updated_at: new Date().toISOString(),
  });
  if (!row) throw new Error('Tópico não encontrado');
  const all = await topics(row.processing_id);
  await db('ma_processings', 'PATCH', `?id=eq.${row.processing_id}`, {
    topic_count: all.filter(t => t.type === 'topic' && !t.excluded).length,
    subtopic_count: all.filter(t => t.type === 'subtopic' && !t.excluded).length,
  });
  return row;
}
export async function deleteDocument(document: Document) {
  const reference = await db<{ id: string }[]>('ma_regression_cases', 'GET', `?document_id=eq.${document.id}&select=id&limit=1`);
  if (reference.length) throw new Error('Remova o PDF da suíte de validação antes de excluí-lo');
  const active = await db<Processing[]>('ma_processings', 'GET', `?document_id=eq.${document.id}&status=in.(pending,processing)&limit=1`);
  if (active.length) throw new Error('Aguarde o processamento terminar antes de excluir o PDF');
  await removeFile(document.storage_path);
  await db('rpc/ma_delete_document', 'POST', '', { p_document_id: document.id });
}
export async function saveTopics(id: string, rows: Row[]) {
  const ids = new Set(rows.map(r => r.id));
  for (const r of rows) {
    if (r.type === 'topic') r.parent_id = null;
    if (r.type === 'subtopic' && (!r.parent_id || !ids.has(r.parent_id) || rows.find(p => p.id === r.parent_id)?.type !== 'topic')) throw new Error('Subtópico precisa de um tópico pai válido');
    if (r.start_page < 1 || r.end_page < r.start_page) throw new Error('Intervalo de páginas inválido');
    const parent = rows.find(p => p.id === r.parent_id);
    if (parent && r.start_page < parent.start_page) throw new Error('Subtópico começa antes do tópico pai');
    r.full_name = parent ? `${parent.title} : ${r.title}` : r.title;
  }
  const [p] = await db<Processing[]>('ma_processings', 'GET', `?id=eq.${id}`);
  const [doc] = await db<Document[]>('ma_documents', 'GET', `?id=eq.${p.document_id}`);
  if (rows.some(r => r.end_page > (doc.page_count ?? 0))) throw new Error('Página excede o PDF');
  await db('rpc/ma_replace_topics', 'POST', '', { p_processing_id: id, p_topics: rows });
}
export function exportMapping(doc: Document, rows: Row[]) { return { document: { name: doc.original_name, totalPages: doc.page_count }, topics: rows.filter(r => !r.excluded).map(r => ({ name: r.full_name, type: r.type, startPage: r.start_page, endPage: r.end_page })) }; }
