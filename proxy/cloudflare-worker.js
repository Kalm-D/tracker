// No source or access mode is enabled by default. See README.md before deploying.
const BARS = '/v1/bars', QUOTES = '/v1/quotes';
const MARKETS = new Set(['HOSE', 'HNX', 'UPCOM']);
const DAYS = {'1':7, '5':30, '15':90, '60':365, 'D':1100, '1D':1100};
const MAX_BYTES = 320_000, MAX_BARS = 1600, MAX_QUOTES = 50;
const validSecurity = (market, name) => market === 'INDEX' ? name === 'VNINDEX' :
  MARKETS.has(market) && /^[A-Z0-9]{3}$/.test(name || '');
const isPrice = n => Number.isFinite(n) && n > 0;
const isVolume = n => Number.isSafeInteger(n) && n >= 0;
const bad = code => new Error(code);

function configuredEndpoint(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.port || u.username || u.password || u.hash || u.search ||
      !/^(?:[a-z][a-z0-9-]*\.)+[a-z][a-z0-9-]*$/i.test(u.hostname) ||
      !/^\/[a-z0-9_/-]+$/i.test(u.pathname)) return null;
    return u;
  } catch (_) { return null; }
}

function validatedQuery(url, now) {
  const input = url.searchParams, params = new URLSearchParams();
  if (url.pathname === BARS) {
    const fields = ['symbol', 'exchange', 'resolution', 'from', 'to'];
    if (input.size !== fields.length || fields.some(k => input.getAll(k).length !== 1)) throw bad('REQUEST');
    for (const key of fields) params.set(key, input.get(key));
    const symbol = params.get('symbol'), exchange = params.get('exchange'), resolution = params.get('resolution');
    const from = Number(params.get('from')), to = Number(params.get('to'));
    if (!validSecurity(exchange, symbol) || !Object.hasOwn(DAYS, resolution) ||
      !/^\d{10}$/.test(params.get('from')) || !/^\d{10}$/.test(params.get('to')) ||
      from >= to || to > now + 300 || to - from > DAYS[resolution] * 86400) throw bad('REQUEST');
    return {params, symbol, exchange, resolution, from, to};
  }
  const symbols = input.get('symbols')?.split(',') || [];
  const unique = new Set(symbols);
  if (input.size !== 1 || !symbols.length || symbols.length > MAX_QUOTES || unique.size !== symbols.length ||
    symbols.some(item => {
      const pair = item.split(':');
      return pair.length !== 2 || !validSecurity(pair[0], pair[1]);
    })) throw bad('REQUEST');
  params.set('symbols', symbols.join(','));
  return {params, symbols: unique};
}

async function jsonLimited(response) {
  if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type') || '') ||
      Number(response.headers.get('Content-Length')) > MAX_BYTES || !response.body) throw bad('UPSTREAM_DATA');
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', {fatal:true});
  let length = 0, result = '';
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) return JSON.parse(result + decoder.decode());
      length += value.byteLength;
      if (length > MAX_BYTES) throw bad('UPSTREAM_DATA');
      result += decoder.decode(value, {stream:true});
    }
  } finally { void reader.cancel().catch(() => {}); }
}

function projectPayload(raw, query, source, now) {
  if (!raw || raw.priceUnit !== 'VND' || raw.volumeUnit !== 'shares') throw bad('UPSTREAM_DATA');
  const units = {source, priceUnit:'VND', volumeUnit:'shares'};
  if (query.symbol) {
    const {symbol, exchange, resolution, from, to} = query;
    if (raw.symbol !== symbol || raw.exchange !== exchange || raw.resolution !== resolution ||
      !Array.isArray(raw.bars) || raw.bars.length > MAX_BARS) throw bad('UPSTREAM_DATA');
    let last = -Infinity;
    const bars = raw.bars.map(bar => {
      if (!bar || typeof bar !== 'object') throw bad('UPSTREAM_DATA');
      const {time, open, high, low, close, volume} = bar;
      if (!Number.isSafeInteger(time) || time < from || time > to || time > now + 60 || time <= last ||
        ![open,high,low,close].every(isPrice) || low > Math.min(open,close) || high < Math.max(open,close) ||
        !isVolume(volume)) throw bad('UPSTREAM_DATA');
      last = time;
      return {time,open,high,low,close,volume};
    });
    return {...units,symbol,exchange,resolution,bars};
  }
  if (!Array.isArray(raw.quotes) || raw.quotes.length > query.symbols.size) throw bad('UPSTREAM_DATA');
  const seen = new Set();
  const quotes = raw.quotes.map(quote => {
    if (!quote || typeof quote !== 'object') throw bad('UPSTREAM_DATA');
    const {symbol,exchange,time,price,volume,reference} = quote, key = exchange + ':' + symbol;
    if (!query.symbols.has(key) || seen.has(key) || !Number.isSafeInteger(time) || time < 1_000_000_000 ||
      time > now + 60 || !isPrice(price) || !isVolume(volume) || (reference !== undefined && !isPrice(reference))) throw bad('UPSTREAM_DATA');
    seen.add(key);
    return reference === undefined ? {symbol,exchange,time,price,volume} : {symbol,exchange,time,price,volume,reference};
  });
  return {...units,quotes};
}

function retryAfter(raw) {
  const seconds = /^\d{1,6}$/.test(raw || '') ? Number(raw) :
    Math.ceil((Date.parse(raw || '') - Date.now()) / 1000);
  return String(Number.isFinite(seconds) ? Math.max(15, seconds) : 60);
}

export default {
  async fetch(request, env, ctx) {
    const u = new URL(request.url), origin = request.headers.get('Origin');
    const originAllow = env.TRACKER_ORIGIN;
    const headers = new Headers({'Cache-Control':'no-store', 'Vary':'Origin',
      'Content-Type':'application/json; charset=utf-8', 'X-Content-Type-Options':'nosniff'});
    function reply(status, payload, extra = {}) {
      const h = new Headers(headers);
      for (const [name, value] of Object.entries(extra)) h.set(name, value);
      return new Response(payload === null ? null : JSON.stringify(payload), {status, headers:h});
    }
    const error = (status, code, extra) => reply(status,{error:code},extra);
    if (!origin || origin !== originAllow || !/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(originAllow)) {
      return error(403,'ORIGIN');
    }
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
    headers.set('Access-Control-Expose-Headers', 'Retry-After');
    if (u.pathname !== BARS && u.pathname !== QUOTES) return error(404,'ROUTE');
    if (request.method === 'OPTIONS') {
      if (request.headers.get('Access-Control-Request-Method') !== 'GET' ||
        request.headers.get('Access-Control-Request-Headers')) return error(403,'PREFLIGHT');
      return reply(204, null, {'Access-Control-Allow-Methods':'GET, OPTIONS','Access-Control-Max-Age':'600'});
    }
    if (request.method !== 'GET') return error(405,'METHOD',{'Allow':'GET, OPTIONS'});
    const source = env.TRACKER_PROVIDER || '';
    if (!/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,47}$/.test(source) || !env.TRACKER_LICENSE_REFERENCE) {
      return error(503,'SOURCE_DISABLED');
    }
    if (env.TRACKER_ACCESS_MODE === 'private-access') {
      if (!env.TRACKER_ACCESS_AUD || !env.TRACKER_OWNER_EMAIL || ctx?.access?.aud !== env.TRACKER_ACCESS_AUD) {
        return error(401,'ACCESS_REQUIRED');
      }
      try {
        const identity = await ctx.access.getIdentity();
        if (!identity?.email || identity.email.toLowerCase() !== env.TRACKER_OWNER_EMAIL.toLowerCase()) {
          return error(403,'ACCESS_DENIED');
        }
      } catch (_) { return error(401,'ACCESS_REQUIRED'); }
    } else if (env.TRACKER_ACCESS_MODE !== 'licensed-public') {
      return error(503,'SOURCE_DISABLED');
    }
    const upstream = configuredEndpoint(u.pathname === BARS ? env.TRACKER_HISTORY_ENDPOINT : env.TRACKER_QUOTES_ENDPOINT);
    if (!upstream) return error(503,'ENDPOINT_DISABLED');
    const now = Math.floor(Date.now() / 1000);
    let query;
    try {
      if (u.search.length > 900) throw bad('REQUEST');
      query = validatedQuery(u, now);
    } catch (_) { return error(400,'REQUEST'); }
    if (env.TRACKER_ACCESS_MODE === 'licensed-public' || env.TRACKER_RATE?.limit) {
      try {
        const key = request.headers.get('CF-Connecting-IP');
        if (!key || !env.TRACKER_RATE?.limit) return error(503,'RATE_LIMITER_MISSING');
        if (!(await env.TRACKER_RATE.limit({key})).success) return error(429,'RATE_LIMIT',{'Retry-After':'60'});
      } catch (_) { return error(503,'RATE_LIMITER_UNAVAILABLE'); }
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      upstream.search = query.params.toString();
      const outbound = {'Accept':'application/json'};
      if (env.TRACKER_UPSTREAM_TOKEN) outbound.Authorization = 'Bearer ' + env.TRACKER_UPSTREAM_TOKEN;
      const response = await fetch(upstream, {headers:outbound, signal:controller.signal, redirect:'manual',
        cf:{cacheTtl:0, cacheEverything:false}});
      if (response.status === 429) return error(429,'UPSTREAM_RATE_LIMIT',{'Retry-After':retryAfter(response.headers.get('Retry-After'))});
      if (!response.ok) return error(502,'UPSTREAM_HTTP');
      const raw = await jsonLimited(response);
      return reply(200, projectPayload(raw, query, source, now));
    } catch (_) {
      return controller.signal.aborted ? error(504,'UPSTREAM_TIMEOUT') : error(502,'UPSTREAM_DATA');
    } finally { clearTimeout(timer); }
  }
};
