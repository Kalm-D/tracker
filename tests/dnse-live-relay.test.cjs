'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../server/ai/dnse-live-relay.cjs');
const token='dummy_fixture_token_1234567890';
const env={TRACKER_DNSE_LIVE_RELAY_AUTHORIZED:'true',TRACKER_DNSE_LIVE_RELAY_ORIGIN:'https://dnse-fixture.example.com',TRACKER_DNSE_LIVE_RELAY_TOKEN:token};
const now=Date.parse('2026-12-11T03:30:00Z');
const quotes=new URLSearchParams({symbols:'UPCOM:MSR'});
const feed={source:'fixture',priceUnit:'VND',volumeUnit:'shares',quotes:[{symbol:'MSR',exchange:'UPCOM',time:now/1000,price:54000,volume:500}]};
test('DNSE relay is disabled without approval, separate token, and exact HTTPS origin',()=>{
  assert.equal(create({},()=>assert.fail()),null);
  assert.equal(create({...env,TRACKER_DNSE_LIVE_RELAY_TOKEN:''}),null);
  assert.equal(create({...env,TRACKER_DNSE_LIVE_RELAY_ORIGIN:'https://127.0.0.1'}),null);
});
test('DNSE relay only sends canonical read-only routes, strips arbitrary response data, coalesces, and caches',async()=>{
  let n=0;
  const app=create(env,async(u,o)=>{
    n++;assert.equal(u,'https://dnse-fixture.example.com/v1/quotes?symbols=UPCOM%3AMSR');
    assert.equal(o.headers.Authorization,'Bearer '+token);assert.equal(o.redirect,'error');
    assert.equal(o.credentials,'omit');assert.ok(!o.headers.Cookie);
    return Response.json({...feed,other:token,quotes:[{...feed.quotes[0],private:token}]});
  },()=>now);
  await assert.rejects(app.read('orders',quotes),{status:404});
  await assert.rejects(app.read('quotes',new URLSearchParams('symbols=UPCOM%3AMSR&url=https%3A%2F%2Fother.invalid')),{status:400});
  const data=await Promise.all([app.read('quotes',quotes),app.read('quotes',quotes)]);
  assert.equal(data[0].source,'DNSE · Owner');assert.equal(data[0].quotes[0].price,54000);
  assert.ok(!JSON.stringify(data).includes(token));
  assert.deepEqual(await app.read('quotes',quotes),data[0]);assert.equal(n,1);
});
test('DNSE relay honors 429 without echoing upstream details',async()=>{
  let n=0;
  const app=create(env,async()=>{n++;return new Response(token,{status:429,headers:{'Retry-After':'90'}});},()=>now);
  await assert.rejects(app.read('quotes',quotes),e=>e.status===429&&e.retryAfter>=89&&!e.message.includes(token));
  await assert.rejects(app.read('quotes',quotes),e=>e.status===429);
  assert.equal(n,1);
});
