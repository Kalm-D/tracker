'use strict';
// Watchlist theo tài khoản, lưu cạnh tài khoản trên server. Chỉ nhận thao tác thêm/bỏ mã để hai thiết bị không ghi đè nhau.
const fs=require('node:fs'),path=require('node:path');
const LIMIT=500,TICKER=/^[A-Z0-9]{3}$/,ID=/^(owner|[a-f0-9-]{36})$/;
const key=id=>{if(!ID.test(String(id||'')))throw Error('Tài khoản không hợp lệ.');return 'watchlists/'+id+'.json';};
function cleanList(value){if(!Array.isArray(value)||value.length>LIMIT)throw Error('Danh sách mã không hợp lệ.');const out=[];for(const t of value){if(typeof t!=='string'||!TICKER.test(t))throw Error('Mã không hợp lệ.');if(!out.includes(t))out.push(t);}return out;}
class Watchlists{
  constructor({dir,durability}){this.dir=dir;this.durability=durability;this.cache=new Map();}
  file(id){return path.join(this.dir,...key(id).split('/'));}
  get(id){
    if(this.cache.has(id))return this.cache.get(id);
    let value={version:1,tickers:[],revision:0,updatedAt:null};
    const file=this.file(id);let text=null;try{text=fs.readFileSync(file,'utf8');}catch(e){if(e.code!=='ENOENT')throw Error('Không đọc được Watchlist đã lưu trên máy chủ.');}
    if(text!==null)try{const p=JSON.parse(text);if(p.version!==1||!Number.isInteger(p.revision)||p.revision<0)throw 0;value={version:1,tickers:cleanList(p.tickers),revision:p.revision,updatedAt:typeof p.updatedAt==='string'?p.updatedAt:null};}
    catch{throw Error('Watchlist đã lưu trên máy chủ sai định dạng; giữ nguyên, không ghi đè.');}
    this.cache.set(id,value);return value;
  }
  view(id){const {tickers,revision,updatedAt}=this.get(id);return {tickers:[...tickers],revision,updatedAt};}
  apply(id,input){
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['add','remove'].includes(k)))throw Error('Thao tác Watchlist không hợp lệ.');
    const add=cleanList(input.add??[]),remove=cleanList(input.remove??[]),current=this.get(id);
    const next=current.tickers.filter(t=>!remove.includes(t));for(const t of add)if(!next.includes(t)&&!remove.includes(t))next.push(t);
    if(next.length>LIMIT)throw Error('Watchlist tối đa '+LIMIT+' mã.');
    if(next.length===current.tickers.length&&next.every((t,i)=>t===current.tickers[i]))return this.view(id);
    const value={version:1,tickers:next,revision:current.revision+1,updatedAt:new Date().toISOString()},file=this.file(id),tmp=file+'.tmp';
    fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});fs.writeFileSync(tmp,JSON.stringify(value),{mode:0o600});fs.renameSync(tmp,file);
    this.cache.set(id,value);this.durability?.put(key(id),value);return this.view(id);
  }
}
module.exports={Watchlists,cleanList,LIMIT};
