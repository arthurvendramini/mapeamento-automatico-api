declare module 'mupdf' {
  export type Matrix = [number, number, number, number, number, number];
  export interface Path { walk(visitor: { moveTo?(x:number,y:number):void; lineTo?(x:number,y:number):void; curveTo?(x1:number,y1:number,x2:number,y2:number,x3:number,y3:number):void; closePath?():void }):void }
  export interface Text { walk(visitor: { beginSpan?(font:unknown,matrix:Matrix,wmode:number,bidi:number,dir:number,lang:string):void; showGlyph?(font:unknown,matrix:Matrix,gid:number,unicode:number,v:number,b:number):void; endSpan?():void }):void }
  export interface DeviceCallbacks {
    fillPath?(path:Path,evenOdd:boolean,ctm:Matrix,colorSpace:unknown,color:number[],alpha:number):void;
    strokePath?(path:Path,stroke:unknown,ctm:Matrix,colorSpace:unknown,color:number[],alpha:number):void;
    fillText?(text:Text,ctm:Matrix,colorSpace:unknown,color:number[],alpha:number):void;
    strokeText?(text:Text,stroke:unknown,ctm:Matrix,colorSpace:unknown,color:number[],alpha:number):void;
    fillImage?(image:unknown,ctm:Matrix,alpha:number):void;
  }
  export class Device { constructor(callbacks:DeviceCallbacks); close():void; destroy():void }
  export class Page { getBounds():[number,number,number,number]; toStructuredText(options?:string):{asJSON():unknown;destroy?():void}; runPageContents(device:Device,matrix:Matrix):void; destroy?():void }
  export class Document { static openDocument(bytes:Uint8Array,mime:string):Document; countPages():number; loadPage(index:number):Page; destroy?():void }
  export const Matrix:{identity:Matrix};
}
