const crypto = require('crypto');

const normalize = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const slugify = (s) => normalize(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'item';
const num = (v, d = 0) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : d; };
const money = (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const onlyDigits = (s) => String(s || '').replace(/\D/g, '');
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// rate limit simples em memória (por IP + chave)
const buckets = new Map();
function rateLimit(key, max, windowMs) {
  return (req, res, next) => {
    const id = key + ':' + (req.headers['x-forwarded-for'] || req.ip || '').toString().split(',')[0].trim();
    const now = Date.now();
    let b = buckets.get(id);
    if (!b || now > b.reset) b = { n: 0, reset: now + windowMs };
    b.n++; buckets.set(id, b);
    if (b.n > max) return res.status(429).json({ error: 'Muitas tentativas. Aguarde um instante e tente novamente.' });
    next();
  };
}
setInterval(() => { const n = Date.now(); for (const [k, b] of buckets) if (n > b.reset) buckets.delete(k); }, 60000).unref();

function orderCode() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return 'EB' + String(d.getFullYear()).slice(2) + p(d.getMonth() + 1) + p(d.getDate()) + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
}

function searchText(p, catName = '') {
  return normalize([p.name, p.brand, p.tags, p.short_desc, p.description, catName, p.sku].join(' '));
}

module.exports = { normalize, slugify, num, money, onlyDigits, wrap, rateLimit, orderCode, searchText };
