// Classic, disposable worker. Load only the reader chosen for this file.
'use strict';
const root='./vendor/lesson-files-v1/';
let pageSource;
const fail=message=>{const error=new Error(message);error.userMessage=message;throw error};
const clean=s=>String(s??'').replace(/\[\[MB:/g,'［［MB:').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
function pixels(w,h){
 if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||w>32000||h>32000||w*h>24000000)fail('Завелике зображення. Зменште роздільну здатність і спробуйте ще раз.');
}
function spreadsheet(bytes){
 importScripts(root+'sheet.js');
 const book=XLSX.read(bytes,{type:'array',cellHTML:false,cellStyles:false,bookVBA:false,cellFormula:true,sheetRows:2401});
 const sheets=[];
 let cells=0,chars=0,parts=0;
 const large=()=>fail('Завелика таблиця. Збережіть менший діапазон в окремому файлі.');
 for(const [i,name] of book.SheetNames.entries()){
  if(book.Workbook?.Sheets?.[i]?.Hidden)continue;
  const sheet=book.Sheets[name];
  if(!sheet?.['!ref']||sheet['!type']==='macro')continue;
  const {s,e}=XLSX.utils.decode_range(sheet['!fullref']||sheet['!ref']);
  const n=e.r-s.r+1,m=e.c-s.c+1;
  if(!Number.isSafeInteger(n*m)||n<1||m<1||m>100||e.r>=2400||(cells+=n*m)>20000||(parts+=Math.ceil(n/16))>150)large();
  const rows=[];
  for(let r=s.r;r<=e.r;r++){
   const row=[];
   for(let c=s.c;c<=e.c;c++){
    const cell=sheet[XLSX.utils.encode_cell({r,c})];
    const value=clean(cell?.f?'='+cell.f:cell?.w??cell?.v??'');
    if(value.length>10000||(chars+=value.length)>500000)large();
    row.push(value);
   }
   rows.push(row);
  }
  if(rows.some(row=>row.some(Boolean)))sheets.push({name:clean(name),rows});
 }
 if(!sheets.length)fail('Немає видимих аркушів із даними.');
 return {sheets};
}
function office(bytes,kind){
 importScripts(root+'legacy.js');
 const input=kind==='doc'?Legacy.extractDocContent(bytes):Legacy.extractPptContent(bytes);
 if(input.encrypted)fail('Документ захищено паролем. Виберіть копію без пароля.');
 let chars=0,imageBytes=0;
 const text=p=>{
  const s=clean(p.runs.map(r=>r.text).join(''));
  if((chars+=s.length)>250000)fail('Забагато тексту. Розділіть документ на частини.');
  return s;
 };
 const image=pic=>{
  if((imageBytes+=pic.bytes.length)>24000000)fail('Забагато зображень. Розділіть документ на частини.');
  return pic.bytes.slice();
 };
 if(kind==='ppt'){
  if(input.slides.length>150)fail('У презентації понад 150 слайдів. Розділіть файл.');
  const slides=input.slides.map(slide=>{
   const blocks=[];
   for(const s of slide.shapes){
    if(s.image)blocks.push({bytes:image(s.image),rect:s.rectPt});
    const body=s.paragraphs?.map(text).join('\n');
    const run=s.paragraphs?.[0]?.runs[0];
    if(body?.trim())blocks.push({body,rect:s.rectPt,size:run?.sizePt,bold:!!run?.bold});
    else if(s.autoShape&&s.rectPt){
     const preset=({1:'rect',3:'ellipse',5:'triangle',6:'rtTriangle',20:'line'})[s.autoShape.shapeType];
     if(preset)blocks.push({preset,rect:s.rectPt});
    }
   }
   return blocks;
  });
  return {slides,width:input.slideWidthPt,height:input.slideHeightPt};
 }
 const blocks=[];
 let table=[],row=[],cell=[];
 function flush(){
  if(cell.length)row.push(cell.join('\n'));
  if(row.length)table.push(row);
  if(table.length)blocks.push({rows:table});
  table=[];row=[];cell=[];
 }
 for(const p of input.paragraphs){
  const body=text(p);
  if(p.props.inTable){
   if(p.props.rowEnd){if(row.length)table.push(row);row=[];cell=[]}
   else{cell.push(body);if(p.cellMark){row.push(cell.join('\n'));cell=[]}}
  }else{
   flush();
   if(body.trim())blocks.push({body});
  }
  for(const r of p.runs){
   if(r.picture)blocks.push({bytes:image(r.picture)});
   if(r.shape?.text?.paragraphs)blocks.push({body:r.shape.text.paragraphs.map(text).join('\n')});
  }
 }
 flush();
 return {blocks};
}
async function pageBook(bytes,kind){
 if(kind==='djvu'){
  const lib=await import(root+'djvu_rs.js');
  await lib.default();
  const doc=lib.WasmDocument.from_bytes(bytes);
  pageSource={
   length:doc.page_count(),
   page(index,action,edge){
    const page=doc.page(index);
    try{
     const width=page.width_at(100),height=page.height_at(100);
     if(!width||!height)fail('Не вдалося прочитати сторінку DjVu.');
     if(action==='size')return {width,height};
     if(action==='text')return {text:clean(page.text())};
     const dpi=Math.min(600,Math.max(1,Math.ceil(100*edge/Math.max(width,height))));
     const w=page.width_at(dpi),h=page.height_at(dpi);
     pixels(w,h);
     return {w,h,rgba:page.render(dpi)};
    }finally{page.free()}
   }
  };
 }else{
  importScripts(root+'tiff.js');
  const pages=UTIF.decode(bytes.buffer).filter(p=>p.t256&&p.t257&&!(p.t254?.[0]&1));
  pageSource={
   length:pages.length,
   page(index,action){
    const p=pages[index],w=p.t256[0],h=p.t257[0];
    pixels(w,h);
    const orientation=p.t274?.[0]||1;
    if(action==='size')return orientation>=5?{width:h,height:w}:{width:w,height:h};
    if(action==='text')return {text:''};
    if(![1,2,3,4,5,6,7,8,32773,32809].includes(p.t259?.[0]??1))fail('Цей спосіб стиснення TIFF не підтримується.');
    const copy={...p};
    UTIF.decodeImage(bytes.buffer,copy,pages);
    return {w,h,orientation,rgba:UTIF.toRGBA8(copy)};
   }
  };
 }
 if(!pageSource.length)fail('У документі немає доступних сторінок.');
 return {numPages:pageSource.length};
}
async function read({file,kind,index,action,edge}){
 if(action)return pageSource.page(index,action,edge);
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(kind==='doc'||kind==='ppt')return office(bytes,kind);
 if(kind==='djvu'||kind==='tiff')return pageBook(bytes,kind);
 if(kind==='psd'){
  const header=new DataView(bytes.buffer),w=header.getUint32(18),h=header.getUint32(14);
  pixels(w,h);
  importScripts(root+'psd.js');
  agPsd.initializeCanvas((w,h)=>new OffscreenCanvas(w,h),(w,h)=>new ImageData(w,h));
  const doc=agPsd.readPsd(bytes,{useImageData:true,skipLayerImageData:true,skipThumbnail:true});
  if(!doc.imageData)fail('У PSD немає зведеного зображення. Збережіть файл із максимальною сумісністю.');
  return {w,h,rgba:doc.imageData.data};
 }
 return spreadsheet(bytes);
}
self.onmessage=async({data})=>{
 try{
  const result=await read(data);
  self.postMessage({id:data.id,result},result.rgba?[result.rgba.buffer]:[]);
 }catch(error){
  const reason=/password|encrypt/i.test(error?.message)?'Файл захищено паролем. Виберіть копію без пароля.':'Не вдалося прочитати файл. Перевірте формат і цілісність документа або збережіть його як PDF.';
  self.postMessage({id:data.id,error:error?.userMessage||reason});
 }
};
