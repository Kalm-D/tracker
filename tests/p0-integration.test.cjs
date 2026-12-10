'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),cp=require('node:child_process');
const root=path.join(__dirname,'..'),Q=require('../public/shared/data-quality.js'),B=require('../public/backtest/engine.js'),E=require('../public/shared/tracker-engine.js'),{Accounts,passwordHash}=require('../server/ai/accounts.cjs'),State=require('../tools/ai-state.cjs');
test('CSV đi qua validator chung; dữ liệu lỗi/duplicate giữ bản trước; cùng hash không reset bộ lọc',()=>{
 const html=fs.readFileSync(path.join(root,'public/index.html'),'utf8'),run=html.slice(html.indexOf('    function runScreener()'),html.indexOf('    function buildStages()',html.indexOf('    function runScreener()'))),bridge=html.slice(html.indexOf('    window.TrackerDataBridge = {'),html.indexOf('    window.dispatchEvent(new CustomEvent("tracker-data-status"));',html.indexOf('      getState() { return state; }')));
 const good={ticker:'FPT',date:'2026-10-30',open:100,high:105,low:99,close:104,volume:1000},state={rawRows:[good,{...good,ticker:'VCB',high:1}],lastDataSource:'CSV',selectedStages:['leader'],currentTab:'watchlist',activeQualityGroup:'D0'},events=[];let calculations=0;
 const context=vm.createContext({state,TrackerDataQuality:Q,window:{dispatchEvent:e=>events.push(e.type)},CustomEvent:class{constructor(type){this.type=type;}},toast:()=>{},resolveRowExchanges:x=>x,knownExchangeReferences:()=>{},buildSeries:E.buildSeries,analyzeDataQuality:()=>({}),rebuildPipelineForActiveQuality:()=>calculations++,renderAll:()=>{},qualityGroupLabel:x=>x});vm.runInContext(run+bridge,context);context.runScreener();assert.equal(state.rawRows.length,1);assert.equal(state.dataMeta.validation.invalidRows,1);assert.equal(state.dataMeta.asOf,good.date);const series=state.series;
 state.rawRows=[good,good];context.runScreener();assert.equal(state.rawRows.length,1);assert.equal(state.series,series);assert.equal(state.dataQuality.status,'INVALID');assert.equal(calculations,1);
 state.dataMeta.snapshotId='fixture-hash';context.window.TrackerDataBridge.loadRows([good],'shared',{...state.dataMeta,quality:{status:'FRESH'}});assert.equal(calculations,1);assert.deepEqual(state.selectedStages,['leader']);assert.equal(state.currentTab,'watchlist');assert.ok(events.includes('tracker-data-status'));
});
test('Backup tài khoản round-trip giữ hash/quyền; cờ rollback không xóa tài khoản',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tracker-account-backup-'));try{const source=path.join(dir,'source'),env={TRACKER_AI_PASSWORD_HASH:passwordHash('fixture-owner-password')},a=new Accounts({dir:source,env}),user=a.create(a.owner(),{username:'fixture-user',password:'fixture-user-password',canResearch:true});State.backup(source,path.join(dir,'backup'));assert.equal(State.verify(path.join(dir,'backup')).manifest.includesCredentials,true);const restored=path.join(dir,'restored');assert.equal(State.restore(path.join(dir,'backup'),restored).credentialsRestored,true);const b=new Accounts({dir:restored,env});assert.equal(b.authenticate({username:'fixture-user',password:'fixture-user-password'}).id,user.id);const disabled=new Accounts({dir:restored,env:{...env,TRACKER_ACCOUNTS_ENABLED:'false'}});assert.equal(disabled.authenticate({username:'fixture-user',password:'fixture-user-password'}),null);assert.equal(disabled.users.length,1);assert.equal(disabled.authenticate({password:'fixture-owner-password'}).role,'owner');}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('Artifact Pages không chứa tài nguyên Backtest, vẫn giữ Screener và Watchlist',()=>{
 fs.mkdirSync(path.join(root,'work'),{recursive:true});const dir=fs.mkdtempSync(path.join(root,'work/pages-test-'));try{const target=path.join(dir,'site');cp.execFileSync(process.execPath,['tools/prepare-pages.cjs',target],{cwd:root});assert.ok(fs.existsSync(path.join(target,'index.html')));assert.ok(fs.existsSync(path.join(target,'shared/watchlist-data.js')));assert.equal(fs.existsSync(path.join(target,'backtest')),false);assert.ok(fs.existsSync(path.join(root,'public/backtest/worker.js')));}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('Screener hiển thị mã và giữ thao tác Chi tiết, Watchlist khi bỏ nút AI', () => {
 const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
 const source = html.slice(html.indexOf('function rowHtml(x, compact = false)'), html.indexOf('function openDetail(ticker)'));
 const format = value => String(value ?? '');
 const render = vm.runInNewContext('(' + source.trim() + ')', {
  escapeHtml: format, pill: format, fmtPrice: format, fmtNum: format, fmtPct: format,
  gradeTone: format, scorePill: format, state: { watchlist: new Set() }
 });
 const row = render({ ticker: 'FPT' });
 assert.doesNotMatch(row, /data-ai-ticker/);
 assert.match(row, /<span class="ticker">FPT<\/span>/);
 assert.match(row, /data-detail="FPT"/);
 assert.match(row, /data-watch="FPT"/);
 const compact = render({ ticker: 'FPT' }, true);
 assert.match(compact, /data-screener-info="FPT">i<\/button>/);
 assert.doesNotMatch(compact, /data-watch=/);
});
test('Đổi danh tính chấm dứt worker/poll và đóng DB Backtest; không xóa lịch sử',async()=>{
 const elements=new Map(),listeners=new Map(),closed=[],workers=[];const element=()=>({value:'',dataset:{},classList:{contains:()=>false},append(){},remove(){this.removed=true;},addEventListener(){}}),get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
 const identity='11111111-1111-4111-8111-111111111111',window={TrackerAccountId:identity,Tracker140:{},addEventListener(){},removeEventListener(){}},document={getElementById:get,createElement:element,addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:k=>listeners.delete(k),dispatchEvent(){}};
 const db={close:()=>closed.push(true),transaction:()=>({objectStore:()=>({getAll:()=>({})})})},context=vm.createContext({window,document,Tracker140:window.Tracker140,TrackerBacktest:B,TrackerEngine:E,indexedDB:{open(name){assert.equal(name,'tracker-backtest-v1.account.'+identity);const q={result:db};setImmediate(()=>q.onsuccess());return q;}},Worker:class{constructor(){workers.push(this);}postMessage(){}terminate(){this.stopped=true;}},setTimeout,clearTimeout,requestAnimationFrame:()=>{},CustomEvent:class{constructor(type){this.type=type;}}});
 vm.runInContext(fs.readFileSync(path.join(root,'public/backtest/ui.js'),'utf8'),context);await new Promise(setImmediate);assert.equal(workers.length,1);listeners.get('tracker-session')({detail:{id:identity}});assert.equal(workers[0].stopped,undefined);listeners.get('tracker-session')({detail:null});assert.equal(workers[0].stopped,true);assert.equal(closed.length,1);assert.equal(window.TrackerBacktestUI,null);
});
