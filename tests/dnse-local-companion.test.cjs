'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {buildFeed,localApp,TARGET}=require('../tools/dnse-local/Tracker-DNSE-Live.cjs');
const stamp=Date.parse('2026-12-11T07:30:00Z'), origin='https://kalm-d.github.io', token='fixture-read-proof';
const fabric={
 status:()=> 'Đã đăng ký',
 readQuotes:keys=>({quotes:[...keys]}),
 readBars:(symbol,exchange,resolution)=>({symbol,exchange,resolution,bars:[]})
};
test('official loopback requires exact origin and bearer, and only supports narrow GET API',async()=>{
 const server=localApp(fabric,token);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const target=base+'/official/v1/quotes?symbols=HOSE:FPT';
 try{
  for(const headers of [{},{Origin:origin},{Origin:'https://different.github.io','X-Tracker-Local':token}]){
   const denied=await fetch(target,{headers});assert.equal(denied.status,403);
  }
  const preflight=await fetch(target,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'x-tracker-local'}});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),origin);
  const headers={Origin:origin,'X-Tracker-Local':token};
  const passed=await fetch(target,{headers});assert.equal(passed.status,200);
  assert.equal(passed.headers.get('Access-Control-Allow-Origin'),origin);
  assert.equal(passed.headers.get('Access-Control-Allow-Credentials'),null);
  assert.deepEqual(await passed.json(),{quotes:['HOSE:FPT']});
  assert.equal((await fetch(target,{method:'POST',headers})).status,405);
  assert.equal((await fetch(base+'/official/v1/quotes?symbols=HOSE:FPT&anything=x',{headers})).status,400);
  assert.equal((await fetch(base+'/local-config.js',{headers})).status,403);
  assert.equal((await fetch(base+'/Tracker-DNSE-Live.cjs')).status,404);
  assert.equal((await fetch(base+'/data/market.json')).status,404);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
test('read-only feed: no trading subscription, preserves exchange and matches prices and volume',()=>{
 class Socket extends EventTarget{
  constructor(url){super();assert.equal(url,TARGET);Socket.instance=this;this.sent=[];}
  send(str){this.sent.push(JSON.parse(str));}
  close(){}
  emit(data){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(data)}));}
 }
 const feed=buildFeed({key:'dummy',secret:'dummy',now:()=>stamp,Socket,log:()=>{}});
 feed.tick();
 const s=Socket.instance;
 s.emit({action:'welcome'});assert.equal(s.sent[0].action,'auth');assert.equal(s.sent[0].api_secret,undefined);
 s.emit({action:'auth_success'});
 assert.deepEqual(s.sent[1].channels.map(c=>c.name),['tick.G1.json','ohlc.1.json','ohlc.5.json','ohlc.15.json','ohlc.1H.json']);
 s.emit({action:'subscribed'});
 const t=stamp/1000-60,d={symbol:'MBS',marketId:'STX',boardId:'G1',matchPrice:14.6,totalVolumeTraded:183180,time:{Seconds:t,Nanos:10}};
 s.emit({...d,marketId:'STO'});assert.equal(feed.readQuotes(new Set(['HNX:MBS'])).quotes.length,0);
 s.emit(d);s.emit({...d,matchPrice:14.5,time:{Seconds:t,Nanos:5}});
 assert.deepEqual(feed.readQuotes(new Set(['HNX:MBS'])).quotes,[{symbol:'MBS',exchange:'HNX',price:14600,time:t,volume:183180}]);
 feed.stop();
});
