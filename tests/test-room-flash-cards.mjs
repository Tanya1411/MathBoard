// The order of flash cards: a card with a mistake returns sooner and more often than the known ones.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {decks,fresh,clean,next,answer,learned}=createRequire(import.meta.url)('../public/flash-cards.js');
const tick=text=>Function('a','b','return '+text.replace(/−/g,'-').replace(/\^/g,'**').replace(/(\d|[ab]|\))(?=[ab(])/g,'$1*'))(3,2);
for(const deck of Object.values(decks)){
 assert.equal(deck.length,7);assert.equal(new Set(deck.map(c=>c.id)).size,7);
 for(const card of deck)assert.equal(tick(card.front),tick(card.back),card.id);
}
for(const [name,deck] of Object.entries(decks)){
 const hard=deck[1].id,seen=[];let state=fresh();
 for(let i=0;i<60;i++){const card=next(deck,state);assert.notEqual(card.id,state.last);seen.push(card.id);state=answer(state,card.id,card.id!==hard)}
 const times=id=>seen.filter(v=>v===id).length;
 for(const card of deck){assert(times(card.id)>0);if(card.id!==hard)assert(times(hard)>=2*times(card.id),name+' '+card.id)}
 assert.equal(seen.indexOf(hard,2),4,'after a mistake the card returns in three turns');
 assert.equal(learned(deck,state),6);
 // The next visit starts with the card that is still hard.
 const again=clean(JSON.parse(JSON.stringify(state)));assert.deepEqual(again,state);
 // Two right answers in a row are not enough after a mistake.
 let better=answer(answer(again,hard,true),hard,true);assert.equal(learned(deck,better),6);
 better=answer(better,hard,true);assert.equal(learned(deck,better),7);
}
for(const bad of [null,5,{turn:-1,cards:5},{turn:'x',cards:{'(a+b)^2':{level:9,due:1}}}])assert.deepEqual(clean(bad),fresh());
console.log('Flash cards: OK');
