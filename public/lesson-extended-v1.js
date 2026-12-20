// Optional lesson readers. No files are posted to a server.
const aborted=()=>new DOMException('Скасовано','AbortError');
function reader(){
 const worker=new Worker('./lesson-reader-v1.js');
 const pending=new Map();
 let serial=0,closed=false;
 function close(reason=aborted()){
  closed=true;worker.terminate();
  for(const request of pending.values()){clearTimeout(request.timer);request.reject(reason)}
  pending.clear();
 }
 worker.onerror=e=>{e.preventDefault();close(Error('Не вдалося запустити модуль читання. Оновіть сторінку й повторіть спробу.'))};
 worker.onmessage=({data})=>{
  const request=pending.get(data.id);
  if(!request)return;
  pending.delete(data.id);clearTimeout(request.timer);
  if(data.error)request.reject(Error(data.error));else request.resolve(data.result);
 };
 function request(data){
  if(closed)return Promise.reject(aborted());
  return new Promise((resolve,reject)=>{
   const id=++serial;
   const timer=setTimeout(()=>close(Error('Читання триває надто довго. Збережіть менший файл і повторіть спробу.')),45000);
   pending.set(id,{resolve,reject,timer});
   worker.postMessage({...data,id});
  });
 }
 return {request,close};
}
async function readOnce(file,kind,signal){
 signal?.throwIfAborted();
 const job=reader(),stop=()=>job.close();
 signal?.addEventListener('abort',stop,{once:true});
 try{return await job.request({file,kind})}
 finally{signal?.removeEventListener('abort',stop);stop()}
}
function bitmap({w,h,rgba}){
 if(!w||!h||w*h>24000000||rgba?.length!==4*w*h)throw Error('Не вдалося прочитати зображення.');
 const canvas=document.createElement('canvas');
 canvas.width=w;canvas.height=h;
 canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer,rgba.byteOffset,rgba.length),w,h),0,0);
 return canvas;
}
export async function composite(file){
 const canvas=bitmap(await readOnce(file,'psd'));
 try{
  return await new Promise((ok,no)=>canvas.toBlob(blob=>blob?ok(blob):no(Error('Не вдалося прочитати PSD.')),'image/png'));
 }finally{canvas.width=canvas.height=1}
}
// Same page interface for PDF, scanned books and single-page selections.
// Keep one decoder for the lifetime of the dialog and render only requested pages.
export function scannedBook(file,kind){
 const job=reader();
 const promise=job.request({file,kind}).then(({numPages})=>({
  numPages,
  async getPage(n){
   const call=(action,edge)=>job.request({action,index:n-1,edge});
   const {width,height}=await call('size');
   return {
    getViewport:({scale})=>({width:width*scale,height:height*scale}),
    async getTextContent(){
     const {text}=await call('text');
     return {items:text?[{str:text,hasEOL:true}]:[]};
    },
    render({canvasContext:ctx,viewport}){
     let cancelled=false;
     const promise=call('render',Math.ceil(Math.max(viewport.width,viewport.height))).then(data=>{
      if(cancelled)throw aborted();
      const original=bitmap(data),w=viewport.width,h=viewport.height;
      ctx.save();
      try{
       ctx.fillStyle='#fff';ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
       const orientations=[[1,0,0,1,0,0],[-1,0,0,1,1,0],[-1,0,0,-1,1,1],[1,0,0,-1,0,1],
        [0,1,1,0,0,0],[0,1,-1,0,1,0],[0,-1,-1,0,1,1],[0,-1,1,0,0,1]];
       ctx.scale(w,h);ctx.transform(...(orientations[data.orientation-1]||orientations[0]));
       ctx.drawImage(original,0,0,1,1);
      }finally{ctx.restore();original.width=original.height=1}
     });
     return {promise,cancel(){cancelled=true}};
    },
    cleanup(){}
   };
  }
 }));
 return {promise,async destroy(){job.close();await promise.catch(()=>{})}};
}
const safeText=s=>String(s??'').replace(/\[\[MB:/g,'［［MB:');
function sourceText(bytes){
 const data=new Uint8Array(bytes);
 if(data[0]===255&&data[1]===254)return new TextDecoder('utf-16le').decode(data);
 if(data[0]===254&&data[1]===255)return new TextDecoder('utf-16be').decode(data);
 if(data.includes(0))throw Error('Цей файл не є текстовим документом.');
 try{return new TextDecoder('utf-8',{fatal:true}).decode(data)}
 catch{return new TextDecoder('windows-1251').decode(data)}
}
export async function readText(file){
 if(file.size>8000000)throw Error('Завеликий текстовий файл. Розділіть його на частини.');
 return sourceText(await file.arrayBuffer());
}
// Convert presentation MathML into the same editable tree as Word equations.
// Never insert document-provided markup into the page.
function mathExpression(node){
 const tag=node.localName;
 const chars=s=>Array.from(s,v=>({t:'c',v}));
 if(tag==='semantics')return node.firstElementChild?mathExpression(node.firstElementChild):null;
 if(['mi','mn','mo','mtext','ms'].includes(tag)){
  const preview=node.textContent.trim();
  return {preview,tree:chars(preview)};
 }
 if(tag==='mspace')return {preview:' ',tree:chars(' ')};
 if(['annotation','annotation-xml','script','style'].includes(tag))return null;
 const args=Array.from(node.children,mathExpression).filter(Boolean);
 const values=args.map(a=>a.preview),trees=args.map(a=>a.tree);
 const all=trees.every(Boolean),row=values.join('');
 const block=(t,s,preview)=>({preview,tree:all?[{t,s}]:null});
 const pair=(t,symbol)=>block(t,trees,values[0]+symbol+'('+values[1]+')');
 if(['math','mrow','mstyle','mpadded'].includes(tag)&&args.length){
  return {preview:row,tree:all?trees.flat():null};
 }
 if(tag==='msqrt'&&args.length)return block('r',[trees.flat()],'√('+row+')');
 if(args.length===2){
  if(tag==='mfrac'&&!/^0(?:\.0+)?(?:px|pt|em|%)?$/.test(node.getAttribute('linethickness')||''))return block('f',trees,'('+values[0]+')/('+values[1]+')');
  if(tag==='msup')return pair('pw','^');
  if(tag==='msub')return pair('sb','_');
  if(tag==='mroot')return block('nr',[trees[1],trees[0]],'√['+values[1]+']('+values[0]+')');
 }
 if(tag==='msubsup'&&args.length===3){
  return block('pw',[[{t:'sb',s:trees.slice(0,2)}],trees[2]],values[0]+'_('+values[1]+')^('+values[2]+')');
 }
 if(tag==='mfenced'){
  const left=node.getAttribute('open')??'(',right=node.getAttribute('close')??')';
  const sep=(node.getAttribute('separators')??',').replace(/\s/g,'');
  const delimiter=i=>i?(sep[Math.min(i-1,sep.length-1)]||''):'';
  const preview=left+values.map((v,i)=>delimiter(i)+v).join('')+right;
  const inner=all?trees.flatMap((v,i)=>[...chars(delimiter(i)),...v]):[];
  if(left==='('&&right===')')return block('pa',[inner],preview);
  if(left==='|'&&right==='|')return block('ab',[inner],preview);
  return {preview,tree:all?[...chars(left),...inner,...chars(right)]:null};
 }
 const preview=tag==='mtable'?values.join('\n'):tag==='mtr'?values.join('  '):row||node.textContent.trim();
 return {preview,tree:null};
}
export async function extend(file,kind,env){
 const {title,signal,archive,xml,by,photoData,add,table,texts,warn}=env;
 const text=(body,label=title,preserve=true)=>{if(body?.trim())texts.push({body:safeText(body),title:label,preserve})};
 const note=()=>warn.push('Перенесено текст. Оформлення й інтерактивні об’єкти можуть відрізнятися від оригіналу.');
 const sheet=(rows,name)=>{
  for(let i=0;i<rows.length;i+=16){
   if(texts.length>=150)throw Error('Забагато сторінок таблиці. Розділіть файл.');
   texts.push({title:name+(i?' · частина '+(i/16+1):''),body:table(rows.slice(i,i+16)),preserve:true});
  }
 };
 let imageChars=0;
 async function picture(bytes){
  const ext=bytes[0]===255&&bytes[1]===216?'jpg':bytes[0]===137?'png':bytes[0]===71?'gif':bytes[0]===66?'bmp':bytes[0]===82?'webp':'';
  let img;
  if(ext)try{img=await photoData(new File([bytes],'image.'+ext))}catch{}
  if(!img){warn.push('Окреме зображення не вдалося перенести.');return null}
  if((imageChars+=img.url.length)>38000000)throw Error('Забагато зображень. Виберіть менший файл.');
  return img;
 }
 const prefix=new Uint8Array(await file.slice(0,64).arrayBuffer());
 const zip=prefix[0]===80&&prefix[1]===75;
 if(kind==='doc'||kind==='ppt'){
  const result=await readOnce(file,kind,signal);
  let visible=false;
  if(result.blocks){
   const lines=[];
   for(const b of result.blocks){
    signal?.throwIfAborted();
    if(b.body)lines.push(safeText(b.body));
    if(b.rows)lines.push(table(b.rows));
    if(b.bytes){const asset=await picture(b.bytes);if(asset)lines.push(add(asset))}
   }
   const body=lines.join('\n');
   if(body.trim()){texts.push({title,body,preserve:true});visible=true}
  }else{
   const w=result.width||720,h=result.height||540,scale=Math.min(900/w,650/h);
   if(!Number.isFinite(scale)||scale<=0||w<=0||h<=0)throw Error('Некоректний розмір слайда.');
   for(const [i,blocks] of result.slides.entries()){
    const lines=[],words=[];
    for(const block of blocks){
     signal?.throwIfAborted();
     let asset;
     if(block.bytes)asset=await picture(block.bytes);
     else if(block.body){
      const body=safeText(block.body);
      asset={type:'slideText',text:body,fs:Math.min(72,Math.max(12,(block.size||18)*scale)),bold:block.bold};
      words.push(body);
     }else if(block.preset)asset={type:'slideShape',shape:block.preset,color:'#1d2433',width:2};
     if(!asset)continue;
     const r=block.rect;
     if(r&&[r.x,r.y,r.w,r.h].every(Number.isFinite)&&r.w>=0&&r.h>=0&&Math.max(Math.abs(r.x),r.w)<=w*4&&Math.max(Math.abs(r.y),r.h)<=h*4)
      asset.place={x:r.x*scale,y:r.y*scale,w:r.w*scale,h:r.h*scale,rot:0,flipH:false,flipV:false};
     else if(block.preset)continue;
     lines.push(add(asset));visible=true;
    }
    texts.push({title:'Слайд '+(i+1),body:lines.join('\n')||'Порожній слайд або непідтримувані об’єкти.',preserve:true,slide:{w:w*scale,h:h*scale},semantic:words.join('\n')});
   }
  }
  if(!visible)throw Error('У документі не знайдено доступного вмісту. Відкрийте копію у форматі PDF.');
  warn.push('Текст і підтримувані зображення перенесено. Звірте формули, фігури й оформлення з оригіналом.');
  return;
 }
 if(['xls','xlsb','numbers','dbf','dif','slk','wk1','xmlsheet','fods'].includes(kind)){
  if(zip)await archive(file);
  if(kind==='xls'&&!zip&&![9,208,255].includes(prefix[0]))throw Error('Не вдалося прочитати книгу Excel. Перевірте формат файлу.');
  const {sheets}=await readOnce(file,kind,signal);
  for(const s of sheets)sheet(s.rows,s.name);
  warn.push('Видимі аркуші перенесено як таблиці. Формули не перераховуються. Діаграми й стилі можуть відрізнятися.');
  return;
 }
 if(kind==='ipynb'){
  const notebook=JSON.parse(await readText(file));
  if(!Array.isArray(notebook.cells))throw Error('Не вдалося прочитати клітинки Jupyter.');
  const cells=notebook.cells.map(c=>Array.isArray(c.source)?c.source.join(''):String(c.source||''));
  text(cells.join('\n\n'));
  warn.push('Імпортовано текст і код клітинок без запуску коду й збережених результатів.');
  return;
 }
 if(kind==='ggb'||kind==='pages'||kind==='cbz'){
  const z=await archive(file);
  let paths;
  if(kind==='ggb')paths=['geogebra_thumbnail.png'].filter(z.has);
  else if(kind==='pages')paths=['preview.jpg','preview.png','QuickLook/Thumbnail.jpg','preview-web.jpg','preview-micro.jpg'].filter(z.has).slice(0,1);
  else paths=z.names.filter(name=>!name.startsWith('__MACOSX/')&&/\.(jpe?g|webp|png|gif|bmp)$/i.test(name)).sort((a,b)=>a.localeCompare(b,'uk',{numeric:true}));
  if(!paths.length)throw Error('У файлі немає доступного зображення для перегляду. Виберіть копію у форматі PDF.');
  if(paths.length>150)throw Error('Понад 150 зображень. Розділіть архів на частини.');
  for(const [i,path] of paths.entries()){
   signal?.throwIfAborted();
   const img=await picture(await z.read(path,true));
   if(!img)throw Error('Не вдалося прочитати зображення в архіві.');
   const scale=Math.min(900/img.w,1050/img.h);
   const slide={w:img.w*scale,h:img.h*scale};
   img.place={x:0,y:0,...slide};
   texts.push({title:title+(paths.length>1?' · '+(i+1):''),body:add(img),slide,semantic:''});
  }
  warn.push(kind==='cbz'?'Кожне зображення додано на окрему сторінку.':kind==='ggb'?'Лише знімок побудови GeoGebra. Об’єкти на ньому не рухаються.':'Лише вбудований знімок першої сторінки. Щоб перенести весь документ, відкрийте його у форматі PDF.');
  return;
 }
 let raw;
 if(kind==='fbz'||(kind==='fb2'&&zip)){
  const z=await archive(file),names=z.names.filter(n=>/\.fb2$/i.test(n));
  if(names.length!==1)throw Error('В архіві має бути одна книга FB2.');
  raw=sourceText(await z.read(names[0],true));kind='fb2';
 }else if(['odf','sxw','sxi','sxd','odm'].includes(kind))raw=await (await archive(file)).read('content.xml');
 else raw=await readText(file);
 const doc=xml(raw),root=doc.documentElement.localName;
 if(root==='Workbook'&&by(doc,'Worksheet').length)return extend(file,'xmlsheet',env);
 if(root==='FictionBook'||kind==='fb2'){
  for(const body of by(doc,'body')){
   const lines=by(body,'p').map(p=>(p.parentNode.localName==='title'?'# ':'')+p.textContent);
   text(lines.join('\n'),title,false);
  }
 }else if(root==='math'||kind==='odf'||kind==='mml'){
  for(const math of by(doc,'math').filter(n=>!n.parentElement?.closest('math'))){
   const expr=mathExpression(math);
   if(!expr?.preview.trim())continue;
   if(expr.tree?.length){
    const marker=add({type:'formula',tree:expr.tree,preview:expr.preview});
    texts.push({title,body:marker,preserve:true});
   }else{
    text(expr.preview);
    warn.push('Складну формулу перенесено текстом. Звірте позначення з оригіналом.');
   }
  }
  return;
 }else if(['fodp','sxi','fodg','sxd'].includes(kind)){
  for(const [i,p] of by(doc,'page').entries()){
   text(by(p,'p').map(n=>n.textContent).join('\n'),'Слайд '+(i+1));
  }
 }else if(['fodt','sxw','odm'].includes(kind)){
  text(Array.from(doc.querySelectorAll('*')).filter(n=>['h','p'].includes(n.localName)).map(n=>(n.localName==='h'?'# ':'')+n.textContent).join('\n'),title,false);
 }else{
  const lines=[];
  const walk=node=>{
   if(node.nodeType===3||node.nodeType===4){if(node.textContent.trim())lines.push(node.textContent.trim())}
   else if(node.nodeType===1&&!['script','style','binary'].includes(node.localName))for(const c of node.childNodes)walk(c);
  };
  walk(doc.documentElement);text(lines.join('\n'));
 }
 note();
}

// Non-document content stays local. Only the user's selected entry or video frame
// goes through the same guarded board import path as a normal file.
export async function view(file,kind,{archive,fileKind,guard,dispatch}){
 const d=document.createElement('dialog');
 d.id='mb54-view';d.setAttribute('aria-labelledby','mb54-view-title');
 d.innerHTML='<header><div><h2 id="mb54-view-title"></h2><div data-name></div></div><button type="button" data-close aria-label="Закрити">×</button></header><section></section><p data-status role="status" aria-live="polite"></p>';
 const title=d.querySelector('h2'),area=d.querySelector('section'),status=d.querySelector('[data-status]');
 d.querySelector('[data-name]').textContent=file.name;
 title.textContent=({zip:'Файли в архіві',mp3:'Аудіо',mp4:'Відео'})[kind];
 d.querySelector('[data-close]').onclick=()=>d.close();
 let player,url;
 d.onclose=()=>{
  if(player){player.pause();player.removeAttribute('src');player.load()}
  if(url)URL.revokeObjectURL(url);
  d.remove();
 };
 document.body.append(d);d.showModal();
 let busy=false;
 async function choose(getFile){
  if(busy)return;
  busy=true;
  try{
   const chosen=await getFile();
   if(!d.open)return;
   window.mb54Board.assertImportEdit(d);guard();
   d.close();dispatch([chosen]);
  }catch(e){status.textContent=e.message;busy=false}
 }
 if(kind==='zip'){
  d.dataset.archive='';
  try{
   if(file.size>25*1024*1024)throw Error('Виберіть ZIP до 25 МБ.');
   status.textContent='Читаємо перелік файлів…';
   const z=await archive(file);
   if(!d.open)return;
   const names=z.names.filter(n=>!n.startsWith('__MACOSX/')&&!n.split('/').some(part=>part.startsWith('.'))&&fileKind({name:n})&&!/\.zip$/i.test(n));
   if(!names.length)throw Error('В архіві немає підтримуваних файлів.');
   if(names.length>300)throw Error('В архіві понад 300 матеріалів. Виберіть менший архів.');
   status.textContent='Виберіть один файл. Вкладені ZIP не відкриваються.';
   if(names.length>8){
    const search=document.createElement('input');
    search.type='search';search.placeholder='Пошук за назвою або папкою';
    search.setAttribute('aria-label','Пошук файлів в архіві');search.dataset.search='';
    search.oninput=()=>{
     const query=search.value.trim().toLocaleLowerCase('uk');
     let count=0;
     for(const b of area.children){
      b.hidden=!b.textContent.toLocaleLowerCase('uk').includes(query);
      if(!b.hidden)count++;
     }
     area.scrollTop=0;
     status.textContent=count?'Показано файлів — '+count+' з '+names.length+'.':'Збігів немає. Спробуйте іншу назву.';
    };
    area.before(search);
   }
   for(const name of names.sort((a,b)=>a.localeCompare(b,'uk',{numeric:true}))){
    const b=document.createElement('button');
    b.type='button';b.textContent=name;b.dir='auto';b.dataset.entry='';
    b.onclick=()=>choose(async()=>new File([await z.read(name,true)],name.split('/').pop()));
    area.append(b);
   }
  }catch(e){status.textContent=e.message}
  return;
 }
 const video=kind==='mp4';
 player=document.createElement(video?'video':'audio');
 player.controls=true;player.preload='metadata';player.playsInline=true;
 area.append(player);
 status.textContent='Відтворення лише на цьому пристрої. Медіафайл не зберігається в уроці й не передається учасникам.';
 let frame;
 if(video){
  frame=document.createElement('button');frame.type='button';frame.dataset.commit='';
  frame.textContent='Додати кадр на дошку';frame.disabled=true;area.append(frame);
  const ready=()=>{frame.disabled=!player.videoWidth||player.readyState<2||player.seeking};
  player.onloadeddata=player.oncanplay=player.onseeked=player.onseeking=ready;
  frame.onclick=()=>choose(async()=>{
   player.pause();
   const c=document.createElement('canvas'),scale=Math.min(1,2400/Math.max(player.videoWidth,player.videoHeight));
   c.width=Math.max(1,Math.round(player.videoWidth*scale));c.height=Math.max(1,Math.round(player.videoHeight*scale));
   c.getContext('2d').drawImage(player,0,0,c.width,c.height);
   const blob=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.94));
   if(!blob)throw Error('Не вдалося зберегти кадр.');
   return new File([blob],'Кадр.jpg',{type:'image/jpeg'});
  });
 }
 player.onerror=()=>{
  if(frame)frame.disabled=true;
  status.textContent='Браузер не може відтворити цей файл. Спробуйте інший кодек або формат.';
 };
 url=URL.createObjectURL(file);player.src=url;
}
