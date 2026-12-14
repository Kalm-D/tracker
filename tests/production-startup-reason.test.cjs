'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {startupReason}=require('../server/ai/production.cjs');
test('startup reason keeps the plain cause',()=>{assert.equal(startupReason(Error('Cần origin HTTPS hợp lệ.')),'Cần origin HTTPS hợp lệ.');});
test('startup reason hides urls and key-like strings',()=>{
 const r=startupReason(Error('lỗi https://abc.supabase.co/storage/v1 key eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abcdefghijklmnop'));
 assert.ok(!r.includes('supabase.co'));assert.ok(!r.includes('eyJhbGci'));assert.match(r,/\[url\]/);assert.match(r,/\[ẩn\]/);
});
test('startup reason handles empty and long input',()=>{assert.equal(startupReason(null),'không rõ');assert.ok(startupReason(Error('a '.repeat(400))).length<=240);});
