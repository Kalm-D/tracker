const {test}=require('node:test');
const assert=require('node:assert/strict');
const {statusModel}=require('../public/shared/ui-preview-onboarding.js');

test('preview labels signed out, loading and timed-out states without promoting data',()=>{
 const empty={rawRows:[],dataQuality:{status:'MISSING'}};
 assert.deepEqual(statusModel(empty,'signed-out',false,false,false),{kind:'missing',text:'Thiếu dữ liệu',missing:true});
 assert.equal(statusModel(empty,'checking',true,false,false).kind,'pending');
 assert.equal(statusModel(empty,'checking',true,true,false).kind,'error');
 assert.equal(statusModel(empty,'error',false,false,false).kind,'error');
 assert.equal(statusModel(empty,'owner',false,false,true).kind,'error');
});

test('preview visibly distinguishes explicitly loaded demo and a signed-in old snapshot',()=>{
 const demo={rawRows:[{}],dataMeta:{isDemo:true},dataQuality:{status:'INVALID'}};
 assert.deepEqual(statusModel(demo,'offline',false,false,false),{kind:'demo',text:'DEMO · Dữ liệu giả lập',missing:false});
 const old={rawRows:[{}],dataMeta:{asOf:'2026-12-09'},dataQuality:{status:'STALE'}};
 assert.equal(statusModel(old,'owner',true,false,true).text,'Dữ liệu cũ · 2026-12-09');
 assert.equal(statusModel({...old,dataQuality:{status:'INVALID'}},'offline',false,false,false).missing,true);
});
