import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { db, load } from '../db';
import { extractPdf } from '../engine/extract';
import { mapPdf } from '../engine/map';
import { exportMapping, topics, type Document, type Processing } from '../service';
import { isIgnoredForReview } from '../engine/review-visibility';
import { compareMappings, validateReference, type Comparison, type ReferenceTopic } from './compare';

export type CheckStatus = 'never' | 'queued' | 'running' | 'passed' | 'failed' | 'error';
export type RegressionCase = {
  id: string;
  document_id: string;
  reference: ReferenceTopic[] | null;
  reference_revision: number;
  reference_updated_at: string | null;
  check_status: CheckStatus;
  check_started_at: string | null;
  checked_at: string | null;
  last_result: Comparison | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};
export type CaseWithDocument = RegressionCase & { document: Document };
const queue: { id: string; revision: number }[] = [];
let running = false;

async function caseRow(id: string): Promise<RegressionCase> {
  const [row] = await db<RegressionCase[]>('ma_regression_cases', 'GET', `?id=eq.${id}`);
  if (!row) throw new Error('Caso de referência não encontrado');
  return row;
}
async function documentRow(id: string): Promise<Document> {
  const [document] = await db<Document[]>('ma_documents', 'GET', `?id=eq.${id}`);
  if (!document) throw new Error('PDF não encontrado');
  return document;
}
export async function listCases(): Promise<CaseWithDocument[]> {
  const [cases, documents] = await Promise.all([
    db<RegressionCase[]>('ma_regression_cases', 'GET', '?order=created_at.desc'),
    db<Document[]>('ma_documents', 'GET', '?select=id,original_name,storage_path,sha256,page_count,created_at,updated_at'),
  ]);
  const byId = new Map(documents.map(document => [document.id, document]));
  return cases.map(item => ({ ...item, document: byId.get(item.document_id)! }));
}
export async function getCase(id: string): Promise<CaseWithDocument> {
  const row = await caseRow(id);
  return { ...row, document: await documentRow(row.document_id) };
}
export async function selectCases(documentIds: string[]): Promise<CaseWithDocument[]> {
  if (!documentIds.length || documentIds.length > 100 || new Set(documentIds).size !== documentIds.length)
    throw new Error('Selecione entre 1 e 100 PDFs diferentes');
  const candidates = await Promise.all(documentIds.map(async documentId => {
    const [document, [latest]] = await Promise.all([
      documentRow(documentId),
      db<Processing[]>('ma_processings', 'GET', `?document_id=eq.${documentId}&order=created_at.desc,id.desc&limit=1`),
    ]);
    if (latest?.status !== 'completed') throw new Error(`PDF sem processamento concluído: ${document.original_name}`);
    const rows = (await topics(latest.id)).filter(row => !isIgnoredForReview(row.warnings ?? []));
    if (!rows.length || rows.some(row => row.review_status !== 'correct'))
      throw new Error(`PDF não está 100% revisado e correto: ${document.original_name}`);
    if (!document.page_count) throw new Error(`Quantidade de páginas indisponível: ${document.original_name}`);
    const reference = validateReference(exportMapping(document, rows).topics, document.page_count);
    return { document, reference };
  }));
  const existing = await db<{ document_id: string }[]>('ma_regression_cases', 'GET',
    `?select=document_id&document_id=in.(${documentIds.join(',')})`);
  if (existing.length) throw new Error('Um dos PDFs já está na suíte de validação');
  const now = new Date().toISOString();
  const saved = await db<RegressionCase[]>('ma_regression_cases', 'POST', '', candidates.map(({ document, reference }) => ({
    document_id: document.id, reference, reference_revision: 1, reference_updated_at: now,
  })));
  const documents = new Map(candidates.map(item => [item.document.id, item.document]));
  return saved.map(row => ({ ...row, document: documents.get(row.document_id)! }));
}
export async function removeCase(id: string): Promise<void> {
  await caseRow(id);
  await db('ma_regression_cases', 'DELETE', `?id=eq.${id}`);
}
async function claim(id: string): Promise<RegressionCase> {
  const row = await caseRow(id);
  if (row.reference === null) throw new Error('Aprove o mapeamento ideal antes de validar');
  const [claimed] = await db<RegressionCase[]>('ma_regression_cases', 'PATCH',
    `?id=eq.${id}&reference_revision=eq.${row.reference_revision}&check_status=not.in.(queued,running)`,
    { check_status: 'queued', check_started_at: null, last_error: null, updated_at: new Date().toISOString() });
  if (!claimed) throw new Error('Validação já em andamento ou referência alterada');
  return claimed;
}
async function evaluate(id: string, revision: number, extractor: typeof extractPdf = extractPdf): Promise<RegressionCase> {
  let directory = '';
  try {
    const [started] = await db<RegressionCase[]>('ma_regression_cases', 'PATCH',
      `?id=eq.${id}&reference_revision=eq.${revision}&check_status=eq.queued`,
      { check_status: 'running', check_started_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    if (!started || started.reference === null) return caseRow(id);
    const document = await documentRow(started.document_id);
    const response = await load(document.storage_path);
    if (!response.ok) throw new Error(`PDF indisponível no Storage (${response.status})`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== document.sha256) throw new Error('O hash do PDF no Storage não corresponde ao documento');
    directory = await mkdtemp(join(tmpdir(), 'ma-regression-'));
    const path = join(directory, 'reference.pdf');
    await writeFile(path, bytes);
    const extracted = await extractor(path, Number(Bun.env.EXTRACTION_TIMEOUT_MS ?? 180000));
    if (extracted.pages.length !== document.page_count) throw new Error('A quantidade de páginas do PDF mudou');
    const mapping = mapPdf(extracted);
    const actual: ReferenceTopic[] = mapping.topics.filter(topic => !topic.excluded)
      .map(topic => ({ name: topic.name, type: topic.type, startPage: topic.startPage, endPage: topic.endPage }));
    const result = compareMappings(started.reference, actual);
    const [saved] = await db<RegressionCase[]>('ma_regression_cases', 'PATCH',
      `?id=eq.${id}&reference_revision=eq.${revision}&check_status=eq.running`,
      { check_status: result.passed ? 'passed' : 'failed', checked_at: new Date().toISOString(), last_result: result, last_error: null, updated_at: new Date().toISOString() });
    return saved ?? caseRow(id);
  } catch (error) {
    const [saved] = await db<RegressionCase[]>('ma_regression_cases', 'PATCH',
      `?id=eq.${id}&reference_revision=eq.${revision}&check_status=in.(queued,running)`,
      { check_status: 'error', checked_at: new Date().toISOString(), last_error: error instanceof Error ? error.message : String(error), updated_at: new Date().toISOString() });
    return saved ?? caseRow(id);
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
  }
}
async function drain() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const item = queue.shift()!;
      await evaluate(item.id, item.revision);
    }
  } finally { running = false; }
}
export async function startCheck(id: string): Promise<RegressionCase> {
  const claimed = await claim(id);
  queue.push({ id, revision: claimed.reference_revision });
  void drain().catch(console.error);
  return claimed;
}
export async function startAllChecks(schedule: (id: string) => Promise<unknown> = startCheck): Promise<{ total: number; queued: number }> {
  const cases = await listCases();
  if (!cases.length) throw new Error('Selecione PDFs para a suíte de validação');
  if (cases.some(item => item.reference === null)) throw new Error('Há PDFs sem referência. Remova-os e selecione-os novamente');
  let queued = 0;
  for (const item of cases) {
    if (item.check_status === 'queued' || item.check_status === 'running') continue;
    await schedule(item.id);
    queued++;
  }
  return { total: cases.length, queued };
}
export async function checkBlocking(id: string, extractor: typeof extractPdf = extractPdf): Promise<RegressionCase> {
  const claimed = await claim(id);
  return evaluate(id, claimed.reference_revision, extractor);
}
export async function recoverChecks(): Promise<void> {
  await db('ma_regression_cases', 'PATCH', '?check_status=in.(queued,running)', {
    check_status: 'error', checked_at: new Date().toISOString(), last_error: 'Validação interrompida pela reinicialização da aplicação', updated_at: new Date().toISOString(),
  });
}
