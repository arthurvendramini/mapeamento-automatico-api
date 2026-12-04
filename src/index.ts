import { db, load } from './db';
import { listDocuments } from './document-list';
import { isIgnoredForReview } from './engine/review-visibility';
import { addTopic, deleteDocument, enqueue, exportMapping, recover, reviewTopic, saveTopics, topics, upload, type Document, type Processing, type Row } from './service';
import { reviewCategories } from './review-categories';
import { getCase, listCases, recoverChecks, removeCase, selectCases, startAllChecks, startCheck } from './regression/service';

const json = (v: unknown, status = 200) => Response.json(v, { status });
const fail = (message: string, status = 400) => json({ error: { message } }, status);
const uuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(s);
const validPage = (v: unknown) => Number.isInteger(v) && Number(v) > 0;
async function handler(request: Request): Promise<Response> {
  const url = new URL(request.url), s = url.pathname.split('/').filter(Boolean), method = request.method;
  if (url.pathname === '/health') return json({ status: 'ok' });
  if (s[0] !== 'api') return fail('Rota não encontrada', 404);
  try {
    if (s[1] === 'regression' && s[2] === 'check-all' && s.length === 3 && method === 'POST')
      return json(await startAllChecks(), 202);
    if (s[1] === 'regression' && s[2] === 'cases') {
      if (s.length === 3) {
        if (method === 'GET') return json(await listCases());
        if (method === 'POST') {
          const body = await request.json() as { documentIds?: unknown };
          if (!body || !Array.isArray(body.documentIds) || body.documentIds.length < 1 || body.documentIds.length > 100 ||
            body.documentIds.some(id => typeof id !== 'string' || !uuid(id))) return fail('Selecione de 1 a 100 identificadores de PDF válidos');
          return json(await selectCases(body.documentIds), 201);
        }
      }
      if (s[3] && uuid(s[3])) {
        if (s.length === 4 && method === 'GET') return json(await getCase(s[3]));
        if (s.length === 4 && method === 'DELETE') { await removeCase(s[3]); return new Response(null, { status: 204 }); }
        if (s[4] === 'check' && s.length === 5 && method === 'POST') return json(await startCheck(s[3]), 202);
      }
    }
    if (s[1] === 'review-categories' && s.length === 2 && method === 'GET') return json(reviewCategories);
    if (s[1] === 'documents' && s.length === 2) {
      if (method === 'POST') { const file = (await request.formData()).get('file'); if (!(file instanceof File)) return fail('Campo file obrigatório'); return json(await upload(file), 202); }
      if (method === 'GET') return json(await listDocuments());
    }
    if (s[1] === 'documents' && s[2] && uuid(s[2])) {
      const [doc] = await db<Document[]>('ma_documents','GET',`?id=eq.${s[2]}`); if (!doc) return fail('Documento não encontrado',404);
      if (s.length === 3 && method === 'GET') return json(doc);
      if (s.length === 3 && method === 'DELETE') { await deleteDocument(doc); return new Response(null, { status: 204 }); }
      if (s[3] === 'process' && method === 'POST') return json(await enqueue(doc.id),202);
      if (s[3] === 'file' && method === 'GET') { const response = await load(doc.storage_path); if (!response.ok) return fail('PDF indisponível',502); return new Response(response.body,{ headers:{ 'Content-Type':'application/pdf','Content-Disposition':'inline' } }); }
    }
    if (s[1] === 'processings' && s[2] && uuid(s[2])) {
      const id = s[2], [p] = await db<Processing[]>('ma_processings','GET',`?id=eq.${id}`); if (!p) return fail('Processamento não encontrado',404);
      if (s.length === 3 && method === 'GET') return json(p);
      if (s[3] === 'topics') {
        if (method === 'GET') return json((await topics(id)).filter(row => !isIgnoredForReview(row.warnings ?? [])));
        if (method === 'POST') return json(await addTopic(id, await request.json()), 201);
      }
      if (s[3] === 'export' && method === 'GET') { const [doc] = await db<Document[]>('ma_documents','GET',`?id=eq.${p.document_id}`); return json(exportMapping(doc,await topics(id))); }
      if (s[3] === 'diagnostics' && method === 'GET') return json((p as Processing & {diagnostics:unknown}).diagnostics);
    }
    if (s[1] === 'topics' && s[2] && uuid(s[2]) && s[3] === 'review' && method === 'PUT') {
      const input = await request.json() as { status?: unknown; category?: unknown; errorNote?: unknown };
      return json(await reviewTopic(s[2], input.status, input.category, input.errorNote));
    }
    if (s[1] === 'topics' && s[2] && uuid(s[2]) && ['PATCH','DELETE'].includes(method)) {
      const [found] = await db<Row[]>('ma_topics','GET',`?id=eq.${s[2]}`); if (!found) return fail('Tópico não encontrado',404);
      const rows = await topics(found.processing_id);
      if (method === 'DELETE') { if (rows.some(r => r.parent_id === found.id)) return fail('Remova os subtópicos associados primeiro'); await saveTopics(found.processing_id,rows.filter(r => r.id !== found.id)); return new Response(null,{status:204}); }
      const input = await request.json() as Partial<Row>, target = rows.find(r => r.id === found.id)!;
      for (const key of ['title','type','parent_id','start_page','end_page','reviewed'] as const) if (key in input) (target as unknown as Record<string,unknown>)[key] = input[key];
      if (!target.title?.trim() || !['topic','subtopic'].includes(target.type) || !validPage(target.start_page) || !validPage(target.end_page)) return fail('Correção inválida');
      target.title = target.title.trim(); target.source='manual'; target.needs_review=!target.reviewed; await saveTopics(found.processing_id,rows); return json(target);
    }
    return fail('Rota não encontrada',404);
  } catch(e) { console.error(e); return fail(e instanceof Error ? e.message : 'Erro interno'); }
}
if ((Bun.env.HOST ?? '127.0.0.1') !== '127.0.0.1') throw new Error('MVP sem autenticação só pode escutar localmente');
if (import.meta.main) {
  Bun.serve({hostname:'127.0.0.1',port:Number(Bun.env.PORT ?? 3000),fetch:handler});
  void Promise.all([recover(), recoverChecks()]).catch(console.error);
}
export { handler };
