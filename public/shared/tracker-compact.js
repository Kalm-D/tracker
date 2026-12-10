(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const columnNames=['Mã','Sàn','Ngành','Ngày','Tình trạng dữ liệu','Giá','GTGD TB20','Xu hướng','Cách đỉnh 52 tuần','Hạng RS','RS 3 tháng','RS 6 tháng','Xu hướng RS','Nền giá','Vượt nền','Tín hiệu','Hạng','Điểm Tracker','Hợp thị trường','Điểm rủi ro','Rủi ro đến stop','Gợi ý','Thông tin đánh giá'];
  const defaults=new Set([0,5,6,15,16,20,22]),fixed=new Set([0,22]);
  const chartMedia=matchMedia('(min-width:1190px)');
  let chartSideBySide;
  function syncQuickChart(){
    const workspace=$('screenerWorkspace'),chart=$('screenerQuickChart');
    if(!workspace||!chart)return;
    const side=chartMedia.matches&&!workspace.classList.contains('screener-wide-columns');
    if(side!==chartSideBySide){chartSideBySide=side;chart.open=side;}
  }
  const savedColumnsKey='tracker_display_columns_v1';
  let preferred;
  if(!window.TRACKER_UI_PORTABLE)try{preferred=JSON.parse(localStorage.getItem(savedColumnsKey)||'null')}catch{}
  let columns=new Set(Array.isArray(preferred)?preferred.filter(x=>Number.isInteger(x)&&x>=0&&x<columnNames.length):defaults);
  for(const i of fixed)columns.add(i);
  function applyColumns(){const table=$('resultTableWrap')?.querySelector('table');if(!table)return;
    const workspace=$('screenerWorkspace');
    if(workspace){
      workspace.classList.toggle('screener-wide-columns',columns.size>8);
      workspace.classList.toggle('screener-default-columns',columns.size===defaults.size&&[...defaults].every(i=>columns.has(i)));
    }
    syncQuickChart();
    for(const row of table.rows)for(let i=0;i<row.cells.length;i++)row.cells[i].classList.toggle('compact-column-hidden',!columns.has(i));
  }
  function updateColumns(){applyColumns();if(!window.TRACKER_UI_PORTABLE)try{localStorage.setItem(savedColumnsKey,JSON.stringify([...columns]))}catch{}}
  const isPanelDetails=(node,summaryText)=>{const d=document.createElement('details'),summary=document.createElement('summary');summary.textContent=summaryText;d.append(summary);node.append(d);return d;};
  function mount(){
    const container=$('compactColumnOptions'),body=$('resultBody'),result=$('resultTableWrap')?.closest('.panel'),main=result?.closest('main');
    if(!container||!body||!main)return;
    const options=new Map();
    columnNames.forEach((name,i)=>{const l=document.createElement('label'),c=document.createElement('input');c.type='checkbox';c.checked=columns.has(i);c.disabled=fixed.has(i);l.append(c,document.createTextNode(name));container.append(l);options.set(i,c);
      c.addEventListener('change',()=>{if(c.checked)columns.add(i);else columns.delete(i);updateColumns()});
    });
    const reset=document.createElement('button');reset.type='button';reset.className='btn small';reset.textContent='Cột mặc định';reset.onclick=()=>{columns=new Set(defaults);for(const [i,c]of options)c.checked=columns.has(i);updateColumns()};container.append(reset);
    const all=document.createElement('button');all.type='button';all.className='btn small';all.textContent='Đầy đủ cột';
    all.onclick=()=>{columns=new Set(options.keys());for(const c of options.values())c.checked=true;updateColumns()};container.append(all);
    const help=main.querySelector('.screener-help'),picker=container.closest('details');
    for(const [current,other] of [[help,picker],[picker,help]])current?.addEventListener('toggle',()=>{if(current.open&&other?.open)other.open=false;});
    new MutationObserver(applyColumns).observe(body,{childList:true});applyColumns();
    const advanced=isPanelDetails(main,'Lọc nâng cao');advanced.id='compactAdvanced';
    for(const node of [$('trackerScorePanel'),$('filterConfigPanel'),document.querySelector('.sidebar-pipeline-panel')])if(node)advanced.append(node);
    const panel = $('filterConfigPanel');
    for(const n of panel?.querySelectorAll('.setting-group')||[])if(n.querySelector('h3')?.textContent.includes('online'))n.hidden=true;
    for(const n of panel?.querySelectorAll('.cux-note')||[])n.hidden=true;
    const marketHelp=$('regimePlaybookPanel');if(marketHelp)marketHelp.hidden=true;
    const dataCenter=$('dataCenterPanel');
    if(dataCenter){
      for(const el of dataCenter.querySelectorAll('.panel-head .status-line,.source-note'))el.hidden=true;
      for(const el of dataCenter.querySelectorAll('.hint,.footer-note'))if(/BAT|CMD|RUN_EXPORTER/i.test(el.textContent))el.hidden=true;
    }
    const dialog=$('uiPreviewDataDetails'),quality=$('qualityPanel');
    if(dialog&&quality) {
      const q=isPanelDetails(dialog.querySelector('.uip-details')||dialog,'Kiểm tra chất lượng dữ liệu');
      q.append(quality);
      const old=quality.querySelector('.panel-head .status-line');if(old)old.hidden=true;
    }
    chartMedia.addEventListener('change',syncQuickChart);
    const onMobile=matchMedia('(max-width:768px)');
    const disclosure=container.closest('details');
    onMobile.addEventListener('change',()=>{if(disclosure)disclosure.open=false});
  }
  document.addEventListener('DOMContentLoaded',()=>requestAnimationFrame(mount),{once:true});
})();
