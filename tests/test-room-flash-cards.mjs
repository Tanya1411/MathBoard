// The order of flash cards: a card with a mistake returns sooner and more often than the known ones.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {value} from './formula-value.mjs';
import {cardsBodyLimit} from '../room-worker/cards.mjs';
const {decks,fresh,clean,next,answer,learned,restart,pack,adopt,merge,records,overview}=createRequire(import.meta.url)('../public/flash-cards.js');
const everything=Object.values(decks).flatMap(d=>[...d.direct,...d.reverse]);
const quadratics=new Set(Object.values(decks.quadratics).flat());
for(const card of everything)if(!quadratics.has(card))assert(Math.abs(value(card.front)-value(card.back))<1e-9*Math.abs(value(card.back)),card.id);
assert.deepEqual(Object.values(decks).map(d=>[d.direct.length,d.reverse.length]),[[7,7],[8,7],[8,6],[8,6],[8,6]]);
// The letters of a quadratic equation depend on each other: a and the roots are chosen, b, c and D follow.
for(const [a,p,q] of [[1,2,5],[1,-7,4],[1,-3,-3],[2,-1.5,4],[-3,2,-5],[5,.4,.4]]){
 const b=-a*(p+q),c=a*p*q,D=b*b-4*a*c,near=(x,y)=>Math.abs(x-y)<1e-6;let checked=0;
 for(const {id,name,front,back} of decks.quadratics.direct){
  if(/a = 1/.test(name)&&a!==1||/D > 0/.test(name)&&D<1e-6||/D = 0/.test(name)&&D>1e-6)continue;checked++;
  const of=(text,sign='+',x=1.3)=>value(text.replace('±',sign).replace(/₁/g,'1').replace(/₂/g,'2').replace(/x1/g,'p').replace(/x2/g,'q').replace(/D/g,'d'),0,{a,b,c,d:Math.max(0,D),x,p,q});
  if(front!=='x'){assert(near(of(front),of(back)),id);assert(near(of(front,'+',-4),of(back,'+',-4)),id);continue}
  const found=['+','−'].map(sign=>of(back,sign)).sort((x,y)=>x-y);assert(near(found[0],Math.min(p,q))&&near(found[1],Math.max(p,q)),id);
 }
 assert.equal(checked,a===1?7:5);
}
// The root of a square is the modulus also for a negative number, and the warning on the card is right.
assert.equal(value('√(a^2)',-5),value('|a|',-5));assert(value('a',-5)<0);assert.notEqual(value('√(a+b)'),value('√a+√b'));
// The full progress of a pupil fits into one request.
assert(Buffer.byteLength(JSON.stringify({action:'cards-sync',key:'0'.repeat(64),cards:Object.fromEntries(everything.map(c=>[c.id,[3,20,1e13,99999,99999]]))}))<cardsBodyLimit('cards-sync'));
for(const [topic,ways] of Object.entries(decks))for(const [way,deck] of Object.entries(ways)){
 const name=topic+' '+way;assert.equal(new Set(deck.map(c=>c.id)).size,deck.length);
 const hard=deck[1].id,seen=[];let state=fresh();
 for(let i=0;i<60;i++){const card=next(deck,state);assert.notEqual(card.id,state.last);seen.push(card.id);state=answer(state,card.id,card.id!==hard)}
 const times=id=>seen.filter(v=>v===id).length;
 for(const card of deck){assert(times(card.id)>0);if(card.id!==hard)assert(times(hard)>=2*times(card.id),name+' '+card.id)}
 assert.equal(seen.indexOf(hard,2),4,'after a mistake the card returns in three turns');
 assert.equal(learned(deck,state),deck.length-1);
 // The next visit starts with the card that is still hard.
 const again=clean(JSON.parse(JSON.stringify(state)));assert.deepEqual(again,state);
 // Two right answers in a row are not enough after a mistake.
 let better=answer(answer(again,hard,true),hard,true);assert.equal(learned(deck,better),deck.length-1);
 better=answer(better,hard,true);assert.equal(learned(deck,better),deck.length);
}
for(const bad of [null,5,{turn:-1,cards:5},{turn:'x',cards:{'(a+b)^2':{level:9,due:1}}}])assert.deepEqual(clean(bad),fresh());
// Two devices with turns of their own agree on every card, also on one that was started anew.
{
 const deck=decks.powers.direct,[x,y,z]=deck.map(c=>c.id);let t=1000;
 let phone=answer(answer(fresh(),x,false,t++),y,true,t++),laptop=fresh();
 laptop=adopt(laptop,pack(phone));assert.deepEqual(pack(laptop),pack(phone));
 for(let i=0;i<30;i++)laptop=answer(laptop,z,true,t++);laptop=answer(laptop,x,true,t++);
 const server=merge(records(pack(phone),t),records(pack(laptop),t));phone=adopt(phone,server);
 assert.deepEqual([phone.cards[x].level,phone.cards[x].n,phone.cards[x].miss,phone.cards[z].level],[1,2,1,3]);assert.equal(phone.turn,2);assert(phone.cards[z].due<=22);
 assert.deepEqual(adopt(laptop,pack(answer(fresh(),x,false,5))),laptop,'an older answer changes nothing');
 phone=restart(phone,deck,t++);assert.deepEqual(phone.cards,{});laptop=adopt(laptop,pack(phone));assert.deepEqual(laptop.cards,{});
 assert.deepEqual(clean(JSON.parse(JSON.stringify(laptop))),laptop);assert.equal(pack(answer(laptop,x,true,1))[x][0],2,'answered again after the start anew, even by a slow clock');
}
// The teacher sees each formula once, and a mistake on either side counts.
{
 const s='(a+b)^2',d='(a−b)^2',k='a^3+b^3',v=raw=>overview(raw).topics[0],names=l=>l.map(r=>r.name);
 const t=v({[s]:[3,20,9,2,0],['r:'+s]:[1,5,8,3,2],[d]:[3,20,7,2,0],['r:'+k]:[2,10,6,1,0]});
 assert.deepEqual([names(t.confused),names(t.known),names(t.learning),t.unseen.length],[['Квадрат суми'],['Квадрат різниці'],['Сума кубів'],4]);
 assert.deepEqual([t.confused[0].n,t.confused[0].miss,t.confused[0].sides],[5,2,['reverse']]);
 assert.equal(overview({[s]:[3,20,9,2,0]}).at,9);assert.equal(overview(undefined).at,0);assert.equal(v({[s]:[-1,0,9,0,0]}).unseen.length,7);
}
console.log('Flash cards: OK');
