/* A read-only EOD setup scanner. No order simulation, execution or storage. */
(function(root,factory){
  const node=typeof module==='object'&&module.exports;
  const api=factory(node?require('./data-quality.js'):root.TrackerDataQuality);
  if(node)module.exports=api;else root.TrackerTradingEngine=api;
})(globalThis,function(Q){
  'use strict';
  const VERSION='trading-scanner-v2-session-view';
  const FRICTION=Object.freeze({entryRate:.002,exitRate:.003});
  const MIN_NET_RR=1.5, MIN_BARS=210, ENTRY_SESSIONS=2, HOLD_SESSIONS=5;
  const SETUPS=Object.freeze({donchian20:'Vượt đỉnh Donchian 20',ma20Pullback:'Hồi về và lấy lại MA20',bbReentry:'Quay lại dải Bollinger (BB20/2)',rsiBullDiv:'Phân kỳ tăng RSI(14) đã xác nhận'});
  const EXCHANGES=new Set(['HOSE','HNX','UPCOM']);
  const REGIMES=new Set(['UPTREND','EARLY_RECOVERY','SIDEWAY']);
  const GO_TREND=new Set(['UPTREND','EARLY_RECOVERY']);
  const valid=n=>Number.isFinite(n);
  const avg=arr=>arr.reduce((a,b)=>a+b,0)/arr.length;
  const highs=arr=>Math.max(...arr.map(r=>r.high));
  const lows=arr=>Math.min(...arr.map(r=>r.low));
  const average=(rows,end,n,field='close')=>avg(rows.slice(end-n+1,end+1).map(r=>r[field]));
  function atr(rows,end){
    let result=0;
    for(let i=end-13;i<=end;i++)result+=Math.max(rows[i].high-rows[i].low,Math.abs(rows[i].high-rows[i-1].close),Math.abs(rows[i].low-rows[i-1].close));
    return result/14;
  }
  function bands(rows,end){
    const values=rows.slice(end-19,end+1).map(r=>r.close),mid=avg(values);
    const sd=Math.sqrt(avg(values.map(v=>(v-mid)**2)));
    return {mid,lower:mid-2*sd};
  }
  function wilderSeries(rows){
    let gain=0,loss=0;
    return rows.map((r,i)=>{
      if(i===0)return NaN;
      const d=r.close-rows[i-1].close,up=Math.max(0,d),down=Math.max(0,-d);
      if(i<=14){gain+=up/14;loss+=down/14;}else{gain=(gain*13+up)/14;loss=(loss*13+down)/14;}
      return i<14?NaN:loss===0?(gain===0?50:100):100-100/(1+gain/loss);
    });
  }
  function swing(rows,i,field){
    const x=rows[i][field];
    for(let j=i-2;j<=i+2;j++)if(i!==j&&(field==='high'?x<=rows[j][field]:x>=rows[j][field]))return false;
    return true;
  }
  function nearestCeiling(rows,start,end,close){
    let best=Infinity;
    for(let i=Math.max(2,start);i<=end-2;i++)if(rows[i].high>close&&swing(rows,i,'high'))best=Math.min(best,rows[i].high);
    return best;
  }
  function setupCandidates(r,a,trend){
    const t=r.length-1,c=r[t],p=r[t-1],p2=r[t-2],candidates=[];
    const ma20=average(r,t,20),ma50=average(r,t,50),ma20Prev=average(r,t-1,20),slope20=ma20/average(r,t-5,20)-1;
    const volume20=average(r,t-1,20,'volume');
    const b20=r.slice(t-20,t),pivot=highs(b20),range=pivot-lows(b20);
    if(trend&&range>0&&p.close<=highs(r.slice(t-21,t-1))&&c.close>pivot&&c.volume>=1.5*volume20){
      const cap=pivot+Math.min(.55*a,.025*pivot),rawTarget=pivot+Math.min(range,3*a);
      const target=Math.min(rawTarget,nearestCeiling(r,t-120,t-21,c.close));
      candidates.push({setup:'donchian20',maxEntry:cap,stop:Math.min(c.low,pivot)-.12*a,target,
        reason:'Đóng cửa vừa vượt đỉnh của 20 phiên trước; khối lượng ít nhất 1,5 lần TB20 trước phiên. Mục tiêu chiếu biên nền, giới hạn 3 ATR, không vượt cản gần nếu có.'});
    }
    if(trend&&ma20>ma50&&slope20>0&&p.close<=ma20Prev&&c.close>ma20&&c.close>p.high){
      const nearest=nearestCeiling(r,t-65,t-2,c.close);
      const target=nearest-c.close<=5*a ? nearest : NaN;
      candidates.push({setup:'ma20Pullback',maxEntry:ma20+Math.min(.65*a,.03*ma20),stop:lows(r.slice(t-3,t+1))-.12*a,target,
        reason:'MA20 trên MA50 và đang đi lên. Phiên trước đóng dưới MA20; phiên mới lấy lại MA20 và đóng trên đỉnh phiên trước. Mục tiêu là cản swing gần nhất và không quá 5 ATR.'});
    }
    const b2=bands(r,t-2),b1=bands(r,t-1),b=bands(r,t);
    if(slope20>=-.025&&p2.close<b2.lower&&p.close>=b1.lower&&c.close>p.high){
      candidates.push({setup:'bbReentry',maxEntry:p.high+.35*a,stop:lows(r.slice(t-2,t+1))-.12*a,target:b.mid-c.close<=5*a ? b.mid : NaN,
        reason:'Ba nến đã đóng: rơi dưới biên dưới BB20/2, quay vào dải, rồi đóng vượt đỉnh nến quay lại. Mục tiêu là đường giữa BB20, không quá 5 ATR.'});
    }
    const confirmed=[];
    for(let i=t-36;i<=t-2;i++)if(swing(r,i,'low'))confirmed.push(i);
    const second=confirmed.at(-1),first=confirmed.at(-2);
    if(second-first>=5&&second-first<=27&&r[second].low<r[first].low*.998){
      const oscillator=wilderSeries(r);
      if(oscillator[first]<=40&&oscillator[second]<=52&&oscillator[second]-oscillator[first]>=4){
        const reclaim=highs(r.slice(first+1,second));
        if(p.close<=reclaim&&c.close>reclaim&&second<=t-2&&r.slice(second+1).every(x=>x.low>r[second].low)){
          const nearest=nearestCeiling(r,t-100,first-1,c.close);
          const target=nearest-c.close<=5*a?nearest:NaN;
          candidates.push({setup:'rsiBullDiv',maxEntry:reclaim+.40*a,stop:r[second].low-.12*a,target,
            reason:'Hai đáy giá đã xác nhận với hai nến mỗi bên: giá tạo đáy thấp hơn, RSI(14) tạo đáy cao hơn ít nhất 4 điểm. Phiên mới đóng trên đỉnh giữa hai đáy; mục tiêu là kháng cự đã xác nhận, không quá 5 ATR.'});
        }
      }
    }
    return candidates;
  }
  function levels(c,a,k){
    const entryLow=c.close,entryHigh=Math.min(entryLow+.16*a,k.maxEntry),stop=k.stop,target=k.target;
    if(![entryLow,entryHigh,stop,target].every(valid)||!(stop>0&&stop<entryLow&&entryLow<=entryHigh&&entryHigh<target))return null;
    // Cap on modelled loss, not a guarantee a stop can be executed at this price.
    if((entryHigh-stop)/entryHigh>.06)return null;
    const paid=entryHigh*(1+FRICTION.entryRate),loss=paid-stop*(1-FRICTION.exitRate),gain=target*(1-FRICTION.exitRate)-paid;
    if(!(loss>0&&gain/loss>=MIN_NET_RR))return null;
    return {entryLow,entryHigh,stop,target,rr:gain/loss,riskPct:loss/paid};
  }
  function evaluate({metrics,asOf,marketRegime,dataStatus,isDemo,activeQualityGroup,meta,confirmedImport}={},historical=false){
    const block=reason=>({status:'blocked',reason,plans:[]});
    if(!Q?.dateValid(asOf))return block('Chưa có phiên EOD đã đóng để tính.');
    if(!Array.isArray(metrics))return block('Chưa có tập cổ phiếu đủ dữ liệu.');
    if(activeQualityGroup&& !['recent','d0'].includes(activeQualityGroup))return block('Chỉ quét phiên mới nhất, không dùng nhóm đang xem lại.');
    if(!historical&&isDemo!==true&&(isDemo!==false||dataStatus!=='FRESH'))return block('Chỉ quét dữ liệu thật đã xác nhận FRESH, hoặc Demo được đánh dấu rõ.');
    if(isDemo===false&&(!meta||meta.isDemo!==false||(meta.snapshotKind!=='EOD'&&!(meta.snapshotKind==='IMPORT'&&confirmedImport===true))||meta.asOf!==asOf||(!historical&&meta.refreshError)||meta.validation?.invalidRows||meta.publicationRun?.status==='FAILED'))return block('Snapshot chưa xác minh là EOD thật của phiên mới nhất.');
    const key=typeof marketRegime==='string'?marketRegime:marketRegime?.key;
    if(!REGIMES.has(key))return block('Chưa xác minh môi trường phù hợp; không quét điểm mua trong xu hướng yếu hoặc chưa rõ.');
    let evaluated=0;
    const checked=new Map(), validDates=new Map(), previousByDate=new Map();
    function dateValid(date){
      if(!validDates.has(date))validDates.set(date,Q.dateValid(date));
      return validDates.get(date);
    }
    function previousSession(date){
      if(!previousByDate.has(date))previousByDate.set(date,Q.trading(date)?Q.previous(date):null);
      return previousByDate.get(date);
    }
    for(const m of metrics){
      if(!m||!/^[A-Z0-9]{3}$/.test(m.ticker)||m.referenceOnly||m.quantSignalBlocked||m.quantDataWarning||m.historyTier==='short'||m.liquidityPass!==true||m.avoidPass||m.distributionPass||
          m.date!==asOf||m.dataQuality!=='D0'||!EXCHANGES.has(m.exchange)||!Array.isArray(m.rows)||m.rows.length<MIN_BARS)continue;
      const rows=m.rows.slice(-252),t=rows.length-1,c=rows[t];
      if(c.date!==asOf||c.close<5000||c.close!==m.close||c.volume<=0)continue;
      if(rows.some((r,i)=>!Q.validBar(r,dateValid(r?.date))||r.ticker!==m.ticker||(i>0&&r.date<=rows[i-1].date)))continue;
      const recent=rows.slice(-51);
      if(recent.some((r,i)=>r.volume<=0||r.exchange!==m.exchange||(isDemo===false&&(!previousSession(r.date)||(i&&previousSession(r.date)!==recent[i-1].date)))))continue;
      // An obvious unmatched gap must not generate a short-term signal from price shape.
      // A wider UPCoM guard avoids equating prior close with official reference.
      const gapGuard=m.exchange==='HOSE'?.08:m.exchange==='HNX'?.11:.30;
      if(recent.some((r,i)=>i>0&&Math.abs(r.close/recent[i-1].close-1)>gapGuard))continue;
      const a=atr(rows,t-1),av=average(rows,t-1,20,'volume'),value=avg(rows.slice(t-20,t).map(r=>r.close*r.volume));
      if(!(a>0&&av>=100000&&value>=3e9))continue;
      evaluated++;
      for(const k of setupCandidates(rows,a,GO_TREND.has(key))){
        const levelsOk=levels(c,a,k);if(!levelsOk)continue;
        const plan={ticker:m.ticker,exchange:m.exchange,setup:k.setup,label:SETUPS[k.setup],asOf,close:c.close,...levelsOk,
          reason:k.reason,entrySessions:ENTRY_SESSIONS,holdSessions:HOLD_SESSIONS,friction:FRICTION,benchmarkRegime:key};
        const old=checked.get(m.ticker);
        if(!old||plan.rr>old.rr)checked.set(m.ticker,plan);
      }
    }
    const plans=[...checked.values()].sort((a,b)=>b.rr-a.rr||a.ticker.localeCompare(b.ticker));
    return {status:historical?'historical':isDemo===true?'demo':'ready',reason:plans.length?'':'Không có mã đạt đồng thời chất lượng dữ liệu, điều kiện setup và R/R ròng.',plans,evaluated};
  }
  const scan=input=>evaluate(input);
  // Re-evaluate only the closed snapshot actually on screen. The active scanner
  // never treats these levels as current; this path cannot create orders or alerts.
  function scanHistorical(input,now=new Date()){
    const {asOf,meta,isDemo,dataStatus}=input||{};
    const assessment=Q?.assess(meta||{},now);
    if(isDemo!==false||meta?.snapshotKind!=='EOD'||!['STALE','DELAYED'].includes(dataStatus)||
        !assessment?.expectedSession||!Q.dateValid(asOf)||asOf>=assessment.expectedSession||
        !Q.trading(asOf)||!assessment.reasonCodes.includes('EXPECTED_SESSION_NOT_PUBLISHED')){
      return {status:'blocked',reason:'Không có bản cuối phiên cũ đủ điều kiện để xem lại.',plans:[]};
    }
    return evaluate(input,true);
  }
  return {VERSION,FRICTION,MIN_NET_RR,MIN_BARS,SETUPS,scan,scanHistorical};
});
