"""Explicit, bounded personal read-only DNSE G1 collector; never sends orders."""
import argparse
import base64
import csv
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from email.utils import format_datetime
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import uuid4

HEADER = ('ticker','exchange','date','value_matched_vnd','matched_volume')
EXCHANGES = {'HOSE','HNX','UPCOM'}
VN = timezone(timedelta(hours=7))
MAX_SAFE = 9007199254740991

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def valid_day(s):
    try:
        return date.fromisoformat(s).isoformat() == s
    except (ValueError, TypeError):
        return False

def require_closed(day, now):
    local = now.astimezone(VN)
    if not valid_day(day) or day > local.date().isoformat() or (
            day == local.date().isoformat() and (local.hour, local.minute) < (15, 15)):
        raise ValueError('Chỉ tải phiên đã đóng; không sớm hơn 15:15 giờ Việt Nam.')

def integer(v):
    if isinstance(v, bool) or not isinstance(v, int) or not 0 <= v <= MAX_SAFE:
        raise ValueError('Khối lượng theo bước giá không hợp lệ.')
    return v

def aggregate(payload,ticker,day):
    profile=payload.get('volumeProfile') if isinstance(payload,dict) else None
    if not isinstance(profile,list):
        raise ValueError('DNSE trả dữ liệu sai định dạng Volume Profile.')
    if not profile:
        return None
    found=set()
    cash=volume=0
    for row in profile:
        if not isinstance(row,dict) or (row.get('symbol'),row.get('time'),row.get('boardId')) != (ticker,day,'G1'):
            raise ValueError('Dữ liệu khác mã, ngày hoặc bảng G1; không dùng.')
        try:
            raw=Decimal(str(row.get('price')))
            if not raw.is_finite() or not 0 < raw <= MAX_SAFE // 1000:
                raise ValueError('Giá khớp không hợp lệ.')
            price=raw*1000
        except InvalidOperation:
            raise ValueError('Thiếu giá khớp nghìn đồng.') from None
        if price!=price.to_integral_value() or price in found:
            raise ValueError('Mức giá không nguyên VND hoặc bị trùng.')
        found.add(price)
        traded=integer(row.get('accumulatedVol'))
        if traded!=sum(integer(row.get(k)) for k in ('buyVol','sellVol','unknownVol')):
            raise ValueError('Tổng khối lượng tại giá không khớp ba nhóm giao dịch.')
        cash+=int(price)*traded
        volume+=traded
    if not 0 < cash <= MAX_SAFE or not 0 < volume <= MAX_SAFE:
        raise ValueError('Tổng khớp không hợp lệ.')
    return cash,volume

def auth_headers(key,secret,path,now,nonce,version=None):
    if not re.fullmatch(r'[A-Za-z0-9_\-.]+',key or '') or not secret:
        raise ValueError('Thiếu khóa Market Data DNSE trong môi trường cục bộ.')
    date_header=format_datetime(now.astimezone(timezone.utc))
    text=f'(request-target): get {path}\ndate: {date_header}\nnonce: {nonce}'
    sig=quote(base64.b64encode(hmac.new(secret.encode(),text.encode(),hashlib.sha256).digest()).decode(),safe='')
    out={'X-API-Key':key,'X-Aux-Date':date_header,'Date':date_header,'Accept':'application/json',
         'X-Signature':f'Signature keyId="{key}",algorithm="hmac-sha256",headers="(request-target) date",signature="{sig}",nonce="{nonce}"'}
    if version:
        out['version']=version
    return out

def request_profile(ticker,day,key,secret,version=None):
    path=f'/price/{ticker}/trades/volume-profile'
    query=urlencode({'boardId':'G1','time':day})
    headers=auth_headers(key,secret,path,datetime.now(timezone.utc),uuid4().hex,version)
    req=Request('https://openapi.dnse.com.vn'+path+'?'+query,headers=headers,method='GET')
    try:
        with build_opener(NoRedirect).open(req,timeout=15) as response:
            payload=response.read(2*1024*1024+1)
            if len(payload)>2*1024*1024:
                raise ValueError('Phản hồi DNSE vượt giới hạn.')
            return json.loads(payload,parse_float=Decimal)
    except HTTPError as e:
        raise ValueError(f'DNSE trả HTTP {e.code}; dừng không ghi tệp, kiểm tra quyền, chữ ký hoặc hạn mức.') from None
    except (URLError,OSError):
        raise ValueError('Không kết nối được DNSE; không ghi tệp.') from None

def read_tasks(path,limit):
    tasks={}
    with Path(path).open(encoding='utf-8-sig',newline='') as f:
        reader=csv.DictReader(f)
        if not {'ticker','exchange','date'}.issubset(reader.fieldnames or []):
            raise ValueError('Danh sách cần cột ticker,exchange,date.')
        for r in reader:
            ticker,exchange,day=(str(r[k] or '').strip() for k in ('ticker','exchange','date'))
            if not re.fullmatch(r'[A-Z0-9]{3}',ticker) or exchange not in EXCHANGES or not valid_day(day):
                raise ValueError('Danh sách yêu cầu có mã, sàn hoặc ngày không hợp lệ.')
            pair=(ticker,day)
            if pair in tasks and tasks[pair]!=exchange:
                raise ValueError('Cùng mã/ngày nhưng khác sàn.')
            tasks[pair]=exchange
            if len(tasks)>limit:
                raise ValueError(f'Tệp vượt giới hạn {limit} yêu cầu/lượt.')
    if not tasks:
        raise ValueError('Danh sách yêu cầu trống.')
    return [(ticker,exchange,day) for (ticker,day),exchange in tasks.items()]

def collect(tasks,version,pause,fetch=request_profile):
    key,secret=os.getenv('DNSE_API_KEY'),os.getenv('DNSE_API_SECRET')
    now=datetime.now(timezone.utc)
    for _,_,day in tasks:
        require_closed(day,now)
    if not key or not secret:
        raise ValueError('Thiếu quyền/khóa Market Data cục bộ; không gửi khóa vào chat hoặc Tracker web.')
    output=[]
    for i,(ticker,exchange,day) in enumerate(tasks):
        if i:
            time.sleep(pause)
        result=aggregate(fetch(ticker,day,key,secret,version),ticker,day)
        if result:
            output.append((ticker,exchange,day,*result))
    return output

def write_csv(path,rows):
    if not rows:
        raise ValueError('DNSE không trả bản ghi GTGD nào; không tạo tệp rỗng.')
    dst=Path(path).resolve()
    if dst.exists():
        raise ValueError('Tệp đích đã tồn tại; chọn tên mới để không ghi đè.')
    with tempfile.NamedTemporaryFile(mode='w',encoding='utf-8',newline='',dir=dst.parent,delete=False) as f:
        tmp=Path(f.name)
        w=csv.writer(f);w.writerow(HEADER);w.writerows(rows)
    try:
        with dst.open('xb') as target,tmp.open('rb') as source:
            target.write(source.read())
    finally:
        tmp.unlink(missing_ok=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--sessions',required=True,help='CSV ticker,exchange,date cho các phiên đã đóng sẵn.')
    p.add_argument('--output',required=True,help='Tệp CSV mới, chỉ lưu riêng tư.')
    p.add_argument('--limit',type=int,default=20,choices=range(1,41))
    p.add_argument('--pause',type=float,default=1.5)
    p.add_argument('--api-version')
    args=p.parse_args()
    if not 1 <= args.pause <= 60 or args.api_version and not valid_day(args.api_version):
        p.error('Chờ giữa yêu cầu 1–60 giây; phiên bản phải là ngày hợp lệ.')
    try:
        if Path(args.output).exists():
            raise ValueError('Tệp đích đã tồn tại; chọn tên mới để không ghi đè.')
        rows=collect(read_tasks(args.sessions,args.limit),args.api_version,args.pause)
        write_csv(args.output,rows)
    except (OSError,ValueError) as e:
        p.exit(1,str(e)+'\n')
    print(f'Đã ghi {len(rows)} dòng GTGD lô chẵn. Không tự huy động dữ liệu dư mua.')
if __name__=='__main__':
    main()
