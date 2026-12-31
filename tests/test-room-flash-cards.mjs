// The order of flash cards: a card with a mistake returns sooner and more often than the known ones.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {value} from './formula-value.mjs';
const {decks,fresh,clean,next,answer,learned}=createRequire(import.meta.url)('../public/flash-cards.js');
const everything=Object.values(decks).flatMap(d=>[...d.direct,...d.reverse]);
for(const card of everything)assert(Math.abs(value(card.front)-value(card.back))<1e-9*Math.abs(value(card.back)),card.id);
assert.deepEqual(Object.values(decks).map(d=>[d.direct.length,d.reverse.length]),[[7,7],[8,7],[8,6]]);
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
console.log('Flash cards: OK');
