import { afterEach, expect, test } from 'bun:test';

Bun.env.SUPABASE_URL = 'https://test.supabase.co';
Bun.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
const { handler } = await import('../src/index');
const { startAllChecks } = await import('../src/regression/service');
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
const caseId = '33333333-3333-4333-8333-333333333333';
const createRequest = (documentIds: string[]) => new Request('http://localhost/api/regression/cases', {
  method: 'POST', body: JSON.stringify({ documentIds }), headers: { 'Content-Type': 'application/json' },
});

test('seleciona vários PDFs corretos e congela o mapeamento revisado', async () => {
  const documents = ids.map((id, index) => ({ id, original_name: `aula-${index + 1}.pdf`, page_count: 12, storage_path: `${id}/aula.pdf`, sha256: 'abc' }));
  const saved: Record<string, unknown>[] = [];
  const calls: { path: string; method: string }[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    calls.push({ path: url.pathname, method });
    if (url.pathname.endsWith('/ma_documents')) return Response.json([documents.find(document => url.searchParams.get('id') === `eq.${document.id}`)]);
    if (url.pathname.endsWith('/ma_processings')) return Response.json([{ id: `processing-${url.searchParams.get('document_id')}`, status: 'completed' }]);
    if (url.pathname.endsWith('/ma_topics')) return Response.json([
      { full_name: 'Atos', type: 'topic', start_page: 2, end_page: 8, review_status: 'correct', excluded: false, warnings: [] },
      { full_name: 'Questões', type: 'topic', start_page: 9, end_page: 12, review_status: 'pending', excluded: true, warnings: ['Seção de questões comentadas ignorada'] },
      { full_name: 'Tópico contextual', type: 'topic', start_page: 2, end_page: 2, review_status: 'pending', excluded: true, warnings: ['Tópico contextual sem conteúdo próprio antes do primeiro subtópico'] },
    ]);
    if (url.pathname.endsWith('/ma_regression_cases')) {
      if (method === 'POST') {
        saved.push(...(JSON.parse(String(init?.body)) as Record<string, unknown>[]).map((row, index) => ({ ...row, id: `${caseId}-${index}`, check_status: 'never' })));
        return Response.json(saved);
      }
      if (url.searchParams.has('select')) return Response.json([]);
      return Response.json(saved);
    }
    throw new Error(`Rota de banco inesperada: ${url.pathname}`);
  };
  const response = await handler(createRequest(ids));
  expect(response.status).toBe(201);
  const cases = await response.json() as { reference: { name: string }[]; reference_revision: number }[];
  expect(cases).toHaveLength(2);
  expect(cases.map(item => item.reference)).toEqual([[{ name: 'Atos', type: 'topic', startPage: 2, endPage: 8 }], [{ name: 'Atos', type: 'topic', startPage: 2, endPage: 8 }]]);
  expect(cases.every(item => item.reference_revision === 1)).toBe(true);
  expect(calls.filter(call => call.path.endsWith('/ma_regression_cases') && call.method === 'POST')).toHaveLength(1);
  expect(calls.some(call => call.path.endsWith('/ma_processings') && call.method !== 'GET')).toBe(false);
});

test('rejeita lote inteiro quando algum PDF tem tópico errado ou pendente', async () => {
  let inserts = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/ma_documents')) return Response.json([{ id: url.searchParams.get('id')?.slice(3), original_name: 'aula.pdf', page_count: 5 }]);
    if (url.pathname.endsWith('/ma_processings')) return Response.json([{ id: 'processing', status: 'completed' }]);
    if (url.pathname.endsWith('/ma_topics')) return Response.json([{ full_name: 'Atos', type: 'topic', start_page: 1, end_page: 5, review_status: 'incorrect', warnings: [] }]);
    if (url.pathname.endsWith('/ma_regression_cases') && init?.method === 'POST') inserts++;
    return Response.json([]);
  };
  const response = await handler(createRequest(ids));
  expect(response.status).toBe(400);
  expect((await response.json()).error.message).toContain('100% revisado e correto');
  expect(inserts).toBe(0);
});

test('rejeita PDFs sem tópicos e não permite editar a referência pela API', async () => {
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/ma_documents')) return Response.json([{ id: ids[0], original_name: 'vazio.pdf', page_count: 1 }]);
    if (url.pathname.endsWith('/ma_processings')) return Response.json([{ id: 'processing', status: 'completed' }]);
    if (url.pathname.endsWith('/ma_topics')) return Response.json([]);
    return Response.json([]);
  };
  expect((await handler(createRequest([ids[0]]))).status).toBe(400);
  expect((await handler(new Request(`http://localhost/api/regression/cases/${caseId}/reference`, { method: 'PUT', body: '{}' }))).status).toBe(404);
});

test('confere tópicos além do limite de mil antes de aceitar o PDF', async () => {
  const offsets: number[] = [];
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/ma_documents')) return Response.json([{ id: ids[0], original_name: 'grande.pdf', page_count: 20 }]);
    if (url.pathname.endsWith('/ma_processings')) return Response.json([{ id: 'processing', status: 'completed' }]);
    if (url.pathname.endsWith('/ma_topics')) {
      const offset = Number(url.searchParams.get('offset'));
      offsets.push(offset);
      return Response.json(Array.from({ length: offset === 0 ? 1000 : 1 }, (_, index) => ({
        full_name: `Título ${offset + index}`, type: 'topic', start_page: 1, end_page: 1,
        review_status: offset === 0 ? 'correct' : 'pending', warnings: [],
      })));
    }
    return Response.json([]);
  };
  expect((await handler(createRequest([ids[0]]))).status).toBe(400);
  expect(offsets).toEqual([0, 1000]);
});

test('validação em lote agenda todos os PDFs disponíveis e ignora os já em execução', async () => {
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/ma_regression_cases')) return Response.json([
      { id: 'case-1', document_id: 'doc-1', reference: [], check_status: 'passed' },
      { id: 'case-2', document_id: 'doc-2', reference: [], check_status: 'failed' },
      { id: 'case-3', document_id: 'doc-3', reference: [], check_status: 'running' },
    ]);
    if (url.pathname.endsWith('/ma_documents')) return Response.json(['doc-1', 'doc-2', 'doc-3'].map(id => ({ id, original_name: `${id}.pdf` })));
    throw new Error(`Consulta inesperada: ${url.pathname}`);
  };
  const scheduled: string[] = [];
  expect(await startAllChecks(async id => { scheduled.push(id); })).toEqual({ total: 3, queued: 2 });
  expect(scheduled).toEqual(['case-1', 'case-2']);
});

test('lista de revisão omite tópico contextual mas mantém seu subtópico', async () => {
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/ma_processings')) return Response.json([{ id: ids[0], status: 'completed' }]);
    if (url.pathname.endsWith('/ma_topics')) return Response.json([
      { id: 'parent', title: 'Simplificada - Despesa Pública', excluded: true, review_status: 'pending', warnings: ['Peso da fonte não verificável; título reconhecido pela caixa e cor', 'Tópico contextual sem conteúdo próprio antes do primeiro subtópico'] },
      { id: 'child', parent_id: 'parent', full_name: 'Simplificada - Despesa Pública : Conceito', excluded: false, review_status: 'pending', warnings: [] },
    ]);
    throw new Error(`Consulta inesperada: ${url.pathname}`);
  };
  const response = await handler(new Request(`http://localhost/api/processings/${ids[0]}/topics`));
  expect(response.status).toBe(200);
  expect((await response.json()).map((row: { id: string }) => row.id)).toEqual(['child']);
});
