import { afterEach, expect, test } from 'bun:test';

Bun.env.SUPABASE_URL = 'https://test.supabase.co';
Bun.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
const { listDocuments } = await import('../src/document-list');
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

test('mostra avaliação do processamento mais recente e conta erros como revisados', async () => {
  const requests: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    requests.push(`${init?.method ?? 'GET'} ${url}`);
    if (url.includes('/ma_documents')) return Response.json([{ id: 'doc-1' }, { id: 'doc-2' }]);
    if (url.includes('/ma_processings')) return Response.json([
      { id: 'new-1', document_id: 'doc-1', status: 'completed' },
      { id: 'old-1', document_id: 'doc-1', status: 'completed' },
      { id: 'new-2', document_id: 'doc-2', status: 'processing' },
      { id: 'old-2', document_id: 'doc-2', status: 'completed' },
    ]);
    if (url.includes('processing_id=in.(new-1)')) return Response.json([
      { processing_id: 'new-1', review_status: 'correct', warnings: [] },
      { processing_id: 'new-1', review_status: 'incorrect', warnings: [] },
      { processing_id: 'new-1', review_status: 'correct', warnings: [] },
      { processing_id: 'new-1', review_status: 'pending', warnings: [] },
      { processing_id: 'new-1', review_status: 'pending', warnings: ['Seção de questões comentadas ignorada'] },
      { processing_id: 'new-1', review_status: 'pending', warnings: ['Peso da fonte não verificável; título reconhecido pela caixa e cor', 'Tópico contextual sem conteúdo próprio antes do primeiro subtópico'] },
    ]);
    return Response.json([]);
  };
  const result = await listDocuments();
  expect(result[0]).toMatchObject({ processing: { id: 'new-1' }, review: { total: 4, reviewed: 3, correct: 2 } });
  expect(result[1]).toMatchObject({ processing: { id: 'new-2' }, review: null });
  expect(requests.filter(request => request.includes('/ma_topics'))).toHaveLength(1);
  expect(requests.every(request => !request.includes('old-1') && !request.includes('old-2'))).toBe(true);
});

test('um processamento sem tópicos não é marcado como revisado', async () => {
  globalThis.fetch = async input => {
    const url = String(input);
    if (url.includes('/ma_documents')) return Response.json([{ id: 'doc-1' }]);
    if (url.includes('/ma_processings')) return Response.json([{ id: 'new-1', document_id: 'doc-1', status: 'completed' }]);
    return Response.json([]);
  };
  expect((await listDocuments())[0].review).toEqual({ total: 0, reviewed: 0, correct: 0 });
});

test('pagina a consulta quando o processamento tem mais de mil tópicos', async () => {
  const pages: number[] = [];
  globalThis.fetch = async input => {
    const url = String(input);
    if (url.includes('/ma_documents')) return Response.json([{ id: 'doc-1' }]);
    if (url.includes('/ma_processings')) return Response.json([{ id: 'new-1', document_id: 'doc-1', status: 'completed' }]);
    const offset = Number(new URL(url).searchParams.get('offset'));
    pages.push(offset);
    return Response.json(Array.from({ length: offset === 0 ? 1000 : 1 }, () => ({ processing_id: 'new-1', review_status: 'correct', warnings: [] })));
  };
  expect((await listDocuments())[0].review).toEqual({ total: 1001, reviewed: 1001, correct: 1001 });
  expect(pages).toEqual([0, 1000]);
});
