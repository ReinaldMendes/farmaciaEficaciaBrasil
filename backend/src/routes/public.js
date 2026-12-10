const express = require('express');
const multer = require('multer');
const { q, getSetting } = require('../db');
const { wrap, num, money, onlyDigits, rateLimit, orderCode, normalize } = require('../util');
const { quote, lookupCep } = require('../shipping');
const { saveFile } = require('../uploads');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 6 * 1024 * 1024, files: 1 },
  fileFilter: (req, f, cb) => cb(/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.mimetype) ? null : new Error('Envie JPG, PNG, WEBP ou PDF.'), true) });

const productCols = `p.id,p.name,p.slug,p.short_desc,p.price,p.promo_price,p.images,p.brand,p.featured,p.stock,
  p.requires_prescription,p.price_on_request,p.category_id,c.name AS category_name,c.slug AS category_slug`;

router.get('/config', wrap(async (req, res) => {
  const s = await getSetting('store'); const texts = await getSetting('texts', {});
  res.set('Cache-Control', 'public, max-age=15');
  res.json({ texts, name: s.name, tagline: s.tagline, whatsapp: s.whatsapp, phone: s.phone, email: s.email, address: s.address,
    hours: s.hours, instagram: s.instagram, about_title: s.about_title, about: s.about, pix_note: s.pix_note, min_order: s.min_order || 0 });
}));

// Banners promocionais ativos e dentro do período
router.get('/banners', wrap(async (req, res) => {
  const { rows } = await q(`SELECT id,title,subtitle,button_label,link_url,image_url,mobile_url,show_text,text_theme FROM banners
     WHERE active AND (starts_at IS NULL OR starts_at<=now()) AND (ends_at IS NULL OR ends_at>=now()) ORDER BY position,id DESC LIMIT 12`);
  res.set('Cache-Control', 'public, max-age=60');
  res.json(rows);
}));
router.post('/banners/:id/click', rateLimit('bclick', 60, 60000), wrap(async (req, res) => {
  await q('UPDATE banners SET clicks=clicks+1 WHERE id=$1 AND active', [parseInt(req.params.id) || 0]);
  res.status(204).end();
}));

router.get('/categories', wrap(async (req, res) => {
  const { rows } = await q(`SELECT c.id,c.name,c.slug,c.icon,
      (SELECT COUNT(*)::int FROM products p WHERE p.category_id=c.id AND p.active) AS count
      FROM categories c WHERE c.active ORDER BY c.position,c.name`);
  const total = await q('SELECT COUNT(*)::int n FROM products WHERE active');
  res.set('Cache-Control', 'public, max-age=30');
  res.json({ total: total.rows[0].n, categories: rows });
}));

// Rolagem infinita: offset/limit (o front chama conforme o usuário rola)
router.get('/products', wrap(async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 12, 1), 36);
  const offset = Math.max(parseInt(req.query.offset) || 0, 0);
  const where = ['p.active']; const params = [];
  if (req.query.category) { params.push(req.query.category); where.push(`c.slug=$${params.length}`); }
  if (req.query.q) {
    for (const t of normalize(req.query.q).split(/\s+/).filter(Boolean).slice(0, 5)) {
      params.push('%' + t.replace(/[%_]/g, '') + '%'); where.push(`p.search_text LIKE $${params.length}`);
    }
  }
  if (req.query.featured === '1') where.push('p.featured');
  const sort = { price_asc: 'COALESCE(p.promo_price,p.price) ASC', price_desc: 'COALESCE(p.promo_price,p.price) DESC',
    name: 'p.name ASC', recent: 'p.created_at DESC' }[req.query.sort] || 'p.featured DESC, p.created_at DESC';
  const base = `FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE ${where.join(' AND ')}`;
  const total = await q(`SELECT COUNT(*)::int n ${base}`, params);
  params.push(limit, offset);
  const { rows } = await q(`SELECT ${productCols} ${base} ORDER BY ${sort}, p.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  res.json({ items: rows, total: total.rows[0].n, next: offset + rows.length < total.rows[0].n ? offset + rows.length : null });
}));

router.get('/products/:slug', wrap(async (req, res) => {
  const { rows } = await q(`SELECT ${productCols},p.description,p.sku,p.tags FROM products p
     LEFT JOIN categories c ON c.id=p.category_id WHERE p.active AND p.slug=$1`, [req.params.slug]);
  if (!rows[0]) return res.status(404).json({ error: 'Produto não encontrado' });
  res.json(rows[0]);
}));

router.get('/cep/:cep', wrap(async (req, res) => {
  const r = await lookupCep(req.params.cep);
  if (!r) return res.status(400).json({ error: 'CEP inválido' });
  res.json(r);
}));

async function priceItems(rawItems) {
  if (!Array.isArray(rawItems) || !rawItems.length) throw Object.assign(new Error('Carrinho vazio'), { status: 400 });
  const ids = rawItems.map(i => parseInt(i.id)).filter(Boolean);
  const { rows } = await q('SELECT id,name,price,promo_price,weight_g,stock,images,requires_prescription,price_on_request,sku FROM products WHERE active AND id = ANY($1)', [ids]);
  const map = new Map(rows.map(r => [r.id, r]));
  const items = []; let subtotal = 0, weight = 0, onRequest = false, needsRx = false;
  for (const it of rawItems.slice(0, 60)) {
    const p = map.get(parseInt(it.id)); if (!p) continue;
    let qty = Math.min(Math.max(parseInt(it.qty) || 1, 1), 99);
    if (p.stock != null && qty > p.stock) qty = Math.max(p.stock, 0);
    if (!qty) continue;
    const unit = p.price_on_request ? 0 : Number(p.promo_price ?? p.price);
    items.push({ id: p.id, name: p.name, sku: p.sku, qty, unit, total: Math.round(unit * qty * 100) / 100, on_request: p.price_on_request, rx: p.requires_prescription, image: (p.images && p.images[0] && p.images[0].url) || '' });
    subtotal += unit * qty; weight += (p.weight_g || 300) * qty;
    if (p.price_on_request) onRequest = true; if (p.requires_prescription) needsRx = true;
  }
  if (!items.length) throw Object.assign(new Error('Os produtos do carrinho não estão mais disponíveis.'), { status: 400 });
  return { items, subtotal: Math.round(subtotal * 100) / 100, weight, onRequest, needsRx };
}

router.post('/shipping/quote', rateLimit('quote', 40, 60000), wrap(async (req, res) => {
  const { items, subtotal, weight } = await priceItems(req.body.items);
  const r = await quote({ cep: req.body.cep, subtotal, weightG: weight, city: req.body.city, uf: req.body.uf });
  if (r.error) return res.status(400).json(r);
  res.json({ ...r, subtotal });
}));

router.post('/upload-prescription', rateLimit('rx', 8, 600000), upload.single('file'), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Arquivo não enviado' });
  const f = await saveFile(req.file, 'receitas');
  res.json({ url: f.url });
}));

router.post('/orders', rateLimit('order', 10, 600000), wrap(async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 120);
  const phone = onlyDigits(b.phone);
  if (name.length < 3) return res.status(400).json({ error: 'Informe seu nome completo.' });
  if (phone.length < 10 || phone.length > 13) return res.status(400).json({ error: 'Informe um WhatsApp válido com DDD.' });
  const { items, subtotal, weight, onRequest, needsRx } = await priceItems(b.items);
  const store = await getSetting('store');
  if (store.min_order && subtotal < Number(store.min_order) && !onRequest)
    return res.status(400).json({ error: `Pedido mínimo de ${money(store.min_order)}.` });

  // frete recalculado no servidor
  let ship = { id: 'retirada', method: 'retirada', name: 'Retirar na loja', price: 0, deadline: '' };
  let loc = {};
  if (b.shipping_id && b.shipping_id !== 'none') {
    const cep = onlyDigits(b.cep);
    const qt = await quote({ cep, subtotal, weightG: weight, city: b.city, uf: b.uf });
    if (qt.error) return res.status(400).json(qt);
    const opt = qt.options.find(o => o.id === b.shipping_id);
    if (!opt) return res.status(400).json({ error: 'Opção de entrega inválida. Recalcule o frete.' });
    ship = opt; loc = qt.location;
    if (opt.method !== 'retirada') {
      if (!String(b.street || '').trim() || !String(b.number || '').trim())
        return res.status(400).json({ error: 'Informe rua e número para a entrega.' });
    }
  }
  const total = Math.round((subtotal + ship.price) * 100) / 100;
  const code = orderCode();
  const addr = {
    cep: onlyDigits(b.cep || loc.cep || '').slice(0, 8), street: String(b.street || loc.street || '').slice(0, 160),
    number: String(b.number || '').slice(0, 20), complement: String(b.complement || '').slice(0, 80),
    district: String(b.district || loc.district || '').slice(0, 80), city: String(loc.city || b.city || '').slice(0, 80), uf: String(loc.uf || b.uf || '').slice(0, 2).toUpperCase()
  };
  const rxUrl = typeof b.prescription_url === 'string' && /^(https:\/\/|\/uploads\/)/.test(b.prescription_url) ? b.prescription_url : '';
  const ins = await q(`INSERT INTO orders(code,customer_name,customer_phone,customer_email,customer_doc,delivery_method,shipping_label,shipping_cost,shipping_deadline,
      cep,street,number,complement,district,city,uf,subtotal,total,items,notes,prescription_url,payment_pref)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) RETURNING id,created_at`,
    [code, name, phone, String(b.email || '').slice(0, 120), onlyDigits(b.doc).slice(0, 14), ship.method, ship.name, ship.price, ship.deadline || '',
     addr.cep, addr.street, addr.number, addr.complement, addr.district, addr.city, addr.uf, subtotal, total, JSON.stringify(items),
     String(b.notes || '').slice(0, 600), rxUrl, String(b.payment_pref || '').slice(0, 40)]);

  // mensagem para o WhatsApp da loja
  const L = [];
  L.push(`*Novo pedido ${code}* — ${store.name}`, '');
  L.push(`👤 *Cliente:* ${name}`, `📱 ${phone}`);
  if (b.email) L.push(`✉️ ${String(b.email).slice(0, 120)}`);
  L.push('', '🛍️ *Itens*');
  for (const i of items) L.push(`• ${i.qty}x ${i.name} — ${i.on_request ? 'sob consulta' : money(i.total)}`);
  L.push('', `Subtotal: ${money(subtotal)}${onRequest ? ' (+ itens sob consulta)' : ''}`);
  L.push(`🚚 *Entrega:* ${ship.name}${ship.deadline ? ' (' + ship.deadline + ')' : ''} — ${ship.price ? money(ship.price) : 'grátis'}`);
  if (ship.method !== 'retirada') L.push(`📍 ${addr.street}, ${addr.number}${addr.complement ? ' – ' + addr.complement : ''} – ${addr.district}, ${addr.city}/${addr.uf} – CEP ${addr.cep}`);
  L.push(`💰 *Total: ${money(total)}*${onRequest ? ' + itens sob consulta' : ''}`);
  if (b.payment_pref) L.push(`💳 Pagamento preferido: ${String(b.payment_pref).slice(0, 40)}`);
  if (b.notes) L.push('', `📝 ${String(b.notes).slice(0, 600)}`);
  if (needsRx || rxUrl) L.push('', rxUrl ? `📎 Receita anexada: ${rxUrl.startsWith('/') ? '(enviada no sistema)' : rxUrl}` : '📎 Possui itens que exigem receita — enviarei a foto por aqui.');
  const message = L.join('\n');
  const wa = onlyDigits(store.whatsapp) || '5542988114145';
  res.status(201).json({ code, total, whatsappUrl: `https://wa.me/${wa}?text=${encodeURIComponent(message)}` });
}));

module.exports = router;
