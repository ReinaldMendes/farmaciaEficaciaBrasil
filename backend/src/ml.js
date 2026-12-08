// Módulo Mercado Livre — OAuth2 + publicação de anúncios (API MLB)
const { q, getSetting, setSetting } = require('./db');
const { fetchJson } = require('./shipping');

const API = process.env.ML_API_BASE || 'https://api.mercadolibre.com';

async function config() {
  const s = await getSetting('ml_app', {});
  return {
    appId: process.env.ML_APP_ID || s.appId || '',
    secret: process.env.ML_CLIENT_SECRET || s.secret || '',
    redirectUri: process.env.ML_REDIRECT_URI || s.redirectUri || ''
  };
}

async function tokenRequest(params) {
  const body = new URLSearchParams(params);
  const r = await fetchJson(`${API}/oauth/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body }, 12000);
  if (!r.ok) throw new Error((r.data && (r.data.message || r.data.error_description || r.data.error)) || 'Falha na autenticação com o Mercado Livre');
  const d = r.data;
  return { access_token: d.access_token, refresh_token: d.refresh_token, user_id: d.user_id, expires_at: Date.now() + (d.expires_in - 120) * 1000 };
}

async function exchangeCode(code) {
  const c = await config();
  const tok = await tokenRequest({ grant_type: 'authorization_code', client_id: c.appId, client_secret: c.secret, code, redirect_uri: c.redirectUri });
  let nickname = '';
  try { const me = await fetchJson(`${API}/users/me`, { headers: { Authorization: 'Bearer ' + tok.access_token } }); nickname = me.data?.nickname || ''; } catch (e) {}
  await setSetting('ml_token', { ...tok, nickname, connected_at: new Date().toISOString() });
}

async function accessToken() {
  let t = await getSetting('ml_token', null);
  if (!t || !t.refresh_token) throw Object.assign(new Error('Mercado Livre não conectado.'), { status: 409 });
  if (Date.now() >= t.expires_at) {
    const c = await config();
    const n = await tokenRequest({ grant_type: 'refresh_token', client_id: c.appId, client_secret: c.secret, refresh_token: t.refresh_token });
    t = { ...t, ...n }; await setSetting('ml_token', t);
  }
  return t.access_token;
}

async function ml(path, opts = {}) {
  const token = await accessToken();
  const r = await fetchJson(API + path, {
    ...opts, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  }, 20000);
  return r;
}

function explain(r) {
  const d = r.data || {};
  const causes = (d.cause || []).map(c => c.message || c.code).filter(Boolean);
  return [d.message || d.error || ('HTTP ' + r.status), ...causes].join(' | ').slice(0, 900);
}

async function status() {
  const c = await config();
  const t = await getSetting('ml_token', null);
  return { configured: !!(c.appId && c.secret && c.redirectUri), connected: !!(t && t.refresh_token), nickname: t?.nickname || '', user_id: t?.user_id || null,
    redirectUri: c.redirectUri, appId: c.appId, connected_at: t?.connected_at || null };
}

async function authUrl(state) {
  const c = await config();
  if (!c.appId || !c.redirectUri) throw Object.assign(new Error('Informe App ID e Redirect URI do Mercado Livre.'), { status: 400 });
  return `https://auth.mercadolivre.com.br/authorization?response_type=code&client_id=${encodeURIComponent(c.appId)}&redirect_uri=${encodeURIComponent(c.redirectUri)}&state=${encodeURIComponent(state)}`;
}

async function predictCategory(title) {
  const r = await ml(`/sites/MLB/domain_discovery/search?limit=5&q=${encodeURIComponent(title)}`);
  if (!r.ok) throw new Error(explain(r));
  return (r.data || []).map(x => ({ category_id: x.category_id, category_name: x.category_name, domain: x.domain_name }));
}

async function categoryAttributes(id) {
  const r = await ml(`/categories/${encodeURIComponent(id)}/attributes`);
  if (!r.ok) throw new Error(explain(r));
  return (r.data || []).filter(a => a.tags && (a.tags.required || a.tags.catalog_required)).map(a => ({
    id: a.id, name: a.name, required: !!a.tags.required, hint: a.hint || '', values: (a.values || []).slice(0, 12).map(v => v.name)
  }));
}

function mlPictures(product, absolute) {
  return (product.images || []).slice(0, 12).map(i => ({ source: absolute(i.url) }));
}

async function publish(p, opts, absolute) {
  const title = String(opts.title || p.ml_title || p.name).slice(0, 60);
  const price = Number(p.promo_price ?? p.price);
  if (!price || p.price_on_request) throw Object.assign(new Error('Produto sem preço fixo não pode ser anunciado.'), { status: 400 });
  const category_id = opts.category_id || p.ml_category_id;
  if (!category_id) throw Object.assign(new Error('Escolha a categoria do Mercado Livre.'), { status: 400 });
  if (!(p.images || []).length) throw Object.assign(new Error('Adicione ao menos uma foto ao produto.'), { status: 400 });
  const attributes = [...(opts.attributes || p.ml_attributes || [])];
  if (p.brand && !attributes.find(a => a.id === 'BRAND')) attributes.push({ id: 'BRAND', value_name: p.brand });
  const body = {
    title, category_id, price, currency_id: 'BRL', available_quantity: Math.max(1, parseInt(opts.quantity ?? p.stock ?? 1) || 1),
    buying_mode: 'buy_it_now', condition: 'new', listing_type_id: opts.listing_type || p.ml_listing_type || 'gold_special',
    pictures: mlPictures(p, absolute), attributes,
    sale_terms: [{ id: 'WARRANTY_TYPE', value_name: 'Garantia do vendedor' }, { id: 'WARRANTY_TIME', value_name: '30 dias' }]
  };
  const r = await ml('/items', { method: 'POST', body });
  if (!r.ok) throw Object.assign(new Error(explain(r)), { status: 422, ml: r.data });
  const it = r.data;
  const plain = [p.short_desc, p.description].filter(Boolean).join('\n\n').replace(/<[^>]+>/g, '').slice(0, 45000) || p.name;
  const d = await ml(`/items/${it.id}/description`, { method: 'POST', body: { plain_text: plain } });
  await q(`UPDATE products SET ml_item_id=$2, ml_status=$3, ml_permalink=$4, ml_category_id=$5, ml_title=$6, ml_listing_type=$7,
           ml_attributes=$8, ml_last_error=$9, ml_synced_at=now() WHERE id=$1`,
    [p.id, it.id, it.status, it.permalink, category_id, title, body.listing_type_id, JSON.stringify(attributes), d.ok ? null : 'Anúncio criado, mas a descrição falhou: ' + explain(d)]);
  return { id: it.id, status: it.status, permalink: it.permalink, descriptionOk: d.ok };
}

async function pushUpdate(p) {
  if (!p.ml_item_id) throw Object.assign(new Error('Produto ainda não publicado.'), { status: 400 });
  const body = { price: Number(p.promo_price ?? p.price) };
  if (p.stock != null) body.available_quantity = Math.max(0, p.stock);
  const r = await ml(`/items/${p.ml_item_id}`, { method: 'PUT', body });
  if (!r.ok) throw Object.assign(new Error(explain(r)), { status: 422 });
  await q('UPDATE products SET ml_status=$2, ml_permalink=$3, ml_last_error=NULL, ml_synced_at=now() WHERE id=$1', [p.id, r.data.status, r.data.permalink]);
  return { status: r.data.status };
}

async function setItemStatus(p, status) {
  if (!p.ml_item_id) throw Object.assign(new Error('Produto ainda não publicado.'), { status: 400 });
  const r = await ml(`/items/${p.ml_item_id}`, { method: 'PUT', body: { status } });
  if (!r.ok) throw Object.assign(new Error(explain(r)), { status: 422 });
  await q('UPDATE products SET ml_status=$2, ml_synced_at=now() WHERE id=$1', [p.id, r.data.status]);
  return { status: r.data.status };
}

async function syncOne(p) {
  if (!p.ml_item_id) throw Object.assign(new Error('Produto ainda não publicado.'), { status: 400 });
  const r = await ml(`/items/${p.ml_item_id}`);
  if (!r.ok) throw Object.assign(new Error(explain(r)), { status: 422 });
  await q('UPDATE products SET ml_status=$2, ml_permalink=$3, ml_synced_at=now() WHERE id=$1', [p.id, r.data.status, r.data.permalink]);
  return { status: r.data.status, sold: r.data.sold_quantity, available: r.data.available_quantity };
}

module.exports = { config, status, authUrl, exchangeCode, predictCategory, categoryAttributes, publish, pushUpdate, setItemStatus, syncOne, explain };
