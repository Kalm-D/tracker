'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const Core=require('../public/shared/tracker-market-live.js');
const {buildFeed}=require('../tools/dnse-local/Tracker-DNSE-Live.cjs');
const at=s=>Date.parse(s);
test('Mã HNX đổi sang HOSE từ phiên 28/12/2026; HOSE và UPCoM giữ nguyên',()=>{
 assert.equal(Core.listedExchange('HNX',at('2026-12-27T16:59:00Z')),'HNX');
 assert.equal(Core.listedExchange('HNX',at('2026-12-27T17:00:00Z')),'HOSE');
 assert.equal(Core.listedExchange('HOSE',at('2027-01-04T03:00:00Z')),'HOSE');
 assert.equal(Core.listedExchange('UPCOM',at('2027-01-04T03:00:00Z')),'UPCOM');
});
function feedAt(stamp){
 class Socket extends EventTarget{
  constructor(){super();Socket.instance=this;}
  send(){}close(){}
  emit(data){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(data)}));}
 }
 const feed=buildFeed({key:'dummy',secret:'dummy',now:()=>stamp,Socket,log:()=>{}});
 feed.tick();const s=Socket.instance;s.emit({action:'welcome'});s.emit({action:'auth_success'});s.emit({action:'subscribed'});
 const t=stamp/1000-60;return {feed,emit:marketId=>s.emit({symbol:'MBS',marketId,boardId:'G1',matchPrice:14.6,totalVolumeTraded:1000,time:{Seconds:t,Nanos:1}}),t};
}
test('Bộ thử DNSE nhận giá MBS ở HOSE sau chuyển sàn, vẫn chặn sàn sai',()=>{
 const before=feedAt(at('2026-12-23T03:00:00Z'));
 before.emit('STO');assert.equal(before.feed.readQuotes(new Set(['HOSE:MBS','HNX:MBS'])).quotes.length,0);
 before.emit('STX');assert.deepEqual(before.feed.readQuotes(new Set(['HNX:MBS'])).quotes.map(q=>q.exchange),['HNX']);
 before.feed.stop();
 const after=feedAt(at('2026-12-28T03:00:00Z'));
 after.emit('STX');assert.equal(after.feed.readQuotes(new Set(['HOSE:MBS','HNX:MBS'])).quotes.length,0);
 after.emit('STO');assert.deepEqual(after.feed.readQuotes(new Set(['HOSE:MBS'])).quotes,[{symbol:'MBS',exchange:'HOSE',price:14600,time:after.t,volume:1000}]);
 after.feed.stop();
});
test('Trang Tracker hỏi giá MBS ở HOSE từ 28/12/2026',()=>{
 const code=fs.readFileSync(path.join(__dirname,'../public/shared/tracker-local-companion.js'),'utf8');
 const win={location:{origin:'https://kalm-d.github.io',pathname:'/tracker/',hash:'#dnse-local'},opener:{},addEventListener(){},document:{readyState:'loading',addEventListener(){},getElementById:()=>null}};
 win.window=win;const ctx=vm.createContext({...win,Intl,Date,URL,Object,Error,Map,Set,Number,JSON,Promise,Event:class{},fetch(){},setTimeout(){},clearTimeout(){},setInterval(){},clearInterval(){}});
 vm.runInContext(code,ctx);
 const hook=ctx.window.TrackerLocalCompanion;
 assert.equal(hook.pilotNow(at('2026-12-23T03:00:00Z')).MBS,'HNX');
 assert.equal(hook.pilotNow(at('2026-12-28T03:00:00Z')).MBS,'HOSE');
 assert.equal(hook.pilotNow(at('2026-12-28T03:00:00Z')).FPT,'HOSE');
 assert.equal(hook.pilotNow(at('2026-12-28T03:00:00Z')).MSR,'UPCOM');
});
