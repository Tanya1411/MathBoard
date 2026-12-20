'use strict';
// A dedicated worker processes one document, one page at a time. Page pixels stay in memory.
const assets='./vendor/ocr-6.0.0/';
let engine,api,last;
async function initialize(){
 importScripts(assets+'core.js');
 engine=await TesseractCore({TesseractProgress(value){
  const percent=Math.max(0,Math.min(99,Math.round((value-30)*100/70)));
  if(percent>last){last=percent;postMessage({percent})}
 }});
 const languages=['ukr','eng'];
 await Promise.all(languages.map(async lang=>{
  const name=lang+'.traineddata';
  const response=await fetch(assets+name,{credentials:'omit'});
  if(!response.ok)throw Error('language');
  engine.FS.writeFile(name,new Uint8Array(await response.arrayBuffer()));
 }));
 api=new engine.TessBaseAPI();
 if(api.Init(null,languages.join('+'),1)!==0)throw Error('init');
 for(const lang of languages)engine.FS.unlink(lang+'.traineddata');
}
self.onmessage=async({data})=>{
 try{
  if(!api)await initialize();
  last=0;postMessage({percent:0});
  engine.FS.writeFile('/input',new Uint8Array(data));
  try{
   if(api.SetImageFile(1,0)!==0)throw Error('image');
   api.SetSourceResolution(220);
   // Automatic layout for books, single block fallback for short exercises.
   for(const mode of ['3','6']){
    api.SetVariable('tessedit_pageseg_mode',mode);
    if(api.Recognize(null)!==0)throw Error('read');
    const text=api.GetUTF8Text().trim();
    if(text||mode==='6'){
     postMessage({text,confidence:api.MeanTextConf()});
     break;
    }
   }
  }finally{api.Clear();engine.FS.unlink('/input')}
 }catch{postMessage({error:true})}
};
