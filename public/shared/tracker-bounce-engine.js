/* EOD technical bounce scanner; calculations only, no execution or persistence. */
(function(root,factory){
  const common=typeof module==='object'&&module.exports;
  const api=factory(common?require('./data-quality.js'):root.TrackerDataQuality);
  if(common)module.exports=api;else root.TrackerBounceEngine=api;
})(globalThis,function(Q){
  'use strict';
  const SETUPS=Object.freeze({bbBounce:'Bollinger hồi vào dải',rsiDivergence:'Phân kỳ dương RSI',oversoldSupport:'Quá bán tại hỗ trợ',wyckoffSpring:'Wyckoff Spring',sellingClimax:'Bán tháo kiệt sức'});
  const exchanges=new Set(['HOSE','HNX','UPCOM']),finite=Number.isFinite;
  const average=a=>a.reduce((x,y)=>x+y,0)/a.length;
  const range=(r,n,end)=>r.slice(end-n+1,end+1);
  const low=r=>Math.min(...r.map(x=>x.low)),high=r=>Math.max(...r.map(x=>x.high));
  const nfmt=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
  const fmt=n=>nfmt.format(n);
  const tri=(r,a,b)=>r.slice(a,b+1);
  const closePosition=b=>b.high>b.low?(b.close-b.low)/(b.high-b.low):0;
  const turn=b=>b.close>b.open||closePosition(b)>=.5;
  function seqMA(r,n,k='close'){
    let sum=0;
    return r.map((b,i)=>{sum+=b[k];if(i>=n)sum-=r[i-n][k];return i+1<n?NaN:sum/n;});
  }
  function ema(r,n){
    let value=NaN;
    return r.map((b,i)=>{
      if(i===n-1)value=average(r.slice(0,n).map(e=>e.close));
      else if(i>=n)value+=(b.close-value)*2/(n+1);
      return value;
    });
  }
  function osc(r,n){
    let g=0,l=0;
    return r.map((b,i)=>{
      if(!i)return NaN;
      const d=b.close-r[i-1].close, pos=Math.max(0,d),neg=Math.max(0,-d);
      if(i<=n){g+=pos/n;l+=neg/n;}else{g=(g*(n-1)+pos)/n;l=(l*(n-1)+neg)/n;}
      return i<n?NaN:l?100-100/(1+g/l):g?100:50;
    });
  }
  function mfi(r,n){
    const p=r.map(b=>(b.high+b.low+b.close)/3);
    return r.map((_,i)=>{
      if(i<n)return NaN;
      let u=0,d=0;
      for(let j=i-n+1;j<=i;j++){const f=p[j]*r[j].volume;if(p[j]>p[j-1])u+=f;else if(p[j]<p[j-1])d+=f;}
      return d?100-100/(1+u/d):u?100:50;
    });
  }
  function stoch(r){
    const raw=r.map((b,i)=>{if(i<13)return NaN;const w=range(r,14,i),h=high(w),l=low(w);return h>l?100*(b.close-l)/(h-l):50;});
    const smooth=a=>a.map((_,i)=>i>=2?average(range(a,3,i)):NaN);
    const k=smooth(raw);return [k,smooth(k)];
  }
  function atr(r,n){
    const tr=r.map((b,i)=>i?Math.max(b.high-b.low,Math.abs(b.high-r[i-1].close),Math.abs(b.low-r[i-1].close)):b.high-b.low);
    let v=NaN;
    for(let i=n-1;i<tr.length;i++)v=i===n-1?average(tr.slice(0,n)):(v*(n-1)+tr[i])/n;
    return v;
  }
  function band(r,i){
    const a=range(r,20,i).map(b=>b.close),mid=average(a),std=Math.sqrt(average(a.map(x=>(x-mid)**2)));
    return {mid,lower:mid-2*std,upper:mid+2*std};
  }
  function nearestAbove(x,levels){return levels.filter(v=>finite(v)&&v>x).sort((a,b)=>a-b)[0];}
  function pickCandidates(r){
    const t=r.length-1,c=r[t],p=r[t-1],p2=r[t-2],a=atr(r,14),out=[];
    if(!(a>0))return out;
    const b=band(r,t),b1=band(r,t-1),b2=band(r,t-2);
    const bbPrior=p.low<b1.lower||p.close<b1.lower||p2.low<b2.lower||p2.close<b2.lower;
    const walking=[t-3,t-2,t-1].every(i=>r[i].close<band(r,i).lower);
    if(bbPrior&&c.close>b.lower&&c.close<=b.upper&&turn(c)&&!walking){
      out.push({setup:'bbBounce',trigger:true,entryLow:c.low+.3*(c.close-c.low),entryHigh:c.close,target:b.mid,target2:b.upper,stop:Math.min(c.low,p.low,p2.low)-.5*a,
        reason:'Quay lại BB20/2: đóng '+fmt(c.close)+' > biên dưới '+fmt(b.lower)+', vị trí đóng '+fmt(closePosition(c)*100)+'% biên nến; KL/phiên trước '+fmt(p.volume?c.volume/p.volume:0)+'×.'});
    }else if(c.low<b.lower||c.close<b.lower||bbPrior){
      out.push({setup:'bbBounce',trigger:false,reason:'Chạm/thủng dải dưới BB '+fmt(b.lower)+(walking?'; đang đi sát dải dưới.':'; chưa có nến xác nhận hồi.')});
    }
    const r14=osc(r,14),r2=osc(r,2),mf=mfi(r,14),ma20=seqMA(r,20),ma50=seqMA(r,50),ma200=seqMA(r,200),e10=ema(r,10),e20=ema(r,20);
    const piv=[];
    for(let i=Math.max(3,t-44);i<=t-3;i++){
      if(tri(r,i-3,i+3).every((x,j)=>j===3||x.low>r[i].low))piv.push(i);
    }
    const i2=piv.at(-1),i1=piv.at(-2);
    // Align oscillator swing within one session of the price swing, but require
    // three complete right-side bars for the oscillator as well as price.
    const rsiPivot=i=>[i,i-1,i+1].find(j=>j>=3&&j<=t-3&&finite(r14[j])&&tri(r14,j-3,j+3).every((v,k)=>k===3||finite(v)&&v>r14[j]));
    const j1=rsiPivot(i1),j2=rsiPivot(i2);
    if(i1!=null&&j1!=null&&j2!=null&&j2>j1&&i2-i1>=3&&r[i2].low<r[i1].low&&r14[j1]<=35&&r14[j2]-r14[j1]>=2&&low(r.slice(i2+1))>=r[i2].low){
      const crest=high(r.slice(i1+1,i2)),cross=(r14[t-1]<=35&&r14[t]>35)||(r14[t-1]<=40&&r14[t]>40);
      const validTrigger=(t-i2<=8&&c.close>c.open&&c.close>p.high)||(p.close<=crest&&c.close>crest)||cross;
      const peak=high(range(r,45,i2)),retracement=peak-r[i2].low;
      const target=nearestAbove(c.close,[crest,e20[t]]);
      const levels={entryLow:c.close,entryHigh:c.close,target,target2:nearestAbove(target,[r[i2].low+retracement*.5,r[i2].low+retracement*.618,ma50[t]]),stop:r[i2].low-.5*a};
      out.push({setup:'rsiDivergence',trigger:validTrigger,...levels,reason:'Hai đáy đã xác nhận: giá '+fmt(r[i1].low)+' → '+fmt(r[i2].low)+'; RSI14 '+fmt(r14[j1])+' → '+fmt(r14[j2])+', cản giữa hai đáy '+fmt(crest)+'.'+(validTrigger?' Có nến/vượt cản/RSI xác nhận.':' Chưa xác nhận đảo chiều.')});
    }
    function nearSupport(i){
      const supports=[low(range(r,60,i-1)),low(range(r,120,i-1)),ma200[i]];
      return supports.filter(v=>finite(v)&&v>0&&Math.abs(r[i].close/v-1)<=.025).sort((x,y)=>Math.abs(x-r[i].close)-Math.abs(y-r[i].close))[0];
    }
    const support=nearSupport(t),prevSupport=nearSupport(t-1),oversold=i=>(r2[i]<10||r14[i]<30)&&mf[i]<20;
    const [k,d]=stoch(r);
    const bounce=turn(c)&&((r2[t-1]<10&&r2[t]>r2[t-1])||(k[t-1]<=d[t-1]&&k[t]>d[t]&&k[t]<20));
    if(support&&(oversold(t)||(prevSupport&&oversold(t-1)&&bounce))){
      const target=nearestAbove(c.close,[e10[t],ma20[t]]);
      const resistance=r.slice(Math.max(3,t-60),t-3).map((x,i,w)=>i>0&&i<w.length-1&&x.high>w[i-1].high&&x.high>w[i+1].high?x.high:NaN);
      out.push({setup:'oversoldSupport',trigger:bounce,entryLow:c.close,entryHigh:c.close,target,target2:nearestAbove(target,resistance),stop:support-a,
        reason:'Gần hỗ trợ '+fmt(support)+'; RSI2 '+fmt(r2[t-1])+' → '+fmt(r2[t])+'; RSI14 '+fmt(r14[t])+', MFI14 '+fmt(mf[t-1])+' → '+fmt(mf[t])+'.'+(bounce?' Có nhịp quay lên và nến ngừng giảm.':' Chờ nến ngừng giảm.')});
    }
    const base=range(r,30,t-1),spring=low(base),resist=high(base),v20=average(range(r,20,t).map(x=>x.volume)),vMultiple=v20>0?c.volume/v20:0;
    if(c.low<spring){
      const trigger=c.close>=spring&&vMultiple>=1.3;
      out.push({setup:'wyckoffSpring',trigger,entryLow:c.close,entryHigh:c.close,target:resist,target2:resist+.5*(resist-spring),stop:c.low-.3*a,
        reason:'Thủng hỗ trợ 30 phiên '+fmt(spring)+', đóng '+fmt(c.close)+', KL '+fmt(vMultiple)+'× TB20.'+(trigger?' Giá đóng lấy lại hỗ trợ, có khối lượng xác nhận.':' Chưa đủ điều kiện lấy lại hỗ trợ cùng khối lượng.')});
    }
    function selloff(i){
      const bar=r[i],before=r[i-1],pct=bar.close/r[i-5].close-1,declines=tri(r,i-4,i).filter((x,j)=>x.close<r[i-5+j].close).length;
      const volBase=average(range(r,20,i-1).map(x=>x.volume)),gap=bar.open<before.low;
      const panic=bar.close<before.close&&bar.high-bar.low>=1.3*a&&bar.volume>=1.8*volBase;
      if(declines>=4&&pct<=-.10&&(gap||panic))return {pct,declines,gap,fill:before.low,vol:bar.volume/volBase};
      return null;
    }
    const previous=selloff(t-1),now=selloff(t);
    if(previous||now){
      const body=Math.abs(c.close-c.open),bodyLow=Math.min(c.close,c.open),bodyHigh=Math.max(c.close,c.open),mid=(p.open+p.close)/2;
      const hammer=c.high>c.low&&bodyLow-c.low>=2*body&&c.high-bodyHigh<=Math.max(body,(c.high-c.low)*.15)&&closePosition(c)>=.6;
      const bullish=c.close>c.open&&p.close<p.open;
      const engulf=bullish&&c.open<=p.close&&c.close>=p.open;
      const pierce=bullish&&c.open<=p.close&&c.close>=mid;
      const trigger=Boolean(previous&&(hammer||engulf||pierce));
      const event=previous||now,target=event.gap&&event.fill>c.close?event.fill:e10[t];
      out.push({setup:'sellingClimax',trigger,entryLow:c.close,entryHigh:c.close,target,target2:ma20[t],stop:Math.min(c.low,p.low)-.3*a,
        reason:event.declines+'/5 phiên giảm, lũy kế '+fmt(event.pct*100)+'%; '+(event.gap?'có gap giảm':'khối lượng '+fmt(event.vol)+'× TB20')+'. '+(trigger?'Có nến '+(engulf?'nhấn chìm tăng':pierce?'xuyên giữa thân nến':'búa rút chân')+'.':'Chờ nến đảo chiều.')});
    }
    return out;
  }
  function planLevels(x){
    const {entryLow,entryHigh,target,stop}=x;
    if(![entryLow,entryHigh,target,stop].every(finite)||!(stop>0&&stop<entryLow&&entryLow<=entryHigh&&entryHigh<target))return null;
    const gain=(target-entryHigh)/entryHigh,risk=(entryHigh-stop)/entryHigh,rr=(target-entryHigh)/(entryHigh-stop);
    if(gain+1e-12<.06||rr+1e-12<1.5)return null;
    const target2=finite(x.target2)&&x.target2>target?x.target2:null;
    return {entryLow,entryHigh,target,target2,stop,rr,targetPct:gain,target2Pct:target2?(target2-entryHigh)/entryHigh:null,riskPct:risk};
  }
  function scan(input={},now=new Date()){
    const {metrics,asOf,dataStatus,isDemo,activeQualityGroup,meta,confirmedImport}=input;
    const diagnostics={missingTurnover:0,lowTurnover:0,missingBook:0,lockedFloor:0,invalidBars:0,suspiciousTurnover:0,failedPlan:0,confirmed:0,watchlist:0};
    const block=reason=>({status:'blocked',reason,plans:[],evaluated:0,diagnostics});
    if(!Q?.dateValid(asOf)||!Array.isArray(metrics))return block('Chưa có phiên hợp lệ và danh sách mã.');
    if(activeQualityGroup&&!['recent','d0'].includes(activeQualityGroup))return block('Chỉ dùng tập mã đồng bộ với phiên dữ liệu đang xem.');
    const demo=isDemo===true;let historical=false;
    if(!demo){
      if(isDemo!==false||!meta||meta.isDemo!==false||asOf!==meta.asOf||meta.validation?.invalidRows||!['EOD','IMPORT'].includes(meta.snapshotKind)||(meta.snapshotKind==='IMPORT'&&!confirmedImport))return block('Chưa xác nhận dữ liệu cuối phiên chính xác.');
      const assessed=Q.assess(meta,now);
      if(!assessed.expectedSession||!Q.trading(asOf)||asOf>assessed.expectedSession)return block('Lịch giao dịch hoặc thời điểm đóng cửa chưa được xác nhận.');
      historical=asOf<assessed.expectedSession;
      if(!historical&&(dataStatus!=='FRESH'||assessed.status!=='FRESH'||meta.publicationRun?.status==='FAILED'))return block('Phiên mới nhất chưa đủ điều kiện để xác nhận tín hiệu.');
      if(historical&&(!['FRESH','DELAYED','STALE'].includes(dataStatus)||!assessed.reasonCodes.includes('EXPECTED_SESSION_NOT_PUBLISHED')))return block('Không thể xác nhận phiên cũ để xem lại.');
    }
    const min=finite(input.minValue20B)&&input.minValue20B>0?input.minValue20B:10;
    const dateCache=new Map(),plans=[],seen=new Set();
    let evaluated=0;
    for(const m of metrics){
      if(!m||!(/^[A-Z0-9]{3}$/).test(m.ticker)||seen.has(m.ticker)||m.referenceOnly||m.quantSignalBlocked||m.quantDataWarning||m.date!==asOf||m.dataQuality!=='D0'||!exchanges.has(m.exchange)||!Array.isArray(m.rows))continue;
      seen.add(m.ticker);
      // Slice only to the scan date so neither a bar nor a pivot sees the future.
      const r=m.rows.filter(b=>b?.date<=asOf).slice(-252),t=r.length-1,c=r[t];
      if(r.length<121||c?.date!==asOf||m.close!==c.close||r.some((b,i)=>{
        if(!Q.validBar(b)||b.ticker!==m.ticker||b.exchange!==m.exchange||b.volume<=0||(i&&b.date<=r[i-1].date))return true;
        if(!dateCache.has(b.date))dateCache.set(b.date,Q.trading(b.date)?Q.previous(b.date):null);
        return !dateCache.get(b.date)||(i&&dateCache.get(b.date)!==r[i-1].date);
      })){diagnostics.invalidBars++;continue;}
      const liq=range(r,20,t).map(b=>b.valueMatchedVnd);
      if(liq.some(v=>!finite(v)||v<=0)){diagnostics.missingTurnover++;continue;}
      const avgValue20B=average(liq)/1e9;
      // CafeF reports to 0.01 tỷ; never pass a borderline row on rounding alone.
      const evaluationValue20B=m.matchedTurnoverScope==='CAFEF'?avgValue20B-.01:avgValue20B;
      if(evaluationValue20B+1e-9<min){diagnostics.lowTurnover++;continue;}
      const middle=[...liq].sort((a,b)=>a-b)[10];
      if(liq.some((v,i)=>{const b=r[t-19+i];return (b.high-b.low)/b.close<.002&&v>5*middle;})){diagnostics.suspiciousTurnover++;continue;}
      const book=Number.isSafeInteger(c.closeBuyVolume)&&c.closeBuyVolume>=0&&Number.isSafeInteger(c.closeSellVolume)&&c.closeSellVolume>=0;
      const observedFloor=finite(c.floorPriceVnd)&&c.floorPriceVnd>0&&c.close<=c.floorPriceVnd;
      if((book&&c.closeBuyVolume===0&&c.closeSellVolume>0&&observedFloor)||(observedFloor&&c.high===c.low)){
        diagnostics.lockedFloor++;continue;
      }
      evaluated++;
      for(const cand of pickCandidates(r)){
        let levels=null,stage='WATCHLIST',who=cand.reason;
        if(cand.trigger){
          levels=planLevels(cand);
          if(!levels){diagnostics.failedPlan++;continue;}
          if(!book||!(c.closeBuyVolume>0)){diagnostics.missingBook++;who+=' Chưa xác minh có dư mua cuối phiên; không phát điểm mua.';levels=null;}
          else stage='TRIGGER';
        }
        diagnostics[stage==='TRIGGER'?'confirmed':'watchlist']++;
        plans.push({ticker:m.ticker,exchange:m.exchange,setup:cand.setup,label:SETUPS[cand.setup],status:stage,asOf,close:c.close,avgValue20B,matchedTurnoverScope:m.matchedTurnoverScope,reason:who,
          entryLow:null,entryHigh:null,target:null,target2:null,stop:null,rr:null,targetPct:null,target2Pct:null,riskPct:null,...levels});
      }
    }
    plans.sort((a,b)=>Number(b.status==='TRIGGER')-Number(a.status==='TRIGGER')||(b.rr??0)-(a.rr??0)||b.avgValue20B-a.avgValue20B||a.ticker.localeCompare(b.ticker)||a.setup.localeCompare(b.setup));
    const outcome=!evaluated&&diagnostics.missingTurnover?'blocked':demo?'demo':historical?'historical':'ready';
    const reason=plans.length?'':diagnostics.missingTurnover&&!evaluated?'Thiếu giá trị giao dịch khớp lệnh xác minh; không dùng đóng cửa × khối lượng.':'Không có mẫu hình phù hợp theo bộ lọc của phiên này.';
    return {status:outcome,reason,plans,evaluated,diagnostics};
  }
  return {SETUPS,scan,planLevels,pickCandidates};
});
