// 极小的 DOM 工具：h() 建节点、弹层、提示。
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'disabled' || k === 'checked') el[k] = !!v;
      else el.setAttribute(k, v);
    }
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const app = () => document.getElementById('app');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const money = (n) => (n < 0 ? '−' : '') + '¥' + Math.abs(Math.round(n)).toLocaleString('en-US');
export const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(Math.round(n)).toLocaleString('en-US');
export const r1 = (n) => (Math.round(n * 10) / 10).toString();

export function setScreen(node) {
  const root = app();
  // 保留弹层以外的内容全部替换
  root.querySelectorAll(':scope > .screen, :scope > .spinner').forEach((n) => n.remove());
  root.insertBefore(node, root.firstChild);
  return node;
}

export function toast(text, ms = 2200) {
  const t = h('div', { class: 'toast' }, text);
  t.style.animationDuration = ms + 'ms';
  app().appendChild(t);
  setTimeout(() => t.remove(), ms + 50);
}

// 底部弹层。build(body, api) 负责填内容；api.refresh() 重建，api.close() 关闭。
export function openSheet(title, build, opts = {}) {
  const mask = h('div', { class: 'sheet-mask' });
  const body = h('div', { class: 'sh-b' });
  const titleEl = h('span', null, title);
  const sheet = h('div', { class: 'sheet' }, h('div', { class: 'sh-h' }, titleEl, h('button', { onclick: () => api.close(), 'aria-label': '关闭' }, '✕')), body);
  const api = {
    body,
    setTitle(t) { titleEl.textContent = t; },
    close() { mask.remove(); sheet.remove(); if (opts.onClose) opts.onClose(); },
    refresh() { const y = body.scrollTop; body.innerHTML = ''; build(body, api); body.scrollTop = y; },
  };
  mask.addEventListener('click', () => api.close());
  app().appendChild(mask); app().appendChild(sheet);
  build(body, api);
  return api;
}
export function closeAllSheets() { app().querySelectorAll('.sheet, .sheet-mask').forEach((n) => n.remove()); }

export function confirmSheet(title, text, okLabel, onOk, cancelLabel = '再想想') {
  openSheet(title, (body, api) => {
    body.appendChild(h('div', { class: 'card' }, typeof text === 'string' ? h('div', null, text) : text));
    body.appendChild(h('div', { class: 'btnrow' },
      h('button', { class: 'btn paper', onclick: () => api.close() }, cancelLabel),
      h('button', { class: 'btn', onclick: () => { api.close(); onOk(); } }, okLabel)));
  });
}

export function badge(src) {
  return src === 'ai' ? h('span', { class: 'chip ai', title: '这段话由真实大模型生成' }, '🤖 AI') : h('span', { class: 'chip local', title: '本地规则模拟，不是大模型' }, '⚙️ 本地模拟');
}
