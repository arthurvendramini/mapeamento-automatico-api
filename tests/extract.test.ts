import { expect, test } from 'bun:test';
import { imageBounds, pathBounds, structuredSpans, toRgb } from '../src/engine/mupdf-reader';
import type { Path, Matrix } from 'mupdf';

test('converte RGB, cinza e CMYK para RGB de 8 bits', () => {
  expect(toRgb([1, 0, 0])).toEqual([255, 0, 0]);
  expect(toRgb([0.5])).toEqual([128, 128, 128]);
  expect(toRgb([0, 1, 1, 0])).toEqual([255, 0, 0]);
});
test('aplica transformação e origem da página aos desenhos', () => {
  const path = { walk(visitor: { moveTo?: (x:number,y:number)=>void; lineTo?: (x:number,y:number)=>void }) { visitor.moveTo?.(0,0); visitor.lineTo?.(100,30); } } as Path;
  const transform:Matrix=[1,0,0,1,50,70];
  expect(pathBounds(path,transform,[10,20])).toEqual([40,50,140,80]);
});
test('extrai coordenadas da imagem para detectar conteúdo não selecionável', () => {
  const transform:Matrix=[200,0,0,100,50,80];
  expect(imageBounds(transform,[10,20])).toEqual([40,60,240,160]);
});
test('associa cor de texto pintado ao span estruturado', () => {
  const spans=structuredSpans({blocks:[{lines:[{text:'Atos Administrativos',bbox:{x:50,y:100,w:200,h:20},font:{name:'Arial-Bold',size:15}}]}]},[0,0],[{text:'Atos Administrativos',color:[255,255,255],points:[[55,115]]}]);
  expect(spans).toEqual([{text:'Atos Administrativos',bbox:[50,100,250,120],font:'Arial-Bold',size:15,color:[255,255,255],flags:0}]);
});
