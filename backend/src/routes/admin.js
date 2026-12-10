const express = require('express');
const multer = require('multer');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { q, getSetting, setSetting } = require('../db');
const { wrap, num, slugify, searchText, rateLimit, onlyDigits } = require('../util');
const { saveFile, removeFile, hasCloud } = require('../uploads');
const ml = require('../ml');

const router = express.Router();
const SECRET = process.env.JWT_SECRET || 'dev-secret-troque-em-producao';
if (!process.env.JWT_SECRET) console.warn('[aviso] JWT_SECRET não definido — defina em produção.');

const imgUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 10 },
  fileFilter: (req, f, cb) => cb(/^image\/(jpeg|png|webp)$/.test(f.mimetype) ? null : new Error('Apenas imagens JPG, PNG ou WEBP.'), true) });

// ---------- auth ----------
router.post('/login', rateLimit('login', 10, 600000), wrap(async (req, res) => {
  const email = String(req.body.email || '').toLowerCase().trim();
  const { rows } = await q('SELECT * FROM admins WHERE email=$1', [email]);
  if (!rows[0] || !bcrypt.compareSync(String(req.body.password || ''), rows[0].password_hash))
    return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
  const token = jwt.sign({ id: rows[0].id, email, name: rows[0].name }, SECRET, { expiresIn: '12h' });
  res.json({ token, name: rows[0].name, email });
}));

// callback do Mercado Livre é público (precisa vir antes do guard) — ver server.js
function auth(req, res, next) {
  const h = req.headers.authorization || '';
  try { req.admin = jwt.verify(h.replace(/^Bearer /, ''), SECRET); next(); }
  catch (e) { res.status(401).json({ error: 'Sessão expirada. Entre novamente.' }); }
}
router.use(auth);
router.get('/me', (req, res) => res.json({ ...req.admin, storage: hasCloud ? 'cloudinary' : 'local' }));

router.post('/password', wrap(async (req, res) => {
  const { current, next } = req.body;
  if (String(next || '').length < 8) return res.status(400).json({ error: 'A nova senha precisa ter ao menos 8 caracteres.' });
  const { rows } = await q('SELECT * FROM admins WHERE id=$1', [req.admin.id]);
  if (!bcrypt.compareSync(String(current || ''), rows[0].password_hash)) return res.status(400).json({ error: 'Senha atual incorreta.' });
  await q('UPDATE admins SET password_hash=$2 WHERE id=$1', [req.admin.id, bcrypt.hashSync(next, 10)]);
  res.json({ ok: true });
}));

// ---------- dashboard ----------
router.get('/dashboard', wrap(async (req, res) => {
  const [st, month, prods, low, recent] = await Promise.all([
    q(`SELECT status, COUNT(*)::int n FROM orders GROUP BY status`),
    q(`SELECT COALESCE(SUM(total),0) v, COUNT(*)::int n FROM orders WHERE status<>'cancelado' AND created_at >= date_trunc('month', now())`),
    q(`SELECT COUNT(*)::int n, COUNT(*) FILTER (WHERE active)::int active, COUNT(*) FILTER (WHERE ml_item_id IS NOT NULL)::int ml FROM products`),
    q(`SELECT id,name,stock FROM products WHERE active AND stock IS NOT NULL AND stock<=3 ORDER BY stock LIMIT 8`),
    q(`SELECT id,code,customer_name,total,status,created_at FROM orders ORDER BY created_at DESC LIMIT 6`)
  ]);
  res.json({ byStatus: st.rows, month: month.rows[0], products: prods.rows[0], lowStock: low.rows, recent: recent.rows });
}));

// ---------- uploads ----------
router.post('/upload', imgUpload.array('files', 10), wrap(async (req, res) => {
  if (!req.files || !req.files.length) return res.status(400).json({ error: 'Nenhum arquivo enviado.' });
  const out = [];
  for (const f of req.files) out.push(await saveFile(f, req.query.folder === 'banners' ? 'banners' : 'produtos'));
  res.json({ files: out });
}));

// ---------- categorias ----------
router.get('/categories', wrap(async (req, res) => {
  const { rows } = await q(`SELECT c.*, (SELECT COUNT(*)::int FROM products p WHERE p.category_id=c.id) AS products FROM categories c ORDER BY position,name`);
  res.json(rows);
}));
async function uniqueSlug(table, base, ignoreId) {
  let slug = slugify(base), i = 1;
  while ((await q(`SELECT 1 FROM ${table} WHERE slug=$1 AND id<>$2`, [slug, ignoreId || 0])).rowCount) slug = slugify(base) + '-' + (++i);
  return slug;
}
router.post('/categories', wrap(async (req, res) => {
  const name = String(req.body.name || '').trim(); if (!name) return res.status(400).json({ error: 'Informe o nome.' });
  const slug = await uniqueSlug('categories', name);
  const r = await q('INSERT INTO categories(name,slug,icon,position,active) VALUES($1,$2,$3,$4,$5) RETURNING *',
    [name, slug, req.body.icon || '', parseInt(req.body.position) || 0, req.body.active !== false]);
  res.status(201).json(r.rows[0]);
}));
router.put('/categories/:id', wrap(async (req, res) => {
  const name = String(req.body.name || '').trim(); if (!name) return res.status(400).json({ error: 'Informe o nome.' });
  const slug = await uniqueSlug('categories', name, +req.params.id);
  const r = await q('UPDATE categories SET name=$2,slug=$3,icon=$4,position=$5,active=$6 WHERE id=$1 RETURNING *',
    [req.params.id, name, slug, req.body.icon || '', parseInt(req.body.position) || 0, req.body.active !== false]);
  res.json(r.rows[0]);
}));
router.delete('/categories/:id', wrap(async (req, res) => { await q('DELETE FROM categories WHERE id=$1', [req.params.id]); res.json({ ok: true }); }));

// ---------- produtos ----------
function cleanImages(arr) {
  return (Array.isArray(arr) ? arr : []).filter(i => i && typeof i.url === 'string').slice(0, 12).map(i => ({ url: i.url, public_id: i.public_id || '' }));
}
async function productPayload(b, existing) {
  const cat = b.category_id ? (await q('SELECT name FROM categories WHERE id=$1', [b.category_id])).rows[0] : null;
  const p = {
    name: String(b.name || '').trim().slice(0, 160), short_desc: String(b.short_desc || '').slice(0, 220), description: String(b.description || '').slice(0, 8000),
    price: num(b.price), promo_price: b.promo_price === '' || b.promo_price == null ? null : num(b.promo_price),
    category_id: b.category_id ? parseInt(b.category_id) : null, images: cleanImages(b.images), sku: String(b.sku || '').slice(0, 60),
    brand: String(b.brand || '').slice(0, 80), tags: String(b.tags || '').slice(0, 300),
    stock: b.stock === '' || b.stock == null ? null : Math.max(0, parseInt(b.stock) || 0),
    active: b.active !== false, featured: !!b.featured, requires_prescription: !!b.requires_prescription,
    price_on_request: !!b.price_on_request, weight_g: Math.max(1, parseInt(b.weight_g) || 300)
  };
  if (!p.name) throw Object.assign(new Error('Informe o nome do produto.'), { status: 400 });
  if (p.promo_price != null && p.promo_price >= p.price && p.price > 0) p.promo_price = null;
  p.search_text = searchText(p, cat ? cat.name : '');
  return p;
}
router.get('/products', wrap(async (req, res) => {
  const params = []; let where = '';
  if (req.query.q) { params.push('%' + String(req.query.q).toLowerCase() + '%'); where = `WHERE lower(p.name) LIKE $1 OR lower(p.sku) LIKE $1`; }
  const { rows } = await q(`SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id=p.category_id ${where} ORDER BY p.created_at DESC LIMIT 500`, params);
  res.json(rows);
}));
router.get('/products/:id', wrap(async (req, res) => {
  const { rows } = await q('SELECT * FROM products WHERE id=$1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Não encontrado' }); res.json(rows[0]);
}));
router.post('/products', wrap(async (req, res) => {
  const p = await productPayload(req.body); const slug = await uniqueSlug('products', p.name);
  const r = await q(`INSERT INTO products(name,slug,short_desc,description,price,promo_price,category_id,images,sku,brand,tags,stock,active,featured,requires_prescription,price_on_request,weight_g,search_text)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,
    [p.name, slug, p.short_desc, p.description, p.price, p.promo_price, p.category_id, JSON.stringify(p.images), p.sku, p.brand, p.tags, p.stock, p.active, p.featured, p.requires_prescription, p.price_on_request, p.weight_g, p.search_text]);
  res.status(201).json(r.rows[0]);
}));
router.put('/products/:id', wrap(async (req, res) => {
  const old = (await q('SELECT * FROM products WHERE id=$1', [req.params.id])).rows[0];
  if (!old) return res.status(404).json({ error: 'Não encontrado' });
  const p = await productPayload(req.body, old);
  const slug = p.name === old.name ? old.slug : await uniqueSlug('products', p.name, old.id);
  const r = await q(`UPDATE products SET name=$2,slug=$3,short_desc=$4,description=$5,price=$6,promo_price=$7,category_id=$8,images=$9,sku=$10,brand=$11,tags=$12,stock=$13,
     active=$14,featured=$15,requires_prescription=$16,price_on_request=$17,weight_g=$18,search_text=$19,updated_at=now() WHERE id=$1 RETURNING *`,
    [old.id, p.name, slug, p.short_desc, p.description, p.price, p.promo_price, p.category_id, JSON.stringify(p.images), p.sku, p.brand, p.tags, p.stock, p.active, p.featured, p.requires_prescription, p.price_on_request, p.weight_g, p.search_text]);
  const keep = new Set(p.images.map(i => i.public_id));
  for (const i of (old.images || [])) if (i.public_id && !keep.has(i.public_id)) removeFile(i.public_id);
  res.json(r.rows[0]);
}));
router.delete('/products/:id', wrap(async (req, res) => {
  const { rows } = await q('DELETE FROM products WHERE id=$1 RETURNING images', [req.params.id]);
  if (rows[0]) for (const i of rows[0].images || []) removeFile(i.public_id);
  res.json({ ok: true });
}));

// ---------- pedidos ----------
const STATUSES = ['novo', 'em_atendimento', 'aguardando_pagamento', 'pago', 'em_producao', 'enviado', 'entregue', 'cancelado'];
router.get('/orders', wrap(async (req, res) => {
  const params = []; const where = [];
  if (req.query.status && STATUSES.includes(req.query.status)) { params.push(req.query.status); where.push(`status=$${params.length}`); }
  if (req.query.q) { params.push('%' + String(req.query.q).toLowerCase() + '%'); where.push(`(lower(customer_name) LIKE $${params.length} OR lower(code) LIKE $${params.length} OR customer_phone LIKE $${params.length})`); }
  const { rows } = await q(`SELECT id,code,status,customer_name,customer_phone,total,delivery_method,created_at,
     (SELECT COUNT(*)::int FROM jsonb_array_elements(items)) AS n_items FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC LIMIT 300`, params);
  res.json(rows);
}));
router.get('/orders/:id', wrap(async (req, res) => {
  const { rows } = await q('SELECT * FROM orders WHERE id=$1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Não encontrado' }); res.json(rows[0]);
}));
router.patch('/orders/:id', wrap(async (req, res) => {
  const f = []; const p = [req.params.id];
  const set = (col, v) => { p.push(v); f.push(`${col}=$${p.length}`); };
  if (req.body.status) { if (!STATUSES.includes(req.body.status)) return res.status(400).json({ error: 'Status inválido' }); set('status', req.body.status); }
  if (req.body.internal_notes !== undefined) set('internal_notes', String(req.body.internal_notes).slice(0, 2000));
  if (req.body.tracking_code !== undefined) set('tracking_code', String(req.body.tracking_code).slice(0, 60));
  if (!f.length) return res.status(400).json({ error: 'Nada a alterar' });
  const r = await q(`UPDATE orders SET ${f.join(',')}, updated_at=now() WHERE id=$1 RETURNING *`, p);
  res.json(r.rows[0]);
}));
router.delete('/orders/:id', wrap(async (req, res) => { await q('DELETE FROM orders WHERE id=$1', [req.params.id]); res.json({ ok: true }); }));

// ---------- frete ----------
router.get('/shipping', wrap(async (req, res) => res.json((await q('SELECT * FROM shipping_rules ORDER BY position,id')).rows)));
function rulePayload(b) {
  return [String(b.name || '').trim().slice(0, 80), ['retirada', 'entrega_local', 'envio'].includes(b.method) ? b.method : 'envio',
    ['city', 'cep_range', 'uf', 'all'].includes(b.scope) ? b.scope : 'all', String(b.scope_value || '').slice(0, 300),
    num(b.price), num(b.price_per_kg), b.free_above === '' || b.free_above == null ? null : num(b.free_above),
    String(b.deadline || '').slice(0, 80), b.active !== false, parseInt(b.position) || 0];
}
router.post('/shipping', wrap(async (req, res) => {
  const v = rulePayload(req.body); if (!v[0]) return res.status(400).json({ error: 'Informe o nome.' });
  const r = await q('INSERT INTO shipping_rules(name,method,scope,scope_value,price,price_per_kg,free_above,deadline,active,position) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *', v);
  res.status(201).json(r.rows[0]);
}));
router.put('/shipping/:id', wrap(async (req, res) => {
  const v = rulePayload(req.body);
  const r = await q('UPDATE shipping_rules SET name=$2,method=$3,scope=$4,scope_value=$5,price=$6,price_per_kg=$7,free_above=$8,deadline=$9,active=$10,position=$11 WHERE id=$1 RETURNING *', [req.params.id, ...v]);
  res.json(r.rows[0]);
}));
router.delete('/shipping/:id', wrap(async (req, res) => { await q('DELETE FROM shipping_rules WHERE id=$1', [req.params.id]); res.json({ ok: true }); }));

// ---------- banners promocionais ----------
function bannerPayload(b) {
  const dateOrNull = (v) => { if (!v) return null; const d = new Date(v); return isNaN(d) ? null : d.toISOString(); };
  let link = String(b.link_url || '').trim().slice(0, 500);
  if (/^[a-z][a-z0-9+.-]*:/i.test(link) && !/^https?:\/\//i.test(link)) link = '';          // só http(s): bloqueia javascript:, data: etc.
  else if (link && !/^(https?:\/\/|\/|#|whatsapp$)/i.test(link)) link = 'https://' + link;     // "site.com" -> https://site.com
  return { title: String(b.title || '').trim().slice(0, 120), subtitle: String(b.subtitle || '').trim().slice(0, 220), button_label: String(b.button_label || '').trim().slice(0, 40),
    link_url: link, image_url: String(b.image_url || ''), image_public_id: String(b.image_public_id || ''), mobile_url: String(b.mobile_url || ''), mobile_public_id: String(b.mobile_public_id || ''),
    show_text: b.show_text !== false, text_theme: b.text_theme === 'dark' ? 'dark' : 'light', active: b.active !== false,
    starts_at: dateOrNull(b.starts_at), ends_at: dateOrNull(b.ends_at), position: parseInt(b.position) || 0 };
}
const BCOLS = ['title', 'subtitle', 'button_label', 'link_url', 'image_url', 'image_public_id', 'mobile_url', 'mobile_public_id', 'show_text', 'text_theme', 'active', 'starts_at', 'ends_at', 'position'];
router.get('/banners', wrap(async (req, res) => res.json((await q('SELECT * FROM banners ORDER BY position,id DESC')).rows)));
router.post('/banners', wrap(async (req, res) => {
  const v = bannerPayload(req.body); if (!v.image_url) return res.status(400).json({ error: 'Envie a imagem do banner.' });
  const r = await q(`INSERT INTO banners(${BCOLS.join(',')}) VALUES(${BCOLS.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`, BCOLS.map(k => v[k]));
  res.status(201).json(r.rows[0]);
}));
router.put('/banners/:id', wrap(async (req, res) => {
  const old = (await q('SELECT * FROM banners WHERE id=$1', [req.params.id])).rows[0]; if (!old) return res.status(404).json({ error: 'Banner não encontrado.' });
  const v = bannerPayload(req.body); if (!v.image_url) return res.status(400).json({ error: 'Envie a imagem do banner.' });
  const r = await q(`UPDATE banners SET ${BCOLS.map((k, i) => `${k}=$${i + 2}`).join(',')}, updated_at=now() WHERE id=$1 RETURNING *`, [req.params.id, ...BCOLS.map(k => v[k])]);
  if (old.image_public_id && old.image_public_id !== v.image_public_id) removeFile(old.image_public_id);
  if (old.mobile_public_id && old.mobile_public_id !== v.mobile_public_id) removeFile(old.mobile_public_id);
  res.json(r.rows[0]);
}));
router.delete('/banners/:id', wrap(async (req, res) => {
  const old = (await q('DELETE FROM banners WHERE id=$1 RETURNING image_public_id,mobile_public_id', [req.params.id])).rows[0];
  if (old) { removeFile(old.image_public_id); removeFile(old.mobile_public_id); }
  res.json({ ok: true });
}));

// ---------- configurações ----------
router.get('/settings', wrap(async (req, res) => {
  const s = await getSetting('store');
  res.json({ ...s, melhor_envio: !!process.env.MELHOR_ENVIO_TOKEN, storage: hasCloud ? 'cloudinary' : 'local' });
}));
router.put('/settings', wrap(async (req, res) => {
  const cur = await getSetting('store'); const b = req.body; const t = (k, n = 400) => String(b[k] ?? cur[k] ?? '').slice(0, n);
  const next = { ...cur, name: t('name', 120), tagline: t('tagline', 120), whatsapp: onlyDigits(b.whatsapp ?? cur.whatsapp), phone: t('phone', 40), email: t('email', 120),
    address: t('address', 240), hours: t('hours', 160), instagram: t('instagram', 120), origin_cep: onlyDigits(b.origin_cep ?? cur.origin_cep).slice(0, 8),
    min_order: num(b.min_order ?? cur.min_order), pix_note: t('pix_note', 300), about_title: t('about_title', 120), about: t('about', 6000) };
  await setSetting('store', next); res.json(next);
}));

// ---------- mensalidade da plataforma (Pix) ----------
const billing = require('../billing');
router.get('/billing', wrap(async (req, res) => { const b = await getSetting('billing', { paid: {} }); res.json(await billing.info(b.paid || {})); }));
router.put('/billing/paid', wrap(async (req, res) => {   // "informei o pagamento" do mês (o dono da plataforma confere o comprovante)
  const month = String(req.body.month || billing.ym(new Date())); if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ error: 'Mês inválido.' });
  const b = await getSetting('billing', { paid: {} }); b.paid = b.paid || {};
  if (req.body.paid === false) delete b.paid[month]; else b.paid[month] = { at: new Date().toISOString(), by: req.admin.email };
  await setSetting('billing', b); res.json(await billing.info(b.paid));
}));

// ---------- textos editáveis do site (edição direta na página) ----------
router.put('/texts', wrap(async (req, res) => {
  const key = String(req.body.key || ''); let value = String(req.body.value ?? '').replace(/\r/g, '').replace(/<[^>]*>/g, '').trim().slice(0, 3000);
  if (!/^[a-z0-9._-]{1,60}$/.test(key)) return res.status(400).json({ error: 'Texto inválido.' });
  if (key === 'about.title' || key === 'about.body') {   // mesmos campos da tela Configurações
    const cur = await getSetting('store'); const next = { ...cur, [key === 'about.title' ? 'about_title' : 'about']: value };
    await setSetting('store', next); return res.json({ ok: true });
  }
  const t = await getSetting('texts', {}); if (value) t[key] = value; else delete t[key];
  await setSetting('texts', t); res.json({ ok: true });
}));

// ---------- agenda ----------
router.get('/agenda', wrap(async (req, res) => {
  const from = req.query.from || new Date(Date.now() - 86400000 * 31).toISOString();
  const to = req.query.to || new Date(Date.now() + 86400000 * 120).toISOString();
  const { rows } = await q('SELECT * FROM appointments WHERE starts_at BETWEEN $1 AND $2 ORDER BY starts_at', [from, to]);
  const token = await getSetting('agenda_token', '');
  res.json({ items: rows, feed_token: token });
}));
function apptPayload(b) {
  const starts = new Date(b.starts_at); if (isNaN(starts)) throw Object.assign(new Error('Data/hora inválida.'), { status: 400 });
  const ends = b.ends_at ? new Date(b.ends_at) : new Date(starts.getTime() + 30 * 60000);
  return [String(b.title || '').trim().slice(0, 140) || 'Atendimento', ['atendimento', 'consulta', 'retirada', 'entrega', 'manipulacao', 'outro'].includes(b.kind) ? b.kind : 'atendimento',
    String(b.customer_name || '').slice(0, 120), onlyDigits(b.phone).slice(0, 14), starts.toISOString(), ends.toISOString(),
    ['agendado', 'confirmado', 'concluido', 'cancelado'].includes(b.status) ? b.status : 'agendado', String(b.notes || '').slice(0, 1000), b.order_id ? parseInt(b.order_id) : null];
}
router.post('/agenda', wrap(async (req, res) => {
  const r = await q('INSERT INTO appointments(title,kind,customer_name,phone,starts_at,ends_at,status,notes,order_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *', apptPayload(req.body));
  res.status(201).json(r.rows[0]);
}));
router.put('/agenda/:id', wrap(async (req, res) => {
  const r = await q('UPDATE appointments SET title=$2,kind=$3,customer_name=$4,phone=$5,starts_at=$6,ends_at=$7,status=$8,notes=$9,order_id=$10 WHERE id=$1 RETURNING *', [req.params.id, ...apptPayload(req.body)]);
  res.json(r.rows[0]);
}));
router.delete('/agenda/:id', wrap(async (req, res) => { await q('DELETE FROM appointments WHERE id=$1', [req.params.id]); res.json({ ok: true }); }));

// ---------- Mercado Livre ----------
const absUrl = (req) => (u) => /^https?:/.test(u) ? u : `${req.protocol}://${req.get('host')}${u}`;
const getProduct = async (id) => { const r = await q('SELECT * FROM products WHERE id=$1', [id]); if (!r.rows[0]) throw Object.assign(new Error('Produto não encontrado'), { status: 404 }); return r.rows[0]; };

router.get('/ml/status', wrap(async (req, res) => res.json(await ml.status())));
router.put('/ml/config', wrap(async (req, res) => {
  const cur = await getSetting('ml_app', {});
  const next = { appId: String(req.body.appId ?? cur.appId ?? '').trim(), redirectUri: String(req.body.redirectUri ?? cur.redirectUri ?? '').trim(),
    secret: req.body.secret ? String(req.body.secret).trim() : cur.secret || '' };
  await setSetting('ml_app', next); res.json(await ml.status());
}));
router.get('/ml/auth-url', wrap(async (req, res) => {
  const state = jwt.sign({ ml: 1, id: req.admin.id }, SECRET, { expiresIn: '15m' });
  res.json({ url: await ml.authUrl(state) });
}));
router.post('/ml/disconnect', wrap(async (req, res) => { await setSetting('ml_token', {}); res.json({ ok: true }); }));
router.get('/ml/predict', wrap(async (req, res) => res.json(await ml.predictCategory(String(req.query.q || '')))));
router.get('/ml/category/:id/attributes', wrap(async (req, res) => res.json(await ml.categoryAttributes(req.params.id))));
router.post('/ml/products/:id/publish', wrap(async (req, res) => {
  const p = await getProduct(req.params.id);
  if (p.ml_item_id) return res.status(400).json({ error: 'Este produto já está publicado. Use "Atualizar preço/estoque".' });
  try { res.json(await ml.publish(p, req.body || {}, absUrl(req))); }
  catch (e) { await q('UPDATE products SET ml_last_error=$2 WHERE id=$1', [p.id, String(e.message).slice(0, 900)]); throw e; }
}));
router.post('/ml/products/:id/update', wrap(async (req, res) => res.json(await ml.pushUpdate(await getProduct(req.params.id)))));
router.post('/ml/products/:id/status', wrap(async (req, res) => {
  if (!['active', 'paused', 'closed'].includes(req.body.status)) return res.status(400).json({ error: 'Status inválido' });
  res.json(await ml.setItemStatus(await getProduct(req.params.id), req.body.status));
}));
router.post('/ml/products/:id/sync', wrap(async (req, res) => res.json(await ml.syncOne(await getProduct(req.params.id)))));
router.post('/ml/products/:id/unlink', wrap(async (req, res) => {
  await q('UPDATE products SET ml_item_id=NULL, ml_status=NULL, ml_permalink=NULL, ml_last_error=NULL WHERE id=$1', [req.params.id]); res.json({ ok: true });
}));

module.exports = { router, SECRET };
