/* Theme-aware MathBoard dialogs; all actions wait for an explicit response. */
(function(){
'use strict';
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
#mb-action-dialog button.mb-action-close{min-height:32px;width:32px;padding:0;font-size:22px;line-height:1;background:transparent}
#mb-action-dialog button.mb-action-primary{border-color:var(--accent,#7dd3fc);background:var(--accent-soft,#1f3c55);color:var(--ink,var(--text,#e8eff8));font-weight:700}
#mb-action-dialog button.mb-action-danger{border-color:#dc6262;color:inherit;background:transparent;font-weight:700}
#mb-action-dialog input{box-sizing:border-box;width:100%;min-height:42px;padding:10px 12px;font:inherit;border:1px solid var(--line,#52647c);border-radius:8px;background:var(--panel,#111c30);color:inherit}
#mb-action-dialog button:focus-visible,#mb-action-dialog input:focus-visible{outline:2px solid var(--accent,#7dd3fc);outline-offset:2px}
@media(max-width:480px){#mb-action-dialog .mb-action-form{padding:16px}#mb-action-dialog .mb-action-buttons button{flex:1}}`;document.head.append(s);}
function show(kind,message,initial){return new Promise(resolve=>{
 style();const d=e('dialog'),form=e('form','mb-action-form'),head=e('div','mb-action-head'),title=e('h2'),close=e('button','mb-action-close','×'),msg=e('p','',message),actions=e('div','mb-action-buttons');
 d.id='mb-action-dialog';d.setAttribute('aria-modal','true');const id='mb-action-'+(++seq);title.id=id+'-title';msg.id=id+'-msg';d.setAttribute('aria-labelledby',title.id);d.setAttribute('aria-describedby',msg.id);
 const danger=kind==='confirm'&&/^(видалити|очистити|назавжди|перемістити.{0,160}у кошик|закрити кімнату)/i.test(String(message));
 title.textContent=kind==='alert'?'MathBoard':kind==='prompt'?'Введення даних':danger?'Підтвердження видалення':'Підтвердження дії';
 close.type='button';close.setAttribute('aria-label','Закрити');head.append(title,close);form.append(head,msg);
 let input=null;if(kind==='prompt'){input=e('input');input.type='text';input.value=String(initial??'');input.setAttribute('aria-label',String(message));form.append(input);}
 const cancel=e('button','','Скасувати'),ok=e('button',danger?'mb-action-danger':'mb-action-primary',kind==='alert'?'Гаразд':kind==='prompt'?'Застосувати':danger?'Підтвердити':'Продовжити');cancel.type='button';ok.type='submit';if(kind!=='alert')actions.append(cancel);actions.append(ok);form.append(actions);d.append(form);
 const previous=document.activeElement,negative=kind==='confirm'?false:kind==='prompt'?null:undefined;let done=false,focusRetry=0;
 function finish(value){if(done)return;done=true;clearTimeout(focusRetry);window.removeEventListener('keydown',key,true);window.removeEventListener('focus',initialFocus);document.removeEventListener('visibilitychange',initialFocus);if(d.open)d.close();d.remove();try{if(previous?.isConnected)previous.focus({preventScroll:true})}catch{}resolve(value);}
 function key(ev){if(!d.open)return;if(ev.key==='Escape'||(ev.key==='Enter'&&kind==='confirm'&&document.activeElement!==ok)){ev.preventDefault();ev.stopImmediatePropagation();finish(negative);}}
 close.onclick=cancel.onclick=()=>finish(negative);form.onsubmit=ev=>{ev.preventDefault();finish(kind==='confirm'?true:kind==='prompt'?input.value:undefined);};
 d.addEventListener('cancel',ev=>{ev.preventDefault();finish(negative)});d.addEventListener('close',()=>finish(negative));d.addEventListener('keydown',ev=>ev.stopPropagation());d.addEventListener('keyup',ev=>ev.stopPropagation());d.addEventListener('click',ev=>ev.stopPropagation());d.addEventListener('pointerdown',ev=>ev.stopPropagation());
 const focusTarget=input||(kind==='confirm'?cancel:ok);focusTarget.setAttribute('autofocus','');focusTarget.tabIndex=0;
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
window.mbDialogs=Object.freeze({alert:msg=>ask('alert',msg),confirm:msg=>ask('confirm',msg),prompt:(msg,initial='')=>ask('prompt',msg,initial)});
})();
