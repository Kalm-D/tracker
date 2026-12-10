/* Presentation-only improvements. Never change private session or market state. */
(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const focusable = 'a[href],button,input,select,textarea,summary,[tabindex],[contenteditable="true"]';
  const visible = node => node && node.getClientRects().length &&
    getComputedStyle(node).visibility === 'visible' && !node.closest('[inert],[hidden]');
  const focus = node => { if (visible(node)) node.focus({ preventScroll: true }); };
  const entries = [
    ['playbookBackdrop', 'closePlaybookBtn'], ['guideBackdrop', 'closeGuideBtn'],
    ['modalBackdrop', 'closeModalBtn']
  ].map(([id, closeId]) => ({ id, backdrop: byId(id), closeId })).filter(item => item.backdrop);
  const isManaged = entry => entry.id !== 'modalBackdrop' || !document.body.classList.contains('mx-active');
  const isOpen = entry => isManaged(entry) && getComputedStyle(entry.backdrop).display !== 'none';
  const stock = byId('modalBackdrop')?.querySelector('.modal');
  stock?.setAttribute('role', 'dialog');
  stock?.setAttribute('aria-modal', 'true');
  stock?.setAttribute('aria-labelledby', 'modalTitle');
  let current = null;
  let restored = [];
  let opener = null;
  let lastInteraction = null;

  function updateModal() {
    const open = [...entries].reverse().find(isOpen) || null;
    if (open === current) return;
    const previous = current;
    current = open;
    document.body.classList.toggle('preview-dialog-open', Boolean(open));
    restored.forEach(([node, wasInert]) => { node.inert = wasInert; });
    restored = [];
    if (!open) {
      focus(opener);
      opener = null;
      return;
    }
    if (!previous) {
      const active = document.activeElement;
      opener = active && active !== document.body ? active : lastInteraction;
    }
    for (const node of document.body.children) {
      if (node === open.backdrop || node.matches('script,style,link,template')) continue;
      restored.push([node, node.inert]);
      node.inert = true;
    }
    focus(byId(open.closeId));
  }

  const modalObserver = new MutationObserver(updateModal);
  for (const entry of entries) modalObserver.observe(entry.backdrop, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
  document.addEventListener('click', event => {
    const control = event.target instanceof Element && event.target.closest(focusable);
    if (control && !current && visible(control)) lastInteraction = control;
  }, true);
  document.addEventListener('click', event => {
    const trigger = event.target instanceof Element && event.target.closest('[data-preview-playbook-open]');
    if (trigger) byId('showRegimeBtn')?.click();
  });
  document.addEventListener('keydown', event => {
    const open = current;
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      byId(open.closeId)?.click();
    } else if (event.key === 'Tab') {
      const nodes = [...open.backdrop.querySelectorAll(focusable)].filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && visible(node));
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (!first) return event.preventDefault();
      if (!nodes.includes(document.activeElement) || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault();
        focus(event.shiftKey ? last : first);
      }
    }
  }, true);

  function connectNotifications(panel) {
    let wasOpen = false;
    let returnFocus = false;
    let trigger = null;
    function refresh() {
      const open = panel.classList.contains('show');
      if (!panel.firstElementChild) {
        // Without a valid snapshot the analytics pipeline exits early; the shell is still useful.
        panel.innerHTML = '<div class="v2-notify-head"><div><b>Trung tâm thông báo</b><div class="v2-sub">Khi Tracker đang mở</div></div><button id="v2NotifyCloseBtn" class="v2-notify-close" type="button" aria-label="Đóng trung tâm thông báo">×</button></div><p class="v2-noteitem v2-notify-empty">Chưa có thông báo.</p>';
        byId('v2NotifyCloseBtn').addEventListener('click', () => {
          panel.classList.remove('show');
          byId('v2NotifyBtn')?.setAttribute('aria-expanded', 'false');
        });
      }
      for (const row of panel.querySelectorAll('.v2-noteitem')) {
        row.classList.toggle('v2-notify-empty', row.textContent.trim() === 'Chưa có thông báo.');
      }
      if (open && !wasOpen) {
        const active = document.activeElement;
        trigger = active?.matches('button') && !panel.contains(active) ? active : byId('v2NotifyBtn');
        focus(byId('v2NotifyCloseBtn'));
      }
      if (!open && wasOpen && returnFocus) focus(trigger);
      wasOpen = open;
      syncMobileNotification();
      returnFocus = false;
    }
    panel.addEventListener('click', event => {
      if (event.target.closest('#v2NotifyCloseBtn')) returnFocus = true;
    }, true);
    window.addEventListener('keydown', event => {
      // Mark before the legacy document capture listener closes the panel.
      if (event.key === 'Escape' && wasOpen) returnFocus = true;
    }, true);
    new MutationObserver(refresh).observe(panel, { attributes: true, attributeFilter: ['class'], childList: true });
    refresh();
  }

  function syncMobileNotification() {
    const mobile = byId('previewMobileNotify');
    if (!mobile) return;
    mobile.setAttribute('aria-expanded', String(byId('v2NotifyPanel')?.classList.contains('show') || false));
    const badge = byId('v2NotifyBadge');
    const counter = mobile.querySelector('.v2-badge');
    const count = badge && badge.style.display !== 'none' ? badge.textContent : '';
    if (counter.textContent !== count) counter.textContent = count;
    counter.hidden = !count;
  }

  let connectedPanel = null;
  function findNotificationControls() {
    const panel = byId('v2NotifyPanel');
    if (panel && connectedPanel !== panel) {
      connectedPanel = panel;
      connectNotifications(panel);
    }
    const header = document.querySelector('body > .mx-header');
    if (!header || !panel || byId('previewMobileNotify')) return;
    const mobile = document.createElement('button');
    mobile.type = 'button';
    mobile.id = 'previewMobileNotify';
    mobile.className = 'mx-icon v2-notify-btn';
    mobile.setAttribute('aria-label', 'Mở trung tâm thông báo');
    mobile.setAttribute('aria-controls', 'v2NotifyPanel');
    mobile.setAttribute('aria-haspopup', 'dialog');
    mobile.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span class="v2-badge" aria-hidden="true" hidden></span>';
    mobile.addEventListener('click', () => byId('v2NotifyBtn')?.click());
    header.append(mobile);
    syncMobileNotification();
  }
  new MutationObserver(findNotificationControls).observe(document.body, { childList: true });
  findNotificationControls();

  document.addEventListener('click', event => {
    const link = event.target instanceof Element && event.target.closest('.v2-guide-nav a[href^="#"]');
    if (!link) return;
    const section = byId(link.hash.slice(1));
    const heading = section?.querySelector('.cux-trigger,h2,h3');
    if (!heading) return;
    for (const item of link.closest('.guide-links').querySelectorAll('[aria-current]')) item.removeAttribute('aria-current');
    link.setAttribute('aria-current', 'location');
    if (!heading.hasAttribute('tabindex') && !heading.matches('button,summary,a[href]')) heading.tabIndex = -1;
    focus(heading);
  });
})();
