'use strict';
// Khu Bộ lọc gộp 5 nút chế độ, 18 nhóm pipeline và 5 mẫu Trading. Kiểm tra mọi bộ lọc cũ vẫn tới được
// và cho đúng lựa chọn như trước (cùng hàm activateCompactMode / setSelectedStages, không đổi buildStages).
const {test}=require('node:test'),A=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const E=require('../public/shared/tracker-bounce-engine.js');
const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
const tradingUi=fs.readFileSync(path.join(__dirname,'../public/shared/tracker-trading-ui.js'),'utf8');
const slice=(from,to)=>{const a=html.indexOf(from),b=html.indexOf(to,a+from.length);A.ok(a>=0&&b>a,'missing '+from);return html.slice(a,b);};

function harness(){
  const els=new Map(),calls=[];
  const node=id=>{if(!els.has(id))els.set(id,{id,value:'',innerHTML:'',open:false,listeners:{},addEventListener(t,f){this.listeners[t]=f;},scrollIntoView(){},querySelector(){return null;}});return els.get(id);};
  const ctx={
    window:{TrackerBounceEngine:E,Tracker140:{switchView:v=>calls.push(['view',v])},TrackerTradingUI:{setSetup:k=>calls.push(['setup',k])}},
    document:{querySelector:()=>null},
    state:{stages:{},currentTab:'HOSE',selectedStages:[]},
    compactMode:'all',compactOffset:3,renders:0,
    escapeHtml:v=>String(v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]),
    $:node
  };
  ctx.renderAll=()=>{ctx.renders++;};
  vm.createContext(ctx);
  vm.runInContext(slice('const stageMeta = [','];').replace('const stageMeta','var stageMeta')+'];',ctx);
  vm.runInContext(slice('function getSelectedStages()','function intersectStageRows'),ctx);
  vm.runInContext(slice('function activateCompactMode(mode){','$("compactReset").onclick'),ctx);
  for(const [k] of ctx.stageMeta)ctx.state.stages[k]=[{ticker:k.toUpperCase()}];
  return {ctx,calls,node};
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
