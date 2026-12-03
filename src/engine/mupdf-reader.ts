import type * as mupdf from 'mupdf';
import type { Box, Extracted, Page, Rect, RGB, Span } from './types';

type Font = { name?:string; family?:string; weight?:string; size?:number };
type RawBox = { x:number; y:number; w:number; h:number } | number[];
type RawLine = { text?:string; bbox?:RawBox; font?:Font; spans?:RawLine[]; chars?:{c?:string}[] };
type RawBlock = { type?:string; lines?:RawLine[] };
type RawText = { blocks?:RawBlock[] };
type Painted = { text:string; color:RGB; points:[number,number][] };
const normalized = (s:string) => s.replace(/\s+/g,'').toLowerCase();
const matrixPoint = (x:number,y:number,m:mupdf.Matrix):[number,number] => [m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
const rect = (value:RawBox|undefined,origin:[number,number]):Rect => {
  if (!value) return [0,0,0,0];
  if (Array.isArray(value)) return [value[0]-origin[0],value[1]-origin[1],value[2]-origin[0],value[3]-origin[1]];
  return [value.x-origin[0],value.y-origin[1],value.x+value.w-origin[0],value.y+value.h-origin[1]];
};
export function toRgb(values:number[]|undefined):RGB {
  if (!values) return null;
  if (values.length===1) {const c=Math.round(values[0]*255);return [c,c,c]}
  if (values.length===3) return values.map(x=>Math.round(x*255)) as [number,number,number];
  if (values.length===4) {const [c,m,y,k]=values;return [c,m,y].map(x=>Math.round(255*(1-x)*(1-k))) as [number,number,number]}
  return null;
}
export function pathBounds(path:mupdf.Path,ctm:mupdf.Matrix,origin:[number,number]):Rect|null {
  const points:[number,number][]=[];
  const add=(x:number,y:number)=>points.push(matrixPoint(x,y,ctm));
  path.walk({moveTo:add,lineTo:add,curveTo:(a,b,c,d,e,f)=>{add(a,b);add(c,d);add(e,f)}});
  if (!points.length) return null;
  return [Math.min(...points.map(p=>p[0]))-origin[0],Math.min(...points.map(p=>p[1]))-origin[1],Math.max(...points.map(p=>p[0]))-origin[0],Math.max(...points.map(p=>p[1]))-origin[1]];
}
export function imageBounds(ctm:mupdf.Matrix,origin:[number,number]):Rect {
  const corners=[[0,0],[1,0],[0,1],[1,1]].map(([x,y])=>matrixPoint(x,y,ctm));
  return [Math.min(...corners.map(p=>p[0]))-origin[0],Math.min(...corners.map(p=>p[1]))-origin[1],Math.max(...corners.map(p=>p[0]))-origin[0],Math.max(...corners.map(p=>p[1]))-origin[1]];
}
function sameRect(a:Rect,b:Rect){return a.every((v,i)=>Math.abs(v-b[i])<2)}
function paintText(text:mupdf.Text,ctm:mupdf.Matrix,color:number[]):Painted {
  let value='';const points:[number,number][]=[];
  text.walk({showGlyph:(_f,m,_g,u)=>{if(u>0&&u<=0x10ffff)value+=String.fromCodePoint(u);points.push(matrixPoint(m[4],m[5],ctm))}});
  return {text:value,color:toRgb(color),points};
}
export function structuredSpans(raw:RawText,origin:[number,number],painted:Painted[]):Span[] {
  const result:Span[]=[];
  for(const block of raw.blocks??[]) for(const line of block.lines??[]) for(const item of line.spans?.length?line.spans:[line]) {
    const text=item.text??item.chars?.map(c=>c.c??'').join('')??'';if(!text.trim())continue;
    const bbox=rect(item.bbox??line.bbox,origin),font=item.font??line.font??{};
    let match=-1,score=-1;
    for(let i=0;i<painted.length;i++){
      const p=painted[i],a=normalized(text),b=normalized(p.text);
      const textScore=a&&b&&(a.includes(b)||b.includes(a))?2:0;
      const pointScore=p.points.some(([x,y])=>x>=bbox[0]+origin[0]-5&&x<=bbox[2]+origin[0]+5&&y>=bbox[1]+origin[1]-8&&y<=bbox[3]+origin[1]+8)?3:0;
      if(textScore+pointScore>score){score=textScore+pointScore;match=i}
    }
    const color=score>0?painted[match].color:null;
    const name=font.name??font.family??'';
    result.push({text,bbox,font:font.weight&&/bold|heavy/i.test(font.weight)?`${name}-Bold`:name,size:font.size??bbox[3]-bbox[1],color,flags:font.weight&&/bold|heavy/i.test(font.weight)?16:0});
  }
  return result;
}
export async function extractBuffer(bytes:Uint8Array):Promise<Extracted> {
  const mupdf=await import('mupdf');
  const document=mupdf.Document.openDocument(bytes,'application/pdf'),pages:Page[]=[];
  try {
    for(let index=0;index<document.countPages();index++){
      const page=document.loadPage(index);
      try {
        const bounds=page.getBounds(),origin:[number,number]=[bounds[0],bounds[1]],boxes:Box[]=[],painted:Painted[]=[],images:Rect[]=[];
        const record=(path:mupdf.Path,ctm:mupdf.Matrix,color:number[],stroke:boolean,width:number)=>{
          const bbox=pathBounds(path,ctm,origin);if(!bbox)return;
          const existing=boxes.find(b=>sameRect(b.bbox,bbox));
          if(existing){if(stroke){existing.stroke=toRgb(color);existing.strokeWidth=width}else existing.fill=toRgb(color)}
          else boxes.push({bbox,fill:stroke?null:toRgb(color),stroke:stroke?toRgb(color):null,strokeWidth:stroke?width:0,type:'path'});
        };
        const device=new mupdf.Device({
          fillPath:(path,_even,ctm,_space,color)=>record(path,ctm,color,false,0),
          strokePath:(path,stroke,ctm,_space,color)=>{const s=stroke as {lineWidth?:number;width?:number};record(path,ctm,color,true,s.lineWidth??s.width??1)},
          fillText:(text,ctm,_space,color)=>painted.push(paintText(text,ctm,color)),
          strokeText:(text,_stroke,ctm,_space,color)=>painted.push(paintText(text,ctm,color)),
          fillImage:(_image,ctm)=>images.push(imageBounds(ctm,origin)),
        });
        try{page.runPageContents(device,mupdf.Matrix.identity)}finally{device.close();device.destroy()}
        const structured=page.toStructuredText('preserve-spans');
        try{const raw=structured.asJSON();const parsed=(typeof raw==='string'?JSON.parse(raw):raw) as RawText;pages.push({number:index+1,width:bounds[2]-bounds[0],height:bounds[3]-bounds[1],spans:structuredSpans(parsed,origin,painted),boxes,images})}
        finally{structured.destroy?.()}
      }finally{page.destroy?.()}
    }
    return {pages};
  }finally{document.destroy?.()}
}
