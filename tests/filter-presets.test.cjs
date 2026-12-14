'use strict';
// Khu Bộ lọc gộp 5 nút chế độ, 18 nhóm pipeline và 5 mẫu Trading. Kiểm tra mọi bộ lọc cũ vẫn tới được
// và cho đúng lựa chọn như trước (cùng hàm activateCompactMode / setSelectedStages, không đổi buildStages).
const {test}=require('node:test'),A=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const E=require('../public/shared/tracker-bounce-engine.js');
const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
const tradingUi=fs.readFileSync(path.join(__dirname,'../public/shared/tracker-trading-ui.js'),'utf8');
const slice=(from,to)=>{const a=html.indexOf(from),b=html.indexOf(to,a+from.length);A.ok(a>=0&&b>a,'missing '+from);return html.slice(a,b);};

function harness(store=new Map()){
  const els=new Map(),calls=[],toasts=[],dialogs={prompt:[],confirm:[]};
  const node=id=>{if(!els.has(id))els.set(id,{id,value:'',innerHTML:'',open:false,hidden:false,textContent:'',dataset:{},listeners:{},addEventListener(t,f){this.listeners[t]=f;},scrollIntoView(){},querySelector(){return null;}});return els.get(id);};
  const ctx={
    window:{TrackerBounceEngine:E,Tracker140:{switchView:v=>calls.push(['view',v])},TrackerTradingUI:{setSetup:k=>calls.push(['setup',k])},TrackerAccountId:null,
      prompt:(q,d)=>{dialogs.prompt.push([q,d]);return dialogs.nextPrompt===undefined?d:dialogs.nextPrompt;},
      confirm:q=>{dialogs.confirm.push(q);return dialogs.nextConfirm!==false;}},
    document:{querySelector:()=>null,addEventListener(){}},
    localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v))},
    TrackerWatchlist:{storageKey:(k,id)=>id?k+':'+id:k},
    toast:t=>toasts.push(t),
    state:{stages:{},currentTab:'HOSE',selectedStages:[]},
    compactMode:'all',compactOffset:3,renders:0,
    escapeHtml:v=>String(v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]),
    $:node
  };
  ctx.renderAll=()=>{ctx.renders++;ctx.renderTable();};
  ctx.renderTable=()=>{vm.runInContext('renderFilterPresetSelect(compactMode==="evidence",getSelectedStages())',ctx);};
  vm.createContext(ctx);
  vm.runInContext(slice('const stageMeta = [','];').replace('const stageMeta','var stageMeta')+'];',ctx);
  vm.runInContext(slice('function getSelectedStages()','function intersectStageRows'),ctx);
  vm.runInContext(slice('function activateCompactMode(mode){','$("compactReset").onclick'),ctx);
  for(const [k] of ctx.stageMeta)ctx.state.stages[k]=[{ticker:k.toUpperCase()}];
  return {ctx,calls,node,toasts,dialogs,store};
}
const optionValues=inner=>[...inner.matchAll(/<option value="([^"]*)"/g)].map(m=>m[1]);

test('preset buttons keep the old five modes and only use real stage keys',()=>{
  const {ctx}=harness(),keys=new Set(ctx.stageMeta.map(([k])=>k));
  const markup=slice('<div id="compactModes"','</div>');
  const modes=[...markup.matchAll(/data-compact-mode="([^"]+)"/g)].map(m=>m[1]);
  for(const old of ['all','topRanked','breakout','watchlist','evidence'])A.ok(modes.includes(old),old);
  for(const m of modes)A.ok(m==='all'||m==='evidence'||keys.has(m),m);
  A.match(markup,/data-filter-trading/);
  A.match(markup,/id="compactFilterAll"/);
});

test('"Bộ lọc khác" lists every pipeline group and every Trading pattern',()=>{
  const {ctx,node}=harness();
  ctx.renderFilterPresetSelect(false,[]);
  const values=optionValues(node('compactFilterAll').innerHTML);
  for(const [k] of ctx.stageMeta)A.ok(values.includes(k),k);
  A.ok(values.includes('trading:'));
  for(const k of Object.keys(E.SETUPS))A.ok(values.includes('trading:'+k),k);
  A.equal(Object.keys(E.SETUPS).length,5);
});

test('choosing a group gives the same selection as its pipeline card',()=>{
  for(const [k] of harness().ctx.stageMeta){
    const viaPreset=harness(),viaCard=harness();
    const box=viaPreset.node('compactFilterAll');box.value=k;box.listeners.change({target:box});
    vm.runInContext(`selectStage(${JSON.stringify(k)},{replace:true})`,viaCard.ctx);
    A.deepEqual([...viaPreset.ctx.getSelectedStages()],[...viaCard.ctx.getSelectedStages()],k);
    A.deepEqual([...viaPreset.ctx.getSelectedStages()],[k]);
    for(const h of [viaPreset,viaCard]){A.equal(vm.runInContext('compactMode',h.ctx),'all');A.equal(h.ctx.state.currentTab,'all');}
  }
});

test('old mode buttons select exactly what they selected before',()=>{
  const expected={all:[],topRanked:['topRanked'],breakout:['breakout'],watchlist:['watchlist'],evidence:[]};
  for(const [mode,want] of Object.entries(expected)){
    const {ctx,node}=harness();
    node('compactModes').listeners.click({target:{closest:s=>s==='[data-compact-mode]'?{dataset:{compactMode:mode}}:null}});
    A.deepEqual([...ctx.getSelectedStages()],want,mode);
    A.equal(vm.runInContext('compactMode',ctx),mode==='evidence'?'evidence':'all');
  }
});

test('Trading presets open the Trading view with the chosen pattern',()=>{
  const {calls,node}=harness(),box=node('compactFilterAll');
  box.value='trading:wyckoffSpring';box.listeners.change({target:box});
  A.deepEqual(calls,[['view','trading'],['setup','wyckoffSpring']]);
  A.equal(box.value,'');
  const h=harness();
  h.node('compactModes').listeners.click({target:{closest:s=>s==='[data-filter-trading]'?{}:null}});
  A.deepEqual(h.calls,[['view','trading'],['setup','']]);
  A.match(tradingUi,/Object\.freeze\(\{render,setSetup\}\)/);
  A.match(tradingUi,/data(set)?\.tradingBack/);
});

test('menus reach Trading through Bộ lọc instead of a separate tab',()=>{
  A.match(html,/<button data-v="trading" hidden>Trading<\/button>/);
  const items=html.slice(html.indexOf('const navItems='),html.indexOf(';',html.indexOf('const navItems=')));
  A.doesNotMatch(items,/'trading'/);
  A.match(html,/v==='trading'&&x\.dataset\.v==='screener'/);
});

test('saving the current filter stores groups, Lọc thêm and ngành, and brings them back',()=>{
  const store=new Map(),h=harness(store);
  vm.runInContext('setSelectedStages(["leader","survivor"])',h.ctx);
  h.ctx.state.currentTab='hose';h.node('searchInput').value='Ngân hàng';
  h.dialogs.nextPrompt='Leader HOSE';
  h.node('compactFilterSave').listeners.click();
  const saved=JSON.parse(store.get('trackerSavedFilters'));
  A.equal(saved.length,1);
  A.deepEqual({name:saved[0].name,stages:saved[0].stages,tab:saved[0].tab,search:saved[0].search,evidence:saved[0].evidence},{name:'Leader HOSE',stages:['leader','survivor'],tab:'hose',search:'Ngân hàng',evidence:false});
  const box=h.node('compactFilterAll');
  A.ok(optionValues(box.innerHTML).includes('saved:'+saved[0].id));
  A.equal(box.value,'saved:'+saved[0].id);
  A.equal(h.node('compactFilterDelete').hidden,false);
  // Đổi sang bộ lọc khác rồi chọn lại bộ lọc đã lưu: phải ra đúng lựa chọn cũ.
  box.value='all';box.listeners.change({target:box});
  A.deepEqual([...h.ctx.getSelectedStages()],[]);A.equal(h.ctx.state.currentTab,'all');A.equal(h.node('searchInput').value,'');
  A.equal(h.node('compactFilterDelete').hidden,true);
  box.value='saved:'+saved[0].id;box.listeners.change({target:box});
  A.deepEqual([...h.ctx.getSelectedStages()].sort(),['leader','survivor']);
  A.equal(h.ctx.state.currentTab,'hose');A.equal(h.node('searchInput').value,'Ngân hàng');
  A.equal(vm.runInContext('compactMode',h.ctx),'all');
});

test('a saved filter gives the same rows as choosing the same groups by hand',()=>{
  const store=new Map(),a=harness(store),b=harness(store);
  vm.runInContext('setSelectedStages(["leader","survivor"])',a.ctx);a.ctx.state.currentTab='hnx';
  a.dialogs.nextPrompt='Thử';a.node('compactFilterSave').listeners.click();
  const id=JSON.parse(store.get('trackerSavedFilters'))[0].id;
  const box=b.node('compactFilterAll');box.value='saved:'+id;box.listeners.change({target:box});
  vm.runInContext('setSelectedStages(["leader","survivor"])',a.ctx);
  A.deepEqual([...b.ctx.getSelectedStages()].sort(),[...a.ctx.getSelectedStages()].sort());
  A.equal(b.ctx.state.currentTab,a.ctx.state.currentTab);
});

test('saving needs a choice, a name and skips duplicates; delete asks first',()=>{
  const store=new Map(),h=harness(store);
  h.ctx.state.currentTab='all';
  h.node('compactFilterSave').listeners.click();
  A.equal(store.has('trackerSavedFilters'),false);A.match(h.toasts.at(-1),/Chọn ít nhất/);
  vm.runInContext('setSelectedStages(["breakout"])',h.ctx);
  h.dialogs.nextPrompt='   ';h.node('compactFilterSave').listeners.click();
  A.equal(store.has('trackerSavedFilters'),false);
  h.dialogs.nextPrompt=null;h.node('compactFilterSave').listeners.click();
  A.equal(store.has('trackerSavedFilters'),false);
  h.dialogs.nextPrompt='Vượt nền của tôi';h.node('compactFilterSave').listeners.click();
  h.node('compactFilterSave').listeners.click();
  A.equal(JSON.parse(store.get('trackerSavedFilters')).length,1);A.match(h.toasts.at(-1),/đã được lưu/);
  const del=h.node('compactFilterDelete');
  h.dialogs.nextConfirm=false;del.listeners.click({currentTarget:del});
  A.equal(JSON.parse(store.get('trackerSavedFilters')).length,1);
  h.dialogs.nextConfirm=true;del.listeners.click({currentTarget:del});
  A.equal(JSON.parse(store.get('trackerSavedFilters')).length,0);
  A.deepEqual([...h.ctx.getSelectedStages()],['breakout'],'deleting keeps the current results');
});

test('saved filters are kept per account and ignore bad stored entries',()=>{
  const store=new Map([['trackerSavedFilters:owner',JSON.stringify([{id:'a1',name:'Tốt',stages:['leader','notAStage'],tab:'hose',search:'',evidence:false},{id:'<x>',name:'Xấu',stages:[]},{name:'',id:'b2'},'rác'])]]);
  const h=harness(store);h.ctx.window.TrackerAccountId='owner';
  const list=vm.runInContext('readSavedFilters()',h.ctx);
  A.equal(list.length,1);A.deepEqual([...list[0].stages],['leader']);
  h.ctx.window.TrackerAccountId=null;
  A.equal(vm.runInContext('readSavedFilters()',h.ctx).length,0);
});

function notifyHarness(watch,signals,stale=0){
  const panel={innerHTML:'',querySelector:()=>null},badge={textContent:'',style:{}};
  const metrics=Object.keys(signals).map(t=>({ticker:t}));
  const adv=new Map(Object.entries(signals).map(([t,s])=>[t,{confluence:s.c||0,vcp:{confidence:s.v||0},wyckoff:{upthrust:!!s.u},bollinger:{squeeze:s.b?'EXTREME':'NONE'}}]));
  const ctx={state:{watchlist:new Set(watch),quality:{groups:{stale:Array(stale).fill(0)}}},advMap:adv,meta:{},currentMetrics:()=>metrics,closeNotifications(){},
    esc:s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
    document:{addEventListener(){},getElementById:id=>id==='v2NotifyPanel'?panel:id==='v2NotifyBadge'?badge:null},setTimeout};
  vm.createContext(ctx);
  vm.runInContext(slice('function signalList(a){','function setupPalette(){'),ctx);
  vm.runInContext('buildNotifications()',ctx);
  return {ctx,panel,badge};
}

test('bell counts only Watchlist stocks, one line per stock',()=>{
  const {ctx,badge,panel}=notifyHarness(['FPT'],{FPT:{c:90,v:95,u:true},HPG:{c:92,v:90},XYZ:{u:true,b:true}});
  A.equal(ctx.meta.notifications.length,1);
  A.equal(ctx.meta.notifications[0].type,'bad');
  A.match(ctx.meta.notifications[0].text,/^FPT: Confluence 90\/100 · VCP quality 95\/100 · Wyckoff Upthrust/);
  A.equal(badge.textContent,'1');
  A.match(panel.innerHTML,/Tín hiệu toàn thị trường \(\d+\)/);
  A.doesNotMatch(panel.innerHTML,/Notification Center/);
});

test('market-wide signals keep the old list, hidden from the badge',()=>{
  const {ctx,badge}=notifyHarness([],{FPT:{c:90,v:95,u:true},HPG:{c:92,v:90},XYZ:{u:true,b:true}});
  A.equal(badge.style.display,'none');
  A.deepEqual([...ctx.meta.marketNotifications].map(x=>x.text),[
    'HPG: Confluence 92/100.','HPG: VCP quality 90/100.',
    'FPT: Confluence 90/100.','FPT: VCP quality 95/100.','FPT: Wyckoff Upthrust được phát hiện.',
    'XYZ: Wyckoff Upthrust được phát hiện.','XYZ: Bollinger extreme squeeze — chờ xác nhận hướng.']);
});

test('stale data still shows in the bell, and an empty Watchlist explains what to do',()=>{
  const a=notifyHarness([],{},3);
  A.equal(a.ctx.meta.notifications.length,1);A.match(a.ctx.meta.notifications[0].text,/3 mã đang stale/);
  const b=notifyHarness([],{});
  A.match(b.panel.innerHTML,/Chưa có thông báo\. Lưu mã vào Watchlist/);
  A.match(html,/document\.dispatchEvent\(new CustomEvent\("tracker-watchlist-change"\)\)/);
  A.match(html,/addEventListener\('tracker-watchlist-change',\(\)=>buildNotifications\(\)\)/);
});
