import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { classify, mapPdf } from '../src/engine/map';
import type { Box, Extracted, Page, Span } from '../src/engine/types';
const purple:[number,number,number]=[105,63,142];
function title(text:string,y:number,type:'topic'|'subtopic',page=1):{box:Box;span:Span}{return {box:{bbox:[36,y,559,y+36],fill:type==='topic'?purple:null,stroke:type==='subtopic'?purple:null,strokeWidth:1,type:'re'},span:{text,bbox:[50,y+8,500,y+26],font:'Arial-Bold',size:15.5,color:type==='topic'?[255,255,255]:purple,flags:16}}}
function makePage(number:number,items:ReturnType<typeof title>[],extra:Span[]=[]):Page{return {number,width:595,height:842,boxes:items.map(x=>x.box),spans:[...items.map(x=>x.span),...extra]}}
test('detecta tópico, subtópico e preserva títulos repetidos',()=>{const p=makePage(1,[title('Atos',160,'topic'),title('Conceito',300,'subtopic'),title('Conceito',500,'subtopic')]);const m=mapPdf({pages:[p]});expect(m.topics.map(t=>t.name)).toEqual(['Atos','Atos : Conceito','Atos : Conceito']);});
test('ignora texto roxo sem caixa e cabeçalho',()=>{const top=title('Cabeçalho',20,'topic');const p=makePage(1,[top],[{...title('Texto roxo',250,'subtopic').span}]);expect(classify(p).candidates).toHaveLength(0)});
test('agrupa spans na mesma caixa',()=>{const t=title('Atos',160,'topic');const p=makePage(1,[t]);p.spans.push({...t.span,text:'Administrativos',bbox:[50,183,500,197]});expect(mapPdf({pages:[p]}).topics[0].title).toBe('Atos Administrativos')});
test('une faixas roxas contíguas que compõem um tópico em duas linhas',()=>{
  const p=makePage(1,[]);
  p.boxes.push({bbox:[32,86,564,115],fill:[66,49,164],stroke:null,strokeWidth:0,type:'path'},
    {bbox:[32,113,564,141],fill:[66,49,164],stroke:null,strokeWidth:0,type:'path'});
  p.spans.push({text:'GARANTIAS E PRIVILÉGIOS DO CRÉDITO',bbox:[86,88,508,112],size:20,font:'Montserrat-Bold',color:[255,255,255],flags:16},
    {text:'TRIBUTÁRIO',bbox:[232,113,361,137],size:20,font:'Montserrat-Bold',color:[255,255,255],flags:16});
  expect(classify(p).candidates.map(t=>t.title)).toEqual(['GARANTIAS E PRIVILÉGIOS DO CRÉDITO TRIBUTÁRIO']);
  expect(classify(p).diagnostics.find(d=>d.text==='TRIBUTÁRIO')?.classification).toBe('discarded');
});
test('reconhece título com iniciais maiores na mesma caixa roxa',()=>{
  const p=makePage(1,[]);
  p.boxes.push({bbox:[32,80,564,108],fill:[66,49,164],stroke:null,strokeWidth:0,type:'path'});
  for(const [text,x1,x2,size] of [['T',207,218,18],['RANSITIVIDADE',219,324,12],['V',329,342,18],['ERBAL',342,386,12]] as [string,number,number,number][])
    p.spans.push({text,bbox:[x1,size===18?82:88,x2,103],size,font:'Montserrat-Bold',color:[255,255,255],flags:16});
  expect(classify(p).candidates.map(t=>t.title)).toEqual(['TRANSITIVIDADE VERBAL']);
});
test('encerra conteúdo teórico antes da faixa de questões com texto preto',()=>{
  const first=makePage(1,[title('Computação em Nuvem',100,'topic'),title('Armazenamento em Nuvem',300,'subtopic')]);
  const second=makePage(2,[]);
  second.boxes.push({bbox:[30,74,565,104],fill:[66,49,164],stroke:null,strokeWidth:0,type:'path'});
  second.spans.push({text:'Q',bbox:[154,81,167,101],size:20,font:'Calibri-Bold',color:[0,0,0],flags:16},
    {text:' UESTÕES ',bbox:[168,84,234,100],size:16,font:'Calibri-Bold',color:[0,0,0],flags:16},
    {text:'C',bbox:[253,81,263,101],size:20,font:'Calibri-Bold',color:[0,0,0],flags:16},
    {text:' OMENTADAS – FGV',bbox:[264,84,430,100],size:16,font:'Calibri-Bold',color:[0,0,0],flags:16});
  const third=makePage(3,[title('Lista de Questões',100,'topic')]);
  const mapping=mapPdf({pages:[first,second,third]});
  expect(mapping.topics.find(t=>t.title==='Armazenamento em Nuvem')?.endPage).toBe(1);
  expect(mapping.topics.some(t=>t.title.includes('COMENTADAS'))).toBe(false);
});
test('exclui lista, gabarito e seus subtópicos sem prolongar a teoria',()=>{
  const pages=[makePage(1,[title('Teoria',100,'topic'),title('Conceito',200,'subtopic')]),
    makePage(2,[title('LISTA DAS QUESTÕES COMPLEMENTARES',100,'topic'),title('Questões Recentes FGV',180,'subtopic')]),
    makePage(3,[title('GABARITO DAS QUESTÕES COMPLEMENTARES',100,'topic')])];
  const mapping=mapPdf({pages});
  expect(mapping.topics.filter(t=>!t.excluded).map(t=>t.title)).toEqual(['Teoria','Conceito']);
  expect(mapping.topics.find(t=>t.title==='Conceito')?.endPage).toBe(1);
  expect(mapping.topics.find(t=>t.title==='Questões Recentes FGV')?.excluded).toBe(true);
});
test('mantém tópico teórico que apenas menciona questões no título',()=>{
  const page=makePage(1,[title('Análise de questões tributárias',100,'topic')]);
  expect(mapPdf({pages:[page]}).topics[0].excluded).not.toBe(true);
});
test('mantém tópicos próximos separados quando as caixas não são contíguas',()=>{
  const p=makePage(1,[title('Primeiro',100,'topic'),title('Segundo',145,'topic')]);
  expect(classify(p).candidates.map(t=>t.title)).toEqual(['Primeiro','Segundo']);
});
test('mantém contexto entre páginas e sinaliza órfão',()=>{const m=mapPdf({pages:[makePage(1,[title('Órfão',150,'subtopic'),title('Atos',300,'topic')]),makePage(2,[title('Conceito',170,'subtopic')])]});expect(m.topics[0].needsReview).toBe(true);expect(m.topics[2].parentId).toBe(m.topics[1].id)});
test('compartilha página quando há conteúdo antes do próximo título',()=>{const first=title('Atos',160,'topic'),next=title('Poderes',400,'topic');const body:Span={text:'Conteúdo anterior',bbox:[50,300,400,320],font:'Arial',size:12,color:[0,0,0],flags:0};const m=mapPdf({pages:[makePage(1,[first]),makePage(2,[next],[body])]});expect(m.topics[0].endPage).toBe(2)});
test('encerra na página anterior quando o próximo título inicia no topo útil',()=>{const m=mapPdf({pages:[makePage(1,[title('Atos',160,'topic')]),makePage(2,[title('Poderes',150,'topic')])]});expect(m.topics[0].endPage).toBe(1)});
test('último conteúdo recebe advertência se limite não é confirmado',()=>{const m=mapPdf({pages:[makePage(1,[title('Atos',160,'topic')]),makePage(2,[])]});expect(m.topics[0].needsReview).toBe(true);expect(m.topics[0].endPage).toBe(2)});
test('aceita caixa roxa com fonte Type3 sem metadado de negrito',()=>{const t=title('Atos',120,'topic');t.span.font='Type3 (27 0 R)';t.span.flags=0;const m=mapPdf({pages:[makePage(1,[t])]});expect(m.topics).toHaveLength(1);expect(m.topics[0].needsReview).toBe(true)});
test('reconhece subtítulo roxo entre linhas horizontais e ignora texto roxo solto',()=>{const p=makePage(1,[title('Atos',120,'topic')]);p.boxes.push({bbox:[36,300,559,301],fill:[153,153,153],stroke:null,strokeWidth:0,type:'path'},{bbox:[36,330,559,331],fill:[153,153,153],stroke:null,strokeWidth:0,type:'path'});p.spans.push({text:'Conceito',bbox:[40,307,140,323],font:'Type3 (51 0 R)',size:15,color:[66,49,164],flags:0},{text:'Exemplo solto',bbox:[40,400,150,416],font:'Type3 (51 0 R)',size:15,color:[66,49,164],flags:0});const m=mapPdf({pages:[p]});expect(m.topics.map(t=>t.title)).toEqual(['Atos','Conceito'])});
test('reconhece texto a menos de dois pontos da linha superior e agrupa subtópico em duas linhas',()=>{
  const p=makePage(1,[title('Tributário',120,'topic')]);
  const color:[number,number,number]=[66,49,164];
  for(const bbox of [[30.264,300,565.44,300.96],[30.264,352,565.44,352.96],[29.304,300.96,30.264,352],[565.44,300.96,566.4,352]] as [number,number,number,number][])
    p.boxes.push({bbox,fill:color,stroke:null,strokeWidth:0,type:'path'});
  p.spans.push({text:'Presunção de fraude à',bbox:[35,302.94,210,321.94],size:16,font:'Montserrat-Medium',color,flags:0},
    {text:'execução fiscal',bbox:[35,325,155,344],size:16,font:'Montserrat-Medium',color,flags:0});
  expect(classify(p).candidates.map(t=>t.title)).toEqual(['Tributário','Presunção de fraude à execução fiscal']);
});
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
test('reconhece tópico em caixa roxa mais estreita',()=>{
  const p=makePage(1,[]);
  p.boxes.push({bbox:[36,114,365,146],fill:purple,stroke:null,strokeWidth:0,type:'path'});
  p.spans.push({text:'Base Legal para Estudo da Contabilidade',bbox:[41,122,359,139],font:'Type3',size:15,color:[250,250,250],flags:0});
  expect(mapPdf({pages:[p]}).topics.map(t=>t.title)).toEqual(['Base Legal para Estudo da Contabilidade']);
});
test('reconhece subtópico em caixa estreita de borda cinza',()=>{
  const p=makePage(1,[title('Base Legal',120,'topic')]);
  const gray:[number,number,number]=[153,153,153];
  for(const bbox of [[36,338,400,339],[36,369,400,370],[36,338,37,370],[399,338,400,370]] as [number,number,number,number][])
    p.boxes.push({bbox,fill:gray,stroke:null,strokeWidth:0,type:'path'});
  p.spans.push({text:'Convergência Internacional da Contabilidade',bbox:[41,345,394,362],font:'Type3',size:15,color:[77,62,190],flags:0});
  expect(mapPdf({pages:[p]}).topics.map(t=>t.title)).toEqual(['Base Legal','Convergência Internacional da Contabilidade']);
});
test('reconhece caixa roxa com título de 13 pontos e mantém texto comum fora',()=>{
  const p=makePage(1,[title('Livros',100,'topic')]);
  const ink:[number,number,number]=[77,62,190];
  for(const bbox of [[36,518,560,519],[36,544,560,545],[36,518,37,545],[559,518,560,545]] as [number,number,number,number][])
    p.boxes.push({bbox,fill:ink,stroke:null,strokeWidth:0,type:'path'});
  p.spans.push({text:'Livro Registro De Inventário',bbox:[40,525,400,538],font:'Type3',size:13,color:ink,flags:0});
  p.spans.push({text:'Texto comum fora da caixa',bbox:[36,560,300,573],font:'Type3',size:12,color:ink,flags:0});
  expect(mapPdf({pages:[p]}).topics.map(t=>t.title)).toEqual(['Livros','Livro Registro De Inventário']);
});
test('descarta título de tabela com contorno escuro e caixas roxas sobrepostas',()=>{
  const p=makePage(1,[title('Legislação',100,'topic'),title('Resoluções',220,'subtopic')]);
  const table=title('RESOLUÇÕES DO SENADO FEDERAL',400,'topic');
  table.box.stroke=[30,30,30];table.box.strokeWidth=.6;
  p.boxes.push(table.box,{bbox:[41,402,554,434],fill:purple,stroke:null,strokeWidth:0,type:'path'});
  p.spans.push({...table.span,bbox:[50,408,520,426]});
  const result=classify(p);
  expect(result.candidates.map(item=>item.title)).toEqual(['Legislação','Resoluções']);
  expect(result.diagnostics.filter(item=>item.text==='RESOLUÇÕES DO SENADO FEDERAL')).toHaveLength(2);
  expect(result.diagnostics.filter(item=>item.text==='RESOLUÇÕES DO SENADO FEDERAL').every(item=>item.classification==='discarded')).toBe(true);
});
test('descarta o cabeçalho da tabela extraído da página 12 da aula 04 real',()=>{
  const page=JSON.parse(readFileSync(new URL('./fixtures/table-header-aula-04-page-12.json',import.meta.url),'utf8')) as Page;
  const result=classify(page);
  expect(result.candidates).toHaveLength(0);
  expect(result.diagnostics.filter(item=>item.text==='RESOLUÇÕES DO SENADO FEDERAL').map(item=>item.classification)).toEqual(['discarded','discarded']);
});
test('reconhece subtópicos com bordas vetoriais de espessura zero na aula 04 real',()=>{
  const pages=JSON.parse(readFileSync(new URL('./fixtures/interpretation-headings-aula-04.json',import.meta.url),'utf8')) as Page[];
  expect(pages.flatMap(page=>classify(page).candidates.map(item=>item.title))).toEqual([
    'INTERPRETAÇÃO DA LEGISLAÇÃO TRIBUTÁRIA',
    'Classificação quanto à fonte',
    'Classificação quanto aos modos',
    'Classificação quanto aos efeitos',
    'Interpretação da Legislação Tributária no CTN',
  ]);
});
test('contorno escuro com grade abaixo descarta tabela sem caixa roxa duplicada',()=>{
  const p=makePage(1,[title('Legislação',100,'topic')]);
  const table=title('TABELA',400,'topic');
  table.box.stroke=[20,20,20];table.box.strokeWidth=.5;
  p.boxes.push(table.box,{bbox:[36,475,559,476],fill:[20,20,20],stroke:null,strokeWidth:0,type:'path'});
  p.spans.push(table.span);
  expect(classify(p).candidates.map(item=>item.title)).toEqual(['Legislação']);
});
test('detecta contorno preto desenhado como preenchimento atrás da célula roxa',()=>{
  const p=makePage(1,[title('Legislação',100,'topic')]);
  const table=title('RESOLUÇÕES DO SENADO FEDERAL',400,'topic');
  p.boxes.push({bbox:[35,399,560,437],fill:[20,20,20],stroke:null,strokeWidth:0,type:'path'},table.box,
    {bbox:[41,402,554,434],fill:purple,stroke:null,strokeWidth:0,type:'path'});
  p.spans.push(table.span);
  expect(classify(p).candidates.map(item=>item.title)).toEqual(['Legislação']);
});
test('mantém título verdadeiro com linha escura distante e deduplica caixas roxas coincidentes',()=>{
  const p=makePage(1,[title('Legislação',100,'topic')]);
  const heading=title('Resoluções',400,'topic');
  p.boxes.push(heading.box,{bbox:[41,402,554,434],fill:purple,stroke:null,strokeWidth:0,type:'path'},
    {bbox:[100,470,300,471],fill:[20,20,20],stroke:null,strokeWidth:0,type:'path'});
  p.spans.push(heading.span);
  expect(classify(p).candidates.map(item=>item.title)).toEqual(['Legislação','Resoluções']);
});
test('contorno fino isolado não basta para descartar um tópico',()=>{
  const heading=title('Atos Administrativos',160,'topic');
  heading.box.stroke=[20,20,20];heading.box.strokeWidth=.5;
  expect(classify(makePage(1,[heading])).candidates.map(item=>item.title)).toEqual(['Atos Administrativos']);
});
test('título de tabela descartado não encerra o subtópico anterior',()=>{
  const first=makePage(1,[title('Legislação',100,'topic'),title('Resoluções',220,'subtopic')]);
  const table=title('RESOLUÇÕES DO SENADO FEDERAL',140,'topic');
  table.box.stroke=[20,20,20];table.box.strokeWidth=.5;
  const second=makePage(2,[]);
  second.boxes.push(table.box,{bbox:[41,142,554,166],fill:purple,stroke:null,strokeWidth:0,type:'path'});
  second.spans.push({...table.span,bbox:[50,148,520,162]});
  const third=makePage(3,[title('Decretos Legislativos',71,'subtopic')]);
  const mapping=mapPdf({pages:[first,second,third]});
  expect(mapping.topics.map(item=>[item.title,item.endPage])).toEqual([['Legislação',1],['Resoluções',2],['Decretos Legislativos',3]]);
});
test('imagem antes do título preserva a página compartilhada',()=>{
  const p1=makePage(1,[title('Teoria',100,'topic'),title('Materialística',200,'subtopic')]);
  const p2=makePage(2,[title('Patrimonialista',300,'subtopic')]);
  p2.images=[[100,80,400,220]];
  expect(mapPdf({pages:[p1,p2]}).topics.find(t=>t.title==='Materialística')?.endPage).toBe(2);
});
test('cabeçalho que repete o próximo título não prolonga o conteúdo anterior',()=>{
  const p1=makePage(1,[title('Técnicas',100,'topic'),title('Análise',200,'subtopic')]);
  const p2=makePage(2,[title('Base Legal',160,'topic')],[{text:'Base Legal - Teoria',bbox:[30,70,300,90],font:'Type3',size:19,color:[37,38,51],flags:0}]);
  expect(mapPdf({pages:[p1,p2]}).topics.find(t=>t.title==='Análise')?.endPage).toBe(1);
});
test('tópico sem conteúdo próprio permanece como contexto e sai da exportação',()=>{
  const p=makePage(1,[title('Funções',100,'topic'),title('Razonetes',148,'subtopic')]);
  const m=mapPdf({pages:[p]});
  expect(m.topics[0].excluded).toBe(true);
  expect(m.topics[1].parentId).toBe(m.topics[0].id);
  expect(m.topics[1].name).toBe('Funções : Razonetes');
  p.spans.push({text:'Conteúdo próprio',bbox:[50,138,200,145],font:'Arial',size:12,color:[0,0,0],flags:0});
  expect(mapPdf({pages:[p]}).topics[0].excluded).not.toBe(true);
});
test('ignora seção de questões comentadas e subtópicos, mas mantém seções posteriores',()=>{
  const pages=[
    makePage(1,[title('Teoria',100,'topic'),title('Conceito',200,'subtopic')]),
    makePage(2,[title('Questões Comentadas - VUNESP',160,'topic'),title('Regra de Três',196,'subtopic')]),
    makePage(3,[title('Anexo Teórico',160,'topic'),title('Exemplo',260,'subtopic')]),
  ];
  const mapping=mapPdf({pages});
  expect(mapping.topics.map(t=>[t.title,Boolean(t.excluded)])).toEqual([
    ['Teoria',false],['Conceito',false],['Questões Comentadas - VUNESP',true],
    ['Regra de Três',true],['Anexo Teórico',false],['Exemplo',false],
  ]);
  expect(mapping.topics[1].endPage).toBe(1);
  expect(mapping.diagnostics.filter(d=>d.classification==='discarded').map(d=>d.text)).toContain('Regra de Três');
});
test('ignora variações sem acento e títulos de apoio às questões, mas não menções no corpo',()=>{
  const p=makePage(1,[
    title('Contabilidade',100,'topic'),
    title('Tabela de apoio para Questões de Concurso Comentadas',220,'subtopic'),
    title('Resumo',340,'subtopic'),
  ],[{text:'As questões comentadas aparecem ao final da aula.',bbox:[50,180,460,195],font:'Arial',size:12,color:[0,0,0],flags:0}]);
  const mapping=mapPdf({pages:[p]});
  expect(mapping.topics.map(t=>Boolean(t.excluded))).toEqual([false,true,false]);
  expect(mapping.topics[2].name).toBe('Contabilidade : Resumo');
});
test('mantém subtópico posterior sob tópico anterior ao ignorar cabeçalho de questões',()=>{
  const pages=Array.from({length:16},(_,index)=>makePage(index+1,[]));
  pages[2]=makePage(3,[title('Regra de Três',169,'topic'),title('Regra de Três Simples',366,'subtopic')]);
  pages[6]=makePage(7,[title('Questões Comentadas - Vunesp',497,'topic'),title('Regra de Três Simples',533,'subtopic')]);
  pages[13]=makePage(14,[title('Regra de Três Composta',699,'subtopic')]);
  pages[15]=makePage(16,[title('Questões Comentadas - Vunesp',500,'topic'),title('Regra de Três Composta',536,'subtopic')]);
  const mapping=mapPdf({pages});
  expect(mapping.topics.filter(t=>!t.excluded).map(t=>t.name)).toEqual([
    'Regra de Três','Regra de Três : Regra de Três Simples','Regra de Três : Regra de Três Composta',
  ]);
  const parent=mapping.topics[0], composed=mapping.topics[4];
  expect(composed.parentId).toBe(parent.id);
  expect(parent.endPage).toBe(3);
  expect(composed.startPage).toBe(14);
});
test('não ignora subtópico quando há conteúdo entre ele e o cabeçalho de questões',()=>{
  const body:Span={text:'Conteúdo entre os títulos',bbox:[50,198,300,206],font:'Arial',size:12,color:[0,0,0],flags:0};
  const pages=[makePage(1,[title('Regra de Três',100,'topic')]),makePage(2,[title('Questões Comentadas',160,'topic'),title('Regra de Três Composta',210,'subtopic')],[body])];
  const mapping=mapPdf({pages});
  expect(mapping.topics.map(t=>Boolean(t.excluded))).toEqual([false,true,false]);
  expect(mapping.topics[2].name).toBe('Regra de Três : Regra de Três Composta');
});
test('subseções de questões posteriores não prolongam o tópico teórico anterior',()=>{
  const pages=[
    makePage(1,[title('Integração',100,'topic')]),
    makePage(2,[title('Questões Complementares Comentadas',100,'topic'),title('Questões Recentes FGV',140,'subtopic')]),
    makePage(3,[title('Questões Recentes Complementares',200,'subtopic')]),
  ];
  const mapping=mapPdf({pages});
  expect(mapping.topics[0].endPage).toBe(1);
  expect(mapping.topics.slice(1).every(item=>item.excluded)).toBe(true);
  expect(mapping.topics[3].parentId).toBe(mapping.topics[1].id);
});
test('ignora tópico contextual quando as caixas do pai e do primeiro subtópico se sobrepõem levemente',()=>{
  const mapping=mapPdf({pages:[makePage(1,[title('Operações Básicas',115,'topic'),title('Operações Fundamentais',150,'subtopic')])]});
  expect(mapping.topics[0].excluded).toBe(true);
  expect(mapping.topics[1].excluded).not.toBe(true);
  expect(mapping.topics[1].name).toBe('Operações Básicas : Operações Fundamentais');
});
test('ignora subtópico colado à caixa de questões na página seguinte',()=>{
  const pages=[
    makePage(1,[title('Operações Básicas',110,'topic'),title('Questões Comentadas',753,'topic')]),
    makePage(2,[title('Expressões Numéricas',65,'subtopic')]),
    makePage(3,[title('Expressões Algébricas',220,'subtopic')]),
  ];
  const mapping=mapPdf({pages});
  expect(mapping.topics.map(t=>Boolean(t.excluded))).toEqual([false,true,true,false]);
  expect(mapping.topics[3].name).toBe('Operações Básicas : Expressões Algébricas');
});
test('mantém subtópico da página seguinte quando há conteúdo entre os títulos',()=>{
  const body:Span={text:'Texto antes do subtópico',bbox:[40,52,300,62],font:'Arial',size:11,color:[0,0,0],flags:0};
  const pages=[
    makePage(1,[title('Operações Básicas',110,'topic'),title('Questões Comentadas',753,'topic')]),
    makePage(2,[title('Expressões Numéricas',65,'subtopic')],[body]),
  ];
  const mapping=mapPdf({pages});
  expect(mapping.topics[2].excluded).not.toBe(true);
  expect(mapping.topics[2].name).toBe('Operações Básicas : Expressões Numéricas');
});
