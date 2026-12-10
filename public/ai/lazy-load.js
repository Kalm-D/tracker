/* Keep backend/Pages permissions unchanged. No AI modules or requests until an explicit open. */
(() => {
  'use strict';
  const cfg=window.TRACKER_AI_CONFIG;
  if (!cfg?.enabled) return;
  const raw = cfg.launchUrl;
  let remote=null;
  if (raw) {
    try { remote=new URL(raw); } catch {return;}
    if (remote.protocol!=='https:') return;
  }
  const host=document.createElement('div');
  host.id='tracker-ai-lazy-root';
  const shadow=host.attachShadow({mode:'open'}), css=document.createElement('link');
  css.rel='stylesheet';css.href=new URL('./ai/chat.css',document.baseURI);
  const launcher=document.createElement(remote?'a':'button');
  launcher.className='tai-launch';launcher.textContent='Nghiên cứu AI';
  launcher.setAttribute('aria-label','Mở trợ lý nghiên cứu Tracker AI');
  if (remote) {
    launcher.href=remote.href;launcher.target='_blank';launcher.rel='noopener noreferrer';
    launcher.style.textDecoration='none';
  } else launcher.type='button';
  const status=document.createElement('span');status.setAttribute('role','status');status.hidden=true;
  shadow.append(css,launcher,status);document.body.append(host);
  const optionsFor = options=>/^[A-Z0-9]{3}$/.test(options?.ticker||'')?{ticker:options.ticker}:{};
  let loading=null;
  async function mount(options) {
    if(remote){
      const url=new URL(remote);if(options?.ticker)url.searchParams.set('ticker',options.ticker);
      const link=document.createElement('a');link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';link.click();return;
    }
    loading ||= (async()=>{
      let chat;
      try{
        launcher.disabled=true;status.hidden=false;status.textContent='Đang mở trợ lý…';
        await Promise.all(['strategy-ui','experiments-ui','operations-ui','wake','analyst-ui','accounts-ui'].map(name=>import(new URL('./ai/'+name+'.js',document.baseURI))));
        chat=await import(new URL('./ai/chat.js',document.baseURI));await window.TrackerAIChatReady;
        if(!window.TrackerAI || window.TrackerAI===stub)throw Error('AI chưa khởi tạo');
        document.removeEventListener('click',tickerAction,true);host.remove();
        return window.TrackerAI;
      }catch{
        loading=null;launcher.disabled=false;status.textContent='Chưa mở được AI. Tải lại trang rồi thử lại.';
        return null;
      }
    })();
    const app=await loading;app?.open(options);
  }
  function tickerAction(e){
    const b=e.target?.closest?.('[data-ai-ticker]');if(!b)return;
    e.preventDefault();e.stopPropagation();void mount(optionsFor({ticker:b.dataset.aiTicker}));
  }
  const stub={open:options=>mount(optionsFor(options)),close:()=>{}};
  window.TrackerAI=stub;
  if(!remote)launcher.addEventListener('click',()=>mount({}));
  document.addEventListener('click',tickerAction,true);
})();
