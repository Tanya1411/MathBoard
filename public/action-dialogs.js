/* Theme-aware MathBoard dialogs; all actions wait for an explicit response. */
(function(){
'use strict';
// The address of support. The pages of the site carry the same one in their text; tests/test-room-support.mjs names those that differ.
const SUPPORT='tanyushka.solod@gmail.com';
let tail=Promise.resolve(),seq=0;
const e=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=String(txt);return n;};
function style(){if(document.getElementById('mb-action-style'))return;const s=e('style');s.id='mb-action-style';s.textContent=`
dialog#mb-action-dialog{position:fixed!important;inset:0!important;margin:auto!important;box-sizing:border-box!important;width:min(440px,calc(100% - 32px))!important;max-width:calc(100% - 32px)!important;max-height:calc(100dvh - 32px)!important;min-height:0!important;height:fit-content!important;min-block-size:0!important;block-size:fit-content!important;overflow:auto!important;scrollbar-gutter:auto!important;padding:0!important;border:1px solid var(--line,#52647c)!important;border-radius:16px!important;background:var(--panel,#111c30)!important;color:var(--ink,var(--text,#e8eff8))!important;box-shadow:0 18px 60px #0006!important;font:inherit!important;text-align:left!important;transform:none!important}
dialog#mb-action-dialog::backdrop{background:#0007!important}
#mb-action-dialog .mb-action-form{display:flex;flex-direction:column;gap:14px;margin:0;padding:20px}
#mb-action-dialog .mb-action-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0;padding:0 0 10px;border-bottom:1px solid var(--line,#52647c);background:transparent}
#mb-action-dialog h2{font-size:17px;font-weight:750;margin:0;color:inherit}
#mb-action-dialog p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.5;color:inherit;max-height:45vh;overflow:auto}
#mb-action-dialog .mb-action-buttons{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px}
#mb-action-dialog button{font:inherit;font-size:14px;min-height:42px;padding:8px 15px;border:1px solid var(--line,#52647c);border-radius:9px;background:var(--panel,#15243a);color:inherit;cursor:pointer}
#mb-action-dialog a.mb-action-link{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;text-align:center;font-size:14px;min-height:42px;padding:8px 15px;border:1px solid var(--line,#52647c);border-radius:9px;color:inherit;text-decoration:none}
#mb-action-dialog a.mb-action-main{border-color:var(--accent,#a5b4fc);background:var(--accent-soft,#1f3c55);font-weight:700}
#mb-action-dialog .mb-action-mail{font-weight:700;user-select:all;-webkit-user-select:all}
#mb-action-dialog a.mb-action-link:focus-visible{outline:2px solid var(--accent,#a5b4fc);outline-offset:2px}
.mb-support-offer{display:block;width:fit-content;margin:8px 0 0;padding:7px 12px;min-height:36px;border:1px solid currentColor;border-radius:8px;background:transparent;color:inherit;font:inherit;cursor:pointer}
#mb-action-dialog button.mb-action-close{min-height:32px;width:32px;padding:0;font-size:22px;line-height:1;background:transparent}
#mb-action-dialog button.mb-action-primary{border-color:var(--accent,#a5b4fc);background:var(--accent-soft,#1f3c55);color:var(--ink,var(--text,#e8eff8));font-weight:700}
#mb-action-dialog button.mb-action-danger{border-color:#dc6262;color:inherit;background:transparent;font-weight:700}
#mb-action-dialog input{box-sizing:border-box;width:100%;min-height:42px;padding:10px 12px;font:inherit;border:1px solid var(--line,#52647c);border-radius:8px;background:var(--panel,#111c30);color:inherit}
#mb-action-dialog button:focus-visible,#mb-action-dialog input:focus-visible{outline:2px solid var(--accent,#a5b4fc);outline-offset:2px}
@media(max-width:480px){#mb-action-dialog .mb-action-form{padding:16px}#mb-action-dialog .mb-action-buttons :is(button,a){flex:1}}`;document.head.append(s);}
function show(kind,message,initial){return new Promise(resolve=>{
 style();const d=e('dialog'),form=e('form','mb-action-form'),head=e('div','mb-action-head'),title=e('h2'),close=e('button','mb-action-close','×'),msg=e('p','',message),actions=e('div','mb-action-buttons');
 d.id='mb-action-dialog';d.setAttribute('aria-modal','true');const id='mb-action-'+(++seq);title.id=id+'-title';msg.id=id+'-msg';d.setAttribute('aria-labelledby',title.id);d.setAttribute('aria-describedby',msg.id);
 const danger=kind==='confirm'&&/^(видалити|очистити|назавжди|перемістити.{0,160}у кошик|закрити спільну дошку)/i.test(String(message));
 title.textContent=kind==='support'?'Написати в підтримку':kind==='lesson'?'Відкрити урок':kind==='alert'?'MathBoard':kind==='prompt'?'Введення даних':danger?'Підтвердження видалення':'Підтвердження дії';
 close.type='button';close.setAttribute('aria-label','Закрити');head.append(title,close);form.append(head,msg);
 let input=null;if(kind==='prompt'){input=e('input');input.type='text';input.value=String(initial??'');input.setAttribute('aria-label',String(message));form.append(input);}
 const cancel=e('button','',kind==='lesson'?'Замінити дошку':'Скасувати'),ok=e('button',danger?'mb-action-danger':'mb-action-primary',kind==='lesson'?'Додати в кінець':kind==='alert'?'Гаразд':kind==='prompt'?'Застосувати':/^очистити/i.test(String(message))?'Очистити':danger?'Підтвердити':'Продовжити');cancel.type='button';ok.type='submit';if(kind!=='alert'&&kind!=='support')actions.append(cancel);
 if(kind==='confirm'&&initial){cancel.textContent=initial.no;ok.textContent=initial.yes}
 if(kind==='support')letter(form,actions,initial);
 if(kind==='alert'&&initial?.support&&!window.mbPupil){const write=e('button','','Написати в підтримку');write.type='button';write.onclick=()=>{finish();support(message)};actions.append(write);}
 const names=kind==='lesson'&&initial||[];
 if(names.length){const add=e('button','','Додати в кінець');add.type='button';add.onclick=()=>finish('append');actions.append(add);ok.textContent='Оновити завдання';}
 if(kind!=='support')actions.append(ok);form.append(actions);d.append(form);
 const previous=document.activeElement,negative=kind==='confirm'?false:kind==='prompt'||kind==='lesson'?null:undefined;let done=false,focusRetry=0;
 function finish(value){if(done)return;done=true;clearTimeout(focusRetry);window.removeEventListener('keydown',key,true);window.removeEventListener('focus',initialFocus);document.removeEventListener('visibilitychange',initialFocus);if(d.open)d.close();d.remove();try{if(previous?.isConnected)previous.focus({preventScroll:true})}catch{}resolve(value);}
 function key(ev){if(!d.open)return;if(ev.key==='Escape'||(ev.key==='Enter'&&kind==='confirm'&&document.activeElement!==ok)){ev.preventDefault();ev.stopImmediatePropagation();finish(negative);}}
 close.onclick=()=>finish(negative);cancel.onclick=()=>finish(kind==='lesson'?'replace':negative);form.onsubmit=ev=>{ev.preventDefault();finish(kind==='lesson'?names.length?'update':'append':kind==='confirm'?true:kind==='prompt'?input.value:undefined);};
 d.addEventListener('cancel',ev=>{ev.preventDefault();finish(negative)});d.addEventListener('close',()=>finish(negative));d.addEventListener('keydown',ev=>ev.stopPropagation());d.addEventListener('keyup',ev=>ev.stopPropagation());d.addEventListener('click',ev=>ev.stopPropagation());d.addEventListener('pointerdown',ev=>ev.stopPropagation());
 const focusTarget=input||(kind==='support'?actions.querySelector('a'):kind==='confirm'?cancel:ok);focusTarget.setAttribute('autofocus','');focusTarget.tabIndex=0;
 // Restore the initial safe focus after the board's opening/layout callbacks, never after user interaction.
 let userInteracted=false;const markInteraction=()=>{userInteracted=true;clearTimeout(focusRetry);};
 d.addEventListener('pointerdown',markInteraction,true);d.addEventListener('keydown',markInteraction,true);
 function initialFocus(){if(done||!d.open||userInteracted||d.contains(document.activeElement))return;focusTarget.focus({preventScroll:true});if(input&&document.activeElement===input)input.select();}
 // Board startup can defer native focus. Retry only while focus remains outside
 // the modal; stop on interaction, successful focus, close, or the deadline.
 const focusDeadline=performance.now()+4000;
 function retryFocus(){initialFocus();if(!done&&d.open&&!userInteracted&&!d.contains(document.activeElement)&&performance.now()<focusDeadline)focusRetry=setTimeout(retryFocus,80);}
 document.body.append(d);try{d.showModal();window.addEventListener('keydown',key,true);window.addEventListener('focus',initialFocus);document.addEventListener('visibilitychange',initialFocus);initialFocus();if(input)input.select();queueMicrotask(retryFocus);}catch{finish(negative);}
});}
function ask(kind,msg,initial){const result=tail.then(()=>show(kind,msg,initial));tail=result.catch(()=>{});return result;}
// The letter is written in the person's own mail. Links open beside the lesson and never in its place.
function letter(form,actions,reason){
 const subject='MathBoard: питання до підтримки',text='Що сталося або що потрібно:\n\n\n\n---\n'+(reason?'Повідомлення дошки: '+reason+'\n':'')+'Сторінка: '+location.pathname+'\nБраузер: '+navigator.userAgent;
 const q=encodeURIComponent,link=(words,href,main)=>{const a=e('a','mb-action-link'+(main?' mb-action-main':''),words);a.href=href;a.target='_blank';a.rel='noopener noreferrer';actions.append(a);};
 form.append(e('p','mb-action-mail',SUPPORT));
 // On a phone the mail application opens by itself; a computer often has none, but teachers have Gmail.
 const phone=matchMedia('(hover:none) and (pointer:coarse)').matches;
 if(!phone)link('Відкрити Gmail','https://mail.google.com/mail/?view=cm&fs=1&to='+q(SUPPORT)+'&su='+q(subject)+'&body='+q(text),true);
 link(phone?'Написати листа':'Інша пошта','mailto:'+SUPPORT+'?subject='+q(subject)+'&body='+q(text.replace(/\n/g,'\r\n')),phone);
 const copy=e('button','','Скопіювати');copy.type='button';actions.append(copy);
 copy.onclick=async()=>{try{await navigator.clipboard.writeText(SUPPORT);copy.textContent='Скопійовано';}catch{getSelection().selectAllChildren(form.querySelector('.mb-action-mail'));copy.textContent='Адресу виділено';}};
}
function support(reason=''){return ask('support','Опишіть, що сталося або що потрібно. Можна додати знімок екрана. Не пишіть імен учнів.',typeof reason==='string'?reason:'');}
// `offer` puts the button after a message about a reached limit. A pupil asks the teacher instead.
window.mbSupport=Object.freeze({email:SUPPORT,open:support,offer(place,reason=''){
 if(!place||window.mbPupil)return;
 style();const b=e('button','mb-support-offer','Написати в підтримку');b.type='button';b.onclick=()=>support(reason);place.append(b);
}});
document.addEventListener('click',ev=>{if(ev.target.closest?.('[data-support]')){ev.preventDefault();support();}});
window.mbDialogs=Object.freeze({// `more`: {support:true} adds the way to support.
 alert:(msg,more)=>ask('alert',msg,more),// `names`: {no, yes}, other words for the two buttons.
 confirm:(msg,names)=>ask('confirm',msg,names),
 // Another lesson takes the place of this one: worth a question only when this one has something in it.
 // A lesson from a file: 'append', 'replace' or null when the window is closed.
 // `names`: pages of the board that this very lesson already has there; then 'update' is offered first.
 openLesson:(names=[])=>window.mb78CloudBoard?.blank?.()?Promise.resolve('replace'):ask('lesson',names.length?'Цей урок уже є на дошці: '+names.map(n=>'«'+n+'»').join(', ')+'.\n\n«Оновити завдання» візьме умови з файлу. Робота учня, рукописні записи й відкриті етапи залишаться.':'На дошці вже є записи. Нові сторінки можна додати після них.',names),
 replaceLesson:msg=>window.mb78CloudBoard?.blank?.()?Promise.resolve(true):ask('confirm',msg),prompt:(msg,initial='')=>ask('prompt',msg,initial)});
})();

/* Browsers write form hints in their own language. Show ours in Ukrainian on every form instead. */
(function(){
'use strict';
const marked=new Set();
let silent=false;
function hint(n){
 const v=n.validity,t=n.type;
 if(v.valueMissing){
  if(t==='checkbox')return 'Поставте тут позначку.';
  if(t==='radio'||n.tagName==='SELECT')return 'Оберіть один із варіантів.';
  return {file:'Оберіть файл.',date:'Вкажіть дату.',time:'Вкажіть час.','datetime-local':'Вкажіть дату й час.',number:'Введіть число.'}[t]||'Заповніть це поле.';
 }
 if(v.badInput)return t==='number'?'Введіть число.':'Вкажіть значення повністю.';
 if(v.typeMismatch)return t==='email'?'Введіть адресу електронної пошти, наприклад name@example.com.':t==='url'?'Введіть посилання, наприклад https://example.com.':'Перевірте введене значення.';
 if(v.rangeUnderflow)return 'Значення має бути не менше ніж '+n.min+'.';
 if(v.rangeOverflow)return 'Значення має бути не більше ніж '+n.max+'.';
 if(v.stepMismatch)return t==='number'&&Number(n.step||1)===1&&Number.isInteger(Number(n.min||0))?'Введіть ціле число.':'Введіть значення з кроком '+(n.step||1)+'.';
 if(v.tooShort)return 'Введіть щонайменше символів: '+n.minLength+'.';
 if(v.tooLong)return 'Введіть не більше символів: '+n.maxLength+'.';
 if(v.patternMismatch)return 'Перевірте формат.'+(n.title?' '+n.title:'');
 return '';
}
// A hint is itself a validity error, so it must go before the next check.
function clear(){for(const n of marked)n.setCustomValidity('');marked.clear();}
for(const type of ['pointerdown','click','keydown','input','change'])window.addEventListener(type,clear,true);
// Scripts call checkValidity() without showing anything: leave no hint behind then.
for(const type of [HTMLFormElement,HTMLInputElement,HTMLSelectElement,HTMLTextAreaElement]){
 const check=type.prototype.checkValidity;
 type.prototype.checkValidity=function(){const before=silent;silent=true;try{return check.call(this);}finally{silent=before;}};
}
window.addEventListener('invalid',e=>{
 const n=e.target;
 // Specific messages set by a tool itself stay as they are.
 if(silent||!n.validity||n.validity.customError)return;
 const text=hint(n);if(text){n.setCustomValidity(text);marked.add(n);}
},true);
// Without a title the browser adds its own hover hint to an empty required field.
window.addEventListener('pointerover',e=>{const n=e.target;if(n.matches?.('input:invalid,select:invalid,textarea:invalid')&&!n.hasAttribute('title'))n.setAttribute('title','');},true);
})();
