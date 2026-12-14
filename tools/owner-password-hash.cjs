'use strict';
// Tạo hash cho mật khẩu Owner mới. Chỉ in hash ra màn hình; không ghi file, không gửi đi đâu.
// Dán hash vào biến TRACKER_AI_PASSWORD_HASH của máy chủ (xem docs/ACCOUNTS.md).
const {passwordHash,verifyPassword}=require('../server/ai/accounts.cjs');
function ask(label){
  return new Promise((resolve,reject)=>{
    process.stdout.write(label);let value='';
    const onData=data=>{for(const c of data){
      if(c==='\u0003'){done();reject(Error('Đã hủy.'));return;}
      if(c==='\r'||c==='\n'){done();process.stdout.write('\n');resolve(value);return;}
      if(c==='\u007f'||c==='\b')value=value.slice(0,-1);else if(c>=' '&&value.length<256)value+=c;
    }};
    const done=()=>{process.stdin.off('data',onData);process.stdin.setRawMode(false);process.stdin.pause();};
    process.stdin.setRawMode(true);process.stdin.resume();process.stdin.setEncoding('utf8');process.stdin.on('data',onData);
  });
}
async function main(){
  if(!process.stdin.isTTY)throw Error('Chạy lệnh này trong terminal để nhập mật khẩu ẩn.');
  const first=await ask('Mật khẩu Owner mới (12–256 ký tự, không hiển thị): ');
  if(first.length<12)throw Error('Mật khẩu quá ngắn. Chưa tạo hash.');
  const second=await ask('Nhập lại mật khẩu: ');
  if(first!==second)throw Error('Hai lần nhập không khớp. Chưa tạo hash.');
  const hash=passwordHash(first);if(!verifyPassword(first,hash))throw Error('Không kiểm tra lại được hash.');
  console.log('\nHash mới (dán nguyên dòng này vào TRACKER_AI_PASSWORD_HASH trên máy chủ):\n'+hash);
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
