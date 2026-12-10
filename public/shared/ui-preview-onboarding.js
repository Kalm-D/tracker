(function () {
  'use strict';
  const areas = [
    ['.app>.grid>main', 'Screener'],
    ['#t140-v2dashboard', 'Dashboard Pro'],
    ['#t140-v2lab', 'Research Lab'],
    ['#t140-overview', 'Market Classic'],
    ['[data-ui-preview-cross-filter],#resultTableWrap', 'Lọc chéo', true]
  ];
  const ownedDetailIds = ['privateMarketLogin', 'automaticDataPanel', 'marketPublicationStatus', 'trackerDataStatus', 'personalDataPanel'];
  const qualityLabels = {FRESH:'Đủ phiên', DELAYED:'Dữ liệu trễ', STALE:'Dữ liệu cũ', INVALID:'Dữ liệu không hợp lệ'};
  function statusModel(state, auth, busy, timedOut, loadFailed) {
    const m = state?.dataMeta || {};
    const quality = state?.dataQuality?.status || 'MISSING';
    if (m.isDemo) return {kind:'demo', text:'DEMO · Dữ liệu giả lập', missing:false};
    if (state?.rawRows?.length && quality !== 'MISSING' && quality !== 'INVALID') {
      const market = m.asOf || state.quality?.standardDate;
      return {kind:quality.toLowerCase(), text:[qualityLabels[quality] || 'Có dữ liệu', market].filter(Boolean).join(' · '), missing:false};
    }
    if (busy && !timedOut) return {kind:'pending', text:'Đang kiểm tra dữ liệu…', missing:false};
    if (busy || auth === 'error' || loadFailed) return {kind:'error', text:'Chưa tải được dữ liệu', missing:true};
    return {kind:'missing', text:qualityLabels[quality] || 'Thiếu dữ liệu', missing:true};
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {statusModel};
  if (typeof window === 'undefined') return;
  function mount({loadDemo, openCsv = window.TrackerUIOpenCsv} = {}) {
    if (!window.TRACKER_UI_ENHANCEMENTS || document.getElementById('uiPreviewSummary')) return;
    const grid = document.querySelector('.app>.grid');
    if (!grid) return;

    function el(tag, className, value) {
      const n = document.createElement(tag);
      if (className) n.className = className;
      if (value) n.textContent = value;
      return n;
    }
    function btn(label, callback) {
      const b = el('button', 'uip-button', label);
      b.type = 'button'; b.addEventListener('click', callback);
      return b;
    }
    const bar = el('section', 'uip-summary'); bar.id = 'uiPreviewSummary'; bar.setAttribute('aria-label', 'Tài khoản và dữ liệu Tracker');
    const labels = el('div', 'uip-labels');
    const status = el('span', 'uip-state'); status.setAttribute('role', 'status'); status.tabIndex = -1;
    const account = el('span', 'uip-account');
    labels.append(status, account);
    const actions = el('div', 'uip-actions');
    bar.append(labels, actions);
    (document.getElementById('trackerDataStatus') || grid).before(bar);
    const dialog = el('dialog', 'uip-dialog'); dialog.id = 'uiPreviewDataDetails';
    dialog.setAttribute('aria-labelledby', 'uiPreviewDataHeading');
    const header = el('header', 'uip-dialog-header');
    const title = el('h2', '', 'Tài khoản và dữ liệu'); title.id = 'uiPreviewDataHeading';
    const close = btn('Đóng', () => dialog.close());
    header.append(title, close);
    const help = el('p', 'uip-help'), details = el('div', 'uip-details');
    dialog.append(header, help, details);
    document.body.append(dialog);
    let opener, message = '', pendingSince = 0, pendingPhase = null, deadline = 0, frame = 0;
    function show(source, focusLogin = false, custom = '') {
      opener = source;
      message = custom;
      if (!dialog.open) dialog.showModal();
      update();
      const f = focusLogin && document.querySelector('#privateMarketLogin form:not([hidden]) input');
      (f || close).focus();
    }
    dialog.addEventListener('close', () => {
      message = '';
      const focusTarget = opener?.isConnected && !opener.disabled && !opener.hidden ? opener : detailButton;
      focusTarget.focus({preventScroll:true});
    });
    const detailButton = btn('Chi tiết', e => show(e.currentTarget));
    detailButton.setAttribute('aria-haspopup', 'dialog');
    detailButton.setAttribute('aria-controls', dialog.id);
    const authButton = btn('Đăng nhập', e => show(e.currentTarget, true));
    authButton.setAttribute('aria-haspopup', 'dialog');
    const reset = btn('Thoát demo', () => location.reload());
    actions.append(detailButton, authButton, reset);

    const cards = new Map();
    const portable = window.TRACKER_UI_PORTABLE === true;
    const unavailable = 'VNDIRECT thử nghiệm: chưa xác minh quyền sử dụng và nguồn dữ liệu. Chưa kết nối, không gửi yêu cầu đến VNDIRECT.';
    function update() {
      const state = window.TrackerDataBridge?.getState();
      for (const id of ownedDetailIds) {
        const n = document.getElementById(id);
        if (n && n.parentNode !== details) details.append(n);
      }
      const authPanel = document.getElementById('privateMarketLogin');
      const privateMode = !!window.TRACKER_PRIVATE_MARKET_WEB;
      const autoButton = document.querySelector('#automaticDataPanel button');
      const autoFailed = autoButton && !autoButton.disabled;
      const auth = authPanel?.dataset.previewAuth || (privateMode ? 'checking' : 'offline');
      const phase = auth === 'checking' || auth === 'signing-in' ? auth : autoButton?.disabled ? 'data' : null;
      const busy = auth === 'checking' || auth === 'signing-in' || !!autoButton?.disabled;
      const limit = phase === "signing-in" ? 67000 : phase === "checking" ? 14000 : 26000;
      if (phase !== pendingPhase) {
        clearTimeout(deadline);
        pendingSince = phase ? Date.now() : 0;
        pendingPhase = phase;
        if (phase) deadline = window.setTimeout(schedule, limit);
      }
      const timedOut = busy && Date.now() - pendingSince >= limit;
      const model = statusModel(state, auth, busy, timedOut, autoFailed);
      const label = ({checking:timedOut?'Chưa xác minh phiên':'Đang kiểm tra tài khoản', 'signing-in':'Đang đăng nhập', owner:'Owner', forbidden:'Không có quyền Owner', 'signed-out':'Chưa đăng nhập', error:'Chưa kết nối đăng nhập', offline:portable?'Bản thử cục bộ · Không đăng nhập':'Chế độ CSV / Demo'})[auth];
      if (status.textContent !== model.text) status.textContent = model.text;
      const header = document.querySelector('.header-market');
      if (header?.querySelector('.market-price')?.textContent.trim() === '—') {
        const value = header.querySelector('.market-up');
        if (value && value.textContent !== model.text) value.textContent = model.text;
      }
      if (bar.dataset.state !== model.kind) bar.dataset.state = model.kind;
      if (account.textContent !== label) account.textContent = label;
      authButton.hidden = !privateMode || !['signed-out','error'].includes(auth);
      reset.hidden = model.kind !== 'demo';
      const description = message || (state?.dataMeta?.isDemo ? 'Số liệu giả lập để thử giao diện, không dùng ra quyết định hoặc làm cảnh báo.' :
        auth === 'offline' ? 'Chế độ này không kết nối DNSE và không nhận mật khẩu. Chỉ dùng file CSV bạn tự chọn hoặc dữ liệu demo.' :
        timedOut ? 'Chờ quá lâu. Bạn có thể kiểm tra lại trong chi tiết hoặc dùng CSV. Tracker không tự chuyển sang dữ liệu mẫu.' :
        'Dữ liệu DNSE chỉ dành cho Owner. Tracker không tự dùng dữ liệu mẫu khi kết nối lỗi.');
      if (help.textContent !== description) help.textContent = description;
      for (const [selector, area, adjacent] of areas) {
        const anchor = document.querySelector(selector);
        if (!anchor) continue;
        const existing = cards.get(area);
        const host = adjacent ? anchor.parentElement : anchor;
        if (existing && existing.parentNode === host) {
          existing.hidden = !model.missing;
          const demo = existing.querySelector('[data-uip-demo]');
          demo.disabled = !loadDemo || busy || auth === 'owner';
          demo.title = auth === 'owner' ? 'Thoát phiên Owner để thử dữ liệu mẫu.' : '';
          continue;
        }
        existing?.remove();
        const card = el('section', 'uip-missing');
        card.setAttribute('aria-label', area + ': thiếu dữ liệu');
        const heading = el('h3', '', area + ' chưa có dữ liệu');
        const context = el('p', '', 'Chọn dữ liệu bạn có quyền sử dụng hoặc thử giao diện với số liệu giả lập.');
        const controls = el('div', 'uip-actions');
        const demo = btn('Dùng demo (giả lập)', () => {
          if (window.TrackerAlertAccountId || window.TrackerDataBridge?.getState()?.rawRows?.length &&
              !['MISSING','INVALID'].includes(window.TrackerDataBridge.getState().dataQuality?.status)) return;
          loadDemo?.();
          update();
          status.focus({preventScroll:true});
        });
        demo.dataset.uipDemo = '';
        demo.disabled = !loadDemo || busy || auth === 'owner';
        demo.title = auth === 'owner' ? 'Thoát phiên Owner để thử dữ liệu mẫu.' : '';
        const csv = btn('Nhập CSV / Data Center', e => {
          if (typeof openCsv === 'function') return openCsv();
          const input = document.getElementById('csvInput');
          if (input) return input.click();
          show(e.currentTarget, false, 'Không tìm thấy công cụ nhập CSV.');
        });
        const vd = btn('Về VNDIRECT thử nghiệm', e => show(e.currentTarget, false, unavailable));
        vd.setAttribute('aria-haspopup', 'dialog');
        controls.append(demo, csv, vd); card.append(heading, context, controls);
        card.hidden = !model.missing;
        if (adjacent) anchor.before(card); else anchor.prepend(card);
        cards.set(area, card);
      }
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update(); });
    }
    for (const event of ['tracker-data-status','shared-market-data-ready','tracker-preview-auth']) {
      window.addEventListener(event, schedule);
    }
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {childList:true, subtree:true});
    update();
  }
  window.TrackerUIPreview = Object.freeze({mount});
})();
