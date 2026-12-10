'use strict';
const Q=require('../../public/shared/data-quality.js');
const ending='2026-12-09';
function dates(n){
  const result=[ending];
  while (result.length<n)result.unshift(Q.previous(result[0]));
  return result;
}
function make(ticker,levels,lastCandles,extra={}){
  const prices=[...levels,...lastCandles],tradeDates=dates(prices.length);
  const rows=prices.map((p,i)=>{
    const x=typeof p==='number'?{close:p}:p;
    return {ticker,exchange:extra.exchange||'HOSE',sector:'Dữ liệu mô phỏng',date:tradeDates[i],
      volume:220000,open:x.close,low:x.close-75,high:x.close+75,...x};
  });
  return {ticker,date:ending,exchange:rows.at(-1).exchange,rows,close:rows.at(-1).close,dataQuality:'D0',liquidityPass:true,avgVol20:220000,avgValue20B:5,sector:'Dữ liệu mô phỏng',historyTier:'full'};
}
const rising=(lo,hi,n)=>Array.from({length:n},(_,i)=>lo+(hi-lo)*i/(n-1));
const wave=(n,base,steps)=>Array.from({length:n},(_,i)=>base+steps[i%steps.length]);
const breakout=()=>make('FPT',[...rising(19400,23500,195),...wave(21,23900,[0,400,-350,500,-150,225,-200])],
 [{close:24535,high:24620,low:24450,volume:480000}]);
const pullback=()=>make('MBB',[...rising(18500,23500,192),...wave(24,24400,[0,150,-50,50,0,120])],
 [{close:25100},{close:25800},{close:25100},{close:24700},{close:24580},{close:24520,high:24570,low:24470},{close:24635,high:24665,low:24590}]);
const bollinger=()=>make('HPG',[...rising(22500,24900,196),...wave(20,25000,[450,450,450,0,0,-350,-350,-350])],
 [{close:24120,high:24150,low:24100},{close:24172,high:24180,low:24145},{close:24190,high:24210,low:24166}]);
const divergence=()=>make('GMD',[...rising(18200,26500,195)],
 [26600,27200,26700,25900,25800,26200,25750,25300,25100,24900,24700,24480,
  {close:24600,high:24780,low:24440},{close:24760,high:24840,low:24510},{close:24800,high:24875,low:24625},
  {close:24750,high:24845,low:24560},{close:24720,high:24800,low:24540},{close:24690,high:24830,low:24580},
  {close:24640,high:24780,low:24530},{close:24580,high:24745,low:24440},{close:24555,high:24700,low:24335},
  {close:24580,high:24725,low:24420},{close:24640,high:24800,low:24480},{close:24730,high:24820,low:24635},
  {close:24890,low:24720,high:24920}]);
function runInput(metrics,mode='UPTREND'){
  return {metrics,asOf:ending,marketRegime:{key:mode},dataStatus:'FRESH',isDemo:false,activeQualityGroup:'recent',meta:{asOf:ending,snapshotKind:'EOD',isDemo:false}};
}
module.exports={make,runInput,ending,breakout,pullback,bollinger,divergence};
