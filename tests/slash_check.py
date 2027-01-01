"""Finds fractions that are shown with a slash instead of a bar: in the text of a page and in everything painted on a canvas.

    ctx.add_init_script(slash_check.WATCH)   # before the first page opens
    assert not slash_check.slashes(page)
"""

# Every line that reaches a canvas is remembered after fraction-field.js has taken its fractions out.
WATCH = """(()=>{const painted=window.mbPainted=new Set(),proto=CanvasRenderingContext2D.prototype;
 for(const name of ['fillText','strokeText']){const plain=proto[name];proto[name]=function(text,...rest){if(String(text).includes('/'))painted.add(String(text));return plain.call(this,text,...rest)}}
})()"""

FIND = r"""()=>{
 // A slash that touches a number, a letter of a formula or a bracket; a unit, a counter, a date and a name such as PDF/PNG are not fractions.
 const near=/(?:[\dA-Za-zπ√)²³ⁿ¹⁰⁴-⁹]|^) ?\/ ?(?:[\dA-Za-zπ√(−]|$)/,units=/[а-яіїєґ]\s?\/|\/\s?[а-яіїєґ]/gi;
 const wrong=text=>{
  const list=window.mbTaskCheck?.inText(text);if(list?.some(v=>typeof v!=='string'))return true;
  if(/[!)²³ⁿ] ?\/|\/ ?[(√]/.test(text.replace(units,'')))return true;
  return !list?near.test(text.replace(units,'')):/^\s*\/|\/\s*$/.test(text)&&near.test(text)&&text.trim().length<12; // A fraction torn into pieces: «a/» and «b».
 };
 const out=[...(window.mbPainted||[])].filter(wrong).map(v=>'canvas: '+v);
 const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
 while(walk.nextNode()){
  const n=walk.currentNode,el=n.parentElement;
  if(!n.data.includes('/')||n.data.trim()==='/'||el.closest('script,style,textarea,option,code,pre,mb-slash,[data-counter],[contenteditable=true]')||el.localName==='tspan'&&el.getAttribute('font-size')==='0'||!el.checkVisibility())continue;
  if(wrong(n.data))out.push('page: '+n.data.trim().slice(0,160));
 }
 for(const el of document.querySelectorAll('input[placeholder*="/"]'))if(el.checkVisibility()&&wrong(el.placeholder))out.push('placeholder: '+el.placeholder);
 return out;
}"""


def slashes(page):
    return page.evaluate(FIND)
