import { expect, test } from 'bun:test';
import { classify, mapPdf } from '../src/engine/map';
import type { Box, Extracted, Page, Span } from '../src/engine/types';
const purple:[number,number,number]=[105,63,142];
function title(text:string,y:number,type:'topic'|'subtopic',page=1):{box:Box;span:Span}{return {box:{bbox:[36,y,559,y+36],fill:type==='topic'?purple:null,stroke:type==='subtopic'?purple:null,strokeWidth:1,type:'re'},span:{text,bbox:[50,y+8,500,y+26],font:'Arial-Bold',size:15.5,color:type==='topic'?[255,255,255]:purple,flags:16}}}
function makePage(number:number,items:ReturnType<typeof title>[],extra:Span[]=[]):Page{return {number,width:595,height:842,boxes:items.map(x=>x.box),spans:[...items.map(x=>x.span),...extra]}}
test('detecta tópico, subtópico e preserva títulos repetidos',()=>{const p=makePage(1,[title('Atos',160,'topic'),title('Conceito',300,'subtopic'),title('Conceito',500,'subtopic')]);const m=mapPdf({pages:[p]});expect(m.topics.map(t=>t.name)).toEqual(['Atos','Atos : Conceito','Atos : Conceito']);});
test('ignora texto roxo sem caixa e cabeçalho',()=>{const top=title('Cabeçalho',20,'topic');const p=makePage(1,[top],[{...title('Texto roxo',250,'subtopic').span}]);expect(classify(p).candidates).toHaveLength(0)});
test('agrupa spans na mesma caixa',()=>{const t=title('Atos',160,'topic');const p=makePage(1,[t]);p.spans.push({...t.span,text:'Administrativos',bbox:[50,183,500,197]});expect(mapPdf({pages:[p]}).topics[0].title).toBe('Atos Administrativos')});
test('mantém contexto entre páginas e sinaliza órfão',()=>{const m=mapPdf({pages:[makePage(1,[title('Órfão',150,'subtopic'),title('Atos',300,'topic')]),makePage(2,[title('Conceito',170,'subtopic')])]});expect(m.topics[0].needsReview).toBe(true);expect(m.topics[2].parentId).toBe(m.topics[1].id)});
test('compartilha página quando há conteúdo antes do próximo título',()=>{const first=title('Atos',160,'topic'),next=title('Poderes',400,'topic');const body:Span={text:'Conteúdo anterior',bbox:[50,300,400,320],font:'Arial',size:12,color:[0,0,0],flags:0};const m=mapPdf({pages:[makePage(1,[first]),makePage(2,[next],[body])]});expect(m.topics[0].endPage).toBe(2)});
test('encerra na página anterior quando o próximo título inicia no topo útil',()=>{const m=mapPdf({pages:[makePage(1,[title('Atos',160,'topic')]),makePage(2,[title('Poderes',150,'topic')])]});expect(m.topics[0].endPage).toBe(1)});
test('último conteúdo recebe advertência se limite não é confirmado',()=>{const m=mapPdf({pages:[makePage(1,[title('Atos',160,'topic')]),makePage(2,[])]});expect(m.topics[0].needsReview).toBe(true);expect(m.topics[0].endPage).toBe(2)});
test('aceita caixa roxa com fonte Type3 sem metadado de negrito',()=>{const t=title('Atos',120,'topic');t.span.font='Type3 (27 0 R)';t.span.flags=0;const m=mapPdf({pages:[makePage(1,[t])]});expect(m.topics).toHaveLength(1);expect(m.topics[0].needsReview).toBe(true)});
test('reconhece subtítulo roxo entre linhas horizontais e ignora texto roxo solto',()=>{const p=makePage(1,[title('Atos',120,'topic')]);p.boxes.push({bbox:[36,300,559,301],fill:[153,153,153],stroke:null,strokeWidth:0,type:'path'},{bbox:[36,330,559,331],fill:[153,153,153],stroke:null,strokeWidth:0,type:'path'});p.spans.push({text:'Conceito',bbox:[40,307,140,323],font:'Type3 (51 0 R)',size:15,color:[66,49,164],flags:0},{text:'Exemplo solto',bbox:[40,400,150,416],font:'Type3 (51 0 R)',size:15,color:[66,49,164],flags:0});const m=mapPdf({pages:[p]});expect(m.topics.map(t=>t.title)).toEqual(['Atos','Conceito'])});
test('usa apenas o cabeçalho de caixa com explicação como candidato',()=>{const p=makePage(1,[title('Atos',120,'topic')]);p.boxes.push({bbox:[31,300,565,390],fill:null,stroke:[77,62,190],strokeWidth:1,type:'path'});p.spans.push({text:'Vedação Plena',bbox:[37,310,160,327],font:'Type3 (51 0 R)',size:15,color:[66,49,164],flags:0},{text:'Texto explicativo comum',bbox:[37,345,300,360],font:'Type3 (18 0 R)',size:12,color:[0,0,0],flags:0});const m=mapPdf({pages:[p]});expect(m.topics.map(t=>t.title)).toEqual(['Atos','Vedação Plena'])});
test('descarta chamada visual para vídeo antes do título real',()=>{
  const p=makePage(1,[title('Prévia da aula',100,'topic'),title('IPTU',400,'topic')]);
  for(const y of [175,230]) {
    p.spans.push({text:'Para assistir ao vídeo correspondente, acesse o LDI.',bbox:[60,y,500,y+18],font:'Arial',size:11,color:[0,0,0],flags:0});
    p.spans.push({text:'▶',bbox:[45,y,55,y+20],font:'Arial',size:19,color:[0,0,0],flags:0});
  }
  expect(mapPdf({pages:[p]}).topics.map(t=>t.title)).toEqual(['IPTU']);
});
test('linha isolada não cria subtópico',()=>{
  const p=makePage(1,[title('IPTU',100,'topic')]);
  p.boxes.push({bbox:[36,250,559,251],fill:[153,153,153],stroke:null,strokeWidth:0,type:'path'});
  p.spans.push({text:'Contribuintes',bbox:[40,260,180,278],font:'Arial-Bold',size:15,color:[66,49,164],flags:16});
  const result=classify(p);
  expect(result.candidates.map(t=>t.title)).toEqual(['IPTU']);
  expect(result.diagnostics.some(d=>d.text==='Contribuintes'&&d.classification==='review')).toBe(true);
});
test('tópico principal termina na página de início do primeiro subtópico',()=>{
  const pages=[makePage(1,[title('Tributos',120,'topic')]),makePage(2,[title('IPTU',160,'subtopic')]),makePage(3,[])];
  const m=mapPdf({pages});
  expect(m.topics.map(t=>[t.startPage,t.endPage])).toEqual([[1,2],[2,3]]);
  expect(m.topics[1].parentId).toBe(m.topics[0].id);
});
