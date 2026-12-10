'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),C=require('../public/shared/analysis-context.js'),E=require('../public/shared/tracker-engine.js');
function dataset(){
 const base=Array.from({length:240},(_,i)=>({date:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),close:100+i,volume:500,exchange:'HOSE'}));
 return new Map([['VNINDEX',base],['AAA',base],['BBB',base.slice(-65)],['CCC',base.slice(-64)]]);
}
test('Cohort Quant: IPO 65 included separately, stale/distorted ticker only in trace',()=>{
 const series=dataset(),asOf=series.get('AAA').at(-1).date;
 const options={asOf,settings:{engineVersion:E.QUANT_VERSION},corporateWarnings:[{ticker:'AAA',date:series.get('AAA').at(-2).date},{ticker:'BBB',date:'2027-02-01'}]};
 const {context}=C.build(series,options);
 assert.deepEqual(context.eligibleTickers,[]);assert.deepEqual(context.shortTickers,['BBB']);
 assert.equal(context.excluded.find(x=>x.ticker==='AAA').reason,'SUSPECT_UNADJUSTED_SPLIT_OR_DIVIDEND');
 assert.equal(context.excluded.find(x=>x.ticker==='CCC').reason,'INSUFFICIENT_HISTORY');
 const current=C.build(series,{asOf});
 assert.deepEqual(current.context.eligibleTickers,['AAA']);assert.equal(current.context.shortTickers,undefined);
});
