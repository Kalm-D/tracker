(function(root,factory){const api=factory(typeof module==='object'?require('./data-quality.js'):root.TrackerDataQuality);if(typeof module==='object'&&module.exports)module.exports=api;else root.TrackerAlerts=api;})(globalThis,function(Q){
'use strict';
const TYPES={close_gte:'Đóng cửa ≥ ngưỡng',close_lte:'Đóng cửa ≤ ngưỡng',range:'Biên độ phiên chứa mức giá'};
const identity=id=>id==='owner'||typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id);
function config(x){if(!x||!Object.hasOwn(TYPES,x.type)||! /^[A-Z0-9]{3}$/.test(x.ticker)||typeof x.threshold!=='number'||!Number.isFinite(x.threshold)||x.threshold<=0||typeof x.paused!=='boolean')throw Error('Cấu hình cảnh báo không hợp lệ.');return {ticker:x.ticker,type:x.type,threshold:x.threshold,paused:x.paused};}
const signature=r=>[r.ticker,r.type,r.threshold].join('|');
function gate(meta,bar,now=new Date()){
 const q=Q.assess(meta||{},now);
 if(Q.transferPause(q.expectedSession,bar?.ticker,meta,bar))return 'Tạm ngừng do chuyển sàn HNX → HOSE.';
 if(Q.transferMember(bar?.ticker,meta,bar)&&q.expectedSession>=Q.HNX_TRANSFER.resume&&bar?.exchange!=='HOSE')return 'Chờ dữ liệu HOSE xác thực sau chuyển sàn.';
 if(q.status!=='FRESH')return 'Không kiểm tra do dữ liệu cũ / chưa xác minh: '+q.reasons.join(' ');
 if(meta.isDemo!==false||meta.snapshotKind!=='EOD'||!/^sha256:[a-f0-9]{64}$/.test(meta.snapshotId||'')||!meta.validation||meta.validation.invalidRows!==0||meta.refreshError||meta.publicationRun?.status==='FAILED')return 'Không kiểm tra: dữ liệu demo, lỗi hoặc chưa qua kiểm định EOD.';
 if(!bar||bar.date!==meta.asOf||bar.date!==q.expectedSession||!Q.validBar(bar))return 'Không kiểm tra: thiếu giá hợp lệ đúng phiên của mã.';
 return null;
}
function evaluate(rule,meta,bar,now){
 if(rule.paused)return {rule,reason:'Tạm dừng'};
 const reason=gate(meta,bar,now);if(reason)return {rule,reason};
 if(bar.ticker!==rule.ticker)return {rule,reason:'Không kiểm tra: sai mã.'};
 if(rule.session&&bar.date<=rule.session)return {rule};
 const matched=rule.type==='close_gte'?bar.close>=rule.threshold:rule.type==='close_lte'?bar.close<=rule.threshold:bar.low<=rule.threshold&&rule.threshold<=bar.high;
 const initial=rule.matched==null,trigger=matched&&(initial||rule.matched===false);
 const next={...rule,session:bar.date,matched};
 const event=trigger?{id:rule.id+'|'+rule.revision+'|'+bar.date,ruleId:rule.id,ticker:rule.ticker,type:rule.type,threshold:rule.threshold,session:bar.date,close:bar.close,low:bar.low,high:bar.high,kind:initial?(rule.createdSession===bar.date?'initial':'first_check'):'transition'}:null;
 return {rule:next,event};
}
function parseBackup(value){if(!value||value.format!=='tracker-alert-config'||value.version!==1||!Array.isArray(value.rules)||value.rules.length>1000)throw Error('Sai định dạng, phiên bản hoặc quá 1.000 điều kiện.');const unique=new Map();for(const raw of value.rules){const r=config(raw),key=signature(r);if(unique.has(key)&&unique.get(key).paused!==r.paused)throw Error('Điều kiện trùng có trạng thái mâu thuẫn.');unique.set(key,r);}return [...unique.values()];}
function backup(book){return {format:'tracker-alert-config',version:1,rules:book.rules.map(config)};}
function store(indexedDB){
 let opening;
 function db(){if(!indexedDB)return Promise.reject(Error('Trình duyệt từ chối lưu cảnh báo.'));if(!opening)opening=new Promise((resolve,reject)=>{const r=indexedDB.open('tracker_account_alerts_v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('accounts');r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Đóng tab Tracker cũ rồi thử lại.'));r.onsuccess=()=>resolve(r.result);}).catch(e=>{opening=null;throw e;});return opening;}
 // Một transaction đọc/sửa/ghi cho mỗi tài khoản: IndexedDB tuần tự hóa cả hai tab.
 async function change(account,fn=x=>x){if(!identity(account))throw Error('Đăng nhập để dùng cảnh báo riêng theo tài khoản.');const d=await db();return new Promise((resolve,reject)=>{const tx=d.transaction('accounts','readwrite'),s=tx.objectStore('accounts');let result;const r=s.get(account);r.onsuccess=()=>{try{const book=r.result||{version:1,rules:[],events:[]};if(book.version!==1)throw Error('Phiên bản lưu cảnh báo không hỗ trợ.');result=fn(book);s.put(result,account);}catch(e){reject(e);tx.abort();}};tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error||Error('Không lưu được cảnh báo.'));tx.onabort=()=>reject(tx.error||Error('Không lưu được cảnh báo.'));});}
 return {change};
}
function merge(book,configs,id){for(const c of configs){if(!book.rules.some(r=>signature(r)===signature(c)))book.rules.push({...c,id:id(),revision:1,matched:null,session:null});}return book;}
return {TYPES,identity,config,signature,gate,evaluate,parseBackup,backup,store,merge};
});
