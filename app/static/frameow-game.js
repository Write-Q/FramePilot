/* 帧喵 Frameow · 互动故事页（/play）独立顶栏
   品牌条与主题切换来自共享帧喵设计层；这里只把真实可用的「存档」「刷新」入口接到既有按钮上。
   不接管游戏状态，不放大量装饰：存档按钮滚动到真实存档列表，刷新按钮复用页面原有刷新流程。 */
'use strict';
(() => {
  const FW = window.Frameow;
  if (!FW) return;
  const $ = id => document.getElementById(id);

  const SAVE_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 3.8h9.2L20.2 8v12.2H6z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 3.8v5.4h6V3.8M9 20.2v-6h6v6" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  const REFRESH_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M19.8 4.6v4.6h-4.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function actionButton(label, svg, onClick, title) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'fw-icon-button game-top-action';
    button.setAttribute('aria-label', label);
    if (title) button.title = title;
    button.innerHTML = svg + '<span>' + label + '</span>';
    button.addEventListener('click', onClick);
    return button;
  }

  function focusSaves() {
    const list = document.querySelector('.save-list');
    const sessions = $('sessions');
    const target = list || sessions;
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: FW.reducedMotion() ? 'auto' : 'smooth' });
    if (list) {
      list.classList.add('is-target');
      window.setTimeout(() => list.classList.remove('is-target'), 1500);
    }
    const reload = $('reload-list');
    if (reload) { try { reload.focus({ preventScroll: true }); } catch (error) {} }
  }

  function refreshStory() {
    const game = $('game');
    if (game && !game.hidden) {
      const refresh = $('refresh');
      if (refresh) { refresh.click(); return; }
    }
    const reload = $('reload-list');
    if (reload) reload.click();
  }

  function mountTopbar() {
    if (document.querySelector('.fw-topbar') || document.querySelector('#studio-nav')) return;
    FW.chrome.mount({
      project: false,
      nav: false,
      current: 'play',
      actions: [
        actionButton('存档', SAVE_ICON, focusSaves, '查看存档列表；每一步都会自动保存'),
        actionButton('刷新', REFRESH_ICON, refreshStory, '刷新当前存档或存档列表')
      ]
    });
  }

  FW.ready(() => {
    mountTopbar();
  });
})();
