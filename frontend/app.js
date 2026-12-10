/* modo de edição de textos: o painel abre o site com #editar=TOKEN */
(function () {
  try {
    const m = location.hash.match(/^#editar=([\w.\-]+)(?:&api=([^&]*))?$/);
    if (m) { sessionStorage.setItem('eb_edit', m[1]); sessionStorage.setItem('eb_edit_api', m[2] ? decodeURIComponent(m[2]) : ''); history.replaceState(null, '', location.pathname + location.search); }
    if (sessionStorage.getItem('eb_edit')) { const s = document.createElement('script'); s.src = '/editor.js?v=3'; s.defer = true; document.head.appendChild(s); const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/editor.css'; document.head.appendChild(l); }
  } catch (e) {}
})();
/* Farmácia Eficácia Brasil — catálogo (vanilla JS, sem build) */
(() => {
'use strict';
const API = (window.EB_API || '').replace(/\/$/, '');
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
async function api(path, opts = {}) {
  const r = await fetch(API + '/api/public' + path, { ...opts, headers: opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body && !(opts.body instanceof FormData) ? JSON.stringify(opts.body) : opts.body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Não foi possível concluir. Tente novamente.');
  return j;
}
function img(url, w = 600) {
  if (!url) return '';
  if (/res\.cloudinary\.com/.test(url) && url.includes('/upload/') && !/\/upload\/[a-z_]+,/.test(url)) return url.replace('/upload/', `/upload/f_auto,q_auto,c_fill,ar_1:1,w_${w}/`);
  if (url.startsWith('/uploads/')) return API + url;
  return url;
}
const PH = '<img class="ph" src="/assets/emblem.png" alt="">';
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }

/* ---------------- configuração da loja ---------------- */
let cfg = { whatsapp: '5542988114145' };
const waUrl = (text) => `https://wa.me/${cfg.whatsapp}?text=${encodeURIComponent(text || '')}`;
function bindWa() { $$('[data-wa]').forEach(a => { a.href = waUrl(a.dataset.wa); a.target = '_blank'; a.rel = 'noopener'; }); }

/* textos do site editáveis (edição direta pelo admin: veja editor.js). Sintaxe: *destaque* e quebra de linha */
const renderTxt = (v) => esc(v).replace(/\n/g, '<br>').replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
const rawTxt = (el) => el.innerHTML.replace(/<br\s*\/?>/gi, '\n').replace(/<em>([\s\S]*?)<\/em>/gi, '*$1*').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+\n\s*/g, '\n').replace(/[ \t]+/g, ' ').trim();
function applyTexts(t) {
  $$('[data-edit]').forEach(el => {
    const k = el.dataset.edit; if (k === 'about.title' || k === 'about.body') return;
    if (el.dataset.def === undefined) el.dataset.def = rawTxt(el);
    if (t && t[k]) el.innerHTML = renderTxt(t[k]);
  });
}
async function loadConfig() {
  try { cfg = await api('/config'); } catch (e) { /* usa padrão */ }
  bindWa();
  if (cfg.about_title) $('#aboutTitle').textContent = cfg.about_title;
  $('#aboutBody').innerHTML = String(cfg.about || '').split(/\n{2,}/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('');
  $('#aboutBody').dataset.raw = String(cfg.about || ''); $('#aboutTitle').dataset.raw = String(cfg.about_title || $('#aboutTitle').textContent);
  applyTexts(cfg.texts);
  const li = [];
  if (cfg.address) li.push(`<li><small>Endereço</small><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cfg.address)}">${esc(cfg.address)}</a></li>`);
  const wd = String(cfg.whatsapp || '').replace(/^55/, '');
  li.push(`<li><small>WhatsApp</small><a href="${waUrl('Olá!')}" target="_blank" rel="noopener">(${wd.slice(0, 2)}) ${wd.slice(2, 7)}-${wd.slice(7)}</a></li>`);
  if (cfg.phone) li.push(`<li><small>Telefone</small><a href="tel:${esc(cfg.phone.replace(/\D/g, ''))}">${esc(cfg.phone)}</a></li>`);
  if (cfg.email) li.push(`<li><small>E-mail</small><a href="mailto:${esc(cfg.email)}">${esc(cfg.email)}</a></li>`);
  if (cfg.hours) li.push(`<li><small>Horário</small><span>${esc(cfg.hours)}</span></li>`);
  $('#contactList').innerHTML = li.join('');
  $('#footAddr').textContent = [cfg.address, cfg.phone].filter(Boolean).join(' · ');
}

/* ---------------- catálogo ---------------- */
const F = { category: '', q: '', sort: '' };
const S = { offset: 0, loading: false, done: false, total: 0, token: 0 };
const cache = new Map();   // id -> produto (para carrinho/modal)

function cardHTML(p, i) {
  cache.set(p.id, p);
  const price = Number(p.price), promo = p.promo_price != null ? Number(p.promo_price) : null;
  const sale = !p.price_on_request && promo && promo < price;
  const out = p.stock != null && p.stock <= 0;
  const first = p.images && p.images[0];
  return `<article class="card" data-id="${p.id}" tabindex="0" style="animation-delay:${Math.min(i, 11) * 45}ms" aria-label="${esc(p.name)}">
    <div class="card__img">${first ? `<img class="p" src="${esc(img(first.url, 520))}" alt="${esc(p.name)}" loading="lazy" decoding="async">` : PH}
      <div class="tags">${sale ? `<span class="tag tag--sale">-${Math.round((1 - promo / price) * 100)}%</span>` : ''}${p.requires_prescription ? '<span class="tag tag--rx">Receita</span>' : ''}${out ? '<span class="tag">Esgotado</span>' : (p.featured && !sale ? '<span class="tag">Destaque</span>' : '')}</div>
    </div>
    <div class="card__b">
      <span class="card__cat">${esc(p.category_name || '')}</span>
      <h3 class="card__n"><a class="card__a" href="/produto/${esc(p.slug)}">${esc(p.name)}</a></h3>
      <p class="card__d">${esc(p.short_desc || '')}</p>
      <div class="card__f">
        <div class="price">${p.price_on_request ? '<b class="q">Sob consulta</b>' : (sale ? `<s>${brl(price)}</s><b>${brl(promo)}</b>` : `<b>${brl(price)}</b>`)}</div>
        <button class="add" data-add="${p.id}" aria-label="Adicionar ${esc(p.name)} ao carrinho" ${out ? 'disabled' : ''}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button>
      </div></div></article>`;
}
const skeleton = (n = 8) => Array.from({ length: n }, () => `<div class="card skel"><div class="card__img"></div><div class="card__b"><i style="width:40%"></i><i style="width:85%;height:20px"></i><i style="width:60%"></i></div></div>`).join('');

async function loadMore(reset) {
  if (S.loading || (S.done && !reset)) return;
  const grid = $('#grid');
  if (reset) { S.offset = 0; S.done = false; S.token++; grid.innerHTML = skeleton(); $('#empty').hidden = true; $('#sentinel').classList.remove('done'); }
  S.loading = true; const tok = S.token;
  try {
    const p = new URLSearchParams({ limit: 12, offset: S.offset });
    if (F.category) p.set('category', F.category); if (F.q) p.set('q', F.q); if (F.sort) p.set('sort', F.sort);
    const r = await api('/products?' + p);
    if (tok !== S.token) return;
    if (reset) grid.innerHTML = '';
    grid.insertAdjacentHTML('beforeend', r.items.map((x, i) => cardHTML(x, i)).join(''));
    S.offset += r.items.length; S.total = r.total; S.done = r.next == null;
    $('#info').innerHTML = r.total ? `<b>${r.total}</b> ${r.total === 1 ? 'produto' : 'produtos'}${F.q ? ` para “${esc(F.q)}”` : ''}` : '';
    $('#empty').hidden = r.total > 0;
    $('#sentinel').classList.toggle('done', S.done);
  } catch (e) {
    if (tok === S.token) { grid.innerHTML = `<p class="err" style="grid-column:1/-1;text-align:center;padding:40px">${esc(e.message)} <a href="#" onclick="location.reload();return false">Recarregar</a></p>`; $('#sentinel').classList.add('done'); }
  } finally { if (tok === S.token) S.loading = false; }
}
const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => { if (es[0].isIntersecting) loadMore(); }, { rootMargin: '700px 0px' }) : null;

async function loadCats() {
  try {
    const { total, categories } = await api('/categories');
    const ico = (c) => esc(c.icon || '✦');
    $('#cats').innerHTML = `<li><button data-cat="" aria-current="${!F.category}"><span class="ic">❖</span>Todos<span class="ct">${total}</span></button></li>` +
      categories.map(c => `<li><button data-cat="${esc(c.slug)}" aria-current="${F.category === c.slug}"><span class="ic">${ico(c)}</span>${esc(c.name)}<span class="ct">${c.count}</span></button></li>`).join('');
  } catch (e) {}
}
function syncURL() {
  const u = new URL(location.href); F.category ? u.searchParams.set('c', F.category) : u.searchParams.delete('c');
  F.q ? u.searchParams.set('q', F.q) : u.searchParams.delete('q'); history.replaceState(null, '', u);
}
function applyFilters(scroll) {
  $$('#cats button').forEach(b => b.setAttribute('aria-current', String(b.dataset.cat === F.category)));
  syncURL(); loadMore(true);
  if (scroll) { const c = $('#catalogo'); const y = c.getBoundingClientRect().top + scrollY - (innerWidth > 980 ? 70 : 130); if (scrollY > y + 200 || scrollY < y - 50) scrollTo({ top: y, behavior: 'smooth' }); }
}
$('#cats').addEventListener('click', e => { const b = e.target.closest('button[data-cat]'); if (!b) return; F.category = b.dataset.cat; applyFilters(true);
  b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); });
let qT; $('#q').addEventListener('input', e => { clearTimeout(qT); qT = setTimeout(() => { F.q = e.target.value.trim(); applyFilters(false); }, 320); });
$('#sort').addEventListener('change', e => { F.sort = e.target.value; applyFilters(false); });

$('#grid').addEventListener('click', e => {
  if (e.target.closest('a.card__a')) { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); }
  const add = e.target.closest('[data-add]');
  if (add) { e.stopPropagation(); addToCart(cache.get(+add.dataset.add), 1); return; }
  const c = e.target.closest('.card[data-id]'); if (c) openProduct(+c.dataset.id);
});
$('#grid').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.card[data-id]')) openProduct(+e.target.dataset.id); });

/* ---------------- carrinho ---------------- */
let cart = store.get('eb_cart', []);
const saveCart = () => { store.set('eb_cart', cart); renderBadge(); };
function unit(i) { return i.on_request ? 0 : (i.promo != null && i.promo < i.price ? i.promo : i.price); }
const subtotal = () => cart.reduce((s, i) => s + unit(i) * i.qty, 0);
const hasOnRequest = () => cart.some(i => i.on_request);
const needsRx = () => cart.some(i => i.rx);
function renderBadge() {
  const n = cart.reduce((s, i) => s + i.qty, 0); const el = $('#cartCount'); el.textContent = n; el.dataset.n = n;
}
function addToCart(p, qty = 1, silent) {
  if (!p) return;
  const ex = cart.find(i => i.id === p.id);
  const max = p.stock != null ? p.stock : 99;
  if (ex) ex.qty = Math.min(ex.qty + qty, max);
  else cart.push({ id: p.id, name: p.name, price: Number(p.price), promo: p.promo_price != null ? Number(p.promo_price) : null, image: p.images && p.images[0] ? p.images[0].url : '', qty: Math.min(qty, max), rx: !!p.requires_prescription, on_request: !!p.price_on_request, stock: p.stock });
  saveCart(); const b = $('#btnCart'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
  if (!silent) toast(`${p.name} adicionado ao carrinho`);
}

const D = { open: false, step: 1, ship: { mode: 'retirada', cep: '', loc: null, options: [], sel: null, street: '', number: '', complement: '', district: '', city: '', uf: '' },
  cust: store.get('eb_cust', { name: '', phone: '', email: '', notes: '', pay: 'Pix' }), rxUrl: '', busy: false, err: '', done: null };

function openDrawer(step) {
  D.open = true; if (step) D.step = step; D.done = null; renderDrawer();
  const sc = $('#scrim'); sc.hidden = false; requestAnimationFrame(() => { sc.classList.add('on'); $('#drawer').classList.add('on'); });
  $('#drawer').setAttribute('aria-hidden', 'false'); document.body.style.overflow = 'hidden';
}
function closeDrawer() {
  D.open = false; $('#scrim').classList.remove('on'); $('#drawer').classList.remove('on'); $('#drawer').setAttribute('aria-hidden', 'true');
  setTimeout(() => { if (!D.open) $('#scrim').hidden = true; }, 300); document.body.style.overflow = '';
}
function shipCost() { const o = D.ship.mode === 'entrega' && D.ship.options.find(o => o.id === D.ship.sel); return o ? o.price : 0; }

function renderDrawer() {
  const body = $('#dBody'), foot = $('#dFoot'), title = $('#dTitle');
  $$('#dSteps li').forEach((li, i) => li.className = D.done ? 'done' : (i + 1 === D.step ? 'on' : (i + 1 < D.step ? 'done' : '')));
  $('#dSteps').hidden = !!D.done || !cart.length;
  if (D.done) { title.textContent = 'Pedido enviado'; body.innerHTML = `<div class="ok"><div class="ok__ic">✓</div><h3>Quase lá!</h3>
      <p>Seu pedido <code>${esc(D.done.code)}</code> foi registrado. Estamos abrindo o WhatsApp para você finalizar com a nossa equipe.</p>
      <a class="btn btn--wa" href="${esc(D.done.whatsappUrl)}" target="_blank" rel="noopener">Abrir WhatsApp</a>
      <button class="btn btn--line btn--sm" id="dBack">Continuar comprando</button></div>`; foot.innerHTML = ''; $('#dBack').onclick = closeDrawer; return; }
  if (!cart.length) {
    title.textContent = 'Seu carrinho'; foot.innerHTML = '';
    body.innerHTML = `<div class="cempty"><img src="/assets/emblem.png" width="84" alt=""><h4 style="font-family:var(--serif);font-size:1.6rem">Seu carrinho está vazio</h4><p>Explore o catálogo e adicione o que precisar.</p><button class="btn btn--teal btn--sm" id="dBack">Ver produtos</button></div>`;
    $('#dBack').onclick = () => { closeDrawer(); location.hash = '#catalogo'; }; return;
  }
  if (D.step === 1) renderStepCart(body, foot, title);
  else if (D.step === 2) renderStepShip(body, foot, title);
  else renderStepData(body, foot, title);
}

function renderStepCart(body, foot, title) {
  title.textContent = 'Seu carrinho';
  body.innerHTML = cart.map(i => `<div class="citem" data-id="${i.id}">
    <div class="citem__img">${i.image ? `<img src="${esc(img(i.image, 160))}" alt="">` : PH}</div>
    <div><h4>${esc(i.name)}</h4><small>${i.on_request ? 'Valor sob consulta' : brl(unit(i))}${i.rx ? ' · exige receita' : ''}</small>
      <div class="qty"><button data-dec aria-label="Diminuir">−</button><span>${i.qty}</span><button data-inc aria-label="Aumentar">+</button></div></div>
    <div class="citem__p"><span>${i.on_request ? '—' : brl(unit(i) * i.qty)}</span><button class="rm" data-rm>remover</button></div></div>`).join('') +
    (needsRx() ? '<div class="note" style="margin-top:16px">📎 Há itens que exigem <b>receita</b>. Você poderá anexá-la no último passo ou enviar pelo WhatsApp.</div>' : '');
  foot.innerHTML = `<div class="tot"><span>Subtotal</span><span>${brl(subtotal())}${hasOnRequest() ? ' + sob consulta' : ''}</span></div>
    <div class="dfoot-row"><button class="btn btn--line" id="dMore">Continuar</button><button class="btn btn--ink" id="dNext">Entrega →</button></div>`;
  $('#dMore').onclick = closeDrawer; $('#dNext').onclick = () => { D.step = 2; renderDrawer(); };
}

function renderStepShip(body, foot, title) {
  title.textContent = 'Entrega'; const sh = D.ship;
  const m = (k, t, s) => `<label class="opt ${sh.mode === k ? 'on' : ''}"><input type="radio" name="mode" value="${k}" ${sh.mode === k ? 'checked' : ''}><span class="opt__t"><b>${t}</b><small>${s}</small></span></label>`;
  let h = `<div class="opts">${m('retirada', 'Retirar na loja', esc(cfg.address || 'Ponta Grossa/PR'))}${m('entrega', 'Receber em casa', 'Entrega local ou envio para todo o Brasil')}</div>`;
  if (sh.mode === 'entrega') {
    h += `<div class="fld"><label for="cep">CEP</label><div class="cep"><input id="cep" inputmode="numeric" maxlength="9" placeholder="00000-000" value="${esc(sh.cep)}"><button class="btn btn--teal btn--sm" id="calc">Calcular</button></div></div><div id="shipErr" class="err" hidden></div>`;
    if (sh.loc) {
      if (sh.loc.notFound) h += `<div class="note">Não localizamos o CEP automaticamente. Informe a cidade e o estado:</div><div class="row3" style="grid-template-columns:1fr 90px"><div class="fld"><label>Cidade</label><input id="city" value="${esc(sh.city)}"></div><div class="fld"><label>UF</label><input id="uf" maxlength="2" value="${esc(sh.uf)}"></div></div>`;
      h += `<p class="lbl" style="margin:4px 0 8px">Opções de entrega</p><div class="opts">${sh.options.length ? sh.options.map(o => `<label class="opt ${sh.sel === o.id ? 'on' : ''}"><input type="radio" name="opt" value="${o.id}" ${sh.sel === o.id ? 'checked' : ''}>
        <span class="opt__t"><b>${esc(o.name)}</b><small>${esc(o.deadline || '')}${o.freeAbove && o.price > 0 ? ` · grátis acima de ${brl(o.freeAbove)}` : ''}</small></span><span class="opt__p ${o.price ? '' : 'free'}">${o.price ? brl(o.price) : 'Grátis'}</span></label>`).join('') : '<div class="note">Ainda não entregamos nessa região automaticamente. Finalize o pedido e combinamos o envio pelo WhatsApp.</div>'}</div>`;
      h += `<div class="row3"><div class="fld"><label>Número</label><input id="number" value="${esc(sh.number)}"></div><div class="fld"><label>Rua</label><input id="street" value="${esc(sh.street)}" autocomplete="address-line1"></div></div>
        <div class="row2"><div class="fld"><label>Bairro</label><input id="district" value="${esc(sh.district)}"></div><div class="fld"><label>Complemento</label><input id="complement" value="${esc(sh.complement)}"></div></div>`;
    }
  }
  body.innerHTML = h;
  const tot = subtotal() + shipCost();
  foot.innerHTML = `<div class="tot"><span>Subtotal</span><span>${brl(subtotal())}</span></div>
    <div class="tot"><span>Entrega</span><span>${sh.mode === 'retirada' ? 'Grátis' : (sh.sel ? (shipCost() ? brl(shipCost()) : 'Grátis') : '—')}</span></div>
    <div class="tot tot--b"><span>Total</span><span>${brl(tot)}</span></div>
    <div class="dfoot-row"><button class="btn btn--line" id="dPrev">← Voltar</button><button class="btn btn--ink" id="dNext">Seus dados →</button></div>`;
  $('#dPrev').onclick = () => { collectShip(); D.step = 1; renderDrawer(); };
  $('#dNext').onclick = () => {
    collectShip();
    if (sh.mode === 'entrega') {
      if (!sh.loc) return shipError('Informe o CEP e calcule o frete.');
      if (sh.options.length && !sh.sel) return shipError('Escolha uma opção de entrega.');
      if (!sh.street.trim() || !sh.number.trim()) return shipError('Informe rua e número para a entrega.');
    }
    D.step = 3; renderDrawer();
  };
  $$('input[name=mode]', body).forEach(r => r.onchange = () => { collectShip(); sh.mode = r.value; renderDrawer(); });
  $$('input[name=opt]', body).forEach(r => r.onchange = () => { collectShip(); sh.sel = r.value; renderDrawer(); });
  const cep = $('#cep', body); if (cep) { cep.oninput = () => { let v = cep.value.replace(/\D/g, '').slice(0, 8); cep.value = v.length > 5 ? v.slice(0, 5) + '-' + v.slice(5) : v; };
    cep.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); calcShip(); } }; $('#calc').onclick = calcShip; }
  const city = $('#city', body); if (city) { $('#uf', body).onchange = city.onchange = () => { collectShip(); calcShip(); }; }
}
function shipError(msg) { const e = $('#shipErr'); if (e) { e.textContent = msg; e.hidden = false; e.scrollIntoView({ block: 'center', behavior: 'smooth' }); } else toast(msg); }
function collectShip() { const sh = D.ship; ['cep', 'street', 'number', 'complement', 'district', 'city', 'uf'].forEach(k => { const el = $('#' + k, $('#dBody')); if (el) sh[k] = el.value; }); }
async function calcShip() {
  collectShip(); const sh = D.ship; const cepD = sh.cep.replace(/\D/g, '');
  if (cepD.length !== 8) return shipError('Digite um CEP válido com 8 números.');
  const btn = $('#calc'); btn.disabled = true; btn.textContent = 'Calculando…';
  try {
    const r = await api('/shipping/quote', { method: 'POST', body: { cep: cepD, city: sh.city, uf: sh.uf, items: cart.map(i => ({ id: i.id, qty: i.qty })) } });
    sh.loc = r.location; sh.options = r.options.filter(o => o.method !== 'retirada');
    if (!sh.loc.notFound) { sh.street = sh.street || sh.loc.street; sh.district = sh.district || sh.loc.district; sh.city = sh.loc.city; sh.uf = sh.loc.uf; }
    sh.sel = sh.options.length ? (sh.options.find(o => o.id === sh.sel) || sh.options[0]).id : null;
    renderDrawer();
  } catch (e) { btn.disabled = false; btn.textContent = 'Calcular'; shipError(e.message); }
}

function renderStepData(body, foot, title) {
  title.textContent = 'Seus dados'; const c = D.cust;
  body.innerHTML = `<div class="fld"><label for="cName">Nome completo</label><input id="cName" autocomplete="name" value="${esc(c.name)}"></div>
    <div class="row2"><div class="fld"><label for="cPhone">WhatsApp</label><input id="cPhone" inputmode="tel" autocomplete="tel" placeholder="(42) 90000-0000" value="${esc(c.phone)}"></div>
    <div class="fld"><label for="cMail">E-mail (opcional)</label><input id="cMail" type="email" autocomplete="email" value="${esc(c.email)}"></div></div>
    <div class="fld"><label for="cPay">Pagamento preferido</label><select id="cPay">${['Pix', 'Cartão de crédito', 'Cartão de débito', 'Dinheiro (retirada)', 'A combinar'].map(o => `<option ${c.pay === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div>
    <div class="fld"><label for="cNotes">Observações</label><textarea id="cNotes" placeholder="Ex.: melhor horário para entrega, dúvidas…">${esc(c.notes)}</textarea></div>
    ${`<label class="file" id="rxLbl"><input type="file" id="rx" accept="image/*,application/pdf"><span style="font-size:1.4rem">📎</span><span><b>${D.rxUrl ? 'Receita anexada ✓' : 'Anexar receita (opcional)'}</b><br><small style="color:var(--muted)">${needsRx() ? 'Seu carrinho tem itens que exigem receita.' : 'Para fórmulas manipuladas.'} Foto ou PDF até 6 MB.</small></span></label>`}
    <p class="note note--teal" style="margin-top:16px">${esc(cfg.pix_note || 'O pagamento é combinado com a nossa equipe pelo WhatsApp.')}</p><div id="dErr" class="err" hidden></div>`;
  const tot = subtotal() + shipCost();
  foot.innerHTML = `<div class="tot"><span>Subtotal</span><span>${brl(subtotal())}</span></div>
    <div class="tot"><span>Entrega</span><span>${D.ship.mode === 'retirada' ? 'Retirada na loja' : (shipCost() ? brl(shipCost()) : 'Grátis')}</span></div>
    <div class="tot tot--b"><span>Total</span><span>${brl(tot)}</span></div>
    <div class="dfoot-row"><button class="btn btn--line" id="dPrev">← Voltar</button><button class="btn btn--wa" id="dSend">Finalizar no WhatsApp</button></div>`;
  const grab = () => { c.name = $('#cName').value; c.phone = $('#cPhone').value; c.email = $('#cMail').value; c.pay = $('#cPay').value; c.notes = $('#cNotes').value; };
  $('#dPrev').onclick = () => { grab(); D.step = 2; renderDrawer(); };
  $('#cPhone').oninput = e => { let v = e.target.value.replace(/\D/g, '').slice(0, 11); e.target.value = v.length > 6 ? `(${v.slice(0, 2)}) ${v.slice(2, v.length - 4)}-${v.slice(-4)}`.replace(/(\d{5})-(\d{4})$/, '$1-$2') : v.length > 2 ? `(${v.slice(0, 2)}) ${v.slice(2)}` : v; };
  const rx = $('#rx'); if (rx) rx.onchange = async () => {
    const f = rx.files[0]; if (!f) return; grab(); const lbl = $('#rxLbl b'); lbl.textContent = 'Enviando…';
    try { const fd = new FormData(); fd.append('file', f); D.rxUrl = (await api('/upload-prescription', { method: 'POST', body: fd })).url; lbl.textContent = 'Receita anexada ✓'; }
    catch (e) { lbl.textContent = 'Anexar receita (opcional)'; const er = $('#dErr'); er.textContent = e.message; er.hidden = false; }
  };
  $('#dSend').onclick = async () => {
    grab(); store.set('eb_cust', c); const er = $('#dErr'); er.hidden = true;
    const bad = (m) => { er.textContent = m; er.hidden = false; er.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
    if (c.name.trim().length < 3) return bad('Informe seu nome completo.');
    const pd = c.phone.replace(/\D/g, ''); if (pd.length < 10) return bad('Informe um WhatsApp válido com DDD.');
    const btn = $('#dSend'); btn.disabled = true; btn.textContent = 'Enviando…';
    const sh = D.ship;
    try {
      const r = await api('/orders', { method: 'POST', body: { name: c.name, phone: pd, email: c.email, notes: c.notes, payment_pref: c.pay, prescription_url: D.rxUrl,
        items: cart.map(i => ({ id: i.id, qty: i.qty })), shipping_id: sh.mode === 'entrega' && sh.sel ? sh.selId || sh.sel : 'none',
        cep: sh.cep, street: sh.street, number: sh.number, complement: sh.complement, district: sh.district, city: sh.city, uf: sh.uf } });
      D.done = r; cart = []; saveCart(); D.rxUrl = ''; D.ship.sel = null; D.ship.loc = null; D.ship.options = []; renderDrawer();
      setTimeout(() => { const w = window.open(r.whatsappUrl, '_blank'); if (!w) location.href = r.whatsappUrl; }, 900);
    } catch (e) { btn.disabled = false; btn.textContent = 'Finalizar no WhatsApp'; bad(e.message); }
  };
}
$('#dBody').addEventListener('click', e => {
  const row = e.target.closest('.citem'); if (!row) return; const it = cart.find(i => i.id === +row.dataset.id); if (!it) return;
  if (e.target.matches('[data-inc]')) it.qty = Math.min(it.qty + 1, it.stock != null ? Math.max(it.stock, 1) : 99);
  else if (e.target.matches('[data-dec]')) it.qty = Math.max(1, it.qty - 1);
  else if (e.target.matches('[data-rm]')) cart = cart.filter(i => i !== it); else return;
  if (D.ship.mode === 'entrega') { D.ship.loc = null; D.ship.options = []; D.ship.sel = null; }   // frete depende do peso: recalcular
  saveCart(); renderDrawer();
});
$('#btnCart').onclick = () => openDrawer(1);
$('#dClose').onclick = closeDrawer; $('#scrim').onclick = () => { closeDrawer(); closeModal('pmodal'); };

/* ---------------- produto (modal) ---------------- */
function closeModal(id) { const m = $('#' + id); m.classList.remove('on'); m.setAttribute('aria-hidden', 'true'); if (!D.open) document.body.style.overflow = ''; if (id === 'pmodal' && /^#\/p\//.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); }
function showModal(id) { const m = $('#' + id); m.classList.add('on'); m.setAttribute('aria-hidden', 'false'); document.body.style.overflow = 'hidden'; }
async function openProduct(id, slug) {
  let p = id ? cache.get(id) : null;
  showModal('pmodal'); $('#pbox').innerHTML = '<div style="padding:80px;display:grid;place-items:center"><span class="spinner"></span></div>';
  try { if (!p || p.description === undefined) { const full = await api('/products/' + encodeURIComponent(p ? p.slug : slug)); p = { ...(p || {}), ...full }; cache.set(p.id, p); } } catch (e) { closeModal('pmodal'); return toast('Produto indisponível.'); }
  history.replaceState(null, '', '#/p/' + p.slug);
  const price = Number(p.price), promo = p.promo_price != null ? Number(p.promo_price) : null, sale = !p.price_on_request && promo && promo < price;
  const imgs = p.images || []; const out = p.stock != null && p.stock <= 0; let qty = 1;
  const box = $('#pbox');
  box.innerHTML = `<button class="x" data-close aria-label="Fechar">✕</button><div class="pd">
    <div class="pd__gal"><div class="pd__main">${imgs[0] ? `<img id="pdMain" src="${esc(img(imgs[0].url, 900))}" alt="${esc(p.name)}">` : PH}</div>
      ${imgs.length > 1 ? `<div class="pd__th">${imgs.map((m, i) => `<button class="${i ? '' : 'on'}" data-i="${i}" aria-label="Foto ${i + 1}"><img src="${esc(img(m.url, 160))}" alt=""></button>`).join('')}</div>` : ''}</div>
    <div class="pd__info"><span class="card__cat">${esc(p.category_name || '')}</span><h2>${esc(p.name)}</h2>
      ${p.brand ? `<p class="pd__brand">${esc(p.brand)}${p.sku ? ' · Cód. ' + esc(p.sku) : ''}</p>` : ''}
      <div class="pd__price">${p.price_on_request ? '<b style="font-size:1.6rem">Sob consulta</b>' : (sale ? `<b>${brl(promo)}</b><s>${brl(price)}</s><span class="off">-${Math.round((1 - promo / price) * 100)}%</span>` : `<b>${brl(price)}</b>`)}</div>
      <div class="pd__desc">${esc(p.description || p.short_desc || '')}</div>
      <div class="pd__meta">${p.requires_prescription ? '<span>Exige receita</span>' : ''}${out ? '<span>Esgotado</span>' : (p.stock != null && p.stock <= 5 ? `<span>Restam ${p.stock}</span>` : '')}<span>Entrega para todo o Brasil</span></div>
      <div class="pd__buy"><div class="qty"><button data-d>−</button><span id="pdQ">1</span><button data-u>+</button></div>
        <button class="btn btn--ink" id="pdAdd" ${out ? 'disabled' : ''}>${p.price_on_request ? 'Adicionar e consultar' : 'Adicionar ao carrinho'}</button></div>
      <a class="btn btn--line btn--sm" style="align-self:flex-start" target="_blank" rel="noopener" href="${waUrl('Olá! Tenho uma dúvida sobre o produto: ' + p.name)}">Tirar dúvida no WhatsApp</a></div></div>`;
  box.querySelector('[data-close]').onclick = () => closeModal('pmodal');
  box.querySelectorAll('.pd__th button').forEach(b => b.onclick = () => { $('#pdMain').src = img(imgs[+b.dataset.i].url, 900); box.querySelectorAll('.pd__th button').forEach(x => x.classList.toggle('on', x === b)); });
  const max = p.stock != null ? Math.max(p.stock, 1) : 99;
  box.querySelector('[data-d]').onclick = () => { qty = Math.max(1, qty - 1); $('#pdQ').textContent = qty; };
  box.querySelector('[data-u]').onclick = () => { qty = Math.min(max, qty + 1); $('#pdQ').textContent = qty; };
  $('#pdAdd').onclick = () => { addToCart(p, qty); closeModal('pmodal'); };
}
$('#pmodal').addEventListener('click', e => { if (e.target.id === 'pmodal') closeModal('pmodal'); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal('pmodal'); closeModal('iosmodal'); if (D.open) closeDrawer(); } });
function routeHash() { const m = location.hash.match(/^#\/p\/(.+)$/); if (m) openProduct(0, decodeURIComponent(m[1])); }
window.addEventListener('hashchange', routeHash);

/* ---------------- app (PWA) ---------------- */
let deferred = null;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
function showInstall() { if (standalone) return; $('#btnInstall').hidden = false; $('#btnInstall2').hidden = false; }
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; showInstall(); });
window.addEventListener('appinstalled', () => { $('#btnInstall').hidden = true; $('#btnInstall2').hidden = true; toast('App instalado!'); });
if (isIOS) showInstall();
async function install(e) { e && e.preventDefault(); if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; } else showModal('iosmodal'); }
$('#btnInstall').onclick = install; $('#btnInstall2').onclick = install;
$('#iosmodal').addEventListener('click', e => { if (e.target.id === 'iosmodal' || e.target.matches('[data-close]')) closeModal('iosmodal'); });
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));


/* ---------------- banners promocionais ---------------- */
function bannerImg(u, w) {
  if (!u) return '';
  if (/res\.cloudinary\.com/.test(u) && u.includes('/upload/') && !/\/upload\/[a-z_]+,/.test(u)) return u.replace('/upload/', `/upload/f_auto,q_auto,w_${w}/`);
  return u.startsWith('/uploads/') ? API + u : u;
}
function bannerHref(url, title) {
  if (!url) return '';
  if (url === 'whatsapp') return waUrl(title ? 'Olá! Vi a promoção "' + title + '" no site e gostaria de saber mais.' : 'Olá! Vi uma promoção no site e gostaria de saber mais.');
  return url;
}
async function loadBanners() {
  const sec = $('#promo'); if (!sec) return;
  let rows = []; try { rows = await api('/banners'); } catch (e) { return; }
  if (!rows.length) { sec.hidden = true; return; }
  const track = $('#promoTrack');
  track.innerHTML = rows.map((b, i) => {
    const href = bannerHref(b.link_url, b.title), ext = /^https?:\/\//.test(href) && !href.startsWith(location.origin);
    const inner = `<picture>${b.mobile_url ? `<source media="(max-width:700px)" srcset="${esc(bannerImg(b.mobile_url, 900))}">` : ''}<img src="${esc(bannerImg(b.image_url, 1600))}" alt="${esc(b.title || 'Promoção')}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async"></picture>` +
      (b.show_text && (b.title || b.subtitle || b.button_label) ? `<div class="promo__txt">${b.title ? `<h2 class="promo__t">${esc(b.title)}</h2>` : ''}${b.subtitle ? `<p class="promo__s">${esc(b.subtitle)}</p>` : ''}${b.button_label ? `<span class="promo__b">${esc(b.button_label)} <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14m-6-6l6 6-6 6"/></svg></span>` : ''}</div>` : '');
    const cls = `promo__slide${b.mobile_url ? ' has-m' : ''}${b.text_theme === 'dark' ? ' promo__slide--dark' : ''}`;
    const lbl = `role="group" aria-roledescription="slide" aria-label="${i + 1} de ${rows.length}"`;
    return href ? `<a class="${cls}" ${lbl} href="${esc(href)}" data-b="${b.id}"${ext ? ' target="_blank" rel="noopener"' : ''}>${inner}</a>` : `<div class="${cls}" ${lbl}>${inner}</div>`;
  }).join('');
  sec.hidden = false;
  track.addEventListener('click', e => { const a = e.target.closest('a[data-b]'); if (!a) return;
    try { navigator.sendBeacon ? navigator.sendBeacon(`${API}/api/public/banners/${a.dataset.b}/click`) : fetch(`${API}/api/public/banners/${a.dataset.b}/click`, { method: 'POST', keepalive: true }); } catch (x) {} });
  if (rows.length < 2) return;
  const slides = $$('.promo__slide', track), dots = $('#promoDots'), prev = $('#promoPrev'), next = $('#promoNext');
  dots.innerHTML = slides.map((_, i) => `<button type="button" aria-label="Ir para o banner ${i + 1}"></button>`).join('');
  dots.hidden = false; prev.hidden = next.hidden = false;
  let cur = 0, timer, paused = false;
  const go = (i, smooth = true) => { cur = (i + slides.length) % slides.length; track.scrollTo({ left: slides[cur].offsetLeft - track.offsetLeft, behavior: smooth ? 'smooth' : 'auto' }); mark(); };
  const mark = () => $$('button', dots).forEach((d, i) => d.setAttribute('aria-current', String(i === cur)));
  mark();
  track.addEventListener('scroll', () => { clearTimeout(track._t); track._t = setTimeout(() => { cur = Math.round(track.scrollLeft / track.clientWidth); mark(); }, 80); }, { passive: true });
  prev.onclick = () => go(cur - 1); next.onclick = () => go(cur + 1);
  dots.onclick = e => { const i = $$('button', dots).indexOf(e.target.closest('button')); if (i >= 0) go(i); };
  addEventListener('resize', () => go(cur, false));
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const tick = () => { if (!paused && !document.hidden) go(cur + 1); };
  const start = () => { clearInterval(timer); timer = setInterval(tick, 5500); };
  ['mouseenter', 'focusin', 'touchstart'].forEach(ev => sec.addEventListener(ev, () => { paused = true; }, { passive: true }));
  ['mouseleave', 'focusout', 'touchend'].forEach(ev => sec.addEventListener(ev, () => { paused = false; start(); }, { passive: true }));
  start();
}

/* ---------------- init ---------------- */
addEventListener('scroll', () => $('#top').classList.toggle('is-stuck', scrollY > 8), { passive: true });
$('#yr').textContent = new Date().getFullYear();
(function init() {
  const u = new URL(location.href); F.category = u.searchParams.get('c') || ''; F.q = u.searchParams.get('q') || ''; $('#q').value = F.q;
  renderBadge(); loadConfig(); loadCats(); loadMore(true); loadBanners();
  if (io) io.observe($('#sentinel')); else addEventListener('scroll', () => { if (innerHeight + scrollY > document.body.offsetHeight - 900) loadMore(); }, { passive: true });
  routeHash();
})();
})();
