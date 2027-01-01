// Photos of a notebook: a pupil adds them on the homework page or on a permanent board, the teacher looks at them.
(()=>{'use strict';
const $=(tag,props={},...children)=>{const el=Object.assign(document.createElement(tag),props);el.append(...children.filter(c=>c!==null&&c!==undefined));return el};
let styled=false;
function style(){if(styled)return;styled=true;document.head.append($('style',{textContent:css}))}
const MAX_PHOTOS=6,PHOTO_SIZE=890000;
// A new JPEG is drawn from the photo, so the place and the time it was taken stay on the phone.
async function smallPhoto(file){
 const url=URL.createObjectURL(file),im=new Image(),c=document.createElement('canvas');
 try{
  im.src=url;await im.decode();
  let k=Math.min(1,2000/Math.max(im.naturalWidth,im.naturalHeight));
  for(let i=0;i<8;i++,k*=.8){
   c.width=Math.max(1,Math.round(im.naturalWidth*k));c.height=Math.max(1,Math.round(im.naturalHeight*k));
   const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);
   const data=c.toDataURL('image/jpeg',.8);if(data.length<=PHOTO_SIZE)return data;
  }
  throw Error();
 }catch{throw Error('Не вдалося відкрити «'+file.name+'». Оберіть фото у форматі JPG або PNG.')}
 finally{c.width=c.height=1;URL.revokeObjectURL(url)}
}
// `words` replaces what the card says: `about` the photos, and when one is `added`.
function photoCard(ids,ask,handedIn,changed,words={}){
 style();
 const list=$('div',{className:'mbn-photos'}),status=$('p',{className:'soft'}),pick=$('input',{type:'file',accept:'image/*',multiple:true,hidden:true}),add=$('button',{type:'button',onclick:()=>pick.click()});
 status.setAttribute('role','status');
 let tiles=[],queue=Promise.resolve();
 const paint=()=>{add.textContent=tiles.length?'Додати ще фото':'Додати фото';add.hidden=tiles.length>=MAX_PHOTOS;list.hidden=!tiles.length;changed?.(tiles.filter(t=>t.id).length);tiles.forEach((t,i)=>{t.img.alt='Фото '+(i+1);t.drop.setAttribute('aria-label','Прибрати фото '+(i+1))})};
 const forget=t=>{tiles=tiles.filter(x=>x!==t);t.gone=true;t.element.remove();paint()};
 function tile(id){
  const t={id,img:$('img'),drop:$('button',{type:'button',className:'drop',textContent:'×'}),again:$('button',{type:'button',className:'again',textContent:'Надіслати ще раз',hidden:true})};
  t.element=$('figure',{},t.img,t.again,t.drop);
  t.again.onclick=()=>send(t);
  t.drop.onclick=async()=>{
   if(!t.id)return forget(t);
   t.drop.disabled=true;status.textContent='';
   try{await ask('photo-delete',{photo:t.id});forget(t)}catch(e){if(e.code===404)forget(t);else status.textContent=e.message}finally{t.drop.disabled=false}
  };
  tiles.push(t);list.append(t.element);paint();return t;
 }
 function send(t){
  t.again.hidden=true;t.failed=false;t.element.classList.add('busy');status.textContent='Надсилаємо фото…';
  queue=queue.then(async()=>{
   if(t.gone)return;
   try{
    const {photo}=await ask('photo-put',{data:t.img.src});t.id=photo;changed?.(tiles.filter(x=>x.id).length);
    // Removed while it was on its way.
    if(t.gone)return ask('photo-delete',{photo}).catch(()=>{});
    status.textContent=words.added||(handedIn()?'Фото додано. Натисніть «Здати ще раз», щоб учитель його перевірив.':'Фото додано. Учитель побачить його, коли ви здасте роботу.');
   }catch(e){t.failed=true;t.again.hidden=false;status.textContent=e.code===413?'Для цієї роботи більше фото додати не можна.':e.message}
   finally{t.element.classList.remove('busy')}
  });
 }
 pick.onchange=async()=>{
  const files=[...pick.files];pick.value='';status.textContent='';
  for(const file of files){
   if(tiles.length>=MAX_PHOTOS){status.textContent='Можна додати до '+MAX_PHOTOS+' фото.';break}
   try{const data=await smallPhoto(file);if(tiles.length<MAX_PHOTOS){const t=tile('');t.img.src=data;send(t)}}catch(e){status.textContent=e.message;break}
  }
 };
 for(const id of ids){const t=tile(id);ask('photo-read',{photo:id}).then(d=>{t.img.src=d.data},()=>{})}
 paint();
 return {card:$('section',{className:'card mbn-card'},$('h2',{textContent:'Розв’язання із зошита'}),$('p',{className:'soft',textContent:(words.about||'Сфотографуйте сторінки, щоб учитель побачив хід думок.')+' Інші учні й батьки фото не бачать.'}),list,$('div',{className:'row'},add),pick,status),
  // True when everything that was chosen has reached the server.
  ready:async()=>{await queue;return !tiles.some(t=>t.failed)}};
}

/* ---------- One photo, large ---------- */
// `items` are {name, load}; `load` promises the data of a photo.
function view(items,at=0){
 style();
 let turn=0,step=0;const img=$('img'),place=$('div',{className:'mbn-large'},img),count=$('span'),said=$('p');said.setAttribute('role','status');
 const act=(text,label,fn)=>{const b=$('button',{type:'button',textContent:text,onclick:fn});b.setAttribute('aria-label',label);b.title=label;return b};
 const box=$('dialog',{className:'mbn-viewer'}),many=items.length>1;
 async function paint(){
  const mine=++step,item=items[at];place.classList.remove('big');said.textContent='';count.textContent=item.name+' · фото '+(at+1)+' з '+items.length;img.alt=count.textContent;
  try{
   let data=await item.load();
   if(turn){
    const from=new Image();from.src=data;await from.decode();
    const c=document.createElement('canvas'),side=turn%2,g=c.getContext('2d');c.width=side?from.naturalHeight:from.naturalWidth;c.height=side?from.naturalWidth:from.naturalHeight;
    g.translate(c.width/2,c.height/2);g.rotate(turn*Math.PI/2);g.drawImage(from,-from.naturalWidth/2,-from.naturalHeight/2);data=c.toDataURL('image/jpeg',.9);
   }
   if(mine===step)img.src=data;
  }catch(e){if(mine===step){img.removeAttribute('src');said.textContent=e?.code===404?'Учень прибрав це фото.':'Не вдалося завантажити фото. Перевірте інтернет і відкрийте його ще раз.'}}
 }
 const go=n=>{at=(at+n+items.length)%items.length;turn=0;img.removeAttribute('src');paint()};
 img.onclick=()=>place.classList.toggle('big');
 box.append($('header',{},count,...(many?[act('←','Попереднє фото',()=>go(-1)),act('→','Наступне фото',()=>go(1))]:[]),act('↻','Повернути',()=>{turn=(turn+1)%4;paint()}),act('×','Закрити фото',()=>box.close())),place,said);
 box.onkeydown=e=>{const n=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;if(n&&many&&!place.classList.contains('big')){e.preventDefault();go(n)}};
 quiet(box);box.onclose=()=>box.remove();document.body.append(box);box.showModal();paint();
}
// The board behind must not react to what happens in a window above it.
function quiet(box){for(const type of ['keydown','pointerdown','wheel','paste'])box.addEventListener(type,e=>e.stopPropagation(),{passive:true})}
// The pupil's photos in a window of their own, for the board.
function edit(...args){
 const {card,ready}=photoCard(...args),box=$('dialog',{className:'mbn-edit'}),done=$('button',{type:'button',className:'mbn-done',textContent:'Готово'});
 done.onclick=async()=>{done.disabled=true;const all=await ready();done.disabled=false;if(all)box.close();else card.querySelector('.again:not([hidden])')?.focus()};
 // Escape and a tap outside must not leave a photo half sent.
 box.oncancel=e=>{if(e.target!==box)return;e.preventDefault();done.click()};
 card.querySelector('.row').append(done);box.append(card);quiet(box);
 // A window closed by its cross goes on sending; the pupil hears if a photo did not arrive.
 box.onclose=async()=>{box.remove();if(!await ready())window.mbRoomWork?.say('Не всі фото надіслано. Додайте їх ще раз.')};document.body.append(box);box.showModal();
}
const css=`
.mbn-photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px}
.mbn-photos figure{position:relative;margin:0;aspect-ratio:3/4;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--bg)}
.mbn-photos img{width:100%;height:100%;object-fit:cover;display:block}.mbn-photos img:not([src]){visibility:hidden}
.mbn-photos .busy img{opacity:.45}
.mbn-photos .drop{position:absolute;top:0;right:0;width:44px;padding:0;font-size:24px;line-height:1;background:var(--card,var(--panel));border-radius:0 0 0 10px}
.mbn-photos .again{position:absolute;inset:auto 6px 6px;padding:4px;font-size:15px;background:var(--card,var(--panel))}
.mbn-viewer,.mbn-edit{box-sizing:border-box;border:1px solid var(--line);border-radius:14px;background:var(--panel,var(--card));color:var(--ink);font:16px/1.45 system-ui,sans-serif}
.mbn-viewer::backdrop,.mbn-edit::backdrop{background:#0009}
.mbn-viewer{width:calc(100vw - 20px);height:calc(100dvh - 20px);max-width:none;max-height:none;padding:10px;overflow:hidden}
.mbn-viewer[open]{display:flex;flex-direction:column}
.mbn-viewer header{display:flex;align-items:center;gap:4px;margin:0 0 8px;padding:0}.mbn-viewer header span{flex:1;min-width:0;overflow-wrap:anywhere}
.mbn-viewer header button{width:44px;min-height:44px;padding:0;border:0;background:none;color:inherit;font-size:22px;cursor:pointer}
.mbn-viewer p{margin:0}.mbn-viewer p:empty{display:none}
.mbn-large{flex:1;min-height:0;overflow:auto;display:flex}
.mbn-large img{margin:auto;max-width:100%;max-height:100%;cursor:zoom-in}.mbn-large img:not([src]){display:none}
.mbn-large.big img{max-width:none;max-height:none;width:200%;cursor:zoom-out}
.mbn-edit{width:min(520px,calc(100vw - 20px));max-height:calc(100dvh - 20px);padding:16px;overflow:auto}
.mbn-edit .mbn-card{display:grid;gap:10px}.mbn-edit [hidden]{display:none!important}
.mbn-edit h2{margin:0;font-size:19px}.mbn-edit p{margin:0}
.mbn-edit .row{display:flex;flex-wrap:wrap;gap:8px}
.mbn-edit button{font:inherit;color:inherit;min-height:44px;padding:6px 14px;border:1px solid var(--line);border-radius:10px;background:var(--bg);cursor:pointer}.mbn-edit button:disabled{opacity:.6}
.mbn-edit .mbn-done{background:var(--mm-fill,var(--accent));border-color:var(--mm-fill,var(--accent));color:#fff;font-weight:700}
.mbn-edit .drop{padding:0}
.mbn-viewer :focus-visible,.mbn-edit :focus-visible{outline:2px solid var(--accent);outline-offset:-2px}`;
window.mbNotebook=Object.freeze({card:photoCard,edit,view});
})();
