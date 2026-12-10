/* Painel administrativo — Eficácia Brasil (vanilla JS) */
(() => {
'use strict';
const API = (window.EB_API || '').replace(/\/$/, '');
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dt = (v) => new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const dec = (v) => v == null || v === '' ? '' : String(v).replace('.', ',');
const imgUrl = (u) => !u ? '' : (u.startsWith('/uploads/') ? API + u : (/res\.cloudinary\.com/.test(u) && u.includes('/upload/') ? u.replace('/upload/', '/upload/f_auto,q_auto,c_fill,w_200,h_200/') : u));
const PH = '/assets/emblem.png';
let TOKEN = null; try { TOKEN = sessionStorage.getItem('eb_adm'); } catch (e) {}
let ME = null;

const STATUS = { novo: 'Novo', em_atendimento: 'Em atendimento', aguardando_pagamento: 'Aguardando pgto.', pago: 'Pago', em_producao: 'Em manipulação', enviado: 'Enviado', entregue: 'Entregue', cancelado: 'Cancelado' };
const DELIV = { retirada: 'Retirada na loja', entrega_local: 'Entrega local', envio: 'Envio' };
const pill = (s) => `<span class="pill s-${s}">${esc(STATUS[s] || s)}</span>`;

let toastT; function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = 'toast on' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => t.className = 'toast', 3200); }
async function api(path, opts = {}) {
  const isFd = opts.body instanceof FormData;
  const r = await fetch(API + '/api/admin' + path, { method: opts.method || 'GET', headers: { ...(TOKEN ? { Authorization: 'Bearer ' + TOKEN } : {}), ...(opts.body && !isFd ? { 'Content-Type': 'application/json' } : {}) },
    body: opts.body ? (isFd ? opts.body : JSON.stringify(opts.body)) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/login') { logout(true); throw new Error(j.error || 'Sessão expirada'); }
  if (!r.ok) throw new Error(j.error || 'Erro ' + r.status);
  return j;
}
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };

/* ---------- modal ---------- */
function modal(title, body, foot, cls = '') {
  $('#mdlBox').className = 'mdl__box ' + cls;
  $('#mdlBox').innerHTML = `<div class="mh"><h3>${esc(title)}</h3><button class="mx" data-x>✕</button></div><div class="mb">${body}</div>${foot ? `<div class="mf">${foot}</div>` : ''}`;
  $('#mdl').hidden = false; document.body.style.overflow = 'hidden';
  $('[data-x]', $('#mdlBox')).onclick = closeModal; return $('#mdlBox');
}
function closeModal() { $('#mdl').hidden = true; document.body.style.overflow = ''; }
$('#mdl').addEventListener('mousedown', e => { if (e.target.id === 'mdl') closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

/* ---------- auth ---------- */
function logout(expired) { TOKEN = null; try { sessionStorage.removeItem('eb_adm'); } catch (e) {} $('#app').hidden = true; $('#login').hidden = false; if (expired) { $('#lErr').textContent = 'Sessão expirada. Entre novamente.'; $('#lErr').hidden = false; } }
$('#logout').onclick = () => logout();
$('#loginForm').onsubmit = async (e) => {
  e.preventDefault(); const er = $('#lErr'); er.hidden = true;
  try { const r = await api('/login', { method: 'POST', body: { email: $('#lEmail').value, password: $('#lPass').value } }); TOKEN = r.token; try { sessionStorage.setItem('eb_adm', TOKEN); } catch (x) {} boot(); }
  catch (x) { er.textContent = x.message; er.hidden = false; }
};

/* ---------- navegação ---------- */
const ROUTES = [['painel', 'Painel', '◈'], ['pedidos', 'Pedidos', '🧾'], ['produtos', 'Produtos', '❖'], ['categorias', 'Categorias', '☰'], ['banners', 'Banners', '🖼'], ['mercadolivre', 'Mercado Livre', '🛒'], ['frete', 'Frete', '🚚'], ['agenda', 'Agenda', '📅'], ['mensalidade', 'Mensalidade', '💳'], ['config', 'Configurações', '⚙']];
const VIEWS = {};
async function boot() {
  $('#login').hidden = true; $('#app').hidden = false;
  try { ME = await api('/me'); } catch (e) { return; }
  const q = new URLSearchParams(location.search);
  if (q.get('ml')) { history.replaceState(null, '', '/admin/#/mercadolivre'); setTimeout(() => q.get('ml') === 'ok' ? toast('Mercado Livre conectado com sucesso!') : toast('Falha ao conectar: ' + (q.get('msg') || 'tente novamente'), true), 400); }
  route(); loadBill();
  if (!tourSeen()) setTimeout(() => { if (!tourEl && TOKEN) startTour(); }, 1200);
}
async function route() {
  if (!TOKEN) return;
  if (window.BILL) { const bb = $('#billBar'); if (bb && (location.hash || '').startsWith('#/mensalidade')) bb.hidden = true; else if (bb && window.BILL.remind) bb.hidden = false; }
  const key = (location.hash.match(/^#\/(\w+)/) || [])[1] || 'painel';
  const cur = ROUTES.find(r => r[0] === key) || ROUTES[0];
  $('#navLinks').innerHTML = ROUTES.map(r => `<a href="#/${r[0]}" class="${r[0] === cur[0] ? 'on' : ''}"><span class="i">${r[2]}</span>${r[1]}${r[0] === 'pedidos' && window.__newOrders ? `<span class="badge">${window.__newOrders}</span>` : ''}</a>`).join('');
  $('#pageTitle').textContent = cur[1]; $('#barAct').innerHTML = ''; $('#view').innerHTML = '<p class="empty">Carregando…</p>';
  $('#nav').classList.remove('on'); $('#scrim').hidden = true;
  try { await VIEWS[cur[0]](); } catch (e) { $('#view').innerHTML = `<p class="empty err">${esc(e.message)}</p>`; }
}
window.addEventListener('hashchange', route);
$('#burger').onclick = () => { $('#nav').classList.add('on'); $('#scrim').hidden = false; };
$('#scrim').onclick = () => { $('#nav').classList.remove('on'); $('#scrim').hidden = true; };

/* =========================== PAINEL =========================== */
VIEWS.painel = async () => {
  const d = await api('/dashboard');
  const by = Object.fromEntries(d.byStatus.map(s => [s.status, s.n])); window.__newOrders = by.novo || 0;
  $('#view').innerHTML = `<div class="grid4">
    <div class="card stat"><h3>Pedidos novos</h3><b>${by.novo || 0}</b><small>aguardando atendimento</small></div>
    <div class="card stat"><h3>Vendas no mês</h3><b>${brl(d.month.v)}</b><small>${d.month.n} pedido(s), exceto cancelados</small></div>
    <div class="card stat"><h3>Produtos ativos</h3><b>${d.products.active}</b><small>de ${d.products.n} cadastrados</small></div>
    <div class="card stat"><h3>Anúncios no Mercado Livre</h3><b>${d.products.ml}</b><small>produtos vinculados</small></div></div>
  <div class="cols2"><div class="card"><h3>Últimos pedidos</h3>${d.recent.length ? `<div class="tw"><table><thead><tr><th>Pedido</th><th>Cliente</th><th>Total</th><th>Status</th></tr></thead><tbody>${d.recent.map(o => `<tr><td><a href="#/pedidos/${o.id}"><b>${esc(o.code)}</b></a><br><small style="color:var(--muted)">${dt(o.created_at)}</small></td><td>${esc(o.customer_name)}</td><td>${brl(o.total)}</td><td>${pill(o.status)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Nenhum pedido ainda. Quando um cliente finalizar no catálogo, aparece aqui.</p>'}</div>
  <div class="card"><h3>Estoque baixo</h3>${d.lowStock.length ? d.lowStock.map(p => `<p style="padding:8px 0;border-bottom:1px solid var(--line);display:flex;justify-content:space-between"><span>${esc(p.name)}</span><b>${p.stock}</b></p>`).join('') : '<p class="empty">Tudo em ordem 👌</p>'}</div></div>`;
};

/* =========================== PEDIDOS =========================== */
let ordersState = { status: '', q: '', sel: null };
VIEWS.pedidos = async () => {
  const m = location.hash.match(/^#\/pedidos\/(\d+)/); if (m) ordersState.sel = +m[1];
  $('#view').innerHTML = `<div class="tools"><div class="chips" id="oChips"></div><input type="search" id="oQ" placeholder="Buscar nome, telefone ou código…" value="${esc(ordersState.q)}"></div>
    <div class="split ${ordersState.sel ? 'show-det' : ''}" id="split"><div class="olist" id="oList"></div><div class="odet card" id="oDet"><p class="empty">Selecione um pedido na lista para ver os dados do cliente e os produtos.</p></div></div>`;
  $('#oChips').innerHTML = [['', 'Todos'], ...Object.entries(STATUS)].map(([k, v]) => `<button data-s="${k}" class="${ordersState.status === k ? 'on' : ''}">${v}</button>`).join('');
  $('#oChips').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; ordersState.status = b.dataset.s; VIEWS.pedidos(); };
  let t; $('#oQ').oninput = e => { clearTimeout(t); t = setTimeout(() => { ordersState.q = e.target.value; loadList(); }, 300); };
  await loadList(); if (ordersState.sel) showOrder(ordersState.sel);
};
async function loadList() {
  const p = new URLSearchParams(); if (ordersState.status) p.set('status', ordersState.status); if (ordersState.q) p.set('q', ordersState.q);
  const rows = await api('/orders?' + p); const el = $('#oList'); if (!el) return;
  window.__newOrders = rows.filter(r => r.status === 'novo').length;
  el.innerHTML = rows.length ? rows.map(o => `<button class="oi ${o.id === ordersState.sel ? 'on' : ''}" data-id="${o.id}"><div class="oi__t"><b>${esc(o.customer_name)}</b>${pill(o.status)}</div>
    <small>${esc(o.code)} · ${o.n_items} item(ns) · ${DELIV[o.delivery_method] || ''}</small><div class="oi__t"><small>${dt(o.created_at)}</small><b>${brl(o.total)}</b></div></button>`).join('') : '<p class="empty">Nenhum pedido encontrado.</p>';
  el.onclick = e => { const b = e.target.closest('[data-id]'); if (!b) return; ordersState.sel = +b.dataset.id; $$('.oi', el).forEach(x => x.classList.toggle('on', x === b)); $('#split').classList.add('show-det'); showOrder(ordersState.sel); };
}
const waPhone = (p) => { p = String(p || '').replace(/\D/g, ''); return p.length <= 11 ? '55' + p : p; };
const fmtPhone = (p) => { p = String(p || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return p.length === 11 ? `(${p.slice(0, 2)}) ${p.slice(2, 7)}-${p.slice(7)}` : p.length === 10 ? `(${p.slice(0, 2)}) ${p.slice(2, 6)}-${p.slice(6)}` : p; };
const showOrder = guard(async (id) => {
  const o = await api('/orders/' + id); const el = $('#oDet'); if (!el) return;
  const items = o.items || [];
  const msg = `Olá, ${o.customer_name.split(' ')[0]}! Aqui é da Farmácia Eficácia Brasil. Recebemos o seu pedido ${o.code}. `;
  const addr = o.delivery_method === 'retirada' ? 'Retirada na loja' : `${esc(o.street)}, ${esc(o.number)}${o.complement ? ' – ' + esc(o.complement) : ''}<br>${[o.district, (o.city || o.uf) ? (o.city || '') + '/' + (o.uf || '') : '', 'CEP ' + o.cep].filter(Boolean).map(esc).join(' · ')}`;
  el.innerHTML = `<button class="btn btn--line btn--sm back" id="oBack">← Pedidos</button>
  <div class="odet__h"><div><h3>${esc(o.code)}</h3><small style="color:var(--muted)">Recebido em ${dt(o.created_at)}</small></div>${pill(o.status)}</div>
  <div class="blk"><h4>Status do pedido</h4><div class="sts">${Object.entries(STATUS).map(([k, v]) => `<button data-st="${k}" class="pill s-${k} ${o.status === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
  <div class="blk"><h4>Cliente</h4><dl class="kv"><dt>Nome</dt><dd><b>${esc(o.customer_name)}</b></dd><dt>WhatsApp</dt><dd>${fmtPhone(o.customer_phone)} <a class="btn btn--wa btn--sm" style="margin-left:6px" target="_blank" rel="noopener" href="https://wa.me/${waPhone(o.customer_phone)}?text=${encodeURIComponent(msg)}">Chamar</a></dd>
    ${o.customer_email ? `<dt>E-mail</dt><dd><a href="mailto:${esc(o.customer_email)}">${esc(o.customer_email)}</a></dd>` : ''}${o.payment_pref ? `<dt>Pagamento</dt><dd>${esc(o.payment_pref)}</dd>` : ''}</dl></div>
  <div class="blk"><h4>Entrega</h4><dl class="kv"><dt>Modalidade</dt><dd>${esc(o.shipping_label || DELIV[o.delivery_method])}${o.shipping_deadline ? ' · ' + esc(o.shipping_deadline) : ''}</dd><dt>Endereço</dt><dd>${addr}</dd>
    <dt>Rastreio</dt><dd><div class="copy"><input id="oTrack" value="${esc(o.tracking_code)}" placeholder="Código de rastreio"><button class="btn btn--line btn--sm" id="oTrackSave">Salvar</button></div></dd></dl></div>
  <div class="blk"><h4>Produtos</h4><div class="tw"><table><tbody>${items.map(i => `<tr><td style="width:56px"><img class="thumb" src="${esc(imgUrl(i.image) || PH)}" alt=""></td><td><b>${esc(i.name)}</b>${i.rx ? ' <span class="pill s-em_producao">Receita</span>' : ''}</td><td>${i.qty} × ${i.on_request ? 'sob consulta' : brl(i.unit)}</td><td style="text-align:right"><b>${i.on_request ? '—' : brl(i.total)}</b></td></tr>`).join('')}</tbody></table></div>
    <dl class="kv" style="margin-top:10px;grid-template-columns:1fr auto;text-align:right"><dt>Subtotal</dt><dd>${brl(o.subtotal)}</dd><dt>Frete</dt><dd>${Number(o.shipping_cost) ? brl(o.shipping_cost) : 'Grátis'}</dd><dt style="color:var(--ink)">Total</dt><dd><b style="font-size:1.2rem">${brl(o.total)}</b></dd></dl></div>
  ${o.notes ? `<div class="blk"><h4>Observação do cliente</h4><p>${esc(o.notes)}</p></div>` : ''}
  ${o.prescription_url ? `<div class="blk"><h4>Receita anexada</h4><a class="btn btn--line btn--sm" target="_blank" rel="noopener" href="${esc(o.prescription_url.startsWith('/') ? API + o.prescription_url : o.prescription_url)}">Abrir receita ↗</a></div>` : ''}
  <div class="blk"><h4>Anotações internas</h4><div class="fld"><textarea id="oNotes" placeholder="Visível só para a equipe…">${esc(o.internal_notes)}</textarea></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn--ink btn--sm" id="oNotesSave">Salvar anotação</button><button class="btn btn--line btn--sm" id="oAgenda">📅 Agendar retirada/entrega</button><button class="btn btn--red btn--sm" id="oDel" style="margin-left:auto">Excluir pedido</button></div></div>`;
  $('#oBack').onclick = () => { $('#split').classList.remove('show-det'); ordersState.sel = null; history.replaceState(null, '', '#/pedidos'); };
  $$('[data-st]', el).forEach(b => b.onclick = guard(async () => { await api('/orders/' + id, { method: 'PATCH', body: { status: b.dataset.st } }); toast('Status atualizado'); await loadList(); showOrder(id); }));
  $('#oNotesSave').onclick = guard(async () => { await api('/orders/' + id, { method: 'PATCH', body: { internal_notes: $('#oNotes').value } }); toast('Anotação salva'); });
  $('#oTrackSave').onclick = guard(async () => { await api('/orders/' + id, { method: 'PATCH', body: { tracking_code: $('#oTrack').value } }); toast('Rastreio salvo'); });
  $('#oAgenda').onclick = () => apptModal(null, { title: `${o.delivery_method === 'retirada' ? 'Retirada' : 'Entrega'} — ${o.code}`, kind: o.delivery_method === 'retirada' ? 'retirada' : 'entrega', customer_name: o.customer_name, phone: o.customer_phone, order_id: o.id });
  $('#oDel').onclick = guard(async () => { if (!confirm('Excluir este pedido definitivamente?')) return; await api('/orders/' + id, { method: 'DELETE' }); ordersState.sel = null; toast('Pedido excluído'); VIEWS.pedidos(); });
});

/* =========================== PRODUTOS =========================== */
let CATS = [];
VIEWS.produtos = async () => {
  CATS = await api('/categories');
  $('#barAct').innerHTML = '<button class="btn btn--ink" id="pNew">+ Novo produto</button>'; $('#pNew').onclick = () => productModal();
  $('#view').innerHTML = `<div class="tools"><input type="search" id="pQ" placeholder="Buscar por nome ou código…"></div><div class="card" style="padding:0"><div class="tw" id="pTable"></div></div>`;
  let t; $('#pQ').oninput = e => { clearTimeout(t); t = setTimeout(() => loadProducts(e.target.value), 300); }; loadProducts('');
};
const loadProducts = guard(async (q) => {
  const rows = await api('/products' + (q ? '?q=' + encodeURIComponent(q) : '')); const el = $('#pTable'); if (!el) return;
  el.innerHTML = rows.length ? `<table><thead><tr><th></th><th>Produto</th><th>Categoria</th><th>Preço</th><th>Estoque</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(p => `<tr>
    <td style="width:60px"><img class="thumb" src="${esc(imgUrl(p.images[0]?.url) || PH)}" alt=""></td>
    <td><b>${esc(p.name)}</b><br><small style="color:var(--muted)">${esc(p.sku || '')}${p.requires_prescription ? ' · receita' : ''}${p.featured ? ' · destaque' : ''}</small></td><td>${esc(p.category_name || '—')}</td>
    <td>${p.price_on_request ? '<small>sob consulta</small>' : (p.promo_price ? `<s style="color:var(--muted)">${brl(p.price)}</s> <b>${brl(p.promo_price)}</b>` : brl(p.price))}</td>
    <td>${p.stock == null ? '∞' : p.stock}</td><td><span class="pill ${p.active ? 's-ativo' : 's-inativo'}">${p.active ? 'Ativo' : 'Inativo'}</span>${p.ml_item_id ? ' <span class="pill s-ml">ML</span>' : ''}</td>
    <td style="text-align:right;white-space:nowrap"><button class="btn btn--line btn--sm" data-e="${p.id}">Editar</button></td></tr>`).join('')}</tbody></table>` : '<p class="empty">Nenhum produto cadastrado. Clique em “Novo produto”.</p>';
  el.onclick = e => { const b = e.target.closest('[data-e]'); if (b) productModal(rows.find(r => r.id === +b.dataset.e)); };
});
function productModal(p) {
  const isNew = !p; p = p || { name: '', price: '', promo_price: '', stock: '', weight_g: 300, active: true, images: [], category_id: '' };
  let images = [...(p.images || [])];
  const box = modal(isNew ? 'Novo produto' : 'Editar produto', `
    <div class="fld"><label>Nome *</label><input id="fName" value="${esc(p.name)}" maxlength="160"></div>
    <div class="r2"><div class="fld"><label>Categoria</label><select id="fCat"><option value="">— sem categoria —</option>${CATS.map(c => `<option value="${c.id}" ${p.category_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div class="fld"><label>Marca</label><input id="fBrand" value="${esc(p.brand || '')}"></div></div>
    <div class="r4"><div class="fld"><label>Preço (R$)</label><input id="fPrice" inputmode="decimal" value="${dec(p.price)}"></div><div class="fld"><label>Preço promo</label><input id="fPromo" inputmode="decimal" value="${dec(p.promo_price)}"></div>
      <div class="fld"><label>Estoque</label><input id="fStock" inputmode="numeric" placeholder="vazio = sem controle" value="${p.stock ?? ''}"></div><div class="fld"><label>Peso (g)</label><input id="fWeight" inputmode="numeric" value="${p.weight_g || 300}"></div></div>
    <div class="r2"><div class="fld"><label>Código / SKU</label><input id="fSku" value="${esc(p.sku || '')}"></div><div class="fld"><label>Palavras-chave (busca)</label><input id="fTags" value="${esc(p.tags || '')}" placeholder="ex.: rosto antiidade vitamina c"></div></div>
    <div class="fld"><label>Descrição curta (aparece no card)</label><input id="fShort" maxlength="220" value="${esc(p.short_desc || '')}"></div>
    <div class="fld"><label>Descrição completa</label><textarea id="fDesc" style="min-height:120px">${esc(p.description || '')}</textarea></div>
    <div class="chk"><label><input type="checkbox" id="fActive" ${p.active ? 'checked' : ''}> Ativo no catálogo</label><label><input type="checkbox" id="fFeat" ${p.featured ? 'checked' : ''}> Destaque</label>
      <label><input type="checkbox" id="fRx" ${p.requires_prescription ? 'checked' : ''}> Exige receita</label><label><input type="checkbox" id="fReq" ${p.price_on_request ? 'checked' : ''}> Preço sob consulta</label></div>
    <div class="fld"><label>Fotos (a primeira é a principal)</label><div class="up" id="fUp"></div><small>JPG, PNG ou WEBP até 8 MB cada. ${ME && ME.storage === 'local' ? '<b style="color:var(--red)">Cloudinary não configurado — fotos ficam no servidor (temporário no Railway).</b>' : 'Armazenadas no Cloudinary.'}</small></div>
    <p class="err" id="fErr" hidden></p>`,
    `${isNew ? '' : '<button class="btn btn--red" id="fDel" style="margin-right:auto">Excluir</button>'}<button class="btn btn--line" data-x2>Cancelar</button><button class="btn btn--ink" id="fSave">Salvar produto</button>`);
  const drawImgs = () => {
    $('#fUp').innerHTML = images.map((im, i) => `<div class="up__i ${i ? '' : 'main'}"><img src="${esc(imgUrl(im.url))}" alt=""><button data-rm="${i}" title="Remover">✕</button>${i ? `<button data-main="${i}" style="top:auto;bottom:3px;left:3px;right:auto;width:auto;padding:0 6px;border-radius:6px;font-size:.6rem">principal</button>` : '<em>PRINCIPAL</em>'}</div>`).join('') +
      `<label class="up__add"><input type="file" id="fFile" accept="image/*" multiple hidden><span style="font-size:1.4rem">＋</span>Adicionar</label>`;
    $('#fFile').onchange = guard(async (e) => {
      const fs = [...e.target.files]; if (!fs.length) return; const lab = $('.up__add', box); lab.innerHTML = '<span>Enviando…</span>';
      const fd = new FormData(); fs.forEach(f => fd.append('files', f));
      try { const r = await api('/upload', { method: 'POST', body: fd }); images = images.concat(r.files).slice(0, 12); } finally { drawImgs(); }
    });
  };
  drawImgs();
  $('#fUp').onclick = e => { const rm = e.target.closest('[data-rm]'), mn = e.target.closest('[data-main]');
    if (rm) { images.splice(+rm.dataset.rm, 1); drawImgs(); } else if (mn) { const [x] = images.splice(+mn.dataset.main, 1); images.unshift(x); drawImgs(); } };
  $('[data-x2]', box).onclick = closeModal;
  if (!isNew) $('#fDel').onclick = guard(async () => { if (!confirm('Excluir este produto?')) return; await api('/products/' + p.id, { method: 'DELETE' }); closeModal(); toast('Produto excluído'); VIEWS.produtos(); });
  $('#fSave').onclick = async () => {
    const er = $('#fErr'); er.hidden = true;
    const body = { name: $('#fName').value, category_id: $('#fCat').value, brand: $('#fBrand').value, price: $('#fPrice').value, promo_price: $('#fPromo').value, stock: $('#fStock').value, weight_g: $('#fWeight').value,
      sku: $('#fSku').value, tags: $('#fTags').value, short_desc: $('#fShort').value, description: $('#fDesc').value, active: $('#fActive').checked, featured: $('#fFeat').checked,
      requires_prescription: $('#fRx').checked, price_on_request: $('#fReq').checked, images };
    if (!body.name.trim()) { er.textContent = 'Informe o nome do produto.'; er.hidden = false; return; }
    const btn = $('#fSave'); btn.disabled = true;
    try { await api(isNew ? '/products' : '/products/' + p.id, { method: isNew ? 'POST' : 'PUT', body }); closeModal(); toast('Produto salvo'); VIEWS.produtos(); }
    catch (e) { er.textContent = e.message; er.hidden = false; btn.disabled = false; }
  };
}

/* =========================== CATEGORIAS =========================== */
VIEWS.categorias = async () => {
  const rows = await api('/categories');
  $('#barAct').innerHTML = '<button class="btn btn--ink" id="cNew">+ Nova categoria</button>'; $('#cNew').onclick = () => catModal();
  $('#view').innerHTML = `<div class="card" style="padding:0"><div class="tw"><table><thead><tr><th>Ordem</th><th>Ícone</th><th>Nome</th><th>Produtos</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(c => `<tr><td>${c.position}</td><td style="font-size:1.2rem">${esc(c.icon)}</td><td><b>${esc(c.name)}</b></td><td>${c.products}</td><td><span class="pill ${c.active ? 's-ativo' : 's-inativo'}">${c.active ? 'Visível' : 'Oculta'}</span></td><td style="text-align:right"><button class="btn btn--line btn--sm" data-e="${c.id}">Editar</button></td></tr>`).join('')}</tbody></table></div></div>
  <p class="note note--teal" style="margin-top:14px">As categorias aparecem na lateral do catálogo, na ordem definida aqui. O ícone é um símbolo curto (ex.: ✦ ❋ ☘).</p>`;
  $('#view').onclick = e => { const b = e.target.closest('[data-e]'); if (b) catModal(rows.find(r => r.id === +b.dataset.e)); };
};
function catModal(c) {
  const isNew = !c; c = c || { name: '', icon: '✦', position: 0, active: true };
  const box = modal(isNew ? 'Nova categoria' : 'Editar categoria', `<div class="fld"><label>Nome</label><input id="cName" value="${esc(c.name)}"></div><div class="r2"><div class="fld"><label>Ícone</label><input id="cIcon" value="${esc(c.icon)}" maxlength="3"></div><div class="fld"><label>Ordem</label><input id="cPos" type="number" value="${c.position}"></div></div><div class="chk"><label><input type="checkbox" id="cAct" ${c.active ? 'checked' : ''}> Visível no catálogo</label></div>`,
    `${isNew ? '' : '<button class="btn btn--red" id="cDel" style="margin-right:auto">Excluir</button>'}<button class="btn btn--line" data-x2>Cancelar</button><button class="btn btn--ink" id="cSave">Salvar</button>`, 'sm');
  $('[data-x2]', box).onclick = closeModal;
  if (!isNew) $('#cDel').onclick = guard(async () => { if (!confirm('Excluir categoria? Os produtos ficarão sem categoria.')) return; await api('/categories/' + c.id, { method: 'DELETE' }); closeModal(); VIEWS.categorias(); });
  $('#cSave').onclick = guard(async () => { await api(isNew ? '/categories' : '/categories/' + c.id, { method: isNew ? 'POST' : 'PUT', body: { name: $('#cName').value, icon: $('#cIcon').value, position: $('#cPos').value, active: $('#cAct').checked } }); closeModal(); toast('Categoria salva'); VIEWS.categorias(); });
}

/* =========================== MERCADO LIVRE =========================== */
const ML_ST = { active: ['Ativo', 's-ativo'], paused: ['Pausado', 's-inativo'], closed: ['Encerrado', 's-cancelado'], under_review: ['Em revisão', 's-novo'] };
VIEWS.mercadolivre = async () => {
  const [st, prods] = await Promise.all([api('/ml/status'), api('/products')]);
  $('#view').innerHTML = `<div class="card" style="margin-bottom:16px"><h3>Conexão com o Mercado Livre</h3>
    ${st.connected ? `<p style="margin-bottom:12px">✅ Conectado como <b>${esc(st.nickname || 'vendedor')}</b> (ID ${esc(st.user_id)}).</p><button class="btn btn--line btn--sm" id="mlOff">Desconectar</button>`
      : `<p style="margin-bottom:12px">${st.configured ? 'Credenciais salvas. Falta autorizar a sua conta de vendedor.' : 'Cadastre o aplicativo no <a href="https://developers.mercadolivre.com.br/" target="_blank" rel="noopener">painel de desenvolvedores</a> e informe os dados abaixo.'}</p>`}
    <details ${st.connected ? '' : 'open'} style="margin-top:12px"><summary style="cursor:pointer;font-weight:700">Credenciais do aplicativo</summary><div style="margin-top:12px"><div class="r2"><div class="fld"><label>App ID</label><input id="mlApp" value="${esc(st.appId)}"></div><div class="fld"><label>Client Secret</label><input id="mlSec" type="password" placeholder="${st.configured ? '••••••••  (já salvo)' : ''}" autocomplete="off"></div></div>
      <div class="fld"><label>Redirect URI (cadastre exatamente esta URL no app do Mercado Livre)</label><input id="mlRed" value="${esc(st.redirectUri || (API || location.origin) + '/api/ml/callback')}"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn--ink btn--sm" id="mlSave">Salvar credenciais</button>${st.configured && !st.connected ? '<button class="btn btn--gold btn--sm" id="mlConn">Conectar conta do Mercado Livre</button>' : ''}</div></div></details></div>
  <div class="note">⚠️ <b>Atenção às regras do Mercado Livre:</b> medicamentos (inclusive manipulados e com receita) e vários itens de saúde são <b>proibidos ou restritos</b> na plataforma. Publique apenas produtos permitidos (ex.: dermocosméticos, cosméticos, suplementos alimentares regularizados, acessórios). A responsabilidade pela adequação do anúncio é da loja.</div>
  <div class="card" style="padding:0"><div style="padding:16px 20px 0"><h3>Produtos e anúncios</h3></div><div class="tw"><table><thead><tr><th></th><th>Produto</th><th>Preço</th><th>Anúncio</th><th></th></tr></thead><tbody>${prods.filter(p => p.active || p.ml_item_id).map(p => {
    const s = ML_ST[p.ml_status] || [p.ml_status || '', 's-inativo'];
    return `<tr><td style="width:60px"><img class="thumb" src="${esc(imgUrl(p.images[0]?.url) || PH)}" alt=""></td><td><b>${esc(p.name)}</b>${p.ml_last_error ? `<br><small class="err">${esc(p.ml_last_error)}</small>` : ''}</td><td>${p.price_on_request ? '—' : brl(p.promo_price || p.price)}</td>
    <td>${p.ml_item_id ? `<span class="pill ${s[1]}">${s[0]}</span><br><a href="${esc(p.ml_permalink || '#')}" target="_blank" rel="noopener" style="font-size:.78rem">${esc(p.ml_item_id)} ↗</a>` : '<small style="color:var(--muted)">não publicado</small>'}</td>
    <td style="text-align:right;white-space:nowrap">${!st.connected ? '' : p.ml_item_id ? `<button class="btn btn--line btn--sm" data-a="update" data-id="${p.id}">Atualizar preço/estoque</button> <button class="btn btn--line btn--sm" data-a="${p.ml_status === 'paused' ? 'active' : 'paused'}" data-id="${p.id}">${p.ml_status === 'paused' ? 'Reativar' : 'Pausar'}</button> <button class="btn btn--line btn--sm" data-a="sync" data-id="${p.id}">↻</button> <button class="btn btn--red btn--sm" data-a="unlink" data-id="${p.id}" title="Desvincular (não exclui no ML)">✕</button>` : ''}
    ${st.connected && !p.ml_item_id ? `<button class="btn btn--gold btn--sm" data-a="publish" data-id="${p.id}">Publicar no ML</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div></div>`;
  if ($('#mlOff')) $('#mlOff').onclick = guard(async () => { if (!confirm('Desconectar o Mercado Livre?')) return; await api('/ml/disconnect', { method: 'POST' }); VIEWS.mercadolivre(); });
  $('#mlSave').onclick = guard(async () => { await api('/ml/config', { method: 'PUT', body: { appId: $('#mlApp').value, secret: $('#mlSec').value, redirectUri: $('#mlRed').value } }); toast('Credenciais salvas'); VIEWS.mercadolivre(); });
  if ($('#mlConn')) $('#mlConn').onclick = guard(async () => { const r = await api('/ml/auth-url'); location.href = r.url; });
  $('#view').onclick = guard(async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return; const id = b.dataset.id, a = b.dataset.a; const p = prods.find(x => x.id === +id);
    if (a === 'publish') return mlPublishModal(p);
    if (a === 'unlink' && !confirm('Desvincular este produto do anúncio? (o anúncio continua no Mercado Livre)')) return;
    b.disabled = true;
    if (a === 'update') await api(`/ml/products/${id}/update`, { method: 'POST' });
    else if (a === 'sync') await api(`/ml/products/${id}/sync`, { method: 'POST' });
    else if (a === 'unlink') await api(`/ml/products/${id}/unlink`, { method: 'POST' });
    else await api(`/ml/products/${id}/status`, { method: 'POST', body: { status: a } });
    toast('Feito!'); VIEWS.mercadolivre();
  });
};
function mlPublishModal(p) {
  const box = modal('Publicar no Mercado Livre', `
    <div class="fld"><label>Título do anúncio (máx. 60 caracteres)</label><input id="mTitle" maxlength="60" value="${esc((p.ml_title || p.name).slice(0, 60))}"><small id="mCount"></small></div>
    <div class="fld"><label>Categoria do Mercado Livre</label><div class="copy"><input id="mCat" placeholder="Ex.: MLB1234" value="${esc(p.ml_category_id || '')}"><button class="btn btn--line btn--sm" id="mPred">Sugerir pelo título</button></div><div id="mPreds" style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap"></div></div>
    <div class="r3"><div class="fld"><label>Tipo de anúncio</label><select id="mType"><option value="gold_special">Clássico</option><option value="gold_pro">Premium</option></select></div>
      <div class="fld"><label>Quantidade</label><input id="mQty" type="number" min="1" value="${p.stock || 1}"></div><div class="fld"><label>Preço</label><input value="${brl(p.promo_price || p.price)}" disabled></div></div>
    <div class="fld"><label>Atributos obrigatórios da categoria</label><div id="mAttrs"><small>Escolha a categoria para carregar os campos exigidos (marca, GTIN, etc.).</small></div></div>
    <p class="err" id="mErr" hidden></p>`, `<button class="btn btn--line" data-x2>Cancelar</button><button class="btn btn--gold" id="mGo">Publicar agora</button>`);
  const count = () => $('#mCount').textContent = `${$('#mTitle').value.length}/60`; $('#mTitle').oninput = count; count();
  $('[data-x2]', box).onclick = closeModal;
  const loadAttrs = guard(async () => {
    const id = $('#mCat').value.trim(); if (!id) return; $('#mAttrs').innerHTML = '<small>Carregando…</small>';
    const attrs = await api(`/ml/category/${encodeURIComponent(id)}/attributes`); const have = Object.fromEntries((p.ml_attributes || []).map(a => [a.id, a.value_name]));
    if (p.brand) have.BRAND = have.BRAND || p.brand;
    $('#mAttrs').innerHTML = attrs.length ? `<div class="r2">${attrs.map(a => `<div class="fld"><label>${esc(a.name)}${a.required ? ' *' : ''}</label><input data-attr="${esc(a.id)}" value="${esc(have[a.id] || '')}" ${a.values.length ? `list="dl-${esc(a.id)}"` : ''} placeholder="${esc(a.hint)}">${a.values.length ? `<datalist id="dl-${esc(a.id)}">${a.values.map(v => `<option value="${esc(v)}">`).join('')}</datalist>` : ''}</div>`).join('')}</div>` : '<small>Nenhum atributo obrigatório extra.</small>';
  });
  $('#mCat').onchange = loadAttrs; if (p.ml_category_id) loadAttrs();
  $('#mPred').onclick = guard(async () => { const r = await api('/ml/predict?q=' + encodeURIComponent($('#mTitle').value)); $('#mPreds').innerHTML = r.length ? r.map(c => `<button class="btn btn--line btn--sm" data-c="${esc(c.category_id)}">${esc(c.category_name)} <small>(${esc(c.category_id)})</small></button>`).join('') : '<small>Sem sugestões — informe o ID manualmente.</small>';
    $('#mPreds').onclick = ev => { const x = ev.target.closest('[data-c]'); if (x) { $('#mCat').value = x.dataset.c; loadAttrs(); } }; });
  $('#mGo').onclick = async () => {
    const er = $('#mErr'); er.hidden = true; const btn = $('#mGo'); btn.disabled = true; btn.textContent = 'Publicando…';
    const attributes = $$('[data-attr]', box).filter(i => i.value.trim()).map(i => ({ id: i.dataset.attr, value_name: i.value.trim() }));
    try { const r = await api(`/ml/products/${p.id}/publish`, { method: 'POST', body: { title: $('#mTitle').value, category_id: $('#mCat').value.trim(), listing_type: $('#mType').value, quantity: $('#mQty').value, attributes } });
      closeModal(); toast('Anúncio publicado! ' + (r.permalink || '')); VIEWS.mercadolivre(); }
    catch (e) { er.textContent = e.message; er.hidden = false; btn.disabled = false; btn.textContent = 'Publicar agora'; }
  };
}

/* =========================== FRETE =========================== */
const SCOPE = { city: 'Cidade', uf: 'Estado (UF)', cep_range: 'Faixa de CEP', all: 'Todo o Brasil' };
VIEWS.frete = async () => {
  const [rows, s] = await Promise.all([api('/shipping'), api('/settings')]);
  $('#barAct').innerHTML = '<button class="btn btn--ink" id="rNew">+ Nova regra</button>'; $('#rNew').onclick = () => ruleModal();
  $('#view').innerHTML = `<div class="note note--teal">O cliente informa o CEP no carrinho e vê as opções. Para cada modalidade vale a regra <b>mais específica</b> (cidade → faixa de CEP → UF → Brasil). Preço final = valor base + valor por kg adicional (após o 1º kg); frete grátis acima do valor informado.
    ${s.melhor_envio ? '<br>✅ <b>Melhor Envio ativo</b>: cotações de PAC/SEDEX em tempo real substituem as regras “Envio” fora das cidades com entrega local.' : '<br>Quer cotação real dos Correios? Defina <code>MELHOR_ENVIO_TOKEN</code> no Railway.'}</div>
  <div class="card" style="padding:0"><div class="tw"><table><thead><tr><th>Regra</th><th>Modalidade</th><th>Abrangência</th><th>Valor</th><th>+ por kg</th><th>Grátis acima</th><th>Prazo</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${esc(r.name)}</b>${r.active ? '' : ' <span class="pill s-inativo">off</span>'}</td><td>${DELIV[r.method]}</td><td>${SCOPE[r.scope]}${r.scope_value ? ': ' + esc(r.scope_value) : ''}</td><td>${brl(r.price)}</td><td>${brl(r.price_per_kg)}</td><td>${r.free_above ? brl(r.free_above) : '—'}</td><td>${esc(r.deadline)}</td><td style="text-align:right"><button class="btn btn--line btn--sm" data-e="${r.id}">Editar</button></td></tr>`).join('')}</tbody></table></div></div>`;
  $('#view').onclick = e => { const b = e.target.closest('[data-e]'); if (b) ruleModal(rows.find(r => r.id === +b.dataset.e)); };
};
function ruleModal(r) {
  const isNew = !r; r = r || { name: '', method: 'envio', scope: 'uf', scope_value: '', price: 0, price_per_kg: 0, free_above: '', deadline: '', active: true, position: 10 };
  const sel = (v, o) => Object.entries(o).map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');
  const box = modal(isNew ? 'Nova regra de frete' : 'Editar regra', `<div class="fld"><label>Nome exibido ao cliente</label><input id="rName" value="${esc(r.name)}"></div>
    <div class="r3"><div class="fld"><label>Modalidade</label><select id="rMethod">${sel(r.method, DELIV)}</select></div><div class="fld"><label>Abrangência</label><select id="rScope">${sel(r.scope, SCOPE)}</select></div><div class="fld"><label>Valor da abrangência</label><input id="rVal" value="${esc(r.scope_value)}" placeholder="Ponta Grossa | PR,SC | 84000000-84999999"></div></div>
    <div class="r4"><div class="fld"><label>Valor base (R$)</label><input id="rPrice" value="${dec(r.price)}"></div><div class="fld"><label>+ por kg extra</label><input id="rKg" value="${dec(r.price_per_kg)}"></div><div class="fld"><label>Grátis acima de</label><input id="rFree" value="${dec(r.free_above)}"></div><div class="fld"><label>Ordem</label><input id="rPos" type="number" value="${r.position}"></div></div>
    <div class="fld"><label>Prazo (texto)</label><input id="rDead" value="${esc(r.deadline)}" placeholder="2 a 5 dias úteis"></div><div class="chk"><label><input type="checkbox" id="rAct" ${r.active ? 'checked' : ''}> Regra ativa</label></div>`,
    `${isNew ? '' : '<button class="btn btn--red" id="rDel" style="margin-right:auto">Excluir</button>'}<button class="btn btn--line" data-x2>Cancelar</button><button class="btn btn--ink" id="rSave">Salvar</button>`);
  $('[data-x2]', box).onclick = closeModal;
  if (!isNew) $('#rDel').onclick = guard(async () => { if (!confirm('Excluir regra?')) return; await api('/shipping/' + r.id, { method: 'DELETE' }); closeModal(); VIEWS.frete(); });
  $('#rSave').onclick = guard(async () => { await api(isNew ? '/shipping' : '/shipping/' + r.id, { method: isNew ? 'POST' : 'PUT', body: { name: $('#rName').value, method: $('#rMethod').value, scope: $('#rScope').value, scope_value: $('#rVal').value, price: $('#rPrice').value, price_per_kg: $('#rKg').value, free_above: $('#rFree').value, deadline: $('#rDead').value, active: $('#rAct').checked, position: $('#rPos').value } }); closeModal(); toast('Regra salva'); VIEWS.frete(); });
}


/* =========================== BANNERS =========================== */
const bImg = (u, w = 600) => !u ? '' : (u.startsWith('/uploads/') ? API + u : (/res\.cloudinary\.com/.test(u) && u.includes('/upload/') && !/\/upload\/[a-z_]+,/.test(u) ? u.replace('/upload/', `/upload/f_auto,q_auto,w_${w}/`) : u));
const bLocal = (v) => v ? toLocalInput(v) : '';
function bannerStatus(b) {
  const n = Date.now();
  if (!b.active) return ['inativo', 'Desligado'];
  if (b.starts_at && new Date(b.starts_at) > n) return ['novo', 'Agendado'];
  if (b.ends_at && new Date(b.ends_at) < n) return ['cancelado', 'Expirado'];
  return ['ativo', 'No ar'];
}
VIEWS.banners = async () => {
  const rows = await api('/banners');
  $('#barAct').innerHTML = '<button class="btn btn--ink" id="bNew">+ Novo banner</button>'; $('#bNew').onclick = () => bannerModal();
  const live = rows.filter(b => bannerStatus(b)[0] === 'ativo').length;
  $('#view').innerHTML = `<div class="note note--teal">Os banners aparecem em um carrossel logo abaixo da faixa inicial do catálogo, na ordem abaixo (menor número primeiro). Com <b>um</b> banner ele fica fixo; com <b>dois ou mais</b> eles passam sozinhos.
    Tamanho recomendado: <b>1600 × 600 px</b> no computador e <b>1000 × 800 px</b> no celular (opcional). JPG, PNG ou WEBP até 8 MB. Agora há <b>${live}</b> no ar.</div>
    ${rows.length ? `<div class="bgrid">${rows.map(b => { const [k, l] = bannerStatus(b); return `<article class="card bcard">
      <div class="bcard__img"><img src="${esc(bImg(b.image_url, 700))}" alt="" loading="lazy">${b.mobile_url ? '<span class="bcard__m" title="Tem versão para celular">📱</span>' : ''}</div>
      <div class="bcard__b"><div class="bcard__t"><b>${esc(b.title || 'Sem título')}</b><span class="pill s-${k}">${l}</span></div>
        <small>${b.starts_at || b.ends_at ? `${b.starts_at ? 'De ' + dt(b.starts_at) : ''}${b.ends_at ? ' até ' + dt(b.ends_at) : ''}` : 'Sem prazo definido'}</small>
        <small>${b.link_url ? 'Link: ' + esc(b.link_url) : 'Sem link'} · ${b.clicks} clique${b.clicks === 1 ? '' : 's'} · ordem ${b.position}</small>
        <div class="bcard__a"><button class="btn btn--line btn--sm" data-e="${b.id}">Editar</button><button class="btn btn--line btn--sm" data-t="${b.id}">${b.active ? 'Desligar' : 'Ligar'}</button></div></div></article>`; }).join('')}</div>`
    : '<div class="card"><p class="empty">Nenhum banner ainda. Clique em <b>+ Novo banner</b> para criar o primeiro.</p></div>'}`;
  $('#view').onclick = guard(async (e) => {
    const eb = e.target.closest('[data-e]'); if (eb) return bannerModal(rows.find(r => r.id === +eb.dataset.e));
    const tb = e.target.closest('[data-t]'); if (tb) { const b = rows.find(r => r.id === +tb.dataset.t); await api('/banners/' + b.id, { method: 'PUT', body: { ...b, active: !b.active } }); toast(b.active ? 'Banner desligado' : 'Banner ligado'); VIEWS.banners(); }
  });
};
async function bannerModal(b) {
  const isNew = !b; b = b || { title: '', subtitle: '', button_label: '', link_url: '', image_url: '', image_public_id: '', mobile_url: '', mobile_public_id: '', show_text: false, text_theme: 'light', active: true, starts_at: null, ends_at: null, position: 0 };
  const cats = await api('/categories').catch(() => []);
  const S = { ...b };
  const box = modal(isNew ? 'Novo banner' : 'Editar banner', `
    <div class="r2">
      <div class="fld"><label>Imagem — computador * <small>(1600 × 600)</small></label><div class="bup" id="upD"></div><input type="file" id="fD" accept="image/jpeg,image/png,image/webp" hidden></div>
      <div class="fld"><label>Imagem — celular <small>(1000 × 800, opcional)</small></label><div class="bup bup--m" id="upM"></div><input type="file" id="fM" accept="image/jpeg,image/png,image/webp" hidden></div>
    </div>
    <div class="fld"><label>Título (nome do banner)</label><input id="bTitle" value="${esc(S.title)}" maxlength="120" placeholder="Ex.: Semana do Skin Care — 15% off"></div>
    <div class="chk"><label><input type="checkbox" id="bShow" ${S.show_text ? 'checked' : ''}> Escrever texto e botão sobre a imagem</label></div>
    <div id="bTxt">
      <div class="fld"><label>Subtítulo</label><input id="bSub" value="${esc(S.subtitle)}" maxlength="220" placeholder="Ex.: Fórmulas personalizadas com preço especial até domingo"></div>
      <div class="r2"><div class="fld"><label>Texto do botão</label><input id="bBtn" value="${esc(S.button_label)}" maxlength="40" placeholder="Ver ofertas"></div>
      <div class="fld"><label>Cor do texto</label><select id="bTheme"><option value="light" ${S.text_theme !== 'dark' ? 'selected' : ''}>Claro (para imagens escuras)</option><option value="dark" ${S.text_theme === 'dark' ? 'selected' : ''}>Escuro (para imagens claras)</option></select></div></div>
    </div>
    <div class="fld"><label>Link ao clicar</label><input id="bLink" value="${esc(S.link_url)}" placeholder="Cole um endereço ou use os atalhos abaixo">
      <div class="chips" id="bChips"><button type="button" data-l="/#catalogo">Catálogo</button><button type="button" data-l="whatsapp">WhatsApp da loja</button>${cats.filter(c => c.active).map(c => `<button type="button" data-l="/categoria/${esc(c.slug)}">${esc(c.name)}</button>`).join('')}<button type="button" data-l="">Sem link</button></div></div>
    <div class="r3"><div class="fld"><label>Começa em</label><input type="datetime-local" id="bFrom" value="${bLocal(S.starts_at)}"><small>Vazio = já.</small></div>
      <div class="fld"><label>Termina em</label><input type="datetime-local" id="bTo" value="${bLocal(S.ends_at)}"><small>Vazio = sem fim.</small></div>
      <div class="fld"><label>Ordem</label><input type="number" id="bPos" value="${S.position}"><small>Menor aparece primeiro.</small></div></div>
    <div class="chk"><label><input type="checkbox" id="bAct" ${S.active ? 'checked' : ''}> Banner ligado</label></div>
    <p class="err" id="bErr" hidden></p>`,
    `${isNew ? '' : '<button class="btn btn--red" id="bDel" style="margin-right:auto">Excluir</button>'}<button class="btn btn--line" data-x2>Cancelar</button><button class="btn btn--ink" id="bSave">Salvar</button>`, 'mdl--lg');
  $('[data-x2]', box).onclick = closeModal;
  const draw = () => {
    $('#upD').innerHTML = S.image_url ? `<img src="${esc(bImg(S.image_url, 800))}" alt=""><button type="button" class="btn btn--line btn--sm" data-pick="D">Trocar imagem</button>` : '<button type="button" class="bup__empty" data-pick="D"><b>＋</b>Enviar imagem</button>';
    $('#upM').innerHTML = S.mobile_url ? `<img src="${esc(bImg(S.mobile_url, 500))}" alt=""><span class="bup__row"><button type="button" class="btn btn--line btn--sm" data-pick="M">Trocar</button><button type="button" class="btn btn--red btn--sm" data-rm="M">Remover</button></span>` : '<button type="button" class="bup__empty" data-pick="M"><b>＋</b>Enviar (opcional)</button>';
    $('#bTxt').style.display = $('#bShow').checked ? '' : 'none';
  };
  draw();
  $('#bShow').onchange = draw;
  box.addEventListener('click', e => {
    const p = e.target.closest('[data-pick]'); if (p) return $('#f' + p.dataset.pick).click();
    const r = e.target.closest('[data-rm]'); if (r) { S.mobile_url = ''; S.mobile_public_id = ''; draw(); }
    const c = e.target.closest('#bChips [data-l]'); if (c) $('#bLink').value = c.dataset.l;
  });
  const up = (id, kind) => $(id).onchange = guard(async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    if (f.size > 8 * 1024 * 1024) return toast('Imagem acima de 8 MB.', true);
    const fd = new FormData(); fd.append('files', f); toast('Enviando imagem…');
    const r = await api('/upload?folder=banners', { method: 'POST', body: fd }); const x = r.files[0];
    if (kind === 'D') { S.image_url = x.url; S.image_public_id = x.public_id; } else { S.mobile_url = x.url; S.mobile_public_id = x.public_id; }
    ev.target.value = ''; draw(); toast('Imagem enviada');
  });
  up('#fD', 'D'); up('#fM', 'M');
  if (!isNew) $('#bDel').onclick = guard(async () => { if (!confirm('Excluir este banner?')) return; await api('/banners/' + b.id, { method: 'DELETE' }); closeModal(); toast('Banner excluído'); VIEWS.banners(); });
  $('#bSave').onclick = async () => {
    const er = $('#bErr'); er.hidden = true;
    if (!S.image_url) { er.textContent = 'Envie a imagem do computador.'; er.hidden = false; return; }
    if ($('#bFrom').value && $('#bTo').value && $('#bTo').value < $('#bFrom').value) { er.textContent = 'A data final precisa ser depois da inicial.'; er.hidden = false; return; }
    try {
      await api(isNew ? '/banners' : '/banners/' + b.id, { method: isNew ? 'POST' : 'PUT', body: { title: $('#bTitle').value, subtitle: $('#bSub').value, button_label: $('#bBtn').value, text_theme: $('#bTheme').value, show_text: $('#bShow').checked,
        link_url: $('#bLink').value, image_url: S.image_url, image_public_id: S.image_public_id, mobile_url: S.mobile_url, mobile_public_id: S.mobile_public_id,
        starts_at: $('#bFrom').value ? new Date($('#bFrom').value).toISOString() : '', ends_at: $('#bTo').value ? new Date($('#bTo').value).toISOString() : '', position: $('#bPos').value, active: $('#bAct').checked } });
      closeModal(); toast('Banner salvo'); VIEWS.banners();
    } catch (x) { er.textContent = x.message; er.hidden = false; }
  };
}

/* =========================== AGENDA =========================== */
let calMonth = new Date(); calMonth.setDate(1);
const KIND = { atendimento: 'Atendimento', consulta: 'Consulta', retirada: 'Retirada', entrega: 'Entrega', manipulacao: 'Manipulação', outro: 'Outro' };
VIEWS.agenda = async () => {
  const from = new Date(calMonth.getFullYear(), calMonth.getMonth(), 1 - 7), to = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 8);
  const r = await api(`/agenda?from=${from.toISOString()}&to=${to.toISOString()}`);
  $('#barAct').innerHTML = '<button class="btn btn--ink" id="aNew">+ Compromisso</button>'; $('#aNew').onclick = () => apptModal();
  const y = calMonth.getFullYear(), m = calMonth.getMonth(); const first = new Date(y, m, 1); const start = new Date(y, m, 1 - first.getDay());
  const days = []; for (let i = 0; i < 42; i++) days.push(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const key = (d) => d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); const today = key(new Date());
  const by = {}; r.items.forEach(a => (by[key(new Date(a.starts_at))] ||= []).push(a));
  const feed = (API || location.origin) + '/api/agenda/feed/' + r.feed_token + '.ics';
  $('#view').innerHTML = `<div class="card" style="margin-bottom:16px"><div style="display:flex;align-items:center;gap:10px;margin-bottom:14px"><button class="btn btn--line btn--sm" id="cPrev">‹</button><h3 style="margin:0;flex:1;text-align:center;font-size:1rem;color:var(--ink);letter-spacing:.06em">${first.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }).toUpperCase()}</h3><button class="btn btn--line btn--sm" id="cNext">›</button><button class="btn btn--line btn--sm" id="cToday">Hoje</button></div>
    <div class="cal">${['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(d => `<div class="cal__h">${d}</div>`).join('')}${days.map(d => `<div class="cal__d ${d.getMonth() !== m ? 'out' : ''} ${key(d) === today ? 'today' : ''}" data-day="${d.toISOString()}"><span class="n">${d.getDate()}</span>${(by[key(d)] || []).slice(0, 3).map(a => `<div class="ev k-${a.kind} ${a.status === 'cancelado' ? 'cancel' : ''}" data-ev="${a.id}" title="${esc(a.title)}">${new Date(a.starts_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} ${esc(a.title)}</div>`).join('')}${(by[key(d)] || []).length > 3 ? `<small>+${by[key(d)].length - 3}</small>` : ''}</div>`).join('')}</div></div>
  <div class="card"><h3>Sincronizar com o Google Agenda / Outlook / Apple</h3><p style="margin-bottom:10px;color:var(--muted)">Assine este endereço (somente leitura) no seu calendário: no Google Agenda, <b>Outras agendas → Por URL</b>. Os compromissos criados aqui passam a aparecer lá automaticamente. A integração de escrita (criar eventos direto na API do Google) já está com o campo reservado no banco para a próxima etapa.</p><div class="copy"><input id="feedUrl" readonly value="${esc(feed)}"><button class="btn btn--line btn--sm" id="feedCopy">Copiar</button></div></div>`;
  $('#cPrev').onclick = () => { calMonth.setMonth(calMonth.getMonth() - 1); VIEWS.agenda(); }; $('#cNext').onclick = () => { calMonth.setMonth(calMonth.getMonth() + 1); VIEWS.agenda(); };
  $('#cToday').onclick = () => { calMonth = new Date(); calMonth.setDate(1); VIEWS.agenda(); };
  $('#feedCopy').onclick = () => { $('#feedUrl').select(); try { navigator.clipboard.writeText($('#feedUrl').value); } catch (e) { document.execCommand('copy'); } toast('Endereço copiado'); };
  $('.cal').onclick = e => { const ev = e.target.closest('[data-ev]'); if (ev) return apptModal(r.items.find(a => a.id === +ev.dataset.ev)); const d = e.target.closest('[data-day]'); if (d) { const x = new Date(d.dataset.day); x.setHours(9, 0, 0, 0); apptModal(null, { starts_at: x.toISOString() }); } };
};
const toLocalInput = (iso) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
function apptModal(a, pre) {
  const isNew = !a || !a.id; a = a || { title: '', kind: 'atendimento', status: 'agendado', starts_at: new Date(Date.now() + 3600000).toISOString(), ...(pre || {}) };
  if (pre && !a.id) a = { title: '', kind: 'atendimento', status: 'agendado', starts_at: new Date(Date.now() + 3600000).toISOString(), ...pre };
  const sel = (v, o) => Object.entries(o).map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');
  const box = modal(isNew ? 'Novo compromisso' : 'Editar compromisso', `<div class="fld"><label>Título</label><input id="aTitle" value="${esc(a.title || '')}"></div>
    <div class="r2"><div class="fld"><label>Tipo</label><select id="aKind">${sel(a.kind, KIND)}</select></div><div class="fld"><label>Status</label><select id="aStatus">${sel(a.status, { agendado: 'Agendado', confirmado: 'Confirmado', concluido: 'Concluído', cancelado: 'Cancelado' })}</select></div></div>
    <div class="r2"><div class="fld"><label>Início</label><input type="datetime-local" id="aStart" value="${toLocalInput(a.starts_at)}"></div><div class="fld"><label>Fim</label><input type="datetime-local" id="aEnd" value="${a.ends_at ? toLocalInput(a.ends_at) : ''}"></div></div>
    <div class="r2"><div class="fld"><label>Cliente</label><input id="aCli" value="${esc(a.customer_name || '')}"></div><div class="fld"><label>WhatsApp</label><input id="aPhone" value="${esc(a.phone || '')}"></div></div>
    <div class="fld"><label>Observações</label><textarea id="aNotes">${esc(a.notes || '')}</textarea></div>${a.phone ? `<a class="btn btn--wa btn--sm" target="_blank" rel="noopener" href="https://wa.me/${waPhone(a.phone)}">Chamar no WhatsApp</a>` : ''}`,
    `${isNew ? '' : '<button class="btn btn--red" id="aDel" style="margin-right:auto">Excluir</button>'}<button class="btn btn--line" data-x2>Cancelar</button><button class="btn btn--ink" id="aSave">Salvar</button>`, 'sm');
  $('[data-x2]', box).onclick = closeModal;
  if (!isNew) $('#aDel').onclick = guard(async () => { if (!confirm('Excluir compromisso?')) return; await api('/agenda/' + a.id, { method: 'DELETE' }); closeModal(); if (location.hash.startsWith('#/agenda')) VIEWS.agenda(); });
  $('#aSave').onclick = guard(async () => {
    const body = { title: $('#aTitle').value, kind: $('#aKind').value, status: $('#aStatus').value, starts_at: new Date($('#aStart').value).toISOString(), ends_at: $('#aEnd').value ? new Date($('#aEnd').value).toISOString() : '', customer_name: $('#aCli').value, phone: $('#aPhone').value, notes: $('#aNotes').value, order_id: a.order_id || '' };
    if (isNaN(new Date($('#aStart').value))) return toast('Informe a data de início.', true);
    await api(isNew ? '/agenda' : '/agenda/' + a.id, { method: isNew ? 'POST' : 'PUT', body }); closeModal(); toast('Compromisso salvo'); if (location.hash.startsWith('#/agenda')) VIEWS.agenda();
  });
}

/* =========================== CONFIGURAÇÕES =========================== */
VIEWS.config = async () => {
  const s = await api('/settings'); const f = (id, l, v, ph = '') => `<div class="fld"><label>${l}</label><input id="${id}" value="${esc(v ?? '')}" placeholder="${ph}"></div>`;
  $('#view').innerHTML = `<div class="cols2"><div class="card"><h3>Dados da loja</h3>${f('sName', 'Nome', s.name)}${f('sTag', 'Subtítulo', s.tagline)}
    <div class="r2">${f('sWa', 'WhatsApp para pedidos (com DDI 55)', s.whatsapp, '5542988114145')}${f('sPhone', 'Telefone', s.phone)}</div><div class="r2">${f('sMail', 'E-mail', s.email)}${f('sInsta', 'Instagram', s.instagram)}</div>
    ${f('sAddr', 'Endereço', s.address)}${f('sHours', 'Horário de atendimento', s.hours)}<div class="r2">${f('sCep', 'CEP de origem (frete)', s.origin_cep)}${f('sMin', 'Pedido mínimo (R$)', dec(s.min_order))}</div>${f('sPix', 'Texto sobre pagamento (aparece no checkout)', s.pix_note)}</div>
  <div style="display:flex;flex-direction:column;gap:18px"><div class="card"><h3>Seção “Sobre”</h3>${f('sAT', 'Título', s.about_title)}<div class="fld"><label>Texto (separe parágrafos com linha em branco)</label><textarea id="sAbout" style="min-height:220px">${esc(s.about)}</textarea></div></div>
    <div class="card"><h3>Alterar senha</h3><div class="r2"><div class="fld"><label>Senha atual</label><input type="password" id="pCur" autocomplete="current-password"></div><div class="fld"><label>Nova senha (mín. 8)</label><input type="password" id="pNew" autocomplete="new-password"></div></div><button class="btn btn--line btn--sm" id="pSave">Alterar senha</button></div></div></div>
  <div style="margin-top:18px"><button class="btn btn--ink" id="sSave">Salvar configurações</button></div>`;
  $('#sSave').onclick = guard(async () => { await api('/settings', { method: 'PUT', body: { name: $('#sName').value, tagline: $('#sTag').value, whatsapp: $('#sWa').value, phone: $('#sPhone').value, email: $('#sMail').value, instagram: $('#sInsta').value, address: $('#sAddr').value, hours: $('#sHours').value, origin_cep: $('#sCep').value, min_order: $('#sMin').value, pix_note: $('#sPix').value, about_title: $('#sAT').value, about: $('#sAbout').value } }); toast('Configurações salvas'); });
  $('#pSave').onclick = guard(async () => { await api('/password', { method: 'POST', body: { current: $('#pCur').value, next: $('#pNew').value } }); $('#pCur').value = $('#pNew').value = ''; toast('Senha alterada'); });
};


/* =========================== MENSALIDADE (Pix) =========================== */
const fdate = (iso) => iso ? iso.split('-').reverse().join('/') : '';
const BSTATE = { pago: ['Pago', 'ok'], em_dia: ['Em dia', 'ok'], vence_em_breve: ['Vence em breve', 'warn'], atrasado: ['Em atraso', 'bad'], nao_iniciada: ['Ainda não iniciada', 'off'] };
function billText(b) {
  if (b.state === 'nao_iniciada') return `A primeira cobrança é em <b>${b.first_charge_label}</b> (todo dia ${b.due_day}). Os dados de pagamento já ficam aqui.`;
  if (b.state === 'pago') return `Mensalidade de <b>${b.month_label}</b> paga. Próximo vencimento: <b>${fdate(b.next_due)}</b>.`;
  if (b.state === 'atrasado') return `A mensalidade de <b>${b.month_label}</b> venceu em ${fdate(b.due_date)} (há ${-b.days_to_due} dia${b.days_to_due === -1 ? '' : 's'}). Pague pelo Pix e envie o comprovante.`;
  return b.days_to_due === 0 ? `A mensalidade de <b>${b.month_label}</b> <b>vence hoje</b>.` : `A mensalidade de <b>${b.month_label}</b> vence em <b>${b.days_to_due} dia${b.days_to_due === 1 ? '' : 's'}</b> (${fdate(b.due_date)}).`;
}
async function loadBill() {
  const bar = $('#billBar'); if (!bar) return;
  try {
    const b = await api('/billing'); window.BILL = b;
    if (!b.remind || (location.hash || '').startsWith('#/mensalidade')) { bar.hidden = true; return; }
    bar.className = 'billbar billbar--' + (b.state === 'atrasado' ? 'bad' : 'warn');
    bar.innerHTML = `<span>💳 ${billText(b)}</span><a href="#/mensalidade" class="btn btn--gold btn--sm">Pagar / enviar comprovante</a>`; bar.hidden = false;
  } catch (e) { bar.hidden = true; }
}
async function copyText(t) { try { await navigator.clipboard.writeText(t); } catch (e) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch (x) {} a.remove(); } }
VIEWS.mensalidade = async () => {
  const b = await api('/billing'); window.BILL = b; const [lab, cls] = BSTATE[b.state] || BSTATE.em_dia, money = brl(b.amount);
  $('#billBar').hidden = true;
  b.next_due = (() => { const [y, m] = b.month.split('-').map(Number), d = new Date(y, m, b.due_day); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  $('#view').innerHTML = `<div class="cols2">
    <div class="card bill"><h3>Mensalidade da plataforma</h3>
      <div class="bill__top"><div><div class="bill__val">${money}<small>/mês</small></div><p class="bill__desc">${esc(b.description)}</p></div><span class="bpill bpill--${cls}">${lab}</span></div>
      <p class="bill__txt">${billText(b)}</p>
      <div class="bill__rows"><div><small>Vencimento</small><b>todo dia ${b.due_day}</b></div><div><small>Chave Pix (CNPJ)</small><b>${b.pix_key.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')}</b></div><div><small>Recebedor</small><b>${esc(b.receiver)}</b></div></div>
      <div class="bill__acts"><a class="btn btn--gold" id="bWa" href="${b.whatsapp_url}" target="_blank" rel="noopener">📎 Enviar comprovante no WhatsApp</a>
        ${b.state === 'pago' ? '<button class="btn btn--line" id="bUnpaid">Desfazer “pago”</button>' : '<button class="btn btn--ink" id="bPaid">Já enviei — marcar como pago</button>'}</div>
      <p class="bill__hint">Depois de pagar, toque em “Enviar comprovante” (abre o WhatsApp com a mensagem pronta, é só anexar a imagem ou o PDF do comprovante). WhatsApp: (${b.phone.slice(2, 4)}) ${b.phone.slice(4, 9)}-${b.phone.slice(9)}.</p>
    </div>
    <div style="display:flex;flex-direction:column;gap:18px">
      <div class="card bill__pay"><h3>Pagar com Pix</h3>
        <div class="bill__qr">${b.qr_svg}</div>
        <p class="bill__qrhint">Abra o app do seu banco → Pix → <b>Ler QR Code</b>. O valor (${money}) já vem preenchido.</p>
        <div class="fld"><label>Pix copia e cola</label><textarea id="bCode" rows="3" readonly>${esc(b.pix_payload)}</textarea></div>
        <button class="btn btn--ink" id="bCopy" style="width:100%">Copiar código Pix</button>
        <button class="btn btn--line" id="bCopyKey" style="width:100%;margin-top:8px">Copiar chave Pix (CNPJ)</button></div>
      ${b.history.length ? `<div class="card"><h3>Pagamentos informados</h3><ul class="bill__hist">${b.history.map(h => `<li><span>${h.label}</span><span>✔ ${dt(h.at)}</span></li>`).join('')}</ul></div>` : ''}
    </div></div>`;
  $('#bCopy').onclick = async () => { await copyText(b.pix_payload); toast('Código Pix copiado'); };
  $('#bCopyKey').onclick = async () => { await copyText(b.pix_key); toast('Chave Pix copiada'); };
  $('#bCode').onclick = (e) => e.target.select();
  const set = (paid) => guard(async () => { await api('/billing/paid', { method: 'PUT', body: { month: b.month, paid } }); toast(paid ? 'Marcado como pago. Obrigado!' : 'Marcação desfeita'); VIEWS.mensalidade(); });
  if ($('#bPaid')) $('#bPaid').onclick = set(true); if ($('#bUnpaid')) $('#bUnpaid').onclick = set(false);
};

/* =========================== TOUR GUIADO =========================== */
const TOUR_KEY = 'eb_tour_v1';
const TOUR = [
  { title: 'Bem-vinda ao painel! 👋', text: 'Em poucos passos você conhece onde ficam os pedidos, produtos, banners, frete e tudo o mais. Dá para sair quando quiser e rever depois em <b>Tour guiado</b>, no menu.' },
  { route: 'painel', nav: 'painel', title: 'Painel', text: 'O resumo do dia: pedidos novos aguardando atendimento, vendas do período e os últimos pedidos. É a primeira tela quando você entra.' },
  { route: 'pedidos', nav: 'pedidos', el: '#split', title: 'Pedidos', text: 'Quando o cliente finaliza no site, o pedido aparece aqui. À <b>esquerda</b> fica a lista (filtre por status); ao <b>clicar</b> em um pedido, os detalhes abrem ao lado: contato do cliente, produtos, entrega e total. Daqui você chama o cliente no WhatsApp e atualiza o andamento (novo → em atendimento → pago → enviado…).' },
  { route: 'produtos', nav: 'produtos', el: '#barAct .btn', title: 'Produtos', text: 'Cadastre produtos com <b>fotos</b>, descrição, preço, preço promocional, categoria e estoque. Marque como <b>destaque</b> para aparecer primeiro e como <b>exige receita</b> quando necessário. Descrições bem escritas ajudam também a aparecer no Google.' },
  { route: 'categorias', nav: 'categorias', el: '#barAct .btn', title: 'Categorias', text: 'São as categorias que aparecem ao lado do catálogo. Defina o nome e a <b>ordem</b>; categorias sem produtos ficam escondidas do cliente.' },
  { route: 'banners', nav: 'banners', el: '#barAct .btn', title: 'Banners promocionais', text: 'Crie banners para campanhas: envie a imagem, escreva o texto (opcional), escolha para onde o clique leva e <b>agende</b> o início e o fim. Eles aparecem em um carrossel no topo do catálogo.' },
  { route: 'mercadolivre', nav: 'mercadolivre', title: 'Mercado Livre', text: 'Conecte a conta do Mercado Livre e publique produtos direto daqui. Atenção: o Mercado Livre <b>não permite</b> medicamentos e manipulados — use para cosméticos, suplementos permitidos e outros itens liberados.' },
  { route: 'frete', nav: 'frete', el: '#barAct .btn', title: 'Frete', text: 'Defina retirada na loja, entrega local e envio para outras regiões, por cidade, estado ou faixa de CEP. Você escolhe valor base, valor por kg, prazo e <b>frete grátis acima de</b> determinado valor.' },
  { route: 'agenda', nav: 'agenda', el: '#barAct .btn', title: 'Agenda', text: 'Registre atendimentos, retiradas e entregas. A agenda pode ser <b>assinada</b> no Google Agenda, Apple ou Outlook para ver os compromissos no celular.' },
  { route: 'mensalidade', nav: 'mensalidade', title: 'Mensalidade', text: 'Aqui ficam o <b>QR Code Pix</b> e o Pix copia e cola da mensalidade da plataforma (hospedagem e armazenamento das fotos). Depois de pagar, use <b>Enviar comprovante</b> — abre o WhatsApp com a mensagem pronta. Quando o vencimento se aproxima, um aviso aparece no topo do painel.' },
  { route: 'config', nav: 'config', title: 'Configurações', text: 'Dados da loja (WhatsApp que recebe os pedidos, telefone, endereço, horário), texto do “Sobre” e a <b>troca de senha</b> do painel. Mantenha tudo atualizado: o site usa essas informações.' },
  { sel: '#editBtn', title: 'Editar textos no site', text: 'Abre o site em <b>modo de edição</b>: clique em qualquer texto com contorno dourado (título, apresentação, “Como pedir”, “Sobre nós”, contato…), altere e clique fora — salva sozinho. Use *asteriscos* para destacar uma palavra em dourado. Para voltar ao texto original, use <b>Restaurar original</b>.' },
  { sel: '.nav__foot a', title: 'Ver catálogo', text: 'Abre o site como o cliente vê, em outra aba. Depois de mudar algo, vale conferir por lá.' },
  { title: 'Pronto! ✨', text: 'Comece cadastrando categorias e produtos, depois ajuste o frete e as informações da loja. Se esquecer algo, o <b>Tour guiado</b> fica sempre no menu.' }
];
const tourSeen = () => { try { return !!localStorage.getItem(TOUR_KEY); } catch (e) { return true; } };
const tourDone = () => { try { localStorage.setItem(TOUR_KEY, '1'); } catch (e) {} };
let tourEl = null, tourI = 0, tourRun = 0;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function waitFor(sel, ms = 2200) { const t = Date.now(); while (Date.now() - t < ms) { const e = $(sel); if (e && e.offsetParent !== null) return e; await sleep(100); } return null; }

function tourEnd(done) {
  tourRun++; if (tourEl) { tourEl.remove(); tourEl = null; } document.removeEventListener('keydown', tourKey, true); removeEventListener('resize', tourPlace);
  $('#nav').classList.remove('on'); $('#scrim').hidden = true; if (done) tourDone();
}
function tourKey(e) { if (!tourEl) return; if (e.key === 'Escape') { e.stopPropagation(); tourEnd(true); } else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); tourGo(tourI + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); tourGo(tourI - 1); } }
function startTour() {
  closeModal(); if (tourEl) tourEnd(false);
  tourEl = document.createElement('div'); tourEl.className = 'tour'; tourEl.setAttribute('role', 'dialog'); tourEl.setAttribute('aria-label', 'Tour guiado');
  tourEl.innerHTML = '<div class="tour__hole"></div><div class="tour__card"><button class="tour__x" aria-label="Fechar tour">✕</button><small class="tour__n"></small><h4 class="tour__t"></h4><p class="tour__p"></p><div class="tour__dots"></div><div class="tour__a"><button class="btn btn--line btn--sm" data-skip>Pular tour</button><span style="flex:1"></span><button class="btn btn--line btn--sm" data-prev>Voltar</button><button class="btn btn--gold btn--sm" data-next>Próximo</button></div></div>';
  document.body.appendChild(tourEl);
  tourEl.addEventListener('click', e => { if (e.target.closest('[data-next]')) tourGo(tourI + 1); else if (e.target.closest('[data-prev]')) tourGo(tourI - 1); else if (e.target.closest('[data-skip],.tour__x')) tourEnd(true); });
  document.addEventListener('keydown', tourKey, true); addEventListener('resize', tourPlace);
  tourGo(0);
}
async function tourGo(i) {
  if (!tourEl) return; if (i < 0) i = 0; if (i >= TOUR.length) return tourEnd(true);
  tourI = i; const my = ++tourRun, s = TOUR[i];
  tourEl.classList.add('tour--busy');
  if (s.route) { const want = '#/' + s.route; if (location.hash !== want) { location.hash = want; await sleep(120); } await waitFor('#pageTitle'); await sleep(250); if (my !== tourRun) return; }
  const mobile = getComputedStyle($('#burger')).display !== 'none', sel = s.sel || (s.nav ? `#navLinks a[href="#/${s.nav}"]` : null);
  let target = s.el ? await waitFor(s.el, 1800) : null; if (my !== tourRun) return;
  const useNav = !target && !!sel;   // sem elemento da página: destaca o item do menu
  if (mobile) { $('#nav').classList.toggle('on', useNav); $('#scrim').hidden = !useNav; if (useNav) await sleep(320); }
  if (useNav) target = $(sel);
  if (my !== tourRun) return;
  tourEl._target = target || null;
  $('.tour__n', tourEl).textContent = `Passo ${i + 1} de ${TOUR.length}`; $('.tour__t', tourEl).innerHTML = s.title; $('.tour__p', tourEl).innerHTML = s.text;
  $('.tour__dots', tourEl).innerHTML = TOUR.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
  $('[data-prev]', tourEl).hidden = i === 0; $('[data-next]', tourEl).textContent = i === TOUR.length - 1 ? 'Concluir' : (i === 0 ? 'Começar' : 'Próximo');
  if (target && !useNav) target.scrollIntoView({ block: 'center', behavior: 'instant' in document.documentElement.style ? 'instant' : 'auto' });
  tourEl.classList.remove('tour--busy'); tourPlace(); $('[data-next]', tourEl).focus({ preventScroll: true });
}
function tourPlace() {
  if (!tourEl) return; const hole = $('.tour__hole', tourEl), card = $('.tour__card', tourEl), t = tourEl._target, vw = innerWidth, vh = innerHeight, m = 12;
  card.style.maxWidth = Math.min(380, vw - 2 * m) + 'px';
  if (!t) { tourEl.classList.add('tour--center'); hole.style.cssText = ''; card.style.left = Math.max(m, (vw - card.offsetWidth) / 2) + 'px'; card.style.top = Math.max(m, (vh - card.offsetHeight) / 2) + 'px'; return; }
  tourEl.classList.remove('tour--center');
  const r = t.getBoundingClientRect(), pad = 6; hole.style.cssText = `left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + 2 * pad}px;height:${r.height + 2 * pad}px`;
  const cw = card.offsetWidth, ch = card.offsetHeight; let x, y;
  if (r.right + 16 + cw <= vw - m && r.height < vh * .8 && r.left < vw * .45) { x = r.right + 16 + pad; y = r.top + r.height / 2 - ch / 2; }          // à direita (menu)
  else if (vh - r.bottom - pad >= ch + 16) { x = r.left; y = r.bottom + pad + 14; }                                                                 // embaixo
  else if (r.top - pad >= ch + 16) { x = r.left; y = r.top - pad - 14 - ch; }                                                                       // em cima
  else { x = (vw - cw) / 2; y = vh - ch - m; }
  card.style.left = Math.min(Math.max(m, x), vw - cw - m) + 'px'; card.style.top = Math.min(Math.max(m, y), vh - ch - m) + 'px';
}
$('#editBtn').onclick = () => { window.open('/#editar=' + encodeURIComponent(TOKEN || '') + '&api=' + encodeURIComponent(API || ''), '_blank'); };
$('#tourBtn').onclick = () => { $('#nav').classList.remove('on'); $('#scrim').hidden = true; startTour(); };

/* ---------- start ---------- */
if (TOKEN) boot(); else { $('#login').hidden = false; }
})();
