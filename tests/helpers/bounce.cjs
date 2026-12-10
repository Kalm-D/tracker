'use strict';
const Q=require('../../public/shared/data-quality.js');
const asOf='2026-12-09';
const candle=(x,extra={})=>typeof x==='number'?{close:x,open:x+35,low:x-120,high:x+120,volume:2000000,...extra}:x;
function make(ticker,tail,book=true){
 const rows=Array.from({length:232-tail.length},(_,i)=>candle(11700+(i%7)*65)).concat(tail.map(x=>candle(x)));
 let date=asOf;
 for(let i=rows.length-1;i>=0;i--){const x=rows[i];rows[i]={...x,date,ticker,exchange:'HOSE',valueMatchedVnd:x.volume*x.close};date=Q.previous(date);}
 if(book)Object.assign(rows.at(-1),{closeBuyVolume:20000,closeSellVolume:10000,floorPriceVnd:rows.at(-1).close*.93});
 return {ticker,exchange:'HOSE',date:asOf,dataQuality:'D0',close:rows.at(-1).close,rows};
}
const springTail=[11300,10850,10450,10100,9800,9590,candle(9606,{open:9486,low:9363,high:9726,volume:4252473})];
const spring=(ticker='Z01',book=true)=>make(ticker,springTail,book);
function input(metrics,isDemo=true){
 return {asOf,metrics,isDemo,activeQualityGroup:'recent',dataStatus:'FRESH',meta:{asOf,isDemo,snapshotKind:'EOD'}};
}
const bb=(ticker='Z03',book=true)=>make(ticker,[
  8986,9286,9586,11766,11656,11435,11367,11467,11370,11325,11045,10939,10992,11008,10851,
  candle(8991,{volume:4000000}),candle(9076,{open:9051,volume:1000000})
],book);
const oversold=(ticker='Z04',book=true)=>make(ticker,[
  8584,8884,9184,11857,11648,11496,11160,11008,10931,10914,10506,10471,10281,10050,9893,
  candle(8610,{volume:4000000}),candle(8649,{open:8624,volume:1000000})
],book);
const climax=(ticker='Z05',book=true)=>make(ticker,[
  11016,10639,10262,9885,9508,candle(8606,{open:8814,high:8840,volume:4324462}),candle(8710,{open:8576,low:8409})
],book);
function divergence(ticker='Z06',book=true){
  const r=require('./trading.cjs').divergence();
  const tail=[23950,22400,20850,19300,20850,22400,23950,25500,23925,22350,20775,19200,19300,19400,19500,19600];
  const rows=r.rows.map((b,i)=>{
    const idx=i-r.rows.length+tail.length,p=tail[idx];
    const x={...b,ticker,exchange:'UPCOM',volume:2000000};
    if(p!==undefined)Object.assign(x,{close:p,open:idx===15?19450:p+25,low:idx===15?19445:p-50,high:p+50});
    return {...x,valueMatchedVnd:x.close*x.volume};
  });
  if(book)Object.assign(rows.at(-1),{closeBuyVolume:20000,closeSellVolume:10000,floorPriceVnd:16660});
  return {...r,ticker,exchange:'UPCOM',close:rows.at(-1).close,rows};
}
module.exports={asOf,candle,make,spring,bb,oversold,climax,divergence,input};

