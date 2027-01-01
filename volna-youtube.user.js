// ==UserScript==
// @name         VOLNA — плеер для YouTube
// @namespace    volna-youtube
// @version      1.1.2
// @description  Заменяет интерфейс YouTube на плеер в стиле VOLNA: поиск, очередь, избранное, история и собственный нижний плеер с управлением воспроизведением.
// @author       VOLNA
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  /* ============================================================
     Хранилище и флаги
     ============================================================ */
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('volna.' + k); return v === null ? (d === undefined ? null : d) : v; } catch (e) { return d === undefined ? null : d; } },
    set(k, v) { try { localStorage.setItem('volna.' + k, String(v)); } catch (e) {} },
    json(k, d) { try { const raw = localStorage.getItem('volna.' + k); return raw === null ? d : JSON.parse(raw); } catch (e) { return d; } },
    setJson(k, v) { try { localStorage.setItem('volna.' + k, JSON.stringify(v)); } catch (e) {} }
  };
  const SS = {
    get(k, d) { try { const v = sessionStorage.getItem('volna.' + k); return v === null ? (d === undefined ? null : d) : v; } catch (e) { return d === undefined ? null : d; } },
    set(k, v) { try { sessionStorage.setItem('volna.' + k, String(v)); } catch (e) {} },
    json(k, d) { try { const raw = sessionStorage.getItem('volna.' + k); return raw === null ? d : JSON.parse(raw); } catch (e) { return d; } },
    setJson(k, v) { try { sessionStorage.setItem('volna.' + k, JSON.stringify(v)); } catch (e) {} }
  };

  function vidFrom(href) {
    if (!href) return null;
    try {
      const u = new URL(href, location.origin);
      if (u.hostname && u.hostname !== location.hostname) return null;
      if (u.pathname === '/watch') {
        const v = u.searchParams.get('v');
        return v && /^[\w-]{11}$/.test(v) ? v : null;
      }
      const m = u.pathname.match(/^\/(?:shorts|live)\/([\w-]{11})(?:\/|$)/);
      return m ? m[1] : null;
    } catch (e) { return null; }
  }
  function watchUrl(id) { return '/watch?v=' + encodeURIComponent(id); }
  function curVideoId() { return vidFrom(location.pathname + location.search); }
  function listFrom(href) {
    try { return new URL(href || location.href, location.href).searchParams.get('list'); } catch (e) { return null; }
  }
  function thumbFor(id) { return 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg'; }

  const DISABLED = LS.get('disabled', '0') === '1';
  // Ключ сессии прежний: сохраняем совместимость с уже установленной версией.
  const NATIVE_MODE = !!SS.get('bypass', '');
  const bootTitle = document.title;
  function needsNativePage(path) {
    return /^\/(?:embed|signin|account(?:_[^/]*)?|upload|live_chat|attribution_link)(?:\/|$)/.test(path);
  }

  /* ============================================================
     Ранние флаги: без интерфейса — показываем пилюлю включения
     ============================================================ */
  function earlyPill(mode) {
    const st = document.createElement('style');
    st.textContent =
      '.vl-pill{position:fixed;right:18px;bottom:18px;z-index:2147483640;display:inline-flex;align-items:center;gap:9px;' +
      'height:44px;padding:0 18px 0 14px;border-radius:999px;border:1px solid rgba(233,238,229,.16);' +
      'background:#111812;color:#edf1e7;font:650 13.5px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;' +
      'cursor:pointer;box-shadow:0 12px 40px rgba(0,0,0,.45);letter-spacing:.02em}' +
      '.vl-pill:hover{background:#1a241d}.vl-pill b{color:#8fc7a3;font-weight:800;letter-spacing:.14em}' +
      '.vl-pill svg{width:18px;height:18px}';
    const attachStyle = () => {
      if (document.documentElement) document.documentElement.appendChild(st);
      else setTimeout(attachStyle, 20);
    };
    attachStyle();
    const pill = document.createElement('button');
    pill.className = 'vl-pill';
    pill.type = 'button';
    const pillSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    pillSvg.setAttribute('viewBox', '0 0 24 24');
    pillSvg.setAttribute('fill', 'none');
    pillSvg.setAttribute('stroke', '#8fc7a3');
    pillSvg.setAttribute('stroke-width', '2.1');
    pillSvg.setAttribute('stroke-linecap', 'round');
    const pillPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    pillPath.setAttribute('d', 'M2.5 13c1.9-5.4 4-5.4 5.9 0s3.9 5.4 5.8 0 3.9-5.4 5.8 0');
    pillSvg.append(pillPath);
    const pillB = document.createElement('b'); pillB.textContent = 'VOLNA';
    const pillSpan = document.createElement('span');
    pillSpan.textContent = mode === 'enable' ? 'включить плеер' : 'вернуть плеер';
    pill.append(pillSvg, pillB, pillSpan);
    const mount = () => { (document.body || document.documentElement).appendChild(pill); };
    if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount, { once: true });
    pill.addEventListener('click', () => {
      if (mode === 'enable') LS.set('disabled', '0');
      else SS.set('bypass', '');
      location.reload();
    });
  }

  if (DISABLED) { earlyPill('enable'); return; }
  if (NATIVE_MODE) { earlyPill('return'); return; }
  if (needsNativePage(location.pathname)) return;

  /* ============================================================
     Пред-CSS: не даём мелькнуть нативному YouTube до сборки оболочки
     ============================================================ */
  function onDocRoot(fn) {
    if (document.documentElement) { fn(); return; }
    const obs = new MutationObserver(() => {
      if (document.documentElement) { obs.disconnect(); fn(); }
    });
    obs.observe(document, { childList: true, subtree: true });
  }
  onDocRoot(() => {
    const preStyle = document.createElement('style');
    preStyle.id = 'vl-pre-style';
    preStyle.textContent =
      'html.vl-pre,html.vl-pre body{background:#0c110e!important}' +
      'html.vl-pre body>*:not(#vl-root){visibility:hidden!important}' +
      'html.vl-active:not(.vl-fullscreen),html.vl-active:not(.vl-fullscreen) body{overflow:hidden!important}' +
      'html.vl-fullscreen #vl-root{visibility:hidden!important;pointer-events:none!important}';
    document.documentElement.appendChild(preStyle);
    document.documentElement.classList.add('vl-pre');
  });

  /* ============================================================
     Иконки (спрайт VOLNA)
     ============================================================ */
  const ICONS = [
    ['vl-i-wave', '<path d="M2.5 13c1.9-5.4 4-5.4 5.9 0s3.9 5.4 5.8 0 3.9-5.4 5.8 0" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>'],
    ['vl-i-home', '<path d="M4 10.5 12 4l8 6.5V19a1.6 1.6 0 0 1-1.6 1.6H5.6A1.6 1.6 0 0 1 4 19Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.6 20.6v-5.4h4.8v5.4" fill="none" stroke="currentColor" stroke-width="1.8"/>'],
    ['vl-i-search', '<circle cx="10.8" cy="10.8" r="6.3" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="m15.5 15.5 4.6 4.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>'],
    ['vl-i-heart', '<path d="M12 20.2S3.4 15.4 3.4 9.3a4.6 4.6 0 0 1 8.6-2.4A4.6 4.6 0 0 1 20.6 9.3c0 6.1-8.6 10.9-8.6 10.9Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>'],
    ['vl-i-heart-fill', '<path d="M12 20.2S3.4 15.4 3.4 9.3a4.6 4.6 0 0 1 8.6-2.4A4.6 4.6 0 0 1 20.6 9.3c0 6.1-8.6 10.9-8.6 10.9Z" fill="currentColor"/>'],
    ['vl-i-clock', '<circle cx="12" cy="12" r="8.4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.4V12l3.1 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'],
    ['vl-i-shuffle', '<path d="M3.5 7h3.2c4.8 0 5.8 10 10.6 10h3.2M17.3 14l3.4 3-3.4 3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.5 17h3.2c1.7 0 2.9-1.2 3.9-2.7M13.3 9.6c1-1.5 2.2-2.6 4-2.6h3.2M17.3 4l3.4 3-3.4 3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>'],
    ['vl-i-prev', '<path d="M6 5.5v13" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><path d="M18.5 6.2v11.6a.8.8 0 0 1-1.2.7L8.6 13a1.2 1.2 0 0 1 0-2l8.7-5.5a.8.8 0 0 1 1.2.7Z" fill="currentColor"/>'],
    ['vl-i-next', '<path d="M18 5.5v13" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><path d="M5.5 6.2v11.6a.8.8 0 0 0 1.2.7L15.4 13a1.2 1.2 0 0 0 0-2L6.7 5.5a.8.8 0 0 0-1.2.7Z" fill="currentColor"/>'],
    ['vl-i-play', '<path d="M8 5.6v12.8a.9.9 0 0 0 1.4.7l9.8-6.4a.9.9 0 0 0 0-1.4L9.4 4.9A.9.9 0 0 0 8 5.6Z" fill="currentColor"/>'],
    ['vl-i-pause', '<rect x="6.4" y="5" width="3.8" height="14" rx="1.3" fill="currentColor"/><rect x="13.8" y="5" width="3.8" height="14" rx="1.3" fill="currentColor"/>'],
    ['vl-i-repeat', '<path d="M4.5 13V9.8a3 3 0 0 1 3-3H17M17 3.5l3 3.3-3 3.3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M19.5 11v3.2a3 3 0 0 1-3 3H7M7 20.5l-3-3.3 3-3.3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>'],
    ['vl-i-repeat-1', '<path d="M4.5 13V9.8a3 3 0 0 1 3-3H17M17 3.5l3 3.3-3 3.3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M19.5 11v3.2a3 3 0 0 1-3 3H7M7 20.5l-3-3.3 3-3.3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.4 15V9.6l-1.6 1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'],
    ['vl-i-volume', '<path d="M4.5 9.3h3.2L12 5.7v12.6l-4.3-3.6H4.5Z" fill="currentColor"/><path d="M15.3 9a4.4 4.4 0 0 1 0 6M17.8 6.5a8 8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'],
    ['vl-i-volume-1', '<path d="M4.5 9.3h3.2L12 5.7v12.6l-4.3-3.6H4.5Z" fill="currentColor"/><path d="M15.3 9a4.4 4.4 0 0 1 0 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'],
    ['vl-i-volume-x', '<path d="M4.5 9.3h3.2L12 5.7v12.6l-4.3-3.6H4.5Z" fill="currentColor"/><path d="m15.5 9.5 5 5M20.5 9.5l-5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'],
    ['vl-i-queue', '<path d="M4 6.5h9M4 11h9M4 15.5h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M17 7v6.8" stroke="currentColor" stroke-width="1.8"/><circle cx="15.2" cy="15.8" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/>'],
    ['vl-i-x', '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>'],
    ['vl-i-left', '<path d="m14.5 6-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>'],
    ['vl-i-right', '<path d="m9.5 6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>'],
    ['vl-i-trash', '<path d="M4.5 7h15M9.5 4.5h5M7 7l.8 12.1a1.5 1.5 0 0 0 1.5 1.4h5.4a1.5 1.5 0 0 0 1.5-1.4L17 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M10 10.5v6M14 10.5v6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>'],
    ['vl-i-external', '<path d="M14 4.5h5.5V10M19.3 4.7 11 13M9.5 5.5H6.4A1.9 1.9 0 0 0 4.5 7.4v10.2a1.9 1.9 0 0 0 1.9 1.9h10.2a1.9 1.9 0 0 0 1.9-1.9v-3.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'],
    ['vl-i-music', '<path d="M9.5 18.2V6.6l9-1.9v11.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="6.9" cy="18.4" r="2.6" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="15.9" cy="16.5" r="2.6" fill="none" stroke="currentColor" stroke-width="1.8"/>'],
    ['vl-i-star', '<path d="m12 3.8 2.5 5.1 5.6.8-4 4 1 5.6-5-2.7-5 2.7 1-5.6-4-4 5.6-.8Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>'],
    ['vl-i-info', '<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 11v5.2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="7.9" r="1.15" fill="currentColor"/>'],
    ['vl-i-sun', '<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 2.8v2.1M12 19.1v2.1M2.8 12h2.1M19.1 12h2.1M5.5 5.5l1.5 1.5M17 17l1.5 1.5M5.5 18.5 7 17M17 7l1.5-1.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>'],
    ['vl-i-moon', '<path d="M20 13.5A8.4 8.4 0 0 1 10.5 4a8.4 8.4 0 1 0 9.5 9.5Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>'],
    ['vl-i-panel', '<rect x="3.5" y="4.5" width="17" height="15" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M9.6 4.8v14.4" stroke="currentColor" stroke-width="1.8"/>'],
    ['vl-i-arrow-ur', '<path d="M7 17 17 7M9 7h8v8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>'],
    ['vl-i-list', '<path d="M4 6.5h16M4 12h16M4 17.5h10" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>'],
    ['vl-i-check', '<path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'],
    ['vl-i-plus', '<path d="M12 5.5v13M5.5 12h13" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'],
    ['vl-i-settings', '<circle cx="12" cy="12" r="3.1" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M19.2 12a7.2 7.2 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2.1-1.2L14.3 3h-4l-.4 2.6a7 7 0 0 0-2.1 1.2l-2.3-1-2 3.4 2 1.5a7.2 7.2 0 0 0 0 2.5l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2.1 1.2l.4 2.6h4l.4-2.6a7 7 0 0 0 2.1-1.2l2.3 1 2-3.4-2-1.5c.06-.4.1-.8.1-1.2Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'],
    ['vl-i-disc', '<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 5.4v1.4M12 17.2v1.4M5.4 12h1.4M17.2 12h1.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>'],
    ['vl-i-download', '<path d="M12 4v10.2M7.8 10.5 12 14.7l4.2-4.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.5 16.5v1.6a1.9 1.9 0 0 0 1.9 1.9h11.2a1.9 1.9 0 0 0 1.9-1.9v-1.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>']
  ];

  /* ============================================================
     Стили (тема и компоненты VOLNA)
     ============================================================ */
  const CSS = `
:root{--vl-font:-apple-system,BlinkMacSystemFont,"Segoe UI","Inter",Roboto,"Helvetica Neue",Arial,sans-serif}
#vl-root{
  --bg:#0c110e;--bg-deep:#090d0b;--panel:#111812;--panel-2:#151d17;--elev:#1a241d;--elev-2:#212d25;
  --line:rgba(233,238,229,.085);--line-2:rgba(233,238,229,.16);
  --ink:#edf1e7;--ink-2:#cfd8ca;--muted:#98a598;--faint:#68766b;
  --accent:#8fc7a3;--accent-2:#6aa985;--accent-deep:#2f5c43;--accent-ink:#0a1410;
  --gold:#e5b567;--danger:#e58b7d;
  --glow:0 12px 40px rgba(0,0,0,.45);--shadow-soft:0 2px 12px rgba(0,0,0,.28);
  --scrim:rgba(6,9,7,.62);--art-1:#24402f;--art-2:#16231b;
  --card-hi:rgba(255,255,255,.045);--player-bg:rgba(13,18,15,.92);--hover:rgba(237,241,231,.055);
  color-scheme:dark;
}
#vl-root[data-theme="light"]{
  --bg:#f4f2ec;--bg-deep:#ebe9e1;--panel:#fbfaf6;--panel-2:#f2f0e8;--elev:#ffffff;--elev-2:#f7f5ee;
  --line:rgba(34,53,44,.10);--line-2:rgba(34,53,44,.2);
  --ink:#203028;--ink-2:#35473d;--muted:#6d7a6f;--faint:#969f92;
  --accent:#38644f;--accent-2:#2e5541;--accent-deep:#dce8dc;--accent-ink:#f6f8f2;
  --gold:#b07b2c;--danger:#b3563f;
  --glow:0 14px 44px rgba(46,64,50,.14);--shadow-soft:0 2px 10px rgba(46,64,50,.08);
  --scrim:rgba(30,38,31,.38);--art-1:#cfdccf;--art-2:#e3e8dc;
  --card-hi:rgba(255,255,255,.5);--player-bg:rgba(250,249,244,.94);--hover:rgba(34,53,44,.06);
  color-scheme:light;
}
#vl-root *{box-sizing:border-box;margin:0;padding:0}
#vl-root{
  position:fixed;inset:0;z-index:2147483000;
  font:15px/1.5 var(--vl-font);
  background:var(--bg);color:var(--ink);
  -webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;
  -webkit-user-select:text;user-select:text;
}
#vl-root :where(button,.vl-range,img,.ico){-webkit-user-select:none;user-select:none}
#vl-root button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
#vl-root button:disabled{opacity:.4;cursor:default}
#vl-root a{color:inherit;text-decoration:none}
#vl-root [hidden]{display:none!important}
#vl-root :focus-visible{outline:2px solid color-mix(in srgb,var(--accent) 70%,transparent);outline-offset:2px;border-radius:8px}
#vl-root *{scrollbar-width:thin;scrollbar-color:var(--line-2) transparent}
#vl-root *::-webkit-scrollbar{width:10px;height:10px}
#vl-root *::-webkit-scrollbar-thumb{background:var(--line-2);border-radius:8px;border:3px solid transparent;background-clip:content-box}
#vl-root *::-webkit-scrollbar-thumb:hover{background:var(--muted);border:3px solid transparent;background-clip:content-box}
#vl-root *::-webkit-scrollbar-track{background:transparent}
#vl-root .ico{width:20px;height:20px;flex:0 0 auto;display:block}
#vl-root .ico.sm{width:16px;height:16px}
#vl-root h1,#vl-root h2,#vl-root h3{font-weight:750;letter-spacing:-.025em;line-height:1.12}
#vl-root ::selection{background:color-mix(in srgb,var(--accent) 32%,transparent)}
#vl-root :is(.vl-card-title,.vl-card-sub,.vl-tr-main,.vl-tr-meta,.vl-q-main,.vl-np-text,.vl-wm-title,.vl-wm-sub,.vl-watch-desc-text){cursor:text}

/* ---------- Каркас ---------- */
#vl-root .vl-app{
  --sidebar-w:236px;--footer-h:96px;
  display:grid;grid-template-columns:var(--sidebar-w) minmax(0,1fr);
  grid-template-rows:minmax(0,1fr) var(--footer-h);grid-template-areas:"sidebar main" "footer footer";
  height:100%;transition:grid-template-columns .22s ease;
}
#vl-root .vl-app[data-collapsed="true"]{--sidebar-w:76px}
#vl-root .vl-app[data-queue-open="true"]{
  grid-template-columns:var(--sidebar-w) minmax(0,1fr) clamp(224px,28vw,360px);
  grid-template-areas:"sidebar main queue" "footer footer footer";
}
#vl-root .vl-app[data-queue-open="true"] .vl-sidebar{overflow-y:auto;overscroll-behavior:contain}

/* ---------- Сайдбар ---------- */
#vl-root .vl-sidebar{
  grid-area:sidebar;display:flex;flex-direction:column;min-height:0;
  padding:18px 14px 10px;border-right:1px solid var(--line);
  background:color-mix(in srgb,var(--panel) 72%,transparent);backdrop-filter:blur(18px);
}
#vl-root .vl-brand{display:flex;align-items:center;gap:11px;padding:2px 6px 18px}
#vl-root .vl-brand-mark{
  width:38px;height:38px;border-radius:12px;flex:0 0 auto;display:grid;place-items:center;
  background:var(--accent);color:var(--accent-ink);box-shadow:0 6px 18px color-mix(in srgb,var(--accent) 25%,transparent);
}
#vl-root .vl-brand-mark .ico{width:22px;height:22px}
#vl-root .vl-brand-name{font-size:21px;font-weight:820;letter-spacing:.16em;line-height:1}
#vl-root .vl-brand-name em{font-style:normal;color:var(--accent)}
#vl-root .vl-brand-sub{display:block;margin-top:4px;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:var(--faint);font-weight:650}
#vl-root .vl-nav{display:flex;flex-direction:column;gap:3px}
#vl-root .vl-nav-sep{height:1px;margin:12px 10px;background:var(--line)}
#vl-root .vl-nav-label{padding:10px 12px 6px;font-size:10.5px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:var(--faint)}
#vl-root .vl-nav-item{
  position:relative;display:flex;align-items:center;gap:12px;height:40px;padding:0 12px;border-radius:11px;
  font-size:14px;font-weight:600;color:var(--muted);width:100%;text-align:left;
  transition:background .14s ease,color .14s ease;
}
#vl-root .vl-nav-item .ico{width:19px;height:19px;opacity:.9}
#vl-root .vl-nav-item:hover{background:var(--hover);color:var(--ink)}
#vl-root .vl-nav-item.active{background:color-mix(in srgb,var(--accent) 13%,transparent);color:var(--accent)}
#vl-root .vl-nav-item.active::before{
  content:"";position:absolute;left:-14px;top:11px;bottom:11px;width:3px;border-radius:0 4px 4px 0;background:var(--accent);
}
#vl-root .vl-nav-badge{
  margin-left:auto;min-width:20px;height:20px;padding:0 6px;border-radius:999px;display:grid;place-items:center;
  font-size:11px;font-weight:700;background:var(--accent);color:var(--accent-ink);
}
#vl-root .vl-sidebar-foot{margin-top:auto;display:flex;flex-direction:column;gap:8px;padding-top:10px}
#vl-root .vl-sidebar-tip{
  margin:0 4px;padding:12px 13px;border-radius:14px;border:1px dashed var(--line-2);
  color:var(--faint);font-size:12px;line-height:1.45;display:flex;gap:9px;align-items:flex-start;
}
#vl-root .vl-sidebar-tip .ico{width:15px;height:15px;margin-top:1px;color:var(--accent);flex:0 0 auto}
#vl-root .vl-collapse{
  display:flex;align-items:center;gap:10px;height:38px;padding:0 12px;border-radius:10px;
  color:var(--faint);font-size:12.5px;font-weight:600;
}
#vl-root .vl-collapse:hover{background:var(--hover);color:var(--ink)}
#vl-root .vl-collapse .ico{transition:transform .2s ease}
#vl-root .vl-app[data-collapsed="true"] .vl-collapse .ico{transform:rotate(180deg)}
#vl-root .vl-app[data-collapsed="true"] .vl-brand{justify-content:center;padding-left:0;padding-right:0}
#vl-root .vl-app[data-collapsed="true"] .vl-brand-text,
#vl-root .vl-app[data-collapsed="true"] .vl-nav-item span:not(.vl-nav-badge),
#vl-root .vl-app[data-collapsed="true"] .vl-nav-label,
#vl-root .vl-app[data-collapsed="true"] .vl-nav-sep,
#vl-root .vl-app[data-collapsed="true"] .vl-sidebar-tip,
#vl-root .vl-app[data-collapsed="true"] .vl-collapse span{display:none}
#vl-root .vl-app[data-collapsed="true"] .vl-nav-item{justify-content:center;padding:0}
#vl-root .vl-app[data-collapsed="true"] .vl-nav-badge{position:absolute;top:3px;right:8px;min-width:16px;height:16px;font-size:9.5px;margin:0}
#vl-root .vl-app[data-collapsed="true"] .vl-collapse{justify-content:center;padding:0}
#vl-root .vl-app[data-collapsed="true"] .vl-nav-item.active::before{display:none}

/* ---------- Верх ---------- */
#vl-root .vl-main{grid-area:main;display:flex;flex-direction:column;min-width:0;min-height:0;position:relative}
#vl-root .vl-topbar{display:flex;align-items:center;gap:12px;padding:14px 26px 10px;flex:0 0 auto}
#vl-root .vl-history{display:flex;gap:4px}
#vl-root .vl-history-btn{
  width:34px;height:34px;border-radius:50%;display:grid;place-items:center;
  background:var(--panel-2);border:1px solid var(--line);color:var(--ink-2);
  transition:background .15s ease,transform .15s ease;
}
#vl-root .vl-history-btn:hover{background:var(--elev);transform:translateY(-1px)}
#vl-root .vl-searchbox{flex:1;max-width:560px;position:relative;display:flex;align-items:center}
#vl-root .vl-searchbox .vl-search-ico{position:absolute;left:16px;width:18px;height:18px;color:var(--faint);pointer-events:none}
#vl-root .vl-searchbox input{
  width:100%;height:44px;padding:0 46px 0 44px;border-radius:14px;border:1px solid var(--line);
  background:var(--panel-2);color:var(--ink);font-size:14px;outline:none;font-family:inherit;
  transition:border-color .15s ease,background .15s ease,box-shadow .15s ease;user-select:text;
}
#vl-root .vl-searchbox input:hover{border-color:var(--line-2)}
#vl-root .vl-searchbox input:focus{
  border-color:color-mix(in srgb,var(--accent) 55%,transparent);background:var(--panel);
  box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 10%,transparent);
}
#vl-root .vl-searchbox input::placeholder{color:var(--faint)}
#vl-root .vl-searchbox input[type=search]::-webkit-search-cancel-button{-webkit-appearance:none;appearance:none;display:none}
#vl-root .vl-kbd{
  position:absolute;right:12px;display:grid;place-items:center;min-width:22px;height:22px;padding:0 6px;
  border-radius:6px;background:var(--elev);border:1px solid var(--line-2);
  font-size:11px;font-weight:650;color:var(--muted);font-family:ui-monospace,"SF Mono",Consolas,monospace;pointer-events:none;
}
#vl-root .vl-topbar-actions{display:flex;align-items:center;gap:8px;margin-left:auto}
#vl-root .vl-icon-btn{
  width:40px;height:40px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;
  color:var(--ink-2);transition:background .15s ease,color .15s ease,transform .15s ease;position:relative;flex:0 0 auto;
}
#vl-root .vl-icon-btn:hover{background:var(--hover);color:var(--ink)}
#vl-root .vl-icon-btn:active{transform:scale(.94)}
#vl-root .vl-icon-btn.on{color:var(--accent)}
#vl-root .vl-icon-btn.on::after{
  content:"";position:absolute;bottom:4px;width:4px;height:4px;border-radius:50%;background:var(--accent);
}
#vl-root .vl-progress{
  position:absolute;left:0;right:0;top:0;height:2px;overflow:hidden;opacity:0;transition:opacity .2s;pointer-events:none;z-index:5;
}
#vl-root .vl-progress.run{opacity:1}
#vl-root .vl-progress::after{
  content:"";position:absolute;inset:0;width:40%;background:linear-gradient(90deg,transparent,var(--accent),transparent);
  animation:vl-slide 1s linear infinite;
}
@keyframes vl-slide{from{transform:translateX(-100%)}to{transform:translateX(350%)}}

/* ---------- Скролл-зона ---------- */
#vl-root .vl-viewport{
  flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:8px 26px 34px;
  overscroll-behavior:contain;scroll-behavior:auto;
}
#vl-root .vl-page{animation:vl-page-in .24s ease both}
@keyframes vl-page-in{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:none}}
#vl-root .vl-page-head{display:flex;align-items:flex-end;justify-content:space-between;gap:18px;margin:10px 0 20px;flex-wrap:wrap}
#vl-root .vl-eyebrow{font-size:11px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:var(--muted);margin-bottom:7px}
#vl-root .vl-page-head h1{font-size:30px}
#vl-root .vl-page-head .vl-sub{margin-top:7px;color:var(--muted);font-size:13.5px}
#vl-root .vl-section{margin:34px 0 0}
#vl-root .vl-section:first-child{margin-top:6px}
#vl-root .vl-section-head{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:14px}
#vl-root .vl-section-head h2{font-size:20px;letter-spacing:-.02em;display:flex;align-items:center;gap:10px}
#vl-root .vl-section-head .vl-note{font-size:12.5px;color:var(--faint)}

/* ---------- Кнопки ---------- */
#vl-root .vl-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:9px;height:42px;padding:0 20px;border-radius:999px;
  font-size:14px;font-weight:650;letter-spacing:-.01em;background:var(--panel-2);color:var(--ink);
  border:1px solid var(--line);white-space:nowrap;
  transition:transform .16s ease,background .16s ease,border-color .16s ease,box-shadow .16s ease;
}
#vl-root .vl-btn:hover{background:var(--elev);border-color:var(--line-2);transform:translateY(-1px)}
#vl-root .vl-btn:active{transform:translateY(0) scale(.985)}
#vl-root .vl-btn.primary{
  background:var(--accent);color:var(--accent-ink);border-color:transparent;
  box-shadow:0 8px 24px color-mix(in srgb,var(--accent) 22%,transparent);
}
#vl-root .vl-btn.primary:hover{background:color-mix(in srgb,var(--accent) 88%,var(--ink));box-shadow:0 10px 30px color-mix(in srgb,var(--accent) 30%,transparent)}
#vl-root .vl-btn.ghost{background:transparent;border-color:transparent}
#vl-root .vl-btn.ghost:hover{background:var(--hover)}
#vl-root .vl-btn.outline{background:transparent;border-color:var(--line-2)}
#vl-root .vl-btn.sm{height:34px;padding:0 14px;font-size:13px}
#vl-root .vl-btn.lg{height:50px;padding:0 26px;font-size:15px}

/* ---------- Карточки ---------- */
#vl-root .vl-card-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(172px,1fr));gap:14px 10px}
#vl-root .vl-card{
  position:relative;min-width:0;text-align:left;border-radius:16px;padding:10px;background:transparent;
  transition:background .16s ease;display:block;width:100%;cursor:pointer;
}
#vl-root .vl-card:hover{background:var(--hover)}
#vl-root .vl-card-art{
  display:block;width:100%;position:relative;aspect-ratio:16/9;border-radius:12px;overflow:hidden;
  background:linear-gradient(140deg,var(--art-1),var(--art-2));box-shadow:var(--shadow-soft);
}
#vl-root .vl-card-art img{width:100%;height:100%;object-fit:cover;transition:transform .4s ease;display:block}
#vl-root .vl-card:hover .vl-card-art img{transform:scale(1.045)}
#vl-root .vl-card-dur{
  position:absolute;right:8px;bottom:8px;height:22px;padding:0 7px;border-radius:7px;
  background:rgba(8,12,9,.78);color:#eef4ea;font-size:11.5px;font-weight:700;display:flex;align-items:center;
  font-variant-numeric:tabular-nums;letter-spacing:.02em;
}
#vl-root .vl-card-play{
  position:absolute;right:10px;bottom:10px;width:44px;height:44px;border-radius:50%;display:grid;place-items:center;
  background:var(--accent);color:var(--accent-ink);box-shadow:0 10px 26px rgba(0,0,0,.32);
  opacity:0;transform:translateY(8px) scale(.92);transition:opacity .18s ease,transform .18s ease;
}
#vl-root .vl-card:hover .vl-card-play,#vl-root .vl-card:focus-within .vl-card-play{opacity:1;transform:none}
#vl-root .vl-card-play .ico{width:20px;height:20px;margin-left:2px}
#vl-root .vl-card-title{display:block;margin:11px 2px 0;font-size:14px;font-weight:680;letter-spacing:-.012em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#vl-root .vl-card-sub{display:block;margin:2px 2px 0;font-size:12.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* Плейлисты: бейдж «N видео» + стак стопки */
#vl-root .vl-card-plcount{
  position:absolute;left:8px;bottom:8px;height:22px;padding:0 8px;border-radius:7px;
  background:rgba(8,12,9,.8);color:#eef4ea;font-size:11.5px;font-weight:700;
  display:flex;align-items:center;gap:5px;z-index:2;letter-spacing:.01em;
}
#vl-root .vl-card-plcount .ico{width:11px;height:11px}
#vl-root .vl-card-pl .vl-card-art::after{
  content:'';position:absolute;top:4px;bottom:4px;right:4px;width:6px;
  border:1.5px solid rgba(255,255,255,.5);border-left:0;border-radius:0 4px 4px 0;
  background:rgba(0,0,0,.28);pointer-events:none;z-index:1;
}
/* Просмотрено */
#vl-root .vl-card-done{
  position:absolute;left:8px;top:8px;width:22px;height:22px;border-radius:50%;
  display:grid;place-items:center;background:rgba(8,12,9,.8);color:#8fe0a8;z-index:2;
}
#vl-root .vl-card-done .ico{width:13px;height:13px}
#vl-root .vl-card.watched .vl-card-title{color:var(--muted)}
#vl-root .vl-q-art{position:relative}
#vl-root .vl-q-done{
  position:absolute;right:3px;top:3px;width:16px;height:16px;border-radius:50%;
  background:rgba(8,12,9,.85);color:#8fe0a8;display:grid;place-items:center;
  z-index:2;box-shadow:0 2px 6px rgba(0,0,0,.4);
}
#vl-root .vl-q-done .ico{width:10px;height:10px}
#vl-root .vl-q-item.watched .vl-q-title{color:var(--muted)}

/* ---------- Скелет и пусто ---------- */
#vl-root .vl-skeleton{
  height:170px;border-radius:16px;
  background:linear-gradient(90deg,var(--panel-2) 25%,var(--elev) 37%,var(--panel-2) 63%);
  background-size:400% 100%;animation:vl-shimmer 1.4s ease infinite;margin-bottom:6px;
}
@keyframes vl-shimmer{0%{background-position:100% 0}100%{background-position:-100% 0}}
#vl-root .vl-empty{display:grid;place-items:center;text-align:center;padding:60px 20px;color:var(--muted)}
#vl-root .vl-empty .vl-empty-ico{
  width:64px;height:64px;border-radius:20px;display:grid;place-items:center;background:var(--panel-2);
  border:1px dashed var(--line-2);color:var(--faint);margin-bottom:16px;
}
#vl-root .vl-empty .vl-empty-ico .ico{width:28px;height:28px}
#vl-root .vl-empty h3{font-size:17px;color:var(--ink-2);margin-bottom:6px}
#vl-root .vl-empty p{margin:0;font-size:13.5px;max-width:380px}
#vl-root .vl-empty .vl-btn{margin-top:18px}

/* ---------- Строки треков ---------- */
#vl-root .vl-tracklist{display:flex;flex-direction:column}
#vl-root .vl-row{
  position:relative;display:grid;grid-template-columns:30px 44px minmax(0,1fr) minmax(80px,auto) auto;
  align-items:center;gap:13px;min-height:62px;padding:0 10px 0 6px;border-radius:12px;
  transition:background .13s ease;width:100%;text-align:left;cursor:pointer;
}
#vl-root .vl-row:hover{background:var(--hover)}
#vl-root .vl-row.playing{background:color-mix(in srgb,var(--accent) 9%,transparent)}
#vl-root .vl-row+.vl-row{border-top:1px solid var(--line);border-radius:0}
#vl-root .vl-row:hover+ .vl-row{border-top-color:transparent}
#vl-root .vl-tr-num{text-align:right;font-size:12.5px;font-weight:600;color:var(--faint);font-variant-numeric:tabular-nums}
#vl-root .vl-tr-art{
  position:relative;width:44px;height:44px;border-radius:9px;overflow:hidden;
  background:linear-gradient(140deg,var(--art-1),var(--art-2));flex:0 0 auto;
}
#vl-root .vl-tr-art img{width:100%;height:100%;object-fit:cover;display:block}
#vl-root .vl-tr-main{min-width:0}
#vl-root .vl-tr-title{display:block;font-size:14px;font-weight:640;letter-spacing:-.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#vl-root .vl-row.playing .vl-tr-title{color:var(--accent)}
#vl-root .vl-tr-artist{display:block;margin-top:2px;font-size:12.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#vl-root .vl-tr-meta{font-size:12.5px;color:var(--faint);font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
#vl-root .vl-tr-actions{display:flex;align-items:center;gap:1px;opacity:0;transition:opacity .13s ease}
#vl-root .vl-row:hover .vl-tr-actions,#vl-root .vl-row.playing .vl-tr-actions{opacity:1}
#vl-root .vl-row:focus-within .vl-tr-actions{opacity:1}
#vl-root .vl-tr-actions .vl-icon-btn{width:30px;height:30px;color:var(--faint)}
#vl-root .vl-tr-actions .vl-icon-btn:hover{color:var(--ink);background:var(--hover)}
#vl-root .vl-tr-actions .vl-icon-btn.liked{color:var(--accent);opacity:1}

/* ---------- Главная: герой ---------- */
#vl-root .vl-hero{
  position:relative;overflow:hidden;border-radius:24px;padding:34px 38px;
  background:
    radial-gradient(700px 320px at 85% -30%,color-mix(in srgb,var(--accent) 26%,transparent),transparent 70%),
    linear-gradient(120deg,var(--panel-2),var(--panel));
  border:1px solid var(--line);display:flex;gap:30px;align-items:center;justify-content:space-between;
}
#vl-root .vl-hero-copy{max-width:560px}
#vl-root .vl-hero .vl-eyebrow{color:var(--accent);margin-bottom:12px}
#vl-root .vl-display{font-size:clamp(30px,4vw,50px);font-weight:800;letter-spacing:-.035em;line-height:1.08;margin-bottom:14px}
#vl-root .vl-display span{color:var(--accent)}
#vl-root .vl-lead{margin:0 0 22px;color:var(--muted);font-size:15px;max-width:470px;line-height:1.55}
#vl-root .vl-hero-actions{display:flex;gap:10px;flex-wrap:wrap}
#vl-root .vl-hero-art{position:relative;width:260px;flex:0 0 auto;align-self:stretch;display:flex;align-items:center;justify-content:center}
#vl-root .vl-vinyl{width:210px;height:210px;border-radius:50%;position:relative;box-shadow:0 30px 60px rgba(0,0,0,.45)}
#vl-root .vl-vinyl-disc{
  position:absolute;inset:0;border-radius:50%;animation:vl-spin 7s linear infinite;
  background:
    repeating-radial-gradient(circle at center,rgba(255,255,255,.05) 0 1.2px,transparent 1.2px 5px),
    radial-gradient(circle at center,#202622 0 44px,#101310 45px 48px,#1b201d 49px 70%,#0e110f 100%);
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.07);
}
#vl-root .vl-vinyl-disc::before{
  content:"";position:absolute;inset:0;border-radius:50%;
  background:conic-gradient(from 0deg,transparent 0deg,rgba(255,255,255,.13) 18deg,transparent 46deg,
    transparent 132deg,color-mix(in srgb,var(--accent) 45%,transparent) 154deg,transparent 180deg,
    transparent 250deg,rgba(255,255,255,.07) 268deg,transparent 296deg);
}
#vl-root .vl-vinyl-label{
  position:absolute;left:50%;top:50%;width:84px;height:84px;transform:translate(-50%,-50%);border-radius:50%;z-index:2;
  display:grid;place-items:center;
  background:radial-gradient(circle at 35% 30%,color-mix(in srgb,var(--accent) 82%,#fff),var(--accent) 70%);
  box-shadow:0 0 0 4px #0b0d0c,0 8px 20px rgba(0,0,0,.5),inset 0 0 0 1px rgba(255,255,255,.1);
  font-size:8px;font-weight:800;letter-spacing:.24em;color:var(--accent-ink);
}
#vl-root .vl-vinyl-hole{
  position:absolute;left:50%;top:50%;width:8px;height:8px;transform:translate(-50%,-50%);border-radius:50%;
  background:#0b0d0c;box-shadow:0 0 0 2px rgba(0,0,0,.25);z-index:3;
}
@keyframes vl-spin{to{transform:rotate(360deg)}}
#vl-root .vl-vinyl.paused .vl-vinyl-disc{animation-play-state:paused}

/* ---------- Чипсы ---------- */
#vl-root .vl-mood-row{display:flex;gap:8px;flex-wrap:wrap}
#vl-root .vl-chip{
  height:34px;padding:0 15px;border-radius:999px;background:var(--panel-2);border:1px solid var(--line);
  color:var(--ink-2);font-size:13px;font-weight:620;display:inline-flex;align-items:center;gap:7px;
  transition:background .14s ease,transform .14s ease,border-color .14s ease;
}
#vl-root .vl-chip:hover{background:var(--elev);transform:translateY(-1px);border-color:var(--line-2)}
#vl-root .vl-chip .dot{width:8px;height:8px;border-radius:50%;background:var(--accent)}
#vl-root .vl-chip:nth-child(2) .dot{background:var(--gold)}
#vl-root .vl-chip:nth-child(3) .dot{background:#7fb2d9}
#vl-root .vl-chip:nth-child(4) .dot{background:#cf8fb0}
#vl-root .vl-chip:nth-child(5) .dot{background:#9fd0b4}
#vl-root .vl-chip:nth-child(6) .dot{background:#d9a87f}

/* ---------- Страница просмотра ---------- */
#vl-root .vl-watch-slot{
  position:relative;width:100%;max-width:1280px;margin:6px auto 0;aspect-ratio:16/9;background:#000;border-radius:16px;
  overflow:hidden;
}
#vl-root .vl-slot-hint{
  position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;
  color:#68766b;font-size:13px;font-weight:600;text-align:center;padding:16px;
  background:radial-gradient(circle at center,#141a16,#0b0e0c);
}
#vl-root .vl-slot-hint .ico{width:30px;height:30px;opacity:.7}
#vl-root .vl-stage{
  position:fixed;z-index:30;background:#060907;border-radius:var(--vl-stage-radius,16px);overflow:hidden;
  box-shadow:0 24px 70px rgba(0,0,0,.5);border:1px solid var(--line);
}
#vl-root .vl-stage.off{display:none}
#vl-root .vl-stage-status{
  position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:8px;text-align:center;padding:clamp(8px,2vw,22px);background:#0d140f;color:#edf1e7;overflow:auto;
}
#vl-root .vl-stage-status h3{font-size:17px}
#vl-root .vl-stage-status p{font-size:13px;color:#b0bdb0;max-width:395px}
#vl-root .vl-stage-status .vl-stage-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
#vl-root .vl-stage.mini .vl-stage-status p{display:none}

/* Popover меняет только отображение: реальный #movie_player не покидает свой контейнер.
   Нативные кнопки, полноэкранный режим, сообщения и реклама остаются у YouTube. */
html.vl-active:not(.vl-fullscreen) .vl-native-dock:popover-open{
  position:fixed!important;inset:auto!important;left:var(--vl-dock-x)!important;top:var(--vl-dock-y)!important;
  width:var(--vl-dock-w)!important;height:var(--vl-dock-h)!important;min-width:0!important;min-height:0!important;
  max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;
  box-sizing:border-box!important;transform:none!important;translate:none!important;transition:none!important;
  border-radius:var(--vl-dock-radius)!important;background:#000;
}
html.vl-active:not(.vl-fullscreen) .vl-native-dock:popover-open > .vl-native-view{
  position:absolute!important;inset:0!important;width:100%!important;height:100%!important;
  min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;
}
html.vl-active .vl-native-dock::backdrop{background:transparent;pointer-events:none}

#vl-root .vl-watch-meta{display:flex;align-items:flex-start;justify-content:space-between;gap:18px;max-width:1280px;margin:18px auto 0;flex-wrap:wrap}
#vl-root .vl-wm-title{font-size:clamp(20px,2.4vw,27px);letter-spacing:-.02em;overflow-wrap:anywhere}
#vl-root .vl-wm-sub{margin-top:8px;color:var(--muted);font-size:13.5px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}
#vl-root .vl-wm-sub .vl-dot{width:3px;height:3px;border-radius:50%;background:var(--faint)}
#vl-root .vl-wm-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
#vl-root .vl-watch-desc{
  max-width:1280px;margin:14px auto 0;padding:14px 16px;border-radius:14px;background:var(--panel);
  border:1px solid var(--line);color:var(--ink-2);font-size:13.5px;line-height:1.55;
}
#vl-root .vl-watch-desc-text{white-space:pre-wrap;overflow-wrap:anywhere}
#vl-root .vl-watch-desc-toggle{margin-top:10px;color:var(--accent);font-weight:650;text-align:left}
#vl-root .vl-watch-desc-toggle:hover{text-decoration:underline}

/* ---------- Нижний плеер ---------- */
#vl-root .vl-player{
  grid-area:footer;
  display:grid;grid-template-columns:minmax(220px,1fr) minmax(380px,1.5fr) minmax(230px,1fr);
  align-items:center;gap:18px;padding:10px 20px;border-top:1px solid var(--line);
  background:var(--player-bg);backdrop-filter:blur(24px) saturate(1.4);position:relative;z-index:20;
}
#vl-root .vl-player::before{
  content:"";position:absolute;top:-1px;left:0;right:0;height:1px;
  background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--accent) 40%,transparent),transparent);opacity:.6;
}
#vl-root .vl-np{display:flex;align-items:center;gap:13px;min-width:0}
#vl-root .vl-np-art{
  position:relative;width:60px;height:60px;border-radius:12px;overflow:hidden;flex:0 0 auto;
  background:linear-gradient(140deg,var(--art-1),var(--art-2));box-shadow:var(--shadow-soft);
  display:grid;place-items:center;color:var(--accent);
}
#vl-root .vl-np-art img{width:100%;height:100%;object-fit:cover;display:block;position:absolute;inset:0}
#vl-root .vl-np-art .ico{width:24px;height:24px}
#vl-root .vl-np-text{min-width:0}
#vl-root .vl-np-title{font-size:14px;font-weight:700;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#vl-root .vl-np-sub{margin-top:2px;font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#vl-root .vl-np-like{flex:0 0 auto}
#vl-root .vl-np-like.liked{color:var(--accent)}
#vl-root .vl-player-center{display:flex;flex-direction:column;align-items:center;gap:5px;min-width:0}
#vl-root .vl-transport{display:flex;align-items:center;gap:6px}
#vl-root .vl-play-btn{
  width:46px;height:46px;border-radius:50%;margin:0 6px;display:grid;place-items:center;
  background:var(--ink);color:var(--bg);transition:transform .15s ease,background .15s ease;
  box-shadow:0 6px 18px rgba(0,0,0,.28);
}
#vl-root .vl-play-btn:hover{transform:scale(1.05);background:var(--accent);color:var(--accent-ink)}
#vl-root .vl-play-btn:active{transform:scale(.96)}
#vl-root .vl-play-btn .ico{width:21px;height:21px}
#vl-root .vl-timeline{display:flex;align-items:center;gap:11px;width:100%;max-width:620px}
#vl-root .vl-time{font-size:11.5px;color:var(--faint);font-variant-numeric:tabular-nums;min-width:40px;text-align:center;user-select:none}
#vl-root .vl-range{position:relative;flex:1;height:26px;display:flex;align-items:center;cursor:pointer;touch-action:none}
#vl-root .vl-range-track{position:relative;width:100%;height:4px;border-radius:4px;background:var(--line-2);overflow:visible}
#vl-root .vl-range-buffer{position:absolute;inset:0 auto 0 0;height:100%;border-radius:4px;background:color-mix(in srgb,var(--ink) 22%,transparent);width:0}
#vl-root .vl-range-fill{position:absolute;inset:0 auto 0 0;height:100%;border-radius:4px;background:var(--ink);width:0}
#vl-root .vl-range:hover .vl-range-fill{background:var(--accent)}
#vl-root .vl-range-knob{
  position:absolute;top:50%;left:0;width:12px;height:12px;border-radius:50%;background:var(--ink);
  transform:translate(-50%,-50%) scale(0);transition:transform .13s ease,background .13s ease;
  box-shadow:0 1px 4px rgba(0,0,0,.4);
}
#vl-root .vl-range:hover .vl-range-knob,#vl-root .vl-range.dragging .vl-range-knob{transform:translate(-50%,-50%) scale(1);background:var(--accent)}
#vl-root .vl-player-right{display:flex;align-items:center;justify-content:flex-end;gap:5px}
#vl-root .vl-queue-btn.has-count::after{
  content:attr(data-count);position:absolute;top:3px;right:2px;min-width:15px;height:15px;padding:0 3px;
  border-radius:999px;background:var(--accent);color:var(--accent-ink);font-size:9.5px;font-weight:750;
  display:grid;place-items:center;line-height:1;
}
#vl-root .vl-volume{display:flex;align-items:center;gap:8px;width:118px}
#vl-root .vl-volume .vl-range{height:22px}
#vl-root .vl-eq{display:none;width:15px;height:15px;align-items:flex-end;gap:2px;margin-left:7px}
#vl-root .vl-eq i{width:3px;border-radius:2px;background:var(--accent);animation:vl-eq 1s ease-in-out infinite}
#vl-root .vl-eq i:nth-child(1){height:45%;animation-delay:-.2s}
#vl-root .vl-eq i:nth-child(2){height:90%;animation-delay:-.5s}
#vl-root .vl-eq i:nth-child(3){height:65%;animation-delay:-.1s}
#vl-root .vl-eq.paused i{animation-play-state:paused}
@keyframes vl-eq{0%,100%{transform:scaleY(.45)}50%{transform:scaleY(1)}}

/* ---------- Очередь ---------- */
#vl-root .vl-queue{
  grid-area:queue;min-width:0;min-height:0;overflow:hidden;
  background:var(--panel);border-left:1px solid var(--line);
  display:flex;flex-direction:column;
}
#vl-root .vl-panel-head{display:flex;align-items:center;justify-content:space-between;padding:18px 18px 12px}
#vl-root .vl-panel-head h3{font-size:16px;display:flex;align-items:center;gap:9px}
#vl-root .vl-panel-head .vl-row-btns{display:flex;gap:4px}
#vl-root .vl-q-tabs{display:flex;gap:3px;margin:0 14px 8px;padding:4px;background:var(--panel-2);border-radius:999px;border:1px solid var(--line)}
#vl-root .vl-q-tabs button{flex:1;height:30px;border-radius:999px;font-size:12.5px;font-weight:650;color:var(--muted)}
#vl-root .vl-q-tabs button.active{background:var(--elev);color:var(--ink);box-shadow:var(--shadow-soft)}
#vl-root .vl-q-list{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:4px 10px 16px}
#vl-root .vl-q-item{
  display:grid;grid-template-columns:18px 40px minmax(0,1fr) auto;gap:11px;align-items:center;
  padding:7px 8px;border-radius:10px;width:100%;text-align:left;overflow:hidden;cursor:pointer;
}
#vl-root .vl-q-item:hover{background:var(--hover)}
#vl-root .vl-q-item.playing{background:color-mix(in srgb,var(--accent) 10%,transparent)}
#vl-root .vl-q-idx{font-size:11.5px;color:var(--faint);text-align:center;font-variant-numeric:tabular-nums}
#vl-root .vl-q-art{width:40px;height:40px;border-radius:8px;overflow:hidden;background:linear-gradient(140deg,var(--art-1),var(--art-2));display:grid;place-items:center}
#vl-root .vl-q-art img{width:100%;height:100%;object-fit:cover;display:block}
#vl-root .vl-q-main{min-width:0;overflow:hidden}
#vl-root .vl-q-title{display:block;font-size:13px;font-weight:640;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#vl-root .vl-q-sub{display:block;font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px}
#vl-root .vl-q-remove{opacity:0;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;color:var(--faint)}
#vl-root .vl-q-item:hover .vl-q-remove,#vl-root .vl-q-item:focus-within .vl-q-remove{opacity:1}
#vl-root .vl-q-remove:hover{background:var(--hover);color:var(--danger)}
#vl-root .vl-q-foot{padding:12px 18px;border-top:1px solid var(--line);display:flex;gap:8px}

/* ---------- Тосты ---------- */
#vl-root .vl-toasts{
  position:fixed;left:50%;bottom:118px;transform:translateX(-50%);z-index:90;
  display:flex;flex-direction:column-reverse;align-items:center;gap:8px;pointer-events:none;
}
#vl-root .vl-toast{
  display:flex;align-items:center;gap:10px;background:var(--elev);border:1px solid var(--line-2);color:var(--ink);
  padding:11px 16px;border-radius:12px;font-size:13px;font-weight:600;box-shadow:var(--glow);
  animation:vl-toast-in .22s cubic-bezier(.3,.9,.3,1.2) both;max-width:min(480px,90vw);pointer-events:auto;
}
#vl-root .vl-toast .ico{color:var(--accent);width:17px;height:17px;flex:0 0 auto}
#vl-root .vl-toast.out{animation:vl-toast-out .2s ease both}
@keyframes vl-toast-in{from{opacity:0;transform:translateY(10px) scale(.96)}to{opacity:1;transform:none}}
@keyframes vl-toast-out{to{opacity:0;transform:translateY(6px) scale(.97)}}

/* ---------- Адаптив ---------- */
@media (max-width:1180px){
  #vl-root .vl-app{--sidebar-w:76px}
  #vl-root .vl-brand-text,#vl-root .vl-nav-item span:not(.vl-nav-badge),#vl-root .vl-nav-label,
  #vl-root .vl-nav-sep,#vl-root .vl-sidebar-tip,#vl-root .vl-collapse span{display:none}
  #vl-root .vl-nav-item{justify-content:center;padding:0}
  #vl-root .vl-nav-badge{position:absolute;top:3px;right:8px;min-width:16px;height:16px;font-size:9.5px;margin:0}
  #vl-root .vl-nav-item.active::before{display:none}
  #vl-root .vl-hero-art{display:none}
}
@media (max-width:900px){
  #vl-root .vl-app{--footer-h:150px}
  #vl-root .vl-player{grid-template-columns:minmax(0,1fr) auto;gap:12px}
  #vl-root .vl-player-center{grid-column:1 / -1;grid-row:2}
  #vl-root .vl-volume{display:none}
  #vl-root .vl-topbar{padding:12px 16px 8px;flex-wrap:wrap}
  #vl-root .vl-viewport{padding:6px 16px 30px}
  #vl-root .vl-kbd{display:none}
}
/* В портретном окне отдаём очереди отдельный ряд между видео и панелью управления. */
@media (max-width:470px), (max-width:700px) and (min-height:500px){
  #vl-root .vl-app[data-queue-open="true"]{
    grid-template-columns:var(--sidebar-w) minmax(0,1fr);
    grid-template-rows:minmax(0,1fr) clamp(112px,34%,306px) var(--footer-h);
    grid-template-areas:"sidebar main" "queue queue" "footer footer";
  }
  #vl-root .vl-queue{border-left:0;border-top:1px solid var(--line)}
  #vl-root .vl-panel-head{padding:6px 12px 4px}
  #vl-root .vl-q-tabs{margin:0 10px 5px;padding:2px}
  #vl-root .vl-q-foot{display:none} /* Дублирующая кнопка очистки остаётся в шапке. */
}
@media (max-width:900px) and (max-height:570px){
  #vl-root .vl-app[data-queue-open="true"]{--footer-h:116px}
  #vl-root .vl-app[data-queue-open="true"] .vl-player{row-gap:3px;padding:5px 12px}
  #vl-root .vl-app[data-queue-open="true"] .vl-np-art{width:42px;height:42px}
  #vl-root .vl-app[data-queue-open="true"] .vl-player .vl-icon-btn{width:34px;height:34px}
  #vl-root .vl-app[data-queue-open="true"] .vl-play-btn{width:36px;height:36px}
  #vl-root .vl-app[data-queue-open="true"] .vl-range{height:18px}
}
`;

  /* ============================================================
     Утилиты
     ============================================================ */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function h(tag, attrs) {
    const parts = String(tag).split(/(?=[.#])/);
    const el = document.createElement(parts[0] || 'div');
    for (const p of parts.slice(1)) {
      if (p[0] === '.') el.classList.add(p.slice(1));
      else if (p[0] === '#') el.id = p.slice(1);
    }
    let kids = Array.prototype.slice.call(arguments, 1);
    if (attrs && typeof attrs === 'object' && !attrs.nodeType && !Array.isArray(attrs)) {
      for (const k of Object.keys(attrs)) {
        const v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className += (el.className ? ' ' : '') + v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : String(v));
      }
      kids = Array.prototype.slice.call(arguments, 2);
    }
    for (const kid of kids) {
      if (kid === null || kid === undefined || kid === false) continue;
      if (Array.isArray(kid)) { for (const k2 of kid) if (k2 !== null && k2 !== undefined && k2 !== false) el.append(k2); }
      else el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  function hasTextSelection(el) {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return false;
    for (let i = 0; i < selection.rangeCount; i++) {
      if (selection.getRangeAt(i).intersectsNode(el)) return true;
    }
    return false;
  }
  function bindPlayableItem(el, textSelector, play) {
    el.addEventListener('click', (e) => {
      if (e.target.closest(textSelector)) return;
      const playButton = e.target.closest('button');
      if (!(playButton && el.contains(playButton)) && e.detail !== 0 && hasTextSelection(el)) return;
      play();
    });
  }

  function ico(id, cls) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', cls || 'ico');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#' + id);
    svg.append(use);
    return svg;
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h_ = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h_ ? h_ + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') : m + ':' + String(s).padStart(2, '0');
  }

  /* YouTube включает Trusted Types: никакого innerHTML — только чистый DOM */
  function clearEl(el) {
    while (el && el.firstChild) el.removeChild(el.firstChild);
    return el;
  }
  function parseSvgBody(body) {
    const NS = 'http://www.w3.org/2000/svg';
    const holder = document.createElementNS(NS, 'g');
    const tagRe = /<(\w+)\s+([^>]*?)\/>/g;
    let m;
    while ((m = tagRe.exec(body))) {
      const el = document.createElementNS(NS, m[1]);
      const attrRe = /([\w:-]+)="([^"]*)"/g;
      let a;
      while ((a = attrRe.exec(m[2]))) el.setAttribute(a[1], a[2]);
      holder.append(el);
    }
    return holder;
  }

  /* ============================================================
     Состояние
     ============================================================ */
  let dead = false;
  const listening = new AbortController();
  const passive = { passive: true, signal: listening.signal };
  function unit(value) { return Math.max(0, Math.min(1, value)); }
  const savedVolume = Number.parseFloat(LS.get('volume', '0.85'));
  const savedRepeat = Number.parseInt(LS.get('repeat', '0'), 10);
  function savedArray(key) {
    const data = LS.json(key, []);
    return Array.isArray(data) ? data.filter((it) => it && /^[\w-]{11}$/.test(it.id || '')) : [];
  }
  const state = {
    theme: LS.get('theme', 'dark') === 'light' ? 'light' : 'dark',
    collapsed: LS.get('collapsed', '0') === '1',
    volume: Number.isFinite(savedVolume) ? unit(savedVolume) : 0.85,
    muted: LS.get('muted', '0') === '1',
    shuffle: LS.get('shuffle', '0') === '1',
    repeat: [0, 1, 2].includes(savedRepeat) ? savedRepeat : 0,
    favorites: savedArray('favorites'),
    hist: savedArray('history'),
    localPage: null, // 'favorites' | 'history'
    plAutoStart: null,
    queue: [],
    qIndex: -1,
    cur: null // {id,title,channel,thumb,dur,meta}
  };
  (function restoreQueue() {
    const q = SS.json('queue', null);
    if (q && Array.isArray(q.queue) && q.queue.length) {
      const active = Number.isInteger(q.qIndex) ? q.queue[q.qIndex] : null;
      state.queue = q.queue.filter((it) => it && /^[\w-]{11}$/.test(it.id || ''));
      state.qIndex = state.queue.indexOf(active);
    }
  })();
  function saveQueue() {
    // При длинном плейлисте сохраняем активный трек и окрестность, а не только начало списка.
    const limit = 200;
    const start = Math.min(Math.max(0, state.qIndex - 40), Math.max(0, state.queue.length - limit));
    SS.setJson('queue', { queue: state.queue.slice(start, start + limit), qIndex: state.qIndex - start });
  }
  function isFav(id) { return state.favorites.some((f) => f.id === id); }
  function pushHistory(item) {
    state.hist = state.hist.filter((x) => x.id !== item.id);
    state.hist.unshift({ id: item.id, title: item.title, channel: item.channel, thumb: item.thumb, at: Date.now() });
    if (state.hist.length > 60) state.hist.length = 60;
    LS.setJson('history', state.hist);
  }

  /* Просмотрено: есть в истории сессии (кроме сейчас играющего) */
  function isWatched(id) {
    if (!id || String(id).indexOf('pl:') === 0) return false;
    if (state.cur && state.cur.id === id) return false;
    return state.hist.some((x) => x.id === id);
  }

  /* ============================================================
     Тосты
     ============================================================ */
  let toastHost = null;
  function toast(msg, iconId) {
    if (!toastHost) return;
    const t = h('div.vl-toast', ico(iconId || 'vl-i-info'), h('span', { text: msg }));
    toastHost.append(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 220); }, 2600);
  }

  /* ============================================================
     Навигация (SPA YouTube с запасным полным переходом)
     ============================================================ */
  let navFallback = 0, routerTimer = 0;
  function cancelNavFallback() { clearTimeout(navFallback); navFallback = 0; }

  function spaGo(url) {
    if (dead) return;
    const target = new URL(url, location.href);
    if (target.origin !== location.origin) return;
    const before = location.href;
    cancelNavFallback();
    if (before === target.href) { onNav(); return; }
    const exactLink = Array.from(document.links).find((a) => a.href === target.href &&
      !(root && root.contains(a)) && !a.hasAttribute('download') && (!a.target || a.target === '_self'));
    const app = $('ytd-app');
    let attemptedSPA = false;
    try {
      if (exactLink) { exactLink.click(); attemptedSPA = true; }
      else if (app && typeof app.handleNavigate === 'function') {
        const path = target.pathname + target.search + target.hash;
        app.handleNavigate({ command: { commandMetadata: { webCommandMetadata: { url: path } } } });
        attemptedSPA = true;
      }
    } catch (e) { /* если нативная навигация сломалась, открываем обычную ссылку */ }
    if (!attemptedSPA) { location.assign(target.href); return; }
    if (location.href !== before) { onNav(); return; }
    navFallback = setTimeout(() => {
      navFallback = 0;
      if (!dead && location.href === before) location.assign(target.href);
    }, 1900);
  }

  /* ============================================================
     Роутер
     ============================================================ */
  let lastKey = '';
  let lastHref = location.href;
  let navSeq = 0;        // старты навигации YouTube
  let trustedSeq = 0;    // навигации, «потреблённые» рендером по их событиям

  function routeInfo() {
    if (state.localPage) return { type: 'local', local: state.localPage, key: 'local:' + state.localPage };
    const p = location.pathname;
    const q = new URLSearchParams(location.search);
    if (p === '/watch' || /^\/(?:shorts|live)\//.test(p)) {
      const id = curVideoId(), list = q.get('list');
      return { type: 'watch', id, list, key: 'watch:' + p + location.search + location.hash };
    }
    if (p === '/results') {
      const query = q.get('search_query') || '';
      return { type: 'results', query: query, key: 'results:' + query };
    }
    if (p === '/') return { type: 'home', key: 'home' };
    if (p.indexOf('/feed/') === 0) return { type: 'feed', path: p, key: 'feed:' + p };
    if (p.indexOf('/@') === 0 || p.indexOf('/channel/') === 0) return { type: 'channel', path: p, key: 'ch:' + p };
    if (p.indexOf('/playlist') === 0) return { type: 'playlist', list: q.get('list'), key: 'pl:' + (q.get('list') || '') };
    return { type: 'generic', path: p, key: 'g:' + p };
  }

  function onNav(fromNavEvent) {
    if (dead) return;
    if (needsNativePage(location.pathname)) { showNativeMode(false); return; }
    if (lastHref !== location.href) cancelNavFallback();
    lastHref = location.href;
    if (state.localPage && location.href !== localPageHref) state.localPage = null;
    const r = routeInfo();
    updateNavActive(r);
    if (r.key === lastKey) {
      // поздние данные навигации: нативная страница дозагрузилась после раннего
      // рендера — перерисовываем, иначе могли остаться карточки старой страницы
      if (fromNavEvent && navSeq > trustedSeq && r.type !== 'local') {
        trustedSeq = navSeq;
        render(r);
      }
      return;
    }
    lastKey = r.key;
    if (fromNavEvent) trustedSeq = navSeq;
    render(r);
  }
  function forceNav() {
    const r = routeInfo();
    updateNavActive(r);
    lastKey = r.key;
    render(r);
  }

  /* ============================================================
     DOM оболочки
     ============================================================ */
  let root, app, viewport, stage, stageSlotRef = null, queuePanel, queueListEl;
  let searchInput, navButtons = {};
  let npTitle, npSub, npArt, npArtImg, npLike;
  let playBtn, playBtnIcon, seekRange, seekFill, seekKnob, seekBuffer, curTimeEl, durTimeEl;
  let volRange, volFill, volKnob, volIcon, shuffleBtn, repeatBtn, repeatIcon, queueBtn;
  let stageStatus, stageTitle, stageMessage, stageNativeButton, stageRetryButton;
  let progressEl;

  function buildShell() {
    root = h('div', { id: 'vl-root', 'data-theme': state.theme });

    // спрайт иконок
    const sprite = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    sprite.setAttribute('width', '0'); sprite.setAttribute('height', '0');
    sprite.style.position = 'absolute';
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    for (const [id, body] of ICONS) {
      const sym = document.createElementNS('http://www.w3.org/2000/svg', 'symbol');
      sym.setAttribute('id', id); sym.setAttribute('viewBox', '0 0 24 24');
      const parsed = parseSvgBody(body);
      while (parsed.firstChild) sym.append(parsed.firstChild);
      defs.append(sym);
    }
    sprite.append(defs);
    root.append(sprite);

    const style = document.createElement('style');
    style.textContent = CSS;
    root.append(style);

    /* --- сайдбар --- */
    const brand = h('div.vl-brand',
      h('span.vl-brand-mark', ico('vl-i-wave')),
      h('span.vl-brand-text',
        h('span.vl-brand-name', 'VOLN', h('em', 'A')),
        h('span.vl-brand-sub', 'плеер для YouTube')
      )
    );

    function navItem(key, iconId, label, badgeId) {
      const btn = h('button.vl-nav-item', { type: 'button', 'data-nav': key },
        ico(iconId), h('span', { text: label }));
      if (badgeId) btn.append(h('span.vl-nav-badge', { id: badgeId, hidden: '' }));
      btn.addEventListener('click', () => onNavClick(key));
      navButtons[key] = btn;
      return btn;
    }

    const nav = h('nav.vl-nav',
      navItem('home', 'vl-i-home', 'Главная'),
      navItem('search', 'vl-i-search', 'Поиск'),
      h('div.vl-nav-sep'),
      h('div.vl-nav-label', { text: 'Моя музыка' }),
      navItem('favorites', 'vl-i-heart', 'Избранное', 'vlFavBadge'),
      navItem('history', 'vl-i-clock', 'История'),
      h('div.vl-nav-sep'),
      h('div.vl-nav-label', { text: 'YouTube' }),
      navItem('subs', 'vl-i-list', 'Подписки'),
      navItem('playlists', 'vl-i-star', 'Плейлисты')
    );

    const collapseBtn = h('button.vl-collapse', { type: 'button', title: 'Свернуть панель' },
      ico('vl-i-panel'), h('span', { text: 'Свернуть панель' }));
    collapseBtn.addEventListener('click', () => {
      state.collapsed = !state.collapsed;
      LS.set('collapsed', state.collapsed ? '1' : '0');
      applyChrome();
    });

    const disableBtn = h('button.vl-collapse', { type: 'button', title: 'Вернуть обычный YouTube' },
      ico('vl-i-external'), h('span', { text: 'Отключить VOLNA' }));
    disableBtn.addEventListener('click', () => { LS.set('disabled', '1'); location.reload(); });

    const sidebar = h('aside.vl-sidebar', brand, nav,
      h('div.vl-sidebar-foot',
        h('div.vl-sidebar-tip', ico('vl-i-info'), h('span', { text: 'Клик по видео запускает его в плеере VOLNA — без интерфейса YouTube.' })),
        collapseBtn, disableBtn
      )
    );

    /* --- топбар --- */
    const backBtn = h('button.vl-history-btn', { type: 'button', title: 'Назад (Alt+←)' }, ico('vl-i-left', 'ico sm'));
    backBtn.addEventListener('click', () => history.back());
    const fwdBtn = h('button.vl-history-btn', { type: 'button', title: 'Вперёд (Alt+→)' }, ico('vl-i-right', 'ico sm'));
    fwdBtn.addEventListener('click', () => history.forward());

    searchInput = h('input', {
      type: 'search', placeholder: 'Видео, треки, авторы…', autocomplete: 'off', spellcheck: 'false',
      'aria-label': 'Поиск на YouTube'
    });
    const searchForm = h('form.vl-searchbox',
      ico('vl-i-search', 'ico vl-search-ico'), searchInput, h('span.vl-kbd', { text: '/' }));
    searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = searchInput.value.trim();
      if (!q) return;
      state.localPage = null;
      spaGo('/results?search_query=' + encodeURIComponent(q));
      searchInput.blur();
    });

    const openOrig = h('button.vl-icon-btn', {
      type: 'button', title: 'Обычный YouTube', 'aria-label': 'Обычный YouTube', onclick: () => showNativeMode()
    }, ico('vl-i-external'));
    const themeBtn = h('button.vl-icon-btn', { type: 'button', title: 'Светлая / тёмная тема' }, ico(state.theme === 'dark' ? 'vl-i-sun' : 'vl-i-moon', 'ico vl-theme-ico'));
    themeBtn.addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      LS.set('theme', state.theme);
      applyChrome();
      toast(state.theme === 'dark' ? 'Тёмная тема' : 'Светлая тема', 'vl-i-moon');
    });

    const topbar = h('header.vl-topbar',
      h('div.vl-history', backBtn, fwdBtn),
      searchForm,
      h('div.vl-topbar-actions', openOrig, themeBtn)
    );

    progressEl = h('div.vl-progress');
    viewport = h('div.vl-viewport', { id: 'vlViewport' });
    const main = h('main.vl-main', progressEl, topbar, viewport);

    /* --- плеер --- */
    npArtImg = h('img', { alt: '', hidden: '' });
    npArt = h('button.vl-np-art', {
      type: 'button', disabled: true, title: 'Перейти к текущему видео',
      'aria-label': 'Перейти к текущему видео', onclick: openCurrentWatch
    }, ico('vl-i-music'), npArtImg);
    npTitle = h('div.vl-np-title', { text: 'Ничего не играет' });
    npSub = h('div.vl-np-sub', { text: 'Найдите видео на YouTube' });
    npLike = h('button.vl-icon-btn.vl-np-like', { type: 'button', title: 'В избранное (L)', 'aria-label': 'В избранное' });
    npLike.append(ico('vl-i-heart'));
    npLike.addEventListener('click', toggleLike);

    shuffleBtn = h('button.vl-icon-btn', { type: 'button', title: 'Вперемешку' }, ico('vl-i-shuffle'));
    shuffleBtn.addEventListener('click', () => {
      state.shuffle = !state.shuffle; LS.set('shuffle', state.shuffle ? '1' : '0');
      applyChrome(); toast(state.shuffle ? 'Вперемешку: вкл' : 'Вперемешку: выкл', 'vl-i-shuffle');
    });
    const prevBtn = h('button.vl-icon-btn', { type: 'button', title: 'Предыдущий (Shift+←)' }, ico('vl-i-prev'));
    prevBtn.addEventListener('click', () => prevTrack());
    playBtn = h('button.vl-play-btn', { type: 'button', disabled: true, title: 'Воспроизвести (Space)', 'aria-label': 'Воспроизвести' });
    playBtnIcon = ico('vl-i-play'); playBtn.append(playBtnIcon);
    playBtn.addEventListener('click', togglePlay);
    const nextBtn = h('button.vl-icon-btn', { type: 'button', title: 'Следующий (Shift+→)' }, ico('vl-i-next'));
    nextBtn.addEventListener('click', () => nextTrack(false));
    repeatBtn = h('button.vl-icon-btn', { type: 'button', title: 'Повтор' });
    repeatIcon = ico('vl-i-repeat'); repeatBtn.append(repeatIcon);
    repeatBtn.addEventListener('click', () => {
      state.repeat = (state.repeat + 1) % 3;
      LS.set('repeat', String(state.repeat));
      applyChrome();
      toast(state.repeat === 0 ? 'Повтор выкл' : state.repeat === 1 ? 'Повтор: вся очередь' : 'Повтор: один трек', 'vl-i-repeat');
    });

    curTimeEl = h('span.vl-time', { id: 'vlCur', text: '0:00' });
    durTimeEl = h('span.vl-time', { id: 'vlDur', text: '0:00' });
    seekBuffer = h('div.vl-range-buffer');
    seekFill = h('div.vl-range-fill');
    seekKnob = h('div.vl-range-knob');
    seekRange = h('div.vl-range', { id: 'vlSeek', role: 'slider', 'aria-label': 'Позиция',
      'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0', 'aria-disabled': 'true', tabindex: '0' },
      h('div.vl-range-track', seekBuffer, seekFill, seekKnob));
    bindSeek(seekRange);

    const timeline = h('div.vl-timeline', curTimeEl, seekRange, durTimeEl);
    const transport = h('div.vl-transport', shuffleBtn, prevBtn, playBtn, nextBtn, repeatBtn);

    queueBtn = h('button.vl-icon-btn.vl-queue-btn', {
      type: 'button', title: 'Очередь (Q)', 'aria-controls': 'vlQueue', 'aria-expanded': 'false'
    }, ico('vl-i-queue'));
    queueBtn.addEventListener('click', () => toggleQueue());

    const muteBtn = h('button.vl-icon-btn', { type: 'button', title: 'Без звука (M)' });
    volIcon = ico('vl-i-volume'); muteBtn.append(volIcon);
    muteBtn.addEventListener('click', toggleMute);
    volFill = h('div.vl-range-fill'); volKnob = h('div.vl-range-knob');
    volRange = h('div.vl-range', { id: 'vlVol', role: 'slider', 'aria-label': 'Громкость',
      'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0', tabindex: '0' },
      h('div.vl-range-track', volFill, volKnob));
    bindVolume(volRange);

    const player = h('footer.vl-player',
      h('div.vl-np', npArt, h('div.vl-np-text', npTitle, npSub), npLike),
      h('div.vl-player-center', transport, timeline),
      h('div.vl-player-right', queueBtn, h('div.vl-volume', muteBtn, volRange))
    );

    /* --- панель очереди --- */
    const qClose = h('button.vl-icon-btn', { type: 'button', title: 'Закрыть' }, ico('vl-i-x', 'ico sm'));
    qClose.addEventListener('click', () => toggleQueue(false));
    const qClearTop = h('button.vl-icon-btn', { type: 'button', title: 'Очистить очередь' }, ico('vl-i-trash', 'ico sm'));
    qClearTop.addEventListener('click', clearQueueTail);
    queueListEl = h('div.vl-q-list');
    const tabNext = h('button', { type: 'button', 'data-tab': 'next', text: 'Далее' });
    const tabHist = h('button', { type: 'button', 'data-tab': 'hist', text: 'История' });
    const qTabs = h('div.vl-q-tabs', tabNext, tabHist);
    tabNext.classList.add('active');
    let qTab = 'next';
    function setQTab(t) {
      qTab = t;
      tabNext.classList.toggle('active', t === 'next');
      tabHist.classList.toggle('active', t === 'hist');
      renderQueuePanel();
    }
    tabNext.addEventListener('click', () => setQTab('next'));
    tabHist.addEventListener('click', () => setQTab('hist'));
    const qFootClear = h('button.vl-btn.sm', { type: 'button', text: 'Очистить' });
    qFootClear.addEventListener('click', clearQueueTail);
    queuePanel = h('aside.vl-queue#vlQueue', { 'aria-label': 'Очередь воспроизведения', hidden: true },
      h('div.vl-panel-head',
        h('h3', ico('vl-i-queue', 'ico sm'), 'В очереди'),
        h('div.vl-row-btns', qClearTop, qClose)),
      qTabs, queueListEl,
      h('div.vl-q-foot', qFootClear)
    );
    queuePanel._setTab = setQTab;
    queuePanel._getTab = () => qTab;
    app = h('div.vl-app', { 'data-collapsed': state.collapsed ? 'true' : 'false' }, sidebar, main, queuePanel, player);

    /* --- Сцена: место под штатный плеер и сообщения, когда он ещё недоступен --- */
    stageTitle = h('h3');
    stageMessage = h('p');
    stageNativeButton = h('button.vl-btn.primary.sm', {
      type: 'button', text: 'Обычный YouTube', onclick: () => showNativeMode()
    });
    stageRetryButton = h('button.vl-btn.outline.sm', {
      type: 'button', text: 'Обновить', hidden: true, onclick: () => location.reload()
    });
    stageStatus = h('div.vl-stage-status', { role: 'status', 'aria-live': 'polite' }, stageTitle, stageMessage,
      h('div.vl-stage-actions', stageNativeButton, stageRetryButton));
    stage = h('div.vl-stage.off', stageStatus);

    toastHost = h('div.vl-toasts');

    root.append(app, stage, toastHost);
    document.body.append(root);

    window.addEventListener('keydown', keyHandler, { capture: true, signal: listening.signal });
    viewport.addEventListener('scroll', scheduleStage, passive);
    window.addEventListener('resize', scheduleStage, passive);
    if (typeof ResizeObserver === 'function') {
      stageObserver = new ResizeObserver(scheduleStage);
      stageObserver.observe(viewport);
    }
    const fullscreenOptions = { signal: listening.signal };
    document.addEventListener('fullscreenchange', syncFullscreen, fullscreenOptions);
    document.addEventListener('webkitfullscreenchange', syncFullscreen, fullscreenOptions);
    syncFullscreen();
  }

  function applyChrome() {
    if (!root) return;
    root.setAttribute('data-theme', state.theme);
    app.dataset.collapsed = String(state.collapsed);
    scheduleStage();
    // иконка темы
    const tIco = $('.vl-theme-ico use', root);
    if (tIco) tIco.setAttribute('href', state.theme === 'dark' ? '#vl-i-sun' : '#vl-i-moon');
    // состояние плеера
    if (shuffleBtn) shuffleBtn.classList.toggle('on', state.shuffle);
    if (repeatBtn) {
      repeatBtn.classList.toggle('on', state.repeat > 0);
      const u = $('use', repeatIcon);
      if (u) u.setAttribute('href', state.repeat === 2 ? '#vl-i-repeat-1' : '#vl-i-repeat');
    }
    updateVolumeUI();
    updateLikeUI();
    updateFavBadge();
    const vin = $('.vl-vinyl', root);
    if (vin) vin.classList.toggle('paused', !isPlaying());
  }

  function updateFavBadge() {
    const b = document.getElementById('vlFavBadge');
    if (!b) return;
    const n = state.favorites.length;
    if (n > 0) { b.hidden = false; b.textContent = n > 99 ? '99+' : String(n); }
    else b.hidden = true;
  }

  function updateNavActive(r) {
    for (const k of Object.keys(navButtons)) navButtons[k].classList.remove('active');
    if (!r) return;
    if (r.type === 'local' && (r.local === 'favorites' || r.local === 'history')) navButtons[r.local] && navButtons[r.local].classList.add('active');
    else if (r.type === 'home') navButtons.home.classList.add('active');
    else if (r.type === 'results') navButtons.search.classList.add('active');
    else if (r.type === 'feed' && r.path.indexOf('subscriptions') >= 0) navButtons.subs.classList.add('active');
    else if (r.type === 'feed' && r.path.indexOf('playlist') >= 0) navButtons.playlists.classList.add('active');
    else if (r.type === 'playlist') navButtons.playlists.classList.add('active');
  }

  let localPageHref = null;
  function onNavClick(key) {
    if (key === 'home') { state.localPage = null; spaGo('/'); }
    else if (key === 'search') {
      const hadLocal = !!state.localPage;
      state.localPage = null;
      if (hadLocal) forceNav();
      searchInput.focus(); searchInput.select();
    }
    else if (key === 'favorites') { state.localPage = 'favorites'; localPageHref = location.href; forceNav(); }
    else if (key === 'history') { state.localPage = 'history'; localPageHref = location.href; forceNav(); }
    else if (key === 'subs') { state.localPage = null; spaGo('/feed/subscriptions'); }
    else if (key === 'playlists') { state.localPage = null; spaGo('/feed/playlists'); }
  }

  /* ============================================================
     Ползунки (seek / volume)
     ============================================================ */
  function rangeFrac(el, clientX) {
    const track = $('.vl-range-track', el) || el;
    const r = track.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)));
  }

  function bindSeek(el) {
    let dragging = false, draggedPlayer = null, draggedId = null;
    const apply = (frac) => {
      seekFill.style.width = (frac * 100) + '%';
      seekKnob.style.left = (frac * 100) + '%';
      const d = getDuration();
      curTimeEl.textContent = fmtTime(frac * d);
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary || getDuration() <= 0) return;
      draggedPlayer = activeNative(); draggedId = currentId;
      dragging = true; el.classList.add('dragging');
      el.setPointerCapture && el.setPointerCapture(e.pointerId);
      apply(rangeFrac(el, e.clientX));
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => { if (dragging) apply(rangeFrac(el, e.clientX)); });
    const end = (e) => {
      if (!dragging) return;
      dragging = false; el.classList.remove('dragging');
      const frac = rangeFrac(el, e.clientX);
      if (draggedId === currentId && draggedPlayer === activeNative()) seekTo(frac * getDuration());
    };
    el.addEventListener('pointerup', end);
    const cancel = () => { dragging = false; el.classList.remove('dragging'); };
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('lostpointercapture', cancel);
  }

  function bindVolume(el) {
    let dragging = false;
    const apply = (frac) => {
      setVolume(frac, dragging);
      if (dragging) { volFill.style.width = (frac * 100) + '%'; volKnob.style.left = (frac * 100) + '%'; }
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      dragging = true; el.classList.add('dragging');
      el.setPointerCapture && el.setPointerCapture(e.pointerId);
      apply(rangeFrac(el, e.clientX));
      e.preventDefault(); e.stopPropagation();
    });
    el.addEventListener('pointermove', (e) => { if (dragging) apply(rangeFrac(el, e.clientX)); });
    const end = () => { if (dragging) { dragging = false; el.classList.remove('dragging'); setVolume(state.volume, false); } };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }

  /* ============================================================
     Штатный плеер YouTube. Загрузка ролика и обработка доступа остаются у самой страницы.
     Не переносим #movie_player, не извлекаем медиа и не открываем второй плеер параллельно.
     ============================================================ */
  const NATIVE_SELECTOR = '#movie_player, ytd-player .html5-video-player, ytm-player .html5-video-player';
  const MISSING_AFTER_MS = 9500;
  let player = null, nativeHost = null, currentId = null, lastWatchHref = '';
  let lastState = null, nativeAd = false, watchedThisTrack = false, playedOnNode = false;
  let waitFrom = 0, missingPlayer = false, endTimer = 0, tickTimer = 0;
  let lastVolumeWrite = 0;

  function nativeCall(node, method, ...args) {
    try { if (node && typeof node[method] === 'function') return node[method](...args); } catch (e) {}
  }
  function nativeData(node) { return nativeCall(node, 'getVideoData') || null; }
  function nativeId(node) { return nativeData(node)?.video_id || null; }
  function isAd(node) { return !!node && node.matches('.ad-showing, .ad-interrupting'); }
  function activeNative() {
    if (dead || !player || !player.isConnected || !currentId) return null;
    const urlId = curVideoId();
    if ((urlId && urlId !== currentId) || nativeId(player) !== currentId) return null;
    return player;
  }
  function findNative() {
    const urlId = curVideoId();
    if (!currentId || (urlId && urlId !== currentId)) return null;
    const candidates = $$(NATIVE_SELECTOR).filter((el) => typeof el.playVideo === 'function' && nativeId(el) === currentId);
    // При SPA-переходе старый узел иногда ещё подключён, но уже скрыт.
    if (candidates.length <= 1) return candidates[0] || null;
    const visible = candidates.filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    const inWatch = visible.filter((el) => el.closest('ytd-watch-flexy[video-id], ytm-watch[video-id]')?.getAttribute('video-id') === currentId);
    const pool = inWatch.length ? inWatch : visible.length ? visible : candidates;
    return pool.includes(player) ? player : pool[0];
  }

  function ensurePlayer(videoId) {
    if (!videoId) return;
    lastWatchHref = location.pathname + location.search + location.hash;
    if (currentId !== videoId) {
      currentId = videoId;
      player = null;
      lastState = null;
      nativeAd = false;
      watchedThisTrack = false;
      playedOnNode = false;
      missingPlayer = false;
      waitFrom = performance.now();
      cancelEnd();
      updateProgress(0, 0, 0);
    }
    // Идентификатор и позицию из ссылки (t/start) применяет сам YouTube.
    refreshNative();
  }

  function cancelEnd() { clearTimeout(endTimer); endTimer = 0; }
  function scheduleNext(node) {
    cancelEnd();
    const id = currentId, href = location.href, seq = navSeq;
    if (navFallback) return;
    // Даём YouTube закончить собственный переход, особенно в нативном плейлисте.
    endTimer = setTimeout(() => {
      endTimer = 0;
      if (dead || navFallback || navSeq !== seq || href !== location.href || currentId !== id || activeNative() !== node) return;
      if (!isAd(node) && nativeCall(node, 'getPlayerState') === 0) nextTrack(true);
    }, listFrom(location.search) ? 3600 : 1250);
  }

  function refreshNative() {
    if (dead || !root || !currentId) return;
    const node = findNative();
    const host = node?.parentElement || null;
    const hostChanged = host !== nativeHost;
    nativeHost = host;
    const replaced = player !== node;
    if (replaced) {
      player = node;
      lastState = null;
      nativeAd = false;
      playedOnNode = false;
      waitFrom = performance.now();
      cancelEnd();
      if (node) applyVolumeToPlayer(false, node);
      else updateProgress(0, 0, 0);
    }
    const missing = !node && performance.now() - waitFrom >= MISSING_AFTER_MS;
    const availabilityChanged = replaced || missing !== missingPlayer;
    missingPlayer = missing;
    if (availabilityChanged || hostChanged || (docked && (!docked.matches(':popover-open') ||
        !docked.classList.contains('vl-native-dock') || !dockedPlayer?.classList.contains('vl-native-view') ||
        !docked.style.getPropertyValue('--vl-dock-w')))) scheduleStage();
    if (!node) {
      if (availabilityChanged) updateTransportUI();
      return;
    }

    const s = nativeCall(node, 'getPlayerState');
    const ad = isAd(node);
    if (s !== lastState || ad !== nativeAd || availabilityChanged) {
      lastState = s;
      nativeAd = ad;
      if (s !== 0 || ad) cancelEnd();
      if (s === 1 && !ad) playedOnNode = true;
      if (s === 1 && !ad && !watchedThisTrack && state.cur?.id === currentId) {
        // Ни буферизация, ни рекламный ролик не записываются как прослушивание.
        const data = nativeData(node);
        if (typeof data?.title === 'string' && data.title) state.cur.title = data.title;
        if (typeof data?.author === 'string' && data.author) state.cur.channel = data.author;
        updateNP(state.cur);
        saveQueue();
        watchedThisTrack = true;
        pushHistory(state.cur);
        if (state.localPage === 'history') {
          forceNav();
        } else if (!queuePanel.hidden && queuePanel._getTab() === 'hist') renderQueuePanel();
      }
      if (s === 0 && !ad && playedOnNode) scheduleNext(node);
      updateTransportUI();
    }
    if (ad) updateProgress(0, 0, 0);
    else updateProgress(nativeCall(node, 'getCurrentTime'), nativeCall(node, 'getDuration'), nativeCall(node, 'getVideoLoadedFraction'));
    syncNativeVolume(node);
  }

  function isPlaying() { return !!player && (lastState === 1 || lastState === 3); }
  function getDuration() {
    const node = activeNative();
    const d = node && !isAd(node) ? nativeCall(node, 'getDuration') : 0;
    return Number.isFinite(d) && d > 0 ? d : 0;
  }
  function seekTo(sec) {
    const node = activeNative();
    const duration = getDuration();
    if (node && duration && Number.isFinite(sec) && !isAd(node)) {
      nativeCall(node, 'seekTo', Math.min(duration, Math.max(0, sec)), true);
    }
  }
  function togglePlay() {
    let node = activeNative();
    if (!node) { refreshNative(); node = activeNative(); }
    if (!node) {
      if (currentId && curVideoId() !== currentId) openCurrentWatch();
      return;
    }
    const s = nativeCall(node, 'getPlayerState');
    nativeCall(node, s === 1 || s === 3 ? 'pauseVideo' : 'playVideo');
    refreshNative();
  }

  function persistVolume() {
    LS.set('volume', state.volume.toFixed(2));
    LS.set('muted', state.muted ? '1' : '0');
  }
  function setVolume(frac, transient) {
    if (!Number.isFinite(frac)) return;
    state.volume = unit(frac);
    if (state.volume > 0) state.muted = false;
    applyVolumeToPlayer(true);
    updateVolumeUI();
    if (!transient) persistVolume();
  }
  function toggleMute() {
    state.muted = !state.muted;
    applyVolumeToPlayer(true);
    updateVolumeUI();
    persistVolume();
    toast(state.muted ? 'Звук выключен' : state.volume === 0 ? 'Громкость: 0%' : 'Звук включён', 'vl-i-volume');
  }
  function applyVolumeToPlayer(fromGesture, node = activeNative()) {
    if (!node) return;
    lastVolumeWrite = performance.now();
    const vol = Math.round(state.volume * 100);
    if (nativeCall(node, 'getVolume') !== vol) nativeCall(node, 'setVolume', vol);
    if (state.muted) nativeCall(node, 'mute');
    // Не размьючиваем автозапуск: включение звука — только по действию пользователя.
    else if (fromGesture) nativeCall(node, 'unMute');
  }
  function syncNativeVolume(node) {
    if (volRange.classList.contains('dragging') || performance.now() - lastVolumeWrite < 500) return;
    const volume = nativeCall(node, 'getVolume');
    const muted = nativeCall(node, 'isMuted');
    const next = Number.isFinite(volume) ? unit(volume / 100) : state.volume;
    const nextMute = typeof muted === 'boolean' ? muted : state.muted;
    if (Math.abs(state.volume - next) >= 0.005 || state.muted !== nextMute) {
      state.volume = next; state.muted = nextMute;
      persistVolume();
      updateVolumeUI();
    }
  }
  function updateVolumeUI() {
    if (!volFill) return;
    const v = state.muted ? 0 : state.volume;
    volFill.style.width = (v * 100) + '%';
    volKnob.style.left = (v * 100) + '%';
    volRange.setAttribute('aria-valuenow', String(Math.round(100 * v)));
    const u = $('use', volIcon);
    if (u) u.setAttribute('href', v <= 0.001 ? '#vl-i-volume-x' : v < 0.5 ? '#vl-i-volume-1' : '#vl-i-volume');
  }
  function updateTransportUI() {
    const playing = isPlaying();
    const u = $('use', playBtnIcon);
    if (u) u.setAttribute('href', playing ? '#vl-i-pause' : '#vl-i-play');
    const canReturn = currentId && curVideoId() !== currentId;
    playBtn.disabled = !player && !canReturn;
    const label = playing ? 'Пауза' : !player && canReturn ? 'Открыть текущее видео' : 'Воспроизвести';
    playBtn.title = label + ' (Space)';
    playBtn.setAttribute('aria-label', label);
    const vin = $('.vl-vinyl', root);
    if (vin) vin.classList.toggle('paused', !playing);
  }
  function updateProgress(t, d, buffer) {
    if (!seekRange) return;
    t = Math.max(0, Number.isFinite(t) ? t : 0);
    d = Math.max(0, Number.isFinite(d) ? d : 0);
    const frac = d > 0 ? unit(t / d) : 0;
    seekRange.setAttribute('aria-disabled', d > 0 ? 'false' : 'true');
    if (!seekRange.classList.contains('dragging')) {
      seekFill.style.width = (frac * 100) + '%';
      seekKnob.style.left = (frac * 100) + '%';
      seekBuffer.style.width = (100 * unit(Number.isFinite(buffer) ? buffer : 0)) + '%';
      curTimeEl.textContent = fmtTime(t);
      seekRange.setAttribute('aria-valuenow', String(Math.round(frac * 100)));
      seekRange.setAttribute('aria-valuetext', fmtTime(t) + ' из ' + fmtTime(d));
    }
    durTimeEl.textContent = fmtTime(d);
  }

  /* ============================================================
     Очередь и треки
     ============================================================ */
  function updateNP(item) {
    if (!item) {
      npTitle.textContent = 'Ничего не играет';
      npSub.textContent = 'Найдите видео на YouTube';
      npArtImg.hidden = true;
      npArt.disabled = true;
      updateLikeUI();
      return;
    }
    const title = item.title || 'Без названия';
    const sub = [item.channel, item.meta].filter(Boolean).join(' · ') || 'YouTube';
    if (npTitle.textContent !== title) npTitle.textContent = title;
    if (npSub.textContent !== sub) npSub.textContent = sub;
    if (item.thumb) { npArtImg.src = item.thumb; npArtImg.hidden = false; }
    else npArtImg.hidden = true;
    npArt.disabled = false;
    updateLikeUI();
    if (state.cur?.id === item.id && routeInfo().type === 'watch') document.title = (item.title || 'Видео') + ' · VOLNA';
  }

  function updateLikeUI() {
    if (!npLike) return;
    const liked = !!(state.cur && isFav(state.cur.id));
    npLike.classList.toggle('liked', liked);
    const u = $('use', npLike);
    if (u) u.setAttribute('href', liked ? '#vl-i-heart-fill' : '#vl-i-heart');
  }

  function toggleLike() {
    if (!state.cur) { toast('Сначала включите видео', 'vl-i-heart'); return; }
    const id = state.cur.id;
    const i = state.favorites.findIndex((f) => f.id === id);
    if (i >= 0) { state.favorites.splice(i, 1); toast('Убрано из избранного', 'vl-i-heart'); }
    else {
      state.favorites.unshift({ id: id, title: state.cur.title, channel: state.cur.channel, thumb: state.cur.thumb, at: Date.now() });
      toast('В избранном', 'vl-i-heart-fill');
    }
    LS.setJson('favorites', state.favorites);
    updateLikeUI(); updateFavBadge();
    if (state.localPage === 'favorites') render({ type: 'local', local: 'favorites', key: 'local:favorites' });
  }

  function setCur(item) {
    state.cur = item;
    updateNP(item);
  }

  function playIndex(i) {
    const it = state.queue[i];
    if (!it) return;
    const target = watchUrl(it.id) + (it.list ? '&list=' + encodeURIComponent(it.list) : '');
    const sameWatch = curVideoId() === it.id && (listFrom(location.search) || '') === (it.list || '');
    state.localPage = null;
    if (!sameWatch) { saveQueue(); spaGo(target); return; }
    state.qIndex = i;
    saveQueue();
    onNav();
    renderQueuePanel();
    renderNextSection();
    const node = activeNative();
    if (node && !isAd(node)) {
      if (nativeCall(node, 'getPlayerState') === 0) seekTo(0);
      nativeCall(node, 'playVideo');
    }
  }

  function playFlow(item) {
    if (!item || !item.id) return;
    let i = state.queue.findIndex((x) => x.id === item.id && (x.list || '') === (item.list || ''));
    if (i < 0) {
      const at = Math.min(state.qIndex + 1, state.queue.length);
      state.queue.splice(at, 0, item);
      i = at;
    }
    playIndex(i);
  }

  /* Запуск плейлиста: как на оригинале — первое видео с list= в адресе,
     панель плейлиста сама подтянет весь список в нашу очередь */
  async function playPlaylist(pl) {
    if (!pl || !pl.list) return;
    state.localPage = null;
    const listQ = 'list=' + encodeURIComponent(pl.list);
    if (pl.firstId) { spaGo(watchUrl(pl.firstId) + '&' + listQ); return; }
    // нет ни ссылки, ни id в обложке — открываем страницу плейлиста
    // и сразу запускаем её первое видео (см. renderGeneric)
    state.plAutoStart = pl.list;
    spaGo('/playlist?list=' + encodeURIComponent(pl.list));
  }

  function nextTrack(auto) {
    if (!state.queue.length) { if (!auto) toast('Очередь пуста', 'vl-i-queue'); return; }
    if (auto && state.repeat === 2) { replayCurrent(); return; }
    let i;
    if (state.shuffle && state.queue.length > 1) {
      do { i = Math.floor(Math.random() * state.queue.length); } while (i === state.qIndex);
    } else {
      i = state.qIndex + 1;
    }
    if (i >= state.queue.length) {
      if (state.repeat === 1) i = 0;
      else {
        if (!auto) toast('Это последнее видео в очереди', 'vl-i-info');
        return;
      }
    }
    if (i === state.qIndex && auto) { if (state.repeat === 1) replayCurrent(); return; }
    playIndex(i);
  }

  function replayCurrent() {
    const node = activeNative();
    if (!node || isAd(node)) return;
    seekTo(0);
    nativeCall(node, 'playVideo');
  }
  function prevTrack() {
    if (!state.queue.length) return;
    const node = activeNative();
    if (node && !isAd(node) && nativeCall(node, 'getCurrentTime') > 3) { seekTo(0); return; }
    let i = state.qIndex - 1;
    if (i < 0) i = state.repeat === 1 ? state.queue.length - 1 : 0;
    if (i !== state.qIndex) playIndex(i);
    else seekTo(0);
  }

  function clearQueueTail() {
    if (state.qIndex >= 0 && state.qIndex < state.queue.length - 1) {
      state.queue = state.queue.slice(0, state.qIndex + 1);
    } else if (state.qIndex < 0) {
      state.queue = [];
    }
    saveQueue(); renderQueuePanel(); renderNextSection();
    toast('Очередь очищена', 'vl-i-trash');
  }

  /* ============================================================
     Панель очереди
     ============================================================ */
  function toggleQueue(force) {
    const open = typeof force === 'boolean' ? force : queuePanel.hidden;
    const restoreFocus = !open && queuePanel.contains(document.activeElement);
    app.dataset.queueOpen = String(open);
    queuePanel.hidden = !open;
    queueBtn.classList.toggle('on', open);
    queueBtn.setAttribute('aria-expanded', String(open));
    if (open) renderQueuePanel();
    else if (restoreFocus) queueBtn.focus({ preventScroll: true });
    scheduleStage();
  }

  function renderQueuePanel() {
    if (!queuePanel) return;
    const tab = queuePanel._getTab();
    clearEl(queueListEl);
    if (tab === 'next') {
      const tail = state.queue.slice(state.qIndex + 1);
      if (!tail.length) {
        queueListEl.append(h('div.vl-empty',
          h('div.vl-empty-ico', ico('vl-i-queue')),
          h('h3', { text: 'Очередь пуста' }),
          h('p', { text: 'Добавляйте видео из поиска и рекомендаций — они появятся здесь.' })));
      } else {
        tail.forEach((it, k) => {
          const idx = state.qIndex + 1 + k;
          const watched = isWatched(it.id);
          const art = h('button.vl-q-art', { type: 'button', title: 'Смотреть', 'aria-label': 'Смотреть: ' + (it.title || 'Видео') },
            it.thumb ? h('img', { src: it.thumb, alt: '' }) : ico('vl-i-play', 'ico sm'),
            watched ? h('span.vl-q-done', ico('vl-i-check', 'ico sm')) : null);
          const row = h('div.vl-q-item' + (watched ? '.watched' : ''),
            h('span.vl-q-idx', { text: String(k + 1) }),
            art,
            h('span.vl-q-main',
              h('span.vl-q-title', { text: it.title || 'Видео' }),
              h('span.vl-q-sub', { text: [it.channel, it.dur].filter(Boolean).join(' · ') || 'YouTube' })),
            h('button.vl-q-remove', {
              type: 'button', title: 'Убрать', 'aria-label': 'Убрать из очереди', onclick: (e) => {
                e.stopPropagation();
                state.queue.splice(idx, 1);
                if (state.qIndex >= state.queue.length) state.qIndex = state.queue.length - 1;
                saveQueue(); renderQueuePanel(); renderNextSection();
              }
            }, ico('vl-i-trash', 'ico sm')));
          bindPlayableItem(row, '.vl-q-main', () => playIndex(idx));
          queueListEl.append(row);
        });
      }
    } else {
      if (!state.hist.length) {
        queueListEl.append(h('div.vl-empty',
          h('div.vl-empty-ico', ico('vl-i-clock')),
          h('h3', { text: 'Пока пусто' }),
          h('p', { text: 'Здесь появится всё, что вы послушаете в этой сессии.' })));
      } else {
        state.hist.forEach((it) => {
          const row = h('div.vl-q-item',
            h('span.vl-q-idx', ico('vl-i-play', 'ico sm')),
            h('button.vl-q-art', { type: 'button', title: 'Смотреть', 'aria-label': 'Смотреть: ' + (it.title || 'Видео') },
              it.thumb ? h('img', { src: it.thumb, alt: '' }) : ico('vl-i-play', 'ico sm')),
            h('span.vl-q-main',
              h('span.vl-q-title', { text: it.title || 'Видео' }),
              h('span.vl-q-sub', { text: it.channel || 'YouTube' })),
            h('span'));
          bindPlayableItem(row, '.vl-q-main', () => {
            playFlow({ id: it.id, title: it.title, channel: it.channel, thumb: it.thumb });
          });
          queueListEl.append(row);
        });
      }
    }
    updateQueueBadge();
  }

  function updateQueueBadge() {
    const n = Math.max(0, state.queue.length - state.qIndex - 1);
    if (n > 0) { queueBtn.classList.add('has-count'); queueBtn.setAttribute('data-count', n > 99 ? '99+' : String(n)); }
    else { queueBtn.classList.remove('has-count'); queueBtn.removeAttribute('data-count'); }
  }

  /* ============================================================
     Сцена без переподключения: top layer позволяет отрисовать плеер поверх VOLNA,
     не разрывая его связь с DOM YouTube. Старые браузеры оставляют родной плеер на месте.
     ============================================================ */
  let docked = null, dockedPlayer = null, refusedDock = null, dockRectKey = '', dockSizeKey = '';
  let stageFrame = 0, stageObserver = null, nativeLayoutFrame = 0, afterFullscreenTimer = 0;

  function notifyNativeResize() { window.dispatchEvent(new Event('resize')); }
  function scheduleNativeLayout() {
    if (dead || nativeLayoutFrame) return;
    nativeLayoutFrame = requestAnimationFrame(() => {
      nativeLayoutFrame = 0;
      if (!dead && !fullscreenElement() && docked?.matches(':popover-open')) notifyNativeResize();
    });
  }
  const dockProps = ['--vl-dock-x', '--vl-dock-y', '--vl-dock-w', '--vl-dock-h', '--vl-dock-radius'];

  function releaseDock() {
    if (!docked) return;
    const host = docked;
    docked = null;
    dockRectKey = '';
    dockSizeKey = '';
    try { if (host.matches(':popover-open')) host.hidePopover(); } catch (e) {}
    if (host.getAttribute('popover') === 'manual') host.removeAttribute('popover');
    host.classList.remove('vl-native-dock');
    dockedPlayer?.classList.remove('vl-native-view');
    dockedPlayer = null;
    for (const prop of dockProps) host.style.removeProperty(prop);
  }
  function dockNative(el, values) {
    // Не делаем popover из самого плеера: такой узел браузер не пустит в fullscreen.
    const host = el?.parentElement;
    if (host !== docked || el !== dockedPlayer) releaseDock();
    if (!host || host === document.body || host === document.documentElement || host === refusedDock ||
        typeof host.showPopover !== 'function' || (host !== docked && host.hasAttribute('popover'))) return false;
    const key = values.join('|');
    const sizeKey = values[2] + 'x' + values[3];
    const restored = !host.style.getPropertyValue('--vl-dock-w') || !el.classList.contains('vl-native-view') ||
      !host.classList.contains('vl-native-dock');
    if (key !== dockRectKey || restored) {
      for (let i = 0; i < dockProps.length; i++) host.style.setProperty(dockProps[i], values[i] + 'px');
      dockRectKey = key;
    }
    try {
      if (!docked) {
        docked = host;
        dockedPlayer = el;
      }
      if (!host.hasAttribute('popover')) host.setAttribute('popover', 'manual');
      el.classList.add('vl-native-view');
      host.classList.add('vl-native-dock');
      const reopened = !host.matches(':popover-open');
      if (reopened) host.showPopover();
      if (reopened || sizeKey !== dockSizeKey) scheduleNativeLayout();
      dockSizeKey = sizeKey;
      return true;
    } catch (e) {
      refusedDock = host;
      releaseDock();
      return false;
    }
  }
  function setStageStatus(kind) {
    if (stageStatus.dataset.status === kind) return;
    stageStatus.dataset.status = kind;
    stageStatus.hidden = kind === 'ready';
    if (kind === 'ready') return;
    const [title, message] = {
      waiting: ['Ждём плеер YouTube…', 'Управление станет доступно, когда загрузится штатный плеер.'],
      missing: ['Плеер не подключился', 'Откройте обычный YouTube, чтобы увидеть сообщение сайта, или обновите страницу.'],
      layout: ['Видео можно открыть на YouTube', 'Эта версия браузера или страницы не позволяет отобразить штатный плеер в сцене VOLNA.']
    }[kind];
    stageTitle.textContent = title;
    stageMessage.textContent = message;
    stageRetryButton.hidden = kind !== 'missing';
  }
  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }
  function syncFullscreen() {
    const fullscreen = !!fullscreenElement();
    const html = document.documentElement;
    if (html.classList.contains('vl-fullscreen') === fullscreen) return;
    html.classList.toggle('vl-fullscreen', fullscreen);
    clearTimeout(afterFullscreenTimer);
    if (fullscreen) {
      releaseDock();
    } else {
      // YouTube иногда применяет свою старую геометрию уже после fullscreenchange.
      // Сначала восстанавливаем сцену, затем просим штатный плеер пересчитать видео и кнопки.
      scheduleStage();
      afterFullscreenTimer = setTimeout(scheduleNativeLayout, 280);
    }
  }
  function scheduleStage() {
    if (dead || !stage || stageFrame) return;
    stageFrame = requestAnimationFrame(() => { stageFrame = 0; syncStage(); });
  }
  function syncStage() {
    if (dead || !stage || fullscreenElement()) return;
    const route = routeInfo();
    const onWatch = route.type === 'watch' && route.id && stageSlotRef?.isConnected;
    const node = activeNative();
    const view = viewport.getBoundingClientRect();
    const footer = $('.vl-player', root).getBoundingClientRect();
    const slot = onWatch ? stageSlotRef.getBoundingClientRect() : null;
    const inline = slot && slot.width > 60 && slot.top >= view.top - 16 && slot.top + 80 < view.bottom;
    let values, mode = 'off';
    if (inline) {
      mode = 'watch';
      const top = Math.max(view.top, slot.top);
      // На небольшом экране оставляем видимыми и штатные контролы, и нижнюю панель.
      const height = Math.min(slot.height, Math.max(1, view.bottom - top - 6));
      const width = Math.min(slot.width, height * 16 / 9);
      values = [slot.left + (slot.width - width) / 2, top, width, height, 16];
    } else if (node) {
      // Мини-плеер не пересекает ни правую колонку, ни нижний ряд открытой очереди.
      const frame = (queuePanel.hidden ? root : viewport.parentElement).getBoundingClientRect();
      const right = frame.right - 18, bottom = Math.min(frame.bottom, footer.top) - 16;
      const width = Math.min(260, right - frame.left - 8, (bottom - frame.top - 8) * 16 / 9);
      if (width > 0) {
        mode = 'mini';
        const height = width * 9 / 16;
        values = [right - width, bottom - height, width, height, 12];
      }
    }
    stage.classList.toggle('off', mode === 'off');
    stage.classList.toggle('mini', mode === 'mini');
    if (slot) {
      const hint = $('.vl-slot-hint', stageSlotRef);
      if (hint) hint.hidden = inline || !node;
    }
    if (!values) { releaseDock(); return; }
    values = values.map(Math.round);
    const [left, top, width, height, radius] = values;
    Object.assign(stage.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' });
    stage.style.setProperty('--vl-stage-radius', radius + 'px');
    if (!node) { releaseDock(); setStageStatus(missingPlayer ? 'missing' : 'waiting'); }
    else setStageStatus(dockNative(node, values) ? 'ready' : 'layout');
  }
  function openCurrentWatch() {
    if (!currentId) return;
    const r = routeInfo();
    if (r.type === 'watch' && r.id === currentId && stageSlotRef?.isConnected) {
      stageSlotRef.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } else {
      state.localPage = null;
      spaGo(lastWatchHref || watchUrl(currentId));
    }
  }

  /* ============================================================
     Страницы
     ============================================================ */
  function render(r) {
    if (!viewport) return;
    if (state.plAutoStart && !(r.type === 'playlist' && r.list === state.plAutoStart)) state.plAutoStart = null;
    if (stageSlotRef && stageObserver) stageObserver.unobserve(stageSlotRef);
    stageSlotRef = null;
    clearEl(viewport);
    if (progressEl) { progressEl.classList.remove('run'); }
    if (r.type === 'watch') renderWatch(r);
    else if (r.type === 'results') renderResults(r);
    else if (r.type === 'home') renderHome(r);
    else if (r.type === 'local' && r.local === 'favorites') renderFavorites();
    else if (r.type === 'local' && r.local === 'history') renderHistory();
    else renderGeneric(r);
    scheduleStage();
    updateTransportUI();
    updateQueueBadge();
  }

  function pageHead(eyebrow, title, sub, actionEl) {
    const head = h('div.vl-page-head',
      h('div',
        h('p.vl-eyebrow', { text: eyebrow }),
        h('h1', { text: title }),
        sub ? h('p.vl-sub', { text: sub }) : null),
      actionEl || null);
    return head;
  }

  function makeCard(item) {
    if (item && item.pl) return makePlaylistCard(item);
    const durBadge = item.dur ? h('span.vl-card-dur', { text: item.dur }) : null;
    const art = h('button.vl-card-art', { type: 'button', 'aria-label': 'Смотреть: ' + (item.title || 'Видео') },
      item.thumb ? h('img', { src: item.thumb, alt: '', loading: 'lazy' }) : null,
      durBadge,
      h('span.vl-card-play', ico('vl-i-play')));
    const watched = isWatched(item.id);
    if (watched) art.append(h('span.vl-card-done', ico('vl-i-check', 'ico sm')));
    const card = h('article.vl-card' + (watched ? '.watched' : ''), { title: item.title || '' },
      art,
      h('span.vl-card-title', { text: item.title || 'Видео' }),
      h('span.vl-card-sub', { text: [item.channel, item.meta].filter(Boolean).join(' · ') || 'YouTube' }));
    bindPlayableItem(card, '.vl-card-title,.vl-card-sub', () => playFlow(item));
    return card;
  }

  function makePlaylistCard(pl) {
    const badge = h('span.vl-card-plcount', ico('vl-i-play', 'ico sm'),
      h('span', { text: pl.count ? pl.count + ' видео' : 'Плейлист' }));
    const art = h('button.vl-card-art', { type: 'button', 'aria-label': 'Открыть: ' + (pl.title || 'Плейлист') },
      pl.thumb ? h('img', { src: pl.thumb, alt: '', loading: 'lazy' }) : null,
      badge,
      h('span.vl-card-play', ico('vl-i-play')));
    const card = h('article.vl-card.vl-card-pl', { title: pl.title || 'Плейлист' },
      art,
      h('span.vl-card-title', { text: pl.title || 'Плейлист' }),
      h('span.vl-card-sub', { text: [pl.channel, 'Плейлист'].filter(Boolean).join(' · ') || 'Плейлист' }));
    bindPlayableItem(card, '.vl-card-title,.vl-card-sub', () => playPlaylist(pl));
    return card;
  }

  function emptyState(iconId, title, text, buttons) {
    return h('div.vl-empty',
      h('div.vl-empty-ico', ico(iconId)),
      h('h3', { text: title }),
      h('p', { text: text }),
      buttons || null);
  }

  function skeletons(n) {
    const wrap = h('div.vl-card-grid');
    for (let i = 0; i < n; i++) wrap.append(h('div.vl-skeleton'));
    return wrap;
  }

  /* ---------- Извлечение карточек из нативного DOM ---------- */
  /* Метаданные плейлиста из локапа (десктоп yt-lockup-view-model,
     моб. ytm-compact-playlist-renderer, ytd-playlist-renderer и т.п.) */
  function extractPlaylistMeta(el, listHint) {
    if (!el) return null;
    const la = $('a[href*="/playlist?list="]', el) || $('a[href*="list="]', el);
    const href = la ? (la.getAttribute('href') || '') : '';
    const list = listHint || listFrom(href);
    if (!list) return null;
    const tag = (el.tagName || '').toLowerCase();
    const dedicated = /^(?:ytd|ytm)-playlist-renderer$/.test(tag) ||
      /^(?:ytd|ytm)-compact-playlist-renderer$/.test(tag);
    const hasPlHref = $$('a[href*="/playlist?list="]', el).length > 0;
    const lines = (el.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const countLine = lines.some((l) => /^\d[\d\s,.]*\s*видео$/i.test(l));
    const badgeLine = lines.some((l) => /^Плейлист\b/i.test(l) && l.length < 40);
    const listPl = /list=(PL|OL|LL|UL)/.test(href) ||
      $$('a[href*="list="]', el).some((a) => /list=(PL|OL|LL|UL)/.test(a.getAttribute('href') || ''));
    if (!(dedicated || hasPlHref || ((countLine || badgeLine) && listPl))) return null;
    const watchA = $('a[href*="watch?v="]', el);
    let firstId = vidFrom(watchA ? watchA.getAttribute('href') : '') || vidFrom(href) || '';
    const tA = $('a.ytLockupMetadataViewModelTitle, a#video-title', el);
    let title = tA ? (tA.innerText || '').trim().split('\n')[0].trim() : '';
    if (!title) {
      title = lines.find((l) => !/^\d[\d\s,.]*\s*видео$/i.test(l) && !/^Плейлист\b/i.test(l) &&
        !/^Посмотреть весь/i.test(l) && !/^\d+:\d+/.test(l)) || '';
    }
    if (!title) title = 'Плейлист';
    const chA = $('a[href^="/@"], a[href^="/channel/"]', el);
    let channel = chA ? (chA.innerText || chA.textContent || '').trim().split('\n')[0].trim() : '';
    if (/^(Плейлист|Посмотреть|Видео)/i.test(channel)) channel = '';
    const img = $$('img', el).find((i) => i.src && /ytimg/.test(i.src));
    if (!firstId && img && img.src) {
      const tm = img.src.match(/\/vi(?:_webp)?\/([\w-]{11})\//); // обложка = первое видео
      if (tm) firstId = tm[1];
    }
    const cm = (el.innerText || '').match(/(\d[\d\s,.]*)\s*видео/i);
    const count = cm ? cm[1].replace(/\s+/g, '') : '';
    return {
      pl: true, list: list, firstId: firstId,
      id: firstId || ('pl:' + list),
      title: title, channel: channel,
      thumb: (img && img.src) || (firstId ? thumbFor(firstId) : ''),
      dur: '', meta: '', count: count
    };
  }

  function extractItem(el) {
    if (!el) return null;
    const anchors = $$('a[href*="watch?v="]', el);
    if (!anchors.length) {
      // ссылок на видео нет — возможно, это локап плейлиста (/playlist?list=…)
      const la0 = $('a[href*="list="]', el);
      return extractPlaylistMeta(el, la0 ? listFrom(la0.getAttribute('href')) : null);
    }
    // локап плейлиста может содержать ссылку на первое видео — распознаём раньше видео-ветки
    const seedA = $('a[href*="list="]', el);
    const plMeta = extractPlaylistMeta(el, seedA ? listFrom(seedA.getAttribute('href')) : null);
    if (plMeta) return plMeta;
    let ta = anchors.find((a) => /title/i.test(a.className)) ||
      anchors.find((a) => { const t = (a.innerText || '').trim(); return t && !/^\d+:\d+/.test(t); }) ||
      anchors.find((a) => (a.getAttribute('aria-label') || '').length > 3 && !/^\d+:\d+/.test(a.getAttribute('aria-label'))) ||
      anchors[0];
    const id = vidFrom(ta.getAttribute('href'));
    if (!id) return null;
    let title = (ta.innerText || '').trim().split('\n')[0].trim();
    if (!title || /^\d+:\d+/.test(title)) title = (ta.getAttribute('title') || ta.getAttribute('aria-label') || '').trim();
    if (!title || /^\d+:\d+/.test(title)) title = 'Видео';
    const chA = $('a[href^="/@"]', el) || $('a[href^="/channel/"]', el);
    let channel = chA ? (chA.innerText || chA.textContent || '').trim().split('\n')[0].trim() : '';
    const img = $$('img', el).find((i) => i.src && /ytimg/.test(i.src));
    const thumb = (img && img.src) || thumbFor(id);
    const durEl = $('ytd-thumbnail-overlay-time-status-renderer, ytm-thumbnail-overlay-time-status-renderer', el);
    let dur = durEl ? (durEl.innerText || '').trim() : '';
    if (!dur) {
      const dA = anchors.find((a) => /^\d+:\d+/.test((a.innerText || '').trim()));
      if (dA) dur = (dA.innerText || '').trim();
    }
    const spanMeta = $$('#metadata-line span', el).map((s) => (s.innerText || '').trim()).filter(Boolean);
    let views = spanMeta[0] || '';
    let date = spanMeta[1] || '';
    if (!views || !date) {
      const lines = (el.innerText || '').split('\n').map((s) => s.trim()).filter((l) => l && l.length <= 42);
      if (!views) views = lines.find((l) => /^[\d\s,.]+\s*(тыс|млн|K\b|M\b|просмотр|view)/i.test(l)) || '';
      if (!date) date = lines.find((l) => /^(\d+\s*(дн|год|г\.|мес|нед|ч|мин)|только что|сегодня|вчера|just (now|uploaded)|\d+ (day|year|month|week|hour|min))/i.test(l)) || '';
    }
    let meta = [views, date].filter(Boolean).join(' · ');
    // мобильный YouTube: канал·просмотры·дата склеены в одном byline через «•»
    const byl = $('ytm-badge-and-byline-renderer', el);
    if (byl) {
      const parts = (byl.innerText || '').split('•').map((s) => s.trim()).filter(Boolean);
      if (parts.length) {
        if (!channel) channel = parts[0];
        const rest = parts.slice(1).filter((p) => !/^(4K|HD|CC|NEW|Новинка)$/i.test(p));
        if (rest.length) meta = rest.join(' · ');
      }
    }
    const list = listFrom(ta.getAttribute('href')) ||
      (seedA ? listFrom(seedA.getAttribute('href')) : null) || '';
    return { id: id, title: title, channel: channel, thumb: thumb, dur: dur, meta: meta, list: list };
  }

  const CARD_ROOTS = 'ytd-video-renderer, ytd-rich-item-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer, yt-lockup-view-model, ytd-rich-lockup-view-model, ytm-video-with-context-renderer, ytm-compact-video-renderer, ytm-list-video-renderer, ytd-playlist-renderer, ytm-playlist-renderer, ytm-compact-playlist-renderer';

  function prefixRoots(prefix, list) {
    return (list || CARD_ROOTS).split(',').map((s) => prefix + ' ' + s.trim()).join(', ');
  }

  function scrapeCards(rootSel, excludeId) {
    const out = [];
    const seen = {};
    const roots = $$(rootSel || CARD_ROOTS);
    for (const el of roots) {
      // не вытаскиваем вложенные контейнеры дважды
      if (el.parentElement && el.parentElement.closest && el.parentElement.closest(rootSel || CARD_ROOTS) && el.parentElement.closest(rootSel || CARD_ROOTS) !== el) continue;
      // скрытую уходящую страницу (hidden/display:none) не собираем — иначе
      // вкладка «Плейлисты» показывала карточки главной/поиска (нужен был F5)
      try {
        if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      } catch (e) {}
      const it = extractItem(el);
      if (!it || seen[it.id]) continue;
      if (excludeId && it.id === excludeId) continue;
      seen[it.id] = 1;
      out.push(it);
    }
    return out;
  }

  /* Ждём, пока нативный YouTube отрисует достаточно карточек и поток стабилизируется */
  async function pollCards(isCurrent, minCount, getItems) {
    let best = [], stable = 0, lastLen = -1;
    for (let i = 0; i < 20; i++) {
      if (isCurrent && !isCurrent()) return null;
      let items = [];
      try { items = getItems() || []; } catch (e) {}
      if (items.length > best.length) { best = items; stable = 0; lastLen = items.length; }
      else if (items.length > 0 && items.length === lastLen) stable++;
      if (best.length >= minCount || stable >= 3) return best;
      await sleep(500);
    }
    return best;
  }

  /* ---------- Страница просмотра ---------- */
  function renderWatch(r) {
    if (!r.id) {
      // YouTube сам выбирает первый ролик, если открыли /watch?list=… без v.
      const pendingList = r.list && location.pathname === '/watch';
      const page = emptyState(pendingList ? 'vl-i-queue' : 'vl-i-info',
        pendingList ? 'Открываем плейлист…' : 'Видео не найдено',
        pendingList ? 'YouTube подбирает первое видео из списка.' : 'Проверьте адрес видео.',
        h('button.vl-btn.outline', { type: 'button', text: 'Обычный YouTube', onclick: () => showNativeMode() }));
      viewport.append(page);
      return;
    }
    const list = r.list || '';
    let index = state.qIndex;
    const matches = (it) => it?.id === r.id && (it.list || '') === list;
    if (!matches(state.queue[index])) index = state.queue.findIndex(matches);
    if (index < 0) {
      const known = state.queue.find((it) => it.id === r.id);
      const item = { id: r.id, title: '', channel: '', thumb: thumbFor(r.id), dur: '', meta: '', ...known, list };
      index = Math.min(state.qIndex + 1, state.queue.length);
      state.queue.splice(index, 0, item);
    }
    state.qIndex = index;
    const curItem = state.queue[index];
    setCur(curItem);
    saveQueue();

    const slot = h('div.vl-watch-slot',
      h('div.vl-slot-hint', { hidden: true }, ico('vl-i-music'), h('span', { text: 'Видео в мини-плеере — прокрутите вверх' })));
    stageSlotRef = slot;

    const titleEl = h('h1.vl-wm-title', { text: curItem.title || 'Загрузка…' });
    const subEl = h('div.vl-wm-sub');
    let shownSub;
    const fillSub = (item) => {
      const channel = item.channel || '', meta = item.meta || '';
      if (shownSub?.channel === channel && shownSub.meta === meta) return;
      shownSub = { channel, meta };
      clearEl(subEl);
      const bits = [];
      if (channel) bits.push(h('strong', { text: channel }));
      if (meta) bits.push(h('span', { text: meta }));
      if (!bits.length) bits.push(h('span', { text: 'YouTube' }));
      bits.forEach((b, i) => {
        if (i) subEl.append(h('span.vl-dot'));
        subEl.append(b);
      });
    };
    fillSub(curItem);

    const likeBtn = h('button.vl-btn.sm', { type: 'button' }, ico('vl-i-heart', 'ico sm'), h('span', { text: 'Нравится' }));
    const updLikeBtn = () => {
      const liked = isFav(r.id);
      clearEl(likeBtn);
      likeBtn.append(ico(liked ? 'vl-i-heart-fill' : 'vl-i-heart', 'ico sm'), h('span', { text: liked ? 'В избранном' : 'Нравится' }));
    };
    updLikeBtn();
    likeBtn.addEventListener('click', () => { toggleLike(); updLikeBtn(); });

    const shareBtn = h('button.vl-btn.sm.outline', { type: 'button' }, ico('vl-i-arrow-ur', 'ico sm'), h('span', { text: 'Поделиться' }));
    shareBtn.addEventListener('click', () => {
      const url = location.origin + watchUrl(r.id);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(() => toast('Ссылка скопирована', 'vl-i-check')).catch(() => toast(url, 'vl-i-info'));
      } else toast(url, 'vl-i-info');
    });

    const openBtn = h('button.vl-btn.sm.ghost', { type: 'button', onclick: () => showNativeMode() },
      ico('vl-i-external', 'ico sm'), h('span', { text: 'Обычный YouTube' }));

    const meta = h('div.vl-watch-meta',
      h('div', titleEl, subEl),
      h('div.vl-wm-actions', likeBtn, shareBtn, openBtn));

    const description = makeWatchDescription();
    const nextGrid = h('div.vl-card-grid');
    const nextSection = h('section.vl-section',
      h('div.vl-section-head',
        h('h2', ico('vl-i-queue', 'ico sm'), 'Далее в очереди'),
        h('span.vl-note', { id: 'vlNextNote', text: '' })),
      nextGrid);

    const page = h('div.vl-page', slot, meta, description.panel, nextSection);
    viewport.append(page);
    if (stageObserver) stageObserver.observe(slot);
    const stillHere = () => !dead && page.isConnected && routeInfo().key === r.key;

    renderNextSectionTo(nextGrid);
    ensurePlayer(r.id);
    scheduleStage();

    // Каждый опрос связан с конкретным рендером, а не просто с ID ролика.
    watchMetaTask(r.id, stillHere, titleEl, fillSub, description.update);
    if (list) watchPlaylistTask(r.id, list, stillHere);
    else watchRelatedTask(r.id, stillHere, nextGrid);
  }

  function flexyMatches(id) {
    const flexy = $('ytd-watch-flexy[video-id], ytm-watch[video-id]');
    if (flexy) return flexy.getAttribute('video-id') === id;
    return nativeId(activeNative()) === id;
  }

  function makeWatchDescription() {
    let full = '', preview = '', expanded = false;
    const text = h('div.vl-watch-desc-text', { id: 'vlWatchDescription' });
    const toggle = h('button.vl-watch-desc-toggle', {
      type: 'button', 'aria-controls': 'vlWatchDescription', 'aria-expanded': 'false', hidden: true,
      onclick: () => { expanded = !expanded; paint(); }
    });
    const panel = h('section.vl-watch-desc', { 'aria-label': 'Описание видео', hidden: true }, text, toggle);
    function paint() {
      const value = expanded ? full : preview;
      if (text.textContent !== value) text.textContent = value;
      panel.hidden = !full;
      toggle.hidden = preview === full;
      toggle.textContent = expanded ? 'Свернуть описание' : 'Показать полностью';
      toggle.setAttribute('aria-expanded', String(expanded));
    }
    return { panel, update(value) {
      if (full === value) return;
      full = value;
      const head = Array.from(full.split('\n').slice(0, 4).join('\n')).slice(0, 240).join('').trimEnd();
      preview = head === full ? full : head + '…';
      paint();
    } };
  }

  function readWatchDescription(node, id) {
    // Это уже полученные YouTube метаданные текущего ролика, без отдельных запросов.
    const details = !isAd(node) ? nativeCall(node, 'getPlayerResponse')?.videoDetails : null;
    if (details?.videoId === id && typeof details.shortDescription === 'string') {
      return { text: details.shortDescription.replace(/\r\n?/g, '\n').trim(), complete: true };
    }
    const full = $('#description-text, #description-inline-expander #expanded yt-attributed-string, ytm-crawler-description');
    const snippet = $('#description-inline-expander #snippet');
    const raw = full?.textContent.trim() || snippet?.innerText.trim();
    return raw ? { text: raw.replace(/\r\n?/g, '\n'), complete: !!full && !!full.textContent.trim() } : null;
  }

  async function watchMetaTask(id, stillHere, titleEl, fillSub, updateDescription) {
    for (let attempt = 0; attempt < 30; attempt++) {
      if (!stillHere()) return;
      if (flexyMatches(id)) {
        const node = activeNative();
        const data = !isAd(node) ? nativeData(node) : null;
        const tEl = $('ytd-watch-metadata h1 yt-formatted-string') || $('h1 yt-formatted-string');
        let title = typeof data?.title === 'string' && data.title ? data.title : tEl?.textContent.trim() || '';
        if (!title && !document.querySelector('ytd-watch-metadata')) {
          // мобильный YouTube: заголовок может лежать в shadow DOM метаданных
          try {
            const svm = document.querySelector('yt-video-metadata-view-model');
            const sr = svm && svm.shadowRoot;
            const sh = sr && (sr.querySelector('h1') || sr.querySelector('[class*="title" i]'));
            if (sh) title = (sh.textContent || '').trim();
          } catch (e) {}
        }
        const ownerEl = $('ytd-video-owner-renderer') || $('#owner');
        let channel = typeof data?.author === 'string' ? data.author : '';
        if (!channel && ownerEl) {
          const cn = $('#channel-name', ownerEl) || $('ytd-channel-name', ownerEl);
          const raw = cn ? (cn.innerText || cn.textContent || '') : (ownerEl.innerText || '');
          channel = raw.split('\n').map((s) => s.trim()).filter(Boolean)[0] || '';
        }
        const infoParts = $$('#info-strings yt-formatted-string, ytd-watch-info-text yt-formatted-string')
          .map((s) => s.textContent.trim()).filter((v, i, arr) => v && arr.indexOf(v) === i);
        let meta = infoParts.join(' · ').replace(/\s*#\S+/g, ' ');
        // убираем дубликат даты (вторая строка часто повторяет её)
        meta = meta.replace(/(\b\d{1,2}\s+\S{2,12}\s+\d{4}\s*г\.)[\s\S]*?\1/g, '$1');
        meta = meta.replace(/\s+/g, ' ').replace(/\s*·\s*$/, '').trim();
        const description = readWatchDescription(node, id);

        if (title) {
          if (titleEl.textContent !== title) titleEl.textContent = title;
          if (state.cur?.id === id) {
            const item = state.cur;
            const changed = item.title !== title || (channel && channel !== item.channel) ||
              (meta && meta !== item.meta);
            if (changed) {
              item.title = title;
              if (channel) item.channel = channel;
              if (meta) item.meta = meta;
              updateNP(item);
              saveQueue();
              if (watchedThisTrack) {
                const entry = state.hist.find((it) => it.id === id);
                if (entry && (entry.title !== item.title || entry.channel !== item.channel)) {
                  entry.title = item.title; entry.channel = item.channel;
                  LS.setJson('history', state.hist);
                }
              }
            }
          }
        }
        if (channel || meta) fillSub({ channel: channel, meta: meta });
        if (description) {
          updateDescription(description.text);
          if (description.complete && title) { renderQueuePanel(); return; }
        }
        // описание ещё рендерится — продолжаем опрос
      }
      await sleep(500);
    }
    if (stillHere()) renderQueuePanel();
  }

  /* ---------- Панель плейлиста (нативная) → наша очередь ---------- */
  function scrapePlaylistPanel(list) {
    const panel = $('ytd-playlist-panel-renderer, ytm-playlist-panel-renderer');
    if (!panel || (panel.hasAttribute('playlist-id') && panel.getAttribute('playlist-id') !== list)) return null;
    const roots = Array.prototype.slice.call(
      panel.querySelectorAll('ytd-playlist-panel-video-renderer, ytm-playlist-panel-video-renderer'));
    if (!roots.length) return null;
    const out = [], seen = new Set();
    let confirmed = panel.getAttribute('playlist-id') === list;
    for (const el of roots) {
      const a = $('a[href*="watch?v="]', el);
      const href = a?.getAttribute('href') || '';
      const id = vidFrom(href), itemList = href && listFrom(href);
      if (!id || (itemList && itemList !== list)) continue;
      if (itemList === list) confirmed = true;
      if (seen.has(id)) continue;
      seen.add(id);
      const lines = (el.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean);
      let title = '';
      const tEl = el.querySelector('#video-title');
      if (tEl) title = (tEl.innerText || '').trim();
      if (!title) {
        title = lines.find((l) => !/^\d+:\d+(:\d+)?$/.test(l) &&
          !/^\d[\d\s,.]*\s*(видео|просмотр)/i.test(l) &&
          !/^(Добавить|Смотреть позже|Открыть)/.test(l)) || '';
      }
      const dur = lines.find((l) => /^\d+:\d+(:\d+)?$/.test(l)) || '';
      let channel = '';
      const tIdx = lines.indexOf(title);
      if (tIdx >= 0 && lines[tIdx + 1]) channel = lines[tIdx + 1];
      if (/просмотр|тыс\.|млн|\d+\s*(дн|нед|мес|год|ч|мин)/i.test(channel)) channel = '';
      const img = el.querySelector('img');
      out.push({
        id: id, title: title || 'Видео', channel: channel,
        thumb: (img && img.src) || thumbFor(id), dur: dur, meta: '',
        list: list
      });
    }
    return confirmed && out.length ? out : null;
  }

  async function watchPlaylistTask(id, list, stillHere) {
    let items = null;
    for (let i = 0; i < 24; i++) {
      if (!stillHere()) return;
      items = scrapePlaylistPanel(list);
      if (items?.length && items.some((it) => it.id === id)) break;
      await sleep(500);
    }
    if (!stillHere() || !items?.length) return;
    const curIdx = items.findIndex((x) => x.id === id);
    if (curIdx < 0) return;
    const same = items.length === state.queue.length &&
      items.every((x, k) => state.queue[k]?.id === x.id && state.queue[k].list === list);
    state.qIndex = curIdx;
    if (!same) {
      items[curIdx] = { ...items[curIdx], ...state.cur, list };
      state.queue = items;
      setCur(items[curIdx]);
      toast('Плейлист · ' + items.length + ' видео', 'vl-i-queue');
    }
    saveQueue();
    renderNextSection();
  }

  async function watchRelatedTask(id, stillHere, grid) {
    for (let attempt = 0; attempt < 24; attempt++) {
      if (!stillHere()) return;
      if (flexyMatches(id)) {
        const items = scrapeCards(prefixRoots('#related', CARD_ROOTS) + ', ' + prefixRoots('#panels', CARD_ROOTS) + ', ' + prefixRoots('.watch-content', CARD_ROOTS), id);
        let added = false;
        const seen = {};
        for (const x of state.queue) seen[x.id] = 1;
        for (const it of items) {
          if (!seen[it.id] && state.queue.length < 60) { state.queue.push(it); seen[it.id] = 1; added = true; }
        }
        if (added) { saveQueue(); renderQueuePanel(); renderNextSectionTo(grid); }
        if (items.length && attempt >= 5) { renderNextSectionTo(grid); updateNextNote(); return; }
      }
      await sleep(600);
    }
    if (stillHere()) renderNextSectionTo(grid);
  }

  function updateNextNote() {
    const note = document.getElementById('vlNextNote');
    if (note) {
      const n = Math.max(0, state.queue.length - state.qIndex - 1);
      note.textContent = n ? n + ' в очереди' : '';
    }
  }

  function renderNextSection() {
    if (routeInfo().type !== 'watch') return;
    const grid = $('.vl-page .vl-card-grid', viewport);
    if (grid) renderNextSectionTo(grid);
    updateNextNote();
    renderQueuePanel();
  }

  function renderNextSectionTo(grid) {
    if (!grid) return;
    clearEl(grid);
    const tail = state.queue.slice(state.qIndex + 1, state.qIndex + 13);
    if (!tail.length) {
      grid.append(h('div.vl-empty', { style: 'grid-column:1/-1;padding:26px 10px' },
        h('p', { text: 'Очередь пуста — выберите видео в поиске или рекомендациях.' })));
    } else {
      for (const it of tail) grid.append(makeCard(it));
    }
    updateNextNote();
  }

  /* ---------- Поиск ---------- */
  async function renderResults(r) {
    searchInput.value = r.query || '';
    document.title = (r.query || 'Поиск') + ' — поиск · VOLNA';
    const grid = h('div.vl-card-grid');
    const skelWrap = skeletons(8);
    const page = h('div.vl-page',
      pageHead('Поиск', r.query || 'Поиск', 'Результаты с YouTube'),
      skelWrap, grid);
    viewport.append(page);

    const items = await pollCards(
      () => !dead && page.isConnected && routeInfo().key === r.key,
      10,
      () => scrapeCards());
    if (dead || !page.isConnected || routeInfo().key !== r.key) return;
    if (skelWrap) skelWrap.remove();
    if (items && items.length) {
      clearEl(grid);
      items.forEach((it) => grid.append(makeCard(it)));
      const sub = $('.vl-page .vl-sub', viewport);
      if (sub) sub.textContent = items.length + ' видео · нажмите, чтобы слушать в VOLNA';
    } else {
      grid.append(emptyState('vl-i-search', 'Ничего не найдено',
        'YouTube не вернул результаты (возможно, срабатывает защита от ботов). Попробуйте обновить страницу.',
        h('button.vl-btn.outline', { type: 'button', text: 'Обновить', onclick: () => location.reload() })));
    }
  }

  /* ---------- Главная ---------- */
  function greeting() {
    const hh = new Date().getHours();
    if (hh < 5) return 'Доброй ночи';
    if (hh < 12) return 'Доброе утро';
    if (hh < 18) return 'Добрый день';
    return 'Добрый вечер';
  }

  async function renderHome() {
    document.title = 'VOLNA · плеер для YouTube';
    const hero = h('div.vl-hero',
      h('div.vl-hero-copy',
        h('p.vl-eyebrow', { text: greeting() }),
        h('h1.vl-display', 'Музыка и видео,', h('br'), h('span', 'звучат как вы.')),
        h('p.vl-lead', { text: 'Ищите клипы, альбомы и подкасты на YouTube, слушайте их в плеере VOLNA с очередью, избранным и историей — без родного интерфейса YouTube.' }),
        h('div.vl-hero-actions',
          h('button.vl-btn.primary.lg', { type: 'button', onclick: () => { searchInput.focus(); searchInput.select(); } },
            ico('vl-i-search'), 'Найти видео'),
          h('button.vl-btn.outline.lg', { type: 'button', id: 'vlHeroShuffle', onclick: heroShuffle },
            ico('vl-i-shuffle'), 'Слушать вперемешку'))),
      h('div.vl-hero-art',
        h('div.vl-vinyl' + (isPlaying() ? '' : '.paused'),
          h('span.vl-vinyl-disc'), h('span.vl-vinyl-label', { text: 'VOLNA' }), h('span.vl-vinyl-hole'))));

    const chips = h('div.vl-mood-row');
    const chipData = [
      ['Музыка', 'музыка'], ['Плейлисты', 'музыкальные плейлисты'], ['Альбомы', 'музыка альбомы'],
      ['Ремиксы', 'ремиксы музыка'], ['Подкасты', 'подкасты'], ['Концерты', 'концерты живые']
    ];
    for (const [label, q] of chipData) {
      const c = h('button.vl-chip', { type: 'button' }, h('span.dot'), h('span', { text: label }));
      c.addEventListener('click', () => { state.localPage = null; spaGo('/results?search_query=' + encodeURIComponent(q)); });
      chips.append(c);
    }

    const grid = h('div.vl-card-grid');
    const skelWrap = skeletons(8);
    const page = h('div.vl-page', hero,
      h('section.vl-section',
        h('div.vl-section-head', h('h2', ico('vl-i-star', 'ico sm'), 'Рекомендации'), h('span.vl-note', { text: 'с главной YouTube' })),
        skelWrap, grid),
      h('section.vl-section',
        h('div.vl-section-head', h('h2', ico('vl-i-search', 'ico sm'), 'Быстрый поиск')),
        chips));
    viewport.append(page);

    const items = await pollCards(
      () => !dead && page.isConnected && routeInfo().type === 'home',
      8,
      () => scrapeCards());
    if (dead || !page.isConnected || routeInfo().type !== 'home') return;
    skelWrap.remove();
    if (items && items.length) {
      clearEl(grid);
      items.slice(0, 24).forEach((it) => grid.append(makeCard(it)));
      homeItems = items;
    } else {
      grid.append(emptyState('vl-i-info', 'Рекомендации пока не загрузились',
        'Нативная лента YouTube не отрисовалась. Воспользуйтесь поиском сверху.',
        h('button.vl-btn.outline', { type: 'button', text: 'Обычный YouTube', onclick: () => showNativeMode() })));
    }
  }

  let homeItems = [];
  function heroShuffle() {
    const pool = homeItems.length ? homeItems : scrapeCards();
    if (!pool.length) { toast('Пока нечего перемешивать — сделайте поиск', 'vl-i-shuffle'); searchInput.focus(); return; }
    const pick = pool[Math.floor(Math.random() * pool.length)];
    playFlow(pick);
  }

  /* ---------- Избранное / История ---------- */
  function makeRow(item, index, opts) {
    opts = opts || {};
    const num = h('span.vl-tr-num', { text: opts.num != null ? String(opts.num) : '' });
    const art = h('span.vl-tr-art', item.thumb ? h('img', { src: item.thumb, alt: '' }) : null);
    const row = h('div.vl-row',
      num, art,
      h('span.vl-tr-main',
        h('span.vl-tr-title', { text: item.title || 'Видео' }),
        h('span.vl-tr-artist', { text: item.channel || 'YouTube' })),
      h('span.vl-tr-meta', { text: opts.meta || '' }),
      h('span.vl-tr-actions'));
    const actions = $('.vl-tr-actions', row);
    const playB = h('button.vl-icon-btn', { type: 'button', title: 'Слушать' }, ico('vl-i-play', 'ico sm'));
    playB.addEventListener('click', (e) => { e.stopPropagation(); playFlow(item); });
    actions.append(playB);
    if (opts.removable) {
      const rm = h('button.vl-icon-btn', { type: 'button', title: 'Убрать' }, ico('vl-i-trash', 'ico sm'));
      rm.addEventListener('click', (e) => { e.stopPropagation(); opts.onRemove(); });
      actions.append(rm);
    }
    bindPlayableItem(row, '.vl-tr-main,.vl-tr-meta', () => playFlow(item));
    if (state.cur && state.cur.id === item.id) row.classList.add('playing');
    return row;
  }

  function renderFavorites() {
    document.title = 'Избранное · VOLNA';
    const page = h('div.vl-page');
    page.append(pageHead('Моя музыка', 'Избранное',
      state.favorites.length ? state.favorites.length + ' видео' : 'Сохраняйте видео сердечком в плеере'));
    if (!state.favorites.length) {
      page.append(emptyState('vl-i-heart', 'Здесь пока пусто',
        'Нажимайте ♥ на видео в плеере — они останутся в избранном.',
        h('button.vl-btn.primary', { type: 'button', text: 'Найти видео', onclick: () => { state.localPage = null; spaGo('/'); } })));
    } else {
      const list = h('div.vl-tracklist');
      state.favorites.forEach((it, i) => list.append(makeRow(it, i, {
        num: i + 1, removable: true,
        meta: it.at ? new Date(it.at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) : '',
        onRemove: () => {
          state.favorites = state.favorites.filter((f) => f.id !== it.id);
          LS.setJson('favorites', state.favorites);
          updateFavBadge(); updateLikeUI();
          render({ type: 'local', local: 'favorites', key: 'local:favorites' });
        }
      })));
      page.append(list);
    }
    viewport.append(page);
  }

  function renderHistory() {
    document.title = 'История · VOLNA';
    const page = h('div.vl-page');
    page.append(pageHead('Хроника', 'История',
      state.hist.length ? state.hist.length + ' прослушиваний' : 'Всё, что звучало'));
    if (!state.hist.length) {
      page.append(emptyState('vl-i-clock', 'История пуста', 'Здесь появятся просмотренные в VOLNA видео.', null));
    } else {
      const list = h('div.vl-tracklist');
      state.hist.forEach((it, i) => list.append(makeRow(it, i, {
        num: i + 1,
        meta: it.at ? new Date(it.at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) : ''
      })));
      page.append(list);
    }
    viewport.append(page);
  }

  /* ---------- Прочие нативные страницы ---------- */
  function humanPath(p) {
    let decoded = p;
    try { decoded = decodeURIComponent(p); } catch (e) {}
    const map = {
      '/feed/subscriptions': ['Подписки', 'Новые видео от каналов, на которые вы подписаны'],
      '/feed/history': ['История просмотров', 'История YouTube'],
      '/feed/playlists': ['Плейлисты', 'Ваши плейлисты на YouTube'],
      '/feed/trending': ['В тренде', 'Сейчас смотрят на YouTube'],
      '/feed/library': ['Библиотека', 'Материалы на YouTube']
    };
    if (map[p]) return map[p];
    if (p.indexOf('/@') === 0 || p.indexOf('/channel/') === 0) {
      if (/\/playlists$/.test(p)) return ['Плейлисты', 'Плейлисты канала на YouTube'];
      return ['Канал', decoded];
    }
    if (p.indexOf('/playlist') === 0) return ['Плейлист', 'С YouTube'];
    const clean = decoded.replace(/^\//, '').replace(/[-_]+/g, ' ').trim();
    return [clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : 'YouTube', 'Раздел YouTube'];
  }

  async function renderGeneric(r) {
    const p = r.path || location.pathname;
    const [title, sub] = humanPath(p);
    document.title = title + ' · VOLNA';
    const grid = h('div.vl-card-grid');
    const skelWrap = skeletons(8);
    const page = h('div.vl-page',
      pageHead('YouTube', title, sub,
        h('button.vl-btn.outline', { type: 'button', onclick: () => showNativeMode() }, ico('vl-i-external', 'ico sm'), 'Обычный YouTube')),
      skelWrap, grid);
    viewport.append(page);

    const stillHere = () => !dead && page.isConnected && routeInfo().key === r.key;
    const items = await pollCards(stillHere, 8, () => scrapeCards());
    if (!stillHere()) return;
    skelWrap.remove();
    if (items && items.length) {
      clearEl(grid);
      items.slice(0, 30).forEach((it) => grid.append(makeCard(it)));
      // пришли с карточки плейлиста без первого видео — запускаем сразу
      if (state.plAutoStart && r.type === 'playlist' && r.list === state.plAutoStart) {
        state.plAutoStart = null;
        const first = items.find((x) => x && !x.pl && x.id);
        if (first && stillHere()) playFlow({ ...first, list: r.list });
      }
    } else {
      grid.append(emptyState('vl-i-info', 'Не удалось загрузить раздел',
      'YouTube не отрисовал контент (возможно, защита от ботов или страница требует входа).',
      h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;justify-content:center' },
        h('button.vl-btn.outline', { type: 'button', text: 'Обычный YouTube', onclick: () => showNativeMode() }),
        h('button.vl-btn.primary', { type: 'button', text: 'На главную', onclick: () => { state.localPage = null; spaGo('/'); } }))));
    }
  }

  /* ============================================================
     Обычный YouTube в этой вкладке. Снимаем только оболочку: не запускаем видео,
     не размьючиваем его и не меняем позицию при выходе.
     ============================================================ */
  function showNativeMode(remember = true) {
    if (dead) return;
    if (remember) SS.set('bypass', '1');
    dead = true;
    listening.abort();
    clearInterval(tickTimer);
    clearInterval(routerTimer);
    cancelNavFallback();
    cancelEnd();
    if (stageFrame) cancelAnimationFrame(stageFrame);
    if (nativeLayoutFrame) cancelAnimationFrame(nativeLayoutFrame);
    clearTimeout(afterFullscreenTimer);
    if (stageObserver) stageObserver.disconnect();
    const wasDocked = !!docked;
    releaseDock();
    root?.remove();
    document.getElementById('vl-pre-style')?.remove();
    document.documentElement.classList.remove('vl-pre', 'vl-active', 'vl-fullscreen');
    if (wasDocked) requestAnimationFrame(notifyNativeResize);
    if (/\s· VOLNA$/.test(document.title) || /^VOLNA\s·/.test(document.title)) {
      const title = state.cur?.id === curVideoId() ? state.cur.title : '';
      document.title = title ? title + ' - YouTube' : /VOLNA/.test(bootTitle) ? 'YouTube' : bootTitle || 'YouTube';
    }
    if (remember) earlyPill('return');
  }

  /* ============================================================
     Клавиатура
     ============================================================ */
  function isEditable(t) {
    if (!t) return false;
    const tag = (t.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
  }

  function keyHandler(e) {
    if (e.isComposing || fullscreenElement()) return;
    const target = e.target;
    // Штатным контролам оставляем их собственные горячие клавиши.
    if (target !== document.body && target !== document.documentElement && !root.contains(target)) return;
    if (isEditable(target)) { if (e.key === 'Escape') target.blur(); return; }
    const k = e.key;
    const key = k.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if ((ctrl && (key === 'k' || key === 'л')) || (!ctrl && !e.altKey && k === '/')) {
      stop(); searchInput.focus(); searchInput.select(); return;
    }
    if (ctrl || e.altKey || (target.closest?.('button, a') && k === ' ') || hasTextSelection(root)) return;
    if (k === 'Escape' && !queuePanel.hidden) { stop(); toggleQueue(false); return; }
    if (k === ' ' || key === 'k' || key === 'л') { stop(); if (!e.repeat) togglePlay(); return; }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(k)) {
      const backward = k === 'ArrowLeft' || k === 'ArrowDown';
      const edge = k === 'Home' || k === 'End';
      if (target === volRange || (!edge && target !== seekRange && (k === 'ArrowUp' || k === 'ArrowDown'))) {
        stop(); setVolume(edge ? Number(k === 'End') : state.volume + (backward ? -0.05 : 0.05)); return;
      }
      if (edge && target !== seekRange) return;
      stop();
      if (e.shiftKey && target !== seekRange && !e.repeat) {
        if (backward) prevTrack(); else nextTrack(false);
        return;
      }
      if (e.shiftKey && target !== seekRange) return;
      const t = nativeCall(activeNative(), 'getCurrentTime');
      if (edge) seekTo(k === 'End' ? getDuration() : 0);
      else if (Number.isFinite(t)) seekTo(t + (backward ? -5 : 5));
      return;
    }
    if (key === 'm' || key === 'ь') { stop(); if (!e.repeat) toggleMute(); }
    else if (key === 'l' || key === 'д') { stop(); if (!e.repeat) toggleLike(); }
    else if (key === 'q' || key === 'й') { stop(); if (!e.repeat) toggleQueue(); }
  }

  /* ============================================================
     Запуск и жизненный цикл
     ============================================================ */
  function start() {
    try {
      buildShell();
      document.documentElement.classList.remove('vl-pre');
      document.documentElement.classList.add('vl-active');
      applyChrome();

      const options = { capture: true, signal: listening.signal };
      document.addEventListener('yt-navigate-start', () => {
        navSeq++;
        cancelEnd();
        progressEl.classList.add('run');
      }, options);
      document.addEventListener('yt-navigate-finish', () => {
        progressEl.classList.remove('run');
        setTimeout(() => onNav(true), 0);
      }, options);
      document.addEventListener('yt-page-data-updated', () => setTimeout(() => onNav(true), 0), options);
      window.addEventListener('popstate', () => setTimeout(() => onNav(), 0), { signal: listening.signal });
      routerTimer = setInterval(() => { if (location.href !== lastHref) onNav(); }, 250);
      onNav();
      if (dead) return;
      trustedSeq = navSeq;
      renderQueuePanel();
      updateQueueBadge();
      tickTimer = setInterval(refreshNative, 250);
    } catch (e) {
      console.warn('[VOLNA] Не удалось запустить оболочку:', e);
      showNativeMode();
    }
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
