'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const Q=require('../public/shared/data-quality.js'),raw=require('../public/shared/trading-calendar-vn.js');
const code=name=>fs.readFileSync(path.join(__dirname,'../public/shared',name),'utf8');
function browser(configured=true){const ctx=vm.createContext({});if(configured)vm.runInContext(code('trading-calendar-vn.js'),ctx);return ctx;}
function load(ctx){vm.runInContext(code('data-quality.js'),ctx);return ctx.TrackerDataQuality;}
const latest={asOf:'2026-12-09',snapshotKind:'EOD'};
test('Calendar config matches Node in classic browser and worker globals; holiday and year gate retained',()=>{
  const api=load(browser());
  assert.equal(api.CALENDAR.version,Q.CALENDAR.version);
  assert.deepEqual([...api.CALENDAR.holidays],raw.years[2026].holidays);
  assert.equal(api.assess({asOf:'2026-11-23'},new Date('2026-11-24T09:17Z')).status,'FRESH');
  assert.equal(api.assess({asOf:'2026-11-23'},new Date('2026-11-25T02:15Z')).status,'FRESH');
  const transferred=api.assess({asOf:'2026-12-24'},new Date('2026-12-24T09:17Z'));
  assert.equal(transferred.status,'FRESH');
  assert.equal(api.priorSymbolSession('2026-12-28','MBS',{hnxTransfer2026:['MBS']}),'2026-12-23');
  assert.equal(api.priorSymbolSession('2026-12-28','ABB',{hnxTransfer2026:['MBS']}),'2026-12-25');
  const future=api.assess(latest,new Date('2027-01-04T09:17Z'));
  assert.equal(future.expectedSession,null);
  assert.ok(future.reasonCodes.includes('CALENDAR_UNVERIFIED'));
});
test('Missing or malformed calendar asset fails closed without blocking raw data inspection',()=>{
  for(const settings of [null,{activeYear:2026,years:{2026:{...raw.years[2026],holidays:['2026-02-31']}}}]){
    const ctx=browser(false);if(settings)ctx.TrackerVietnamCalendar=settings;
    const api=load(ctx),now=new Date('2026-12-10T04:00Z'),assessed=api.assess(latest,now);
    assert.equal(assessed.status,'DELAYED');assert.equal(assessed.expectedSession,null);
    assert.ok(assessed.reasonCodes.includes('CALENDAR_UNVERIFIED'));
    assert.ok(api.assess({},now).reasonCodes.includes('CALENDAR_UNVERIFIED'));
    assert.equal(api.dateValid('2026-12-09'),true);
  }
});
test('Multi-year config joins verified contiguous years, never bridges a missing one',()=>{
  const cfg=structuredClone(raw),ctx=browser(false);
  // Synthetic calibration only; no new policy/calendar is published.
  const fake=y=>({...raw.years[2026],from:y+'-01-01',to:y+'-12-31',version:'TEST-'+y,holidays:[y+'-01-01']});
  cfg.activeYear=2027;cfg.years[2027]=fake(2027);
  ctx.TrackerVietnamCalendar=cfg;
  assert.equal(load(ctx).assess({asOf:'2026-12-31'},new Date('2027-01-02T02:00Z')).expectedSession,'2026-12-31');
  cfg.activeYear=2029;cfg.years[2029]=fake(2029);
  const api=load(ctx);
  assert.equal(api.CALENDAR.from,'2029-01-01');
  assert.equal(api.assess({asOf:'2028-12-29'},new Date('2029-01-01T09:17Z')).expectedSession,null);
});
const bar=(ticker,date,close,exchange,opts={})=>({ticker,date,exchange,open:close,high:close,low:close,close,volume:10000,...opts});
const pair=(ticker,exchange,close,opts)=>[bar(ticker,'2026-12-04',100,exchange,opts),bar(ticker,'2026-12-07',close,exchange)];
test('Gap detector distinguishes exchange thresholds, both directions and ordinary bands',()=>{
  const rows=[...pair('HOA','HOSE',93),...pair('HOB','HOSE',92),...pair('HOC','HOSE',70),...pair('HOD','HOSE',112),
    ...pair('HNA','HNX',90),...pair('HNB','HNX',88),...pair('UPA','UPCoM',85),...pair('UPB','UPCOM',70),
    ...pair('UPC','UPCOM',80,{low:90}),...pair('VNI','INDEX',70),...pair('UNK','UNKNOWN',50)];
  const before=structuredClone(rows),warnings=Q.detectCorporateActionWarnings(rows);
  assert.deepEqual(warnings.map(x=>x.ticker),['HOC','HOD','HNB','UPB']);
  assert.equal(warnings[0].reason,'SUSPECT_UNADJUSTED_SPLIT_OR_DIVIDEND');
  assert.ok(Math.abs(warnings[0].changePct+0.30)<1e-12);
  assert.equal(warnings.at(-1).referenceBasis,'previous-traded-range');
  assert.deepEqual(rows,before);
});
test('Gap detector skips explicit reference exceptions, transfer cohort and missing sessions without dropping bars',()=>{
  const rows=[
    bar('AAA','2026-12-21',100,'HOSE'),bar('AAA','2026-12-23',70,'HOSE'),
    bar('AAB','2026-12-23',100,'HOSE'),bar('AAB','2026-12-24',70,'HOSE'),
    bar('AAC','2026-12-23',100,'HNX'),bar('AAC','2026-12-24',70,'HOSE'),
    bar('MBS','2026-12-23',100,'HOSE'),bar('MBS','2026-12-25',70,'HOSE'),bar('MBS','2026-12-28',40,'HOSE'),
    bar('AAX','2026-12-23',100,'UPCOM'),bar('AAX','2026-12-24',70,'UPCOM',{volume:0}),bar('AAX','2026-12-25',45,'UPCOM'),
    bar('ABB','2026-12-28',55,'UPCOM'),bar('ABB','2026-12-25',100,'UPCOM')];
  const options={exceptions:[{ticker:'AAB',date:'2026-12-24'}],meta:{hnxTransfer2026:['MBS']}};
  assert.deepEqual(Q.detectCorporateActionWarnings(rows,options).map(r=>r.ticker),['ABB']);
  assert.deepEqual(Q.detectCorporateActionWarnings(rows,{...options,minDate:'2026-12-29'}),[]);
  assert.equal(Q.sanitize(rows).validation.invalidRows,0);
});
