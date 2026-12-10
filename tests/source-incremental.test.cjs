'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),S=require('../public/shared/source-incremental.js');
test('Source no authorization, no network',()=>assert.throws(()=>S.create({fetcher:()=>assert.fail()}),/quyền/));
test('Rate limiter and Retry-After retry only through approved adapter',async()=>{
 let now=0,n=0;const s=S.create({rightsVerified:true,intervalMs:100,clock:()=>now,pause:async ms=>{now+=ms;},fetcher:async()=>++n===1?new Response('',{status:429,headers:{'Retry-After':'3'}}):new Response('{"data":[]}')});
 assert.deepEqual(await s.json('https://fixture.invalid'),{data:[]});assert.equal(n,2);assert.equal(now,3000);
});
test('Incremental source only requests new dates, validates dates/tickers and retains cache on failure',async()=>{
 const s=S.create({rightsVerified:true,fetcher:()=>assert.fail()});
 const inScope={earliest:'2026-12-01',through:'2026-12-06'};
 const bar=date=>({ticker:'AAA',date});
 const a=await s.refresh('AAA',{...inScope,fetchRows:async from=>{assert.equal(from,'2026-12-01');return [bar('2026-12-02'),bar('2026-12-04')];}});
 assert.equal(a.added,2);
 await assert.rejects(s.refresh('AAA',{...inScope,fetchRows:async from=>{assert.equal(from,'2026-12-05');throw Error('offline');}}),/offline/);
 const b=await s.refresh('AAA',{...inScope,fetchRows:async from=>{assert.equal(from,'2026-12-05');return [bar('2026-12-04'),bar('2026-12-05'),bar('2026-12-07')];}});
 assert.deepEqual(b.rows.map(r=>r.date),['2026-12-02','2026-12-04','2026-12-05']);
});
