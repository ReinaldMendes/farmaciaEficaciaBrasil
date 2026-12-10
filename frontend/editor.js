/* Edição direta dos textos do site — só carrega para o admin (token vindo do painel). */
(() => {
  'use strict';
  const TK = () => { try { return sessionStorage.getItem('eb_edit'); } catch (e) { return null; } };
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const API_BASE = (() => { try { const x = sessionStorage.getItem('eb_edit_api'); if (x !== null && x !== '') return x.replace(/\/$/, ''); } catch (e) {} return (typeof API !== 'undefined' ? API : '') || ''; })();
  const KEYS_CFG = new Set(['about.title', 'about.body']);
  let defs = {}, cur = null, bar = null, mini = null, toastT;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rawOf = (el) => el.innerHTML.replace(/<br\s*\/?>/gi, '\n').replace(/<em>([\s\S]*?)<\/em>/gi, '*$1*').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+\n\s*/g, '\n').replace(/[ \t]+/g, ' ').trim();
  const html = (key, v) => key === 'about.body' ? v.split(/\n{2,}/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('') : esc(v).replace(/\n/g, '<br>').replace(/\*([^*\n]+)\*/g, '<em>$1</em>');

  function say(msg, bad) {
    let t = $('#edToast'); if (!t) { t = document.createElement('div'); t.id = 'edToast'; document.body.appendChild(t); }
    t.textContent = msg; t.className = 'on' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => t.className = '', 2400);
  }
  async function put(key, value) {
    const r = await fetch(API_BASE + '/api/admin/texts', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TK() }, body: JSON.stringify({ key, value }) });
    if (r.status === 401) { try { sessionStorage.removeItem('eb_edit'); } catch (e) {} throw new Error('Sessão expirada. Abra de novo pelo painel (Editar textos no site).'); }
    if (!r.ok) throw new Error(r.status === 404 ? 'O servidor ainda não tem a versão nova (erro 404). Atualize o back-end no Railway.' : 'Não foi possível salvar (erro ' + r.status + ').');
  }

  function finish(el, save) {
    const key = el.dataset.edit, before = el._before; el.contentEditable = 'false'; el.classList.remove('ed-editing'); document.body.classList.remove('ed-busy'); mini && (mini.hidden = true); cur = null;
    if (!save) { el.innerHTML = el._beforeHtml; return; }
    const v = el.innerText.replace(/ /g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (!v || v === before) { el.innerHTML = el._beforeHtml; if (!v) say('O texto não pode ficar vazio.', true); return; }
    el.innerHTML = html(key, v); el.dataset.raw = v;
    put(key, v === defs[key] ? '' : v).then(() => say('Salvo ✓')).catch(e => { say(e.name === 'TypeError' ? 'Sem conexão com a API (' + (API_BASE || location.origin) + ').' : e.message, true); el.innerHTML = el._beforeHtml; });
  }
  function begin(el) {
    if (cur === el) return; if (cur) finish(cur, true);
    cur = el; const key = el.dataset.edit;
    el._beforeHtml = el.innerHTML; el._before = key === 'about.body' || key === 'about.title' ? (el.dataset.raw ?? rawOf(el)) : rawOf(el);
    el.textContent = el._before; el.classList.add('ed-editing'); document.body.classList.add('ed-busy');
    try { el.contentEditable = 'plaintext-only'; } catch (x) {} if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
    el.focus(); const sel = getSelection(), rg = document.createRange(); rg.selectNodeContents(el); rg.collapse(false); sel.removeAllRanges(); sel.addRange(rg);
    placeMini(el);
  }
  function placeMini(el) {
    const r = el.getBoundingClientRect(), key = el.dataset.edit, canReset = !KEYS_CFG.has(key) && defs[key] !== undefined;
    mini.querySelector('[data-reset]').hidden = !canReset; mini.hidden = false;
    mini.style.left = Math.max(8, Math.min(innerWidth - mini.offsetWidth - 8, r.left)) + 'px';
    mini.style.top = Math.max(8, (r.top < 70 ? r.bottom + 8 : r.top - mini.offsetHeight - 8)) + 'px';
    mini.querySelector('small').textContent = /\*/.test(el._before) || key.endsWith('title') ? 'Use *asteriscos* para destacar em dourado' : 'Enter = nova linha';
  }

  async function start() {
    // verificação do login: só avisa (não bloqueia) e diz o motivo exato
    try {
      const r = await fetch(API_BASE + '/api/admin/me', { headers: { Authorization: 'Bearer ' + TK() }, cache: 'no-store' });
      if (r.status === 401) { say('Sessão do painel expirada. Entre de novo no painel e clique em “Editar textos no site”.', true); document.getElementById('edToast').style.cssText = 'bottom:20px;max-width:90vw;text-align:center;border-radius:14px'; try { sessionStorage.removeItem('eb_edit'); } catch (x) {} return; }
      if (!r.ok) { say('Atenção: a API respondeu erro ' + r.status + ' em ' + (API_BASE || location.origin) + '. A edição pode não salvar.', true); }
    } catch (e) { say('Atenção: sem conexão com a API (' + (API_BASE || location.origin) + '). A edição pode não salvar.', true); }
    try {   // textos originais (sem edições) para o botão "restaurar"
      const t = await (await fetch('/index.html?orig=1')).text(), d = new DOMParser().parseFromString(t, 'text/html');
      $$('[data-edit]', d).forEach(e => { if (!KEYS_CFG.has(e.dataset.edit)) defs[e.dataset.edit] = rawOf(e); });
    } catch (e) {}
    try {   // sempre parte do texto mais recente (a página pode ter vindo de cache)
      const c = await (await fetch(API_BASE + '/api/public/config', { cache: 'no-store' })).json();
      const t = $('#aboutTitle'), b = $('#aboutBody');
      if (t && c.about_title) { t.textContent = c.about_title; t.dataset.raw = c.about_title; }
      if (b) { b.dataset.raw = c.about || ''; b.innerHTML = html('about.body', c.about || ''); }
      Object.entries(c.texts || {}).forEach(([k, v]) => { const el = $(`[data-edit="${k}"]`); if (el && !KEYS_CFG.has(k)) el.innerHTML = html(k, v); });
    } catch (e) {}
    document.body.classList.add('ed-mode');
    bar = document.createElement('div'); bar.id = 'edBar';
    bar.innerHTML = '<b>✏️ Modo de edição</b><span>Clique em qualquer texto com contorno dourado, altere e clique fora: salva sozinho.</span><a href="/admin/#/painel">Painel</a><button type="button" id="edExit">Sair da edição</button>';
    document.body.appendChild(bar);
    mini = document.createElement('div'); mini.id = 'edMini'; mini.hidden = true;
    mini.innerHTML = '<small></small><button type="button" data-reset>↺ Restaurar original</button><button type="button" data-ok>Pronto</button>'; document.body.appendChild(mini);
    $('#edExit').onclick = () => { if (cur) finish(cur, true); try { sessionStorage.removeItem('eb_edit'); } catch (e) {} setTimeout(() => location.reload(), 350); };
    mini.addEventListener('mousedown', e => e.preventDefault());
    mini.querySelector('[data-ok]').onclick = () => cur && finish(cur, true);
    mini.querySelector('[data-reset]').onclick = () => { const el = cur; if (!el) return; const key = el.dataset.edit; finish(el, false); el.innerHTML = html(key, defs[key]); put(key, '').then(() => say('Texto original restaurado ✓')).catch(e => say(e.message, true)); };
    document.addEventListener('click', e => { const el = e.target.closest('[data-edit]'); if (el && !e.target.closest('#edBar,#edMini')) { e.preventDefault(); e.stopPropagation(); begin(el); } }, true);
    document.addEventListener('keydown', e => { if (!cur) return; if (e.key === 'Escape') { e.preventDefault(); finish(cur, false); } });
    document.addEventListener('focusout', e => { if (cur && e.target === cur) setTimeout(() => { if (cur && document.activeElement !== cur) finish(cur, true); }, 120); });
    addEventListener('scroll', () => cur && placeMini(cur), { passive: true });
    document.addEventListener('paste', e => { if (!cur) return; e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain')); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
