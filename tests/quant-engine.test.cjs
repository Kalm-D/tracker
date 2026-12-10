'use strict';
const {test}=require('node:test'), A=require('node:assert/strict');
const E=require('../public/shared/tracker-engine.js');
const config={...E.DEFAULTS,engineVersion:E.QUANT_VERSION,minVol:1,minValueB:0,minPrice:0};
const date=i=>new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10);
const make=(ticker,list,ex='HOSE', volume=1000)=>list.map((p,i)=>({ticker,date:date(i),open:p,close:p,low:p*.998,high:p*1.002,volume:typeof volume==='function'?volume(i):volume,exchange:ex,sector:'fixture'}));
const quality=(tickers=[],corporateActionWarnings=[])=>({byTicker:new Map(tickers.map(t=>[t,{status:'D0',label:'D0',tone:'info',staleSessions:0}])),corporateActionWarnings});
const near=(actual,expected)=>A.ok(Math.abs(actual-expected)<1e-9,`expected ${expected}, got ${actual}`);

test('Wilder RSI seeds SMA then recursively smooths full history; neutral when flat',()=>{
  const h=[44.34,44.09,44.15,43.61,44.33,44.83,45.10,45.42,45.84,46.08,45.89,46.03,45.61,46.28,46.28,46.00,46.03,46.41,46.22,45.64,46.21];
  near(E.rsiValue(h.slice(0,15),14),70.46413502109705);
  near(E.rsiValue(h.slice(0,16),14),66.24961855355505);
  near(E.rsiValue([10,12,11,14,13],2),100*1/1.625);
  A.equal(E.rsiValue([1,1,1],2),50);
  A.equal(E.rsiValue([1,2,3],2),100);
  A.equal(E.rsiValue([3,2,1],2),0);
  A.ok(Number.isNaN(E.rsiValue([1,2],2)));
  A.ok(Number.isNaN(E.rsiValue([1,NaN,2,3],2)));
  A.ok(Number.isNaN(E.rsiValue([1,null,2,3],2)));
});

test('VCP needs consecutive confirmed contractions and dry-up; pivot excludes latest candle',()=>{
  const centers=[110,103,98,93,88,94,100,104,107,104,101,98,95,98,101,104,106,104,102,100,99,101,103,105,107];
  const list=[...Array(38).fill(104),...centers];
  const byVol=i=>i<45?1000:i<55?600:300;
  const rows=make('AAA',list,'HOSE',byVol);
  const b=E.detectBase(rows,config,700,100);
  A.equal(b.status,'Có dấu hiệu VCP',JSON.stringify(b));
  A.equal(b.contractions.length,3);
  A.ok(b.contractions.every((r,i,a)=>!i||r.depth<a[i-1].depth));
  A.equal(E.detectBase(make('AAA',list),config,700,100).status==='Có dấu hiệu VCP',false);
  const prior=E.detectBase(rows,config,700,100);
  const next={...rows.at(-1),date:date(rows.length),high:120,close:119,volume:4000};
  const changed=E.detectBase([...rows,next],config,700,100);
  A.ok(changed.pivot<next.high);
  A.deepEqual(E.detectBase([...rows,next].slice(0,rows.length),config,700,100),prior);
  A.equal(E.detectBreakout([...rows,next],config,changed.pivot,10000).status,'Breakout có volume');
});

test('heavy sell-off uses prior ATR and liquidity instead of hardcoded 6.5% across sàn',()=>{
  for(const [ex,loss] of [['HOSE',.07],['HNX',.1],['UPCOM',.15]]){
    const stable=make('AAA',[...Array(62).fill(100),100*(1-loss)],ex,i=>i===62?3000:1000);
    const harsh=E.detectBase(stable,config,1000,100);
    A.equal(harsh.status,'Nền lỗi',ex);
    near(harsh.failThreshold,.05);
    const volatile=make('AAA',[...Array(62).fill(100),100*(1-loss)],ex,i=>i===62?3000:1000).map((r,i)=>i===62?r:({...r,high:104,low:96}));
    A.notEqual(E.detectBase(volatile,config,1000,100).status,'Nền lỗi',ex);
  }
  const initial=make('AAA',[100,92,...Array(53).fill(92)],'HNX',i=>i===1?3000:1000);
  A.notEqual(E.detectBase(initial,config,1000,92).status,'Nền lỗi');
  A.equal(E.detectBase(initial.map(r=>({...r,exchange:'HOSE'})),config,1000,92).status,'Nền lỗi');
});

test('15/64 bars excluded; 65–209 IPO Watch does not affect Stage 2, rank or breadth',()=>{
  const bench=make('VNINDEX',Array.from({length:250},(_,i)=>100+i/10),'INDEX');
  const large=make('LNG',Array.from({length:250},(_,i)=>100+i/5));
  const ipo=make('IPO',Array.from({length:250},(_,i)=>100+i/8)).slice(-65);
  const low=make('LOW',Array.from({length:250},(_,i)=>100+i/8)).slice(-64);
  const q=quality(['LNG','IPO','LOW']);
  const ms=E.computeMetrics(E.buildSeries([...bench,...large,...ipo,...low]),config,q);
  const full=ms.find(m=>m.ticker==='LNG'),short=ms.find(m=>m.ticker==='IPO');
  A.equal(ms.length,2); A.equal(short.historyTier,'short'); A.equal(short.bars,65);
  A.ok(Number.isFinite(short.m20)&&Number.isFinite(short.m50)&&Number.isFinite(short.rs3m)&&Number.isNaN(short.rs6m));
  A.ok(Number.isNaN(short.rsPercentile)&&short.rsShortPercentile===50);
  A.equal(full.rsPercentile,50);
  A.equal(short.trendPass,false); A.equal(short.breakoutPass,false);
  const regime=E.computeMarketRegime(bench,ms,config),single=E.computeMarketRegime(bench,[full],config);
  near(regime.breadth50,single.breadth50); near(regime.breadth200,single.breadth200);
  E.applyCompositeScores(ms,regime,config);
  A.equal(short.trackerGrade,'IPO Watch'); A.ok(Number.isNaN(short.trackerScore));
  const missingBench=E.computeMetrics(E.buildSeries(ipo),config,q)[0];
  A.ok(Number.isNaN(missingBench.rs3m)&&Number.isFinite(missingBench.stock3));
  const missingSameDay=E.computeMetrics(E.buildSeries([...bench.slice(0,-1),...ipo]),config,q)[0];
  A.ok(Number.isNaN(missingSameDay.rs3m),'cannot match different dates as if same session');
});

test('risk-adjusted relative strength discounts volatile same-return stock and refuses zero variance',()=>{
  const steady=[100],volatile=[100];
  for(let i=1;i<=63;i++){steady.push(100*Math.pow(1.15,i/63)*(i%2?1.001:1));volatile.push(100*Math.pow(1.15,i/63)*(i%2?1.05:1));}
  steady[63]=volatile[63]=115;
  const s=E.riskAdjustedStrength(steady,.15),v=E.riskAdjustedStrength(volatile,.15);
  A.ok(s>v*10);A.ok(Number.isNaN(E.riskAdjustedStrength(Array(64).fill(100),0)));
});

test('distribution: 0.2% minimum, prior volume/average, 25 bars, expires permanently after >5%',()=>{
  const bars=make('VNINDEX',[...Array(230).fill(100),99.9,99.7002,100.5,104.68521,105,104.1],'INDEX',i=>i===231?2000:1000);
  A.equal(E.countDistributionDays(bars.slice(0,231)),0);
  A.equal(E.countDistributionDays(bars.slice(0,232)),1);
  A.equal(E.countDistributionDays(bars.slice(0,234)),1); // exactly 5% does not expire
  A.equal(E.countDistributionDays(bars.slice(0,235)),0); // crossed 5%
  A.equal(E.countDistributionDays(bars),0); // previous distribution does not reappear
  const avgOnly=make('VNINDEX',[...Array(50).fill(100),101,100],'INDEX',i=>i===50?2500:i===51?1600:1000);
  A.equal(E.countDistributionDays(avgOnly),1);
  const age=[...avgOnly,...make('VNINDEX',Array(25).fill(100))];
  A.equal(E.countDistributionDays(age.slice(0,-1)),1);
  A.equal(E.countDistributionDays(age),0);
  A.equal(E.computeMarketRegime(bars,[],config).distributionDays,0);
});

test('Risk Engine v2 gives 2R/3R and ATR reference; sizing floors lots, caps NAV, and warns liquidity',()=>{
  const m={rows:make('AAA',Array(30).fill(10000)),close:10000,stop:9500,avgVol20:1000,liquidityPass:true,dataQuality:'D0'};
  const r=E.riskEngine(m,{...config,entry:10100,accountNav:100000000,riskPerTradePct:.01});
  near(r.target1,10100+2*(10100-r.stop)); near(r.target2,10100+3*(10100-r.stop));
  near(r.rr1,2);near(r.rr2,3); A.ok(r.atrRiskMultiple>0);
  const size=E.positionSizing({accountNav:20000000,entry:10000,stop:9999,avgVol20:5000});
  A.equal(size.suggestedShares,2000); A.equal(size.positionValue,20000000); A.equal(size.plannedRisk,2000);A.equal(size.liquidityWarning,true);
  A.equal(E.positionSizing({accountNav:2000000,entry:10000,stop:9700}).suggestedShares,0);
  A.equal(E.positionSizing({accountNav:2000000,entry:10000,stop:10000}).suggestedShares,null);
  A.equal(E.positionSizing({accountNav:50100000,entry:10000,stop:9200,avgVol20:10000}).suggestedShares,600);
  A.ok(Number.isNaN(E.riskEngine(m,{...config,entry:500}).target1));
  const ideal={...m,m50:9500,m150:9000,m200:8000,m200Slope:.02,rsPercentile:100,rs3m:.1,rs6m:.03,rsTrend:.07,setupScore:100,activeRatio60:1,avgValue20B:3,avgVol50:100,highGapPct:-.01,lowLiftPct:.50};
  const a=[{...ideal}],b=[{...ideal}];
  E.applyCompositeScores(a,{key:'DISTRIBUTION'},{...config,scoreMode:'regime'});
  E.applyCompositeScores(b,{key:'DISTRIBUTION'},config);
  A.equal(a[0].scoreProfile,'DISTRIBUTION');A.equal(b[0].scoreProfile,'STATIC');
  A.ok(a[0].trackerScore<=72);A.ok(b[0].trackerScore>72);
  for(const profile of Object.values(E.SCORE_PROFILES)) near(profile.slice(0,6).reduce((a,b)=>a+b),1);
});

test('suspect corporate action excludes signals/score/targets but preserves OHLC for inspection',()=>{
 const vals=Array.from({length:210},(_,i)=>100+i/2),rows=make('GAP',vals),bn=make('VNINDEX',vals);
 const q=quality(['GAP'],[{ticker:'GAP',date:rows.at(-10).date,reason:'SUSPECT_UNADJUSTED_SPLIT_OR_DIVIDEND'},{ticker:'GAP',date:date(rows.length)}]);
 const ms=E.computeMetrics(E.buildSeries([...rows,...bn]),config,q);
 const r=E.computeMarketRegime(bn,ms,config);
 E.applyCompositeScores(ms,r,config);
 const m=ms[0];
 A.equal(m.quantSignalBlocked,true);A.equal(m.dataQuality,'SUSPECT_UNADJUSTED_SPLIT_OR_DIVIDEND');
 A.equal(m.rows.at(-1).close,rows.at(-1).close);A.equal(m.trackerGrade,'Data Check');
 A.ok(Number.isNaN(m.trackerScore)&&Number.isNaN(m.target1)&&!m.breakoutPass);
 A.ok(Number.isNaN(r.breadth200));
});
