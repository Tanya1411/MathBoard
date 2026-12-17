import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=n=>readFileSync(new URL('../public/'+n,import.meta.url),'utf8');
const rooms=read('rooms.js'),workspace=read('google-workspace.js');
new vm.Script(rooms);new vm.Script(workspace);
const a=rooms.indexOf('function renderAccountServices('),b=rooms.indexOf('function renderTeacherAuth(){',a);assert.ok(a>=0&&b>a);
const fields=Object.fromEntries(['[data-teacher-services]','[data-account-classroom]','[data-account-drive-state]','[data-account-classroom-state]'].map(k=>[k,{}]));
let active=true,available=true,opened=0,closed=0,cancelled=0;
const dialog={open:true,close(){this.open=false;closed++;}};
const ctx=vm.createContext({q:k=>fields[k],window:{mbWorkspaceClassroom:{available:()=>available,open(){assert.equal(dialog.open,false);opened++;}}},teacherActive:()=>active,workspaceGrant:()=>null,teacherSigningIn:false,teacherDeleting:false,dialog,cancelTeacherAuthClose(){cancelled++;}});
vm.runInContext(rooms.slice(a,b),ctx);
ctx.renderAccountServices(true,true);assert.equal(fields['[data-teacher-services]'].hidden,false);assert.equal(fields['[data-account-drive-state]'].textContent,'Підключено');assert.equal(fields['[data-account-classroom-state]'].textContent,'Відкрити');assert.equal(fields['[data-account-classroom]'].disabled,false);
ctx.openAccountClassroom();assert.equal(opened,1);assert.equal(closed,1);assert.equal(cancelled,1);
available=false;ctx.renderAccountServices(true,false);assert.equal(fields['[data-account-classroom]'].disabled,true);assert.equal(fields['[data-account-drive-state]'].textContent,'Не підключено');ctx.openAccountClassroom();assert.equal(opened,1);
active=false;ctx.renderAccountServices(false,false);assert.equal(fields['[data-teacher-services]'].hidden,true);ctx.openAccountClassroom();assert.equal(opened,1);
const p=rooms.indexOf('function positionTeacherMenu(){'),q=rooms.indexOf('function open(requestedScreen)',p);assert.ok(p>=0&&q>p);const props={};let width=400;
const anchor={getClientRects:()=>[{}],getBoundingClientRect:()=>({bottom:45,right:390})};const menu={open:true,classList:{contains:()=>true},style:{setProperty(k,v){props[k]=v;}}};const layout=vm.createContext({dialog:menu,document:{getElementById:()=>anchor,documentElement:{get clientWidth(){return width;}}},window:{innerHeight:700}});vm.runInContext(rooms.slice(p,q),layout);layout.positionTeacherMenu();assert.equal(props['--mb-teacher-menu-width'],'260px');assert.equal(props['--mb-teacher-menu-left'],'130px');width=250;layout.positionTeacherMenu();assert.equal(props['--mb-teacher-menu-width'],'234px');assert.equal(props['--mb-teacher-menu-left'],'8px');
const cfg={window:{}};vm.runInNewContext(read('google-config.js'),cfg);assert.equal(cfg.window.MMCO_GOOGLE_CONFIG.classroomEnabled,true);assert.equal(cfg.window.MMCO_GOOGLE_CONFIG.calendarEnabled,true);assert.ok(workspace.includes("open:(kind='classroom')"));console.log('Compact account menu, Drive status and Classroom entrypoint verified');

assert.ok(!rooms.includes('data-account-all'),'Redundant account-wide connection button must not be present');
assert.ok(rooms.includes('b.onclick=()=>beginUnifiedLogin(false)'),'Existing Google login behavior must remain unchanged');

assert.ok(!rooms.includes('if(all&&!all.hidden'),'Removed account button must not be referenced during successful sign-in');
