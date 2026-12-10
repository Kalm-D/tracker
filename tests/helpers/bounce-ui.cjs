'use strict';
// Fully synthetic data. The names are fictitious fixture ids, not market observations.
const Q=require('../../public/shared/data-quality.js');
const asOf='2026-12-09';
function spring(ticker='Z01',{book=true,turnover=true,confirmed=true}={}){
  const dates=[asOf];while(dates.length<232)dates.unshift(Q.previous(dates[0]));
  const rows=dates.map((date,i)=>{
    const close=i<213?22100:20500;
    return {ticker,exchange:'HOSE',date,open:close,high:close+150,low:close-150,close,volume:660000,...(turnover?{valueMatchedVnd:14200000000}:{})};
  });
  const last=rows.at(-1);
  Object.assign(last,{open:20100,high:20550,low:19800,close:confirmed?20430:20250,volume:960000,floorPriceVnd:19060},
    book?{closeBuyVolume:12000,closeSellVolume:8000}:{});
  return {ticker,exchange:'HOSE',date:asOf,dataQuality:'D0',close:last.close,rows};
}
const metrics=()=>[spring(),spring('Z02',{confirmed:false}),spring('Z03',{book:false}),spring('Z04',{turnover:false})];
const input=(list=metrics())=>({metrics:list,asOf,isDemo:false,dataStatus:'FRESH',activeQualityGroup:'recent',meta:{asOf,isDemo:false,snapshotKind:'EOD'}});
module.exports={asOf,spring,metrics,input};
