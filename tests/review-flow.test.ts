import { afterEach, expect, test } from 'bun:test';
import type { Document, Row } from '../src/service';

Bun.env.SUPABASE_URL = 'https://test.supabase.co';
Bun.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
const { addTopic, reviewTopic, deleteDocument } = await import('../src/service');
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

test('salva avaliação incorreta e sua descrição no tópico', async () => {
  const calls: { url:string; method:string; body:unknown }[] = [];
  globalThis.fetch = async (input, init) => {
    calls.push({ url:String(input), method:init?.method ?? 'GET', body:init?.body ? JSON.parse(String(init.body)) as unknown : null });
    if (String(input).includes('ma_topics?id=')) return Response.json([{ id:'topic-id', processing_id:'processing-id', review_status:'incorrect', error_note:'Página final incorreta' }]);
    if (String(input).includes('ma_topics?processing_id=')) return Response.json([{ type:'subtopic', excluded:false }]);
    return Response.json([]);
  };
  const result = await reviewTopic('topic-id', 'incorrect', 'wrong_end_page', '  Página final incorreta  ');
  expect(result.review_status).toBe('incorrect');
  expect(calls[0].url).toContain('/rest/v1/ma_topics?id=eq.topic-id');
  expect(calls[1].method).toBe('PATCH');
  expect(calls[1].body).toMatchObject({ review_status:'incorrect', error_category:'wrong_end_page', error_note:'Página final incorreta', reviewed:true, needs_review:true, excluded:false });
});

test('exige descrição para avaliação incorreta', async () => {
  expect(reviewTopic('topic-id', 'incorrect', 'other', '   ')).rejects.toThrow('Descreva o erro');
});

test('categoria de falso positivo exclui do mapeamento e usa mensagem padrão', async () => {
  const calls: { url:string; body:unknown }[] = [];
  globalThis.fetch = async (input, init) => {
    calls.push({ url:String(input), body:init?.body ? JSON.parse(String(init.body)) as unknown : null });
    if (String(input).includes('ma_topics?id=')) return Response.json([{ id:'topic-id', processing_id:'processing-id', review_status:'incorrect' }]);
    if (String(input).includes('ma_topics?processing_id=')) return Response.json([{ type:'topic', excluded:true }]);
    return Response.json([]);
  };
  await reviewTopic('topic-id', 'incorrect', 'video_preview', '');
  expect(calls[1].body).toMatchObject({ error_category:'video_preview', error_note:'Bloco de chamada para vídeo identificado como conteúdo.', excluded:true });
  expect(calls.at(-1)?.body).toMatchObject({ topic_count:0, subtopic_count:0 });
});

test('nova avaliação incorreta preserva exclusão contextual já registrada', async () => {
  const calls: unknown[] = [];
  globalThis.fetch = async (input, init) => {
    const url=String(input);
    if (url.includes('ma_topics?id=') && init?.method === 'GET') return Response.json([{ id:'topic-id', processing_id:'processing-id', excluded:true }]);
    if (url.includes('ma_topics?id=')) { calls.push(JSON.parse(String(init?.body)) as unknown); return Response.json([{ id:'topic-id', processing_id:'processing-id', excluded:true }]); }
    if (url.includes('ma_topics?processing_id=')) return Response.json([{ type:'topic', excluded:true }]);
    return Response.json([]);
  };
  await reviewTopic('topic-id','incorrect','other','Tópico sem conteúdo próprio');
  expect(calls[0]).toMatchObject({ excluded:true });
});

test('marcar como correto preserva feedback histórico e falha do parser', async () => {
  let patch: Record<string, unknown> | null = null;
  globalThis.fetch = async (input, init) => {
    const url=String(input);
    if (url.includes('ma_topics?id=') && init?.method === 'GET')
      return Response.json([{ id:'topic-id', processing_id:'processing-id', excluded:false, parser_missed:true, error_category:'parser_miss', error_note:'Conteúdo não reconhecido pelo parser.' }]);
    if (url.includes('ma_topics?id=')) {
      patch=JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json([{ id:'topic-id', processing_id:'processing-id', ...patch, parser_missed:true }]);
    }
    if (url.includes('ma_topics?processing_id=')) return Response.json([{ type:'topic', excluded:false }]);
    return Response.json([]);
  };
  const row=await reviewTopic('topic-id','correct',undefined,undefined);
  expect(patch).toMatchObject({ review_status:'correct', error_category:'parser_miss', error_note:'Conteúdo não reconhecido pelo parser.' });
  expect(row.parser_missed).toBe(true);
});

test('avaliação posterior não reativa seção de questões comentadas ignorada', async () => {
  let patch: Record<string, unknown> | null = null;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes('ma_topics?id=') && init?.method === 'GET')
      return Response.json([{ id:'topic-id', processing_id:'processing-id', excluded:true, warnings:['Seção de questões comentadas ignorada'], error_category:null, error_note:null }]);
    if (url.includes('ma_topics?id=')) {
      patch=JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json([{ id:'topic-id', processing_id:'processing-id', type:'topic', ...patch }]);
    }
    if (url.includes('ma_topics?processing_id=')) return Response.json([{ type:'topic', excluded:true }]);
    return Response.json([]);
  };
  await reviewTopic('topic-id','correct',undefined,undefined);
  expect(patch).toMatchObject({ review_status:'correct', excluded:true });
});

test('avaliar tópico contextual como correto não o recoloca na exportação', async () => {
  let patch: Record<string, unknown> | null = null;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes('ma_topics?id=') && init?.method === 'GET')
      return Response.json([{ id:'topic-id', processing_id:'processing-id', excluded:true, warnings:['Tópico contextual sem conteúdo próprio antes do primeiro subtópico'], error_category:'other', error_note:'Sem conteúdo próprio' }]);
    if (url.includes('ma_topics?id=')) {
      patch=JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json([{ id:'topic-id', processing_id:'processing-id', type:'topic', ...patch }]);
    }
    if (url.includes('ma_topics?processing_id=')) return Response.json([{ type:'topic', excluded:true }]);
    return Response.json([]);
  };
  await reviewTopic('topic-id','correct',undefined,undefined);
  expect(patch).toMatchObject({ review_status:'correct', excluded:true, error_note:'Sem conteúdo próprio' });
});

test('adição manual registra falha do parser e preserva avaliações anteriores', async () => {
  const parent = {
    id:'parent-id', processing_id:'processing-id', parent_id:null, title:'Tributos', full_name:'Tributos',
    type:'topic', start_page:3, end_page:3, position:0, bbox:[0,0,0,0], confidence:1,
    needs_review:false, reviewed:true, source:'automatic', warnings:[], review_status:'correct',
    error_category:null, error_note:null, excluded:false, parser_missed:false,
  } as Row;
  const next = { ...parent, id:'next-id', title:'ITBI', full_name:'Tributos : ITBI', type:'subtopic', parent_id:parent.id, start_page:14, end_page:18, position:1 } as Row;
  let saved: Row[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes('/ma_processings?')) return Response.json([{ id:'processing-id', document_id:'document-id', status:'completed' }]);
    if (url.includes('/ma_documents?')) return Response.json([{ id:'document-id', page_count:32 }]);
    if (url.includes('/ma_topics?')) return Response.json([parent, next]);
    if (url.includes('/rpc/ma_replace_topics')) {
      saved = (JSON.parse(String(init?.body)) as {p_topics: Row[]}).p_topics;
      return Response.json([]);
    }
    return Response.json([]);
  };
  const added = await addTopic('processing-id', { title:'  IPTU  ', type:'subtopic', parent_id:parent.id, start_page:3, end_page:14 });
  expect(added).toMatchObject({ title:'IPTU', full_name:'Tributos : IPTU', parser_missed:true, source:'manual', review_status:'incorrect', error_category:'parser_miss', excluded:false });
  expect(saved.map(row => row.title)).toEqual(['Tributos','IPTU','ITBI']);
  expect(saved[0].review_status).toBe('correct');
  expect(saved[1].error_note).toContain('não identificado automaticamente');
});

test('adição manual rejeita intervalo fora do PDF', async () => {
  globalThis.fetch = async input => {
    if (String(input).includes('/ma_processings?')) return Response.json([{ id:'processing-id', document_id:'document-id', status:'completed' }]);
    return Response.json([{ id:'document-id', page_count:32 }]);
  };
  await expect(addTopic('processing-id', { title:'IPTU', type:'topic', start_page:33, end_page:33 })).rejects.toThrow('Página excede o PDF');
});

test('novo tópico é aceito sem alterar subtópico anterior com intervalo sobreposto', async () => {
  const parent = {
    id:'parent-id', processing_id:'processing-id', parent_id:null, title:'Livros Contábeis E Fiscais', full_name:'Livros Contábeis E Fiscais',
    type:'topic', start_page:3, end_page:3, position:0, bbox:[0,0,0,0], confidence:1,
    needs_review:false, reviewed:true, source:'automatic', warnings:[], review_status:'correct',
    error_category:null, error_note:null, excluded:false, parser_missed:false,
  } as Row;
  const child = { ...parent, id:'child-id', title:'Livro Caixa', type:'subtopic', parent_id:parent.id, start_page:8, end_page:18, position:1 } as Row;
  let saved: Row[] = [];
  globalThis.fetch = async (input, init) => {
    const url=String(input);
    if (url.includes('/ma_processings?')) return Response.json([{ id:'processing-id', document_id:'document-id', status:'completed' }]);
    if (url.includes('/ma_documents?')) return Response.json([{ id:'document-id', page_count:22 }]);
    if (url.includes('/ma_topics?')) return Response.json([parent,child]);
    if (url.includes('/rpc/ma_replace_topics')) { saved=(JSON.parse(String(init?.body)) as {p_topics:Row[]}).p_topics; return Response.json([]); }
    return Response.json([]);
  };
  const added=await addTopic('processing-id',{title:'Novo tópico',type:'topic',start_page:8,end_page:9});
  expect(added.warnings).toContain('Um subtópico anterior termina depois do início deste tópico; revise os intervalos.');
  expect(saved[1].end_page).toBe(18);
  expect(saved[2].parser_missed).toBe(true);
});

test('nome completo digitado para subtópico não duplica o tópico pai', async () => {
  const parent = {
    id:'parent-id', processing_id:'processing-id', parent_id:null, title:'Livros Contábeis E Fiscais', full_name:'Livros Contábeis E Fiscais',
    type:'topic', start_page:3, end_page:3, position:0, bbox:[0,0,0,0], confidence:1,
    needs_review:false, reviewed:true, source:'automatic', warnings:[], review_status:'correct',
    error_category:null, error_note:null, excluded:false, parser_missed:false,
  } as Row;
  globalThis.fetch = async input => {
    const url=String(input);
    if (url.includes('/ma_processings?')) return Response.json([{ id:'processing-id', document_id:'document-id', status:'completed' }]);
    if (url.includes('/ma_documents?')) return Response.json([{ id:'document-id', page_count:22 }]);
    if (url.includes('/ma_topics?')) return Response.json([parent]);
    return Response.json([]);
  };
  const added=await addTopic('processing-id',{title:'Livros Contábeis E Fiscais : Livro Caixa',type:'subtopic',parent_id:parent.id,start_page:8,end_page:9});
  expect(added.title).toBe('Livro Caixa');
  expect(added.full_name).toBe('Livros Contábeis E Fiscais : Livro Caixa');
});

test('exclui arquivo do Storage e registro por transação no banco', async () => {
  const calls: { url:string; method:string; body:string|undefined }[] = [];
  globalThis.fetch = async (input, init) => {
    calls.push({ url:String(input), method:init?.method ?? 'GET', body:typeof init?.body==='string'?init.body:undefined });
    if (String(input).includes('ma_processings')) return Response.json([]);
    if (String(input).includes('/rpc/')) return Response.json('doc/file.pdf');
    return Response.json([]);
  };
  await deleteDocument({ id:'doc', storage_path:'doc/file.pdf' } as Document);
  expect(calls.map(c => c.method)).toEqual(['GET','GET','DELETE','POST']);
  expect(calls[0].url).toContain('ma_regression_cases');
  expect(calls[1].url).toContain('ma_processings');
  expect(calls[2].url).toEndWith('/storage/v1/object/pdfs');
  expect(JSON.parse(calls[2].body!)).toEqual({ prefixes:['doc/file.pdf'] });
  expect(calls[3].url).toEndWith('/rest/v1/rpc/ma_delete_document');
});

test('impede excluir PDF selecionado para a suíte de regressão', async () => {
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return Response.json([{ id: 'reference-id' }]);
  };
  await expect(deleteDocument({ id: 'doc', storage_path: 'doc/file.pdf' } as Document))
    .rejects.toThrow('Remova o PDF da suíte');
  expect(calls).toHaveLength(1);
  expect(calls[0]).toContain('ma_regression_cases');
});
