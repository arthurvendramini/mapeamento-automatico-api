import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, test } from 'bun:test';
import { PDFDocument } from 'mupdf';
import { extractBuffer } from '../src/engine/mupdf-reader';

Bun.env.SUPABASE_URL = 'https://test.supabase.co';
Bun.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
const { checkBlocking } = await import('../src/regression/service');
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

test('reextrai PDF do Storage e registra comparação sem criar processamento', async () => {
  const pdf = new PDFDocument();
  pdf.insertPage(0, pdf.addPage([0, 0, 300, 400], 0, {}, ''));
  const bytes = Uint8Array.from(pdf.saveToBuffer('').asUint8Array());
  const hash = createHash('sha256').update(bytes).digest('hex');
  const row: Record<string, unknown> = {
    id: 'case-id', document_id: 'doc-id', reference: [], reference_revision: 1, check_status: 'never',
  };
  const calls: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url.includes('/storage/v1/object/authenticated/')) return new Response(bytes, { status: 200 });
    if (url.includes('/ma_documents?')) return Response.json([{
      id: 'doc-id', original_name: 'fixture.pdf', storage_path: 'doc-id/fixture.pdf', sha256: hash, page_count: 1,
    }]);
    if (url.includes('/ma_regression_cases?')) {
      if (init?.method === 'PATCH') Object.assign(row, JSON.parse(String(init.body)));
      return Response.json([row]);
    }
    throw new Error(`Consulta inesperada: ${url}`);
  };
  const result = await checkBlocking('case-id', async path => extractBuffer(await readFile(path)));
  expect(result.last_error).toBeNull();
  expect(result.check_status).toBe('passed');
  expect(result.last_result).toMatchObject({ passed: true, expected: [], actual: [], differences: [] });
  expect(calls.some(call => call.includes('/ma_processings'))).toBe(false);
  expect(calls.some(call => call.includes('/storage/v1/object/authenticated/'))).toBe(true);
  row.reference = [{ name: 'Título ausente', type: 'topic', startPage: 1, endPage: 1 }];
  const different = await checkBlocking('case-id', async path => extractBuffer(await readFile(path)));
  expect(different.check_status).toBe('failed');
  expect((different.last_result as { differences: { kind: string }[] }).differences[0].kind).toBe('missing');
});
