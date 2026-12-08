const { q, getSetting } = require('./db');
const { onlyDigits, num } = require('./util');
const { normalize } = require('./util');

async function fetchJson(url, opts = {}, ms = 6000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: ctl.signal });
    const j = await r.json().catch(() => null);
    return { ok: r.ok, status: r.status, data: j };
  } finally { clearTimeout(t); }
}

async function lookupCep(cep) {
  cep = onlyDigits(cep);
  if (cep.length !== 8) return null;
  try {
    const r = await fetchJson(`https://viacep.com.br/ws/${cep}/json/`);
    if (r.ok && r.data && !r.data.erro)
      return { cep, street: r.data.logradouro || '', district: r.data.bairro || '', city: r.data.localidade || '', uf: r.data.uf || '' };
  } catch (e) { /* tenta fallback */ }
  try {
    const r = await fetchJson(`https://brasilapi.com.br/api/cep/v1/${cep}`);
    if (r.ok && r.data) return { cep, street: r.data.street || '', district: r.data.neighborhood || '', city: r.data.city || '', uf: r.data.state || '' };
  } catch (e) {}
  return { cep, street: '', district: '', city: '', uf: '', notFound: true };
}

const SPECIFICITY = { city: 3, cep_range: 2, uf: 1, all: 0 };

function matches(rule, loc) {
  const v = rule.scope_value || '';
  switch (rule.scope) {
    case 'all': return true;
    case 'uf': return v.split(',').map(s => s.trim().toUpperCase()).includes((loc.uf || '').toUpperCase());
    case 'city': return v.split(',').map(normalize).includes(normalize(loc.city));
    case 'cep_range': {
      return v.split(',').some(part => {
        const [a, b] = part.split('-').map(s => parseInt(onlyDigits(s), 10));
        const c = parseInt(loc.cep, 10);
        return Number.isFinite(a) && Number.isFinite(b) && c >= a && c <= b;
      });
    }
  }
  return false;
}

function priceFor(rule, subtotal, weightG) {
  if (rule.free_above != null && Number(rule.free_above) > 0 && subtotal >= Number(rule.free_above)) return 0;
  const kg = Math.max(0, Math.ceil((weightG || 0) / 1000) - 1);
  return Math.round((Number(rule.price) + Number(rule.price_per_kg || 0) * kg) * 100) / 100;
}

async function melhorEnvio(loc, weightG, subtotal) {
  const token = process.env.MELHOR_ENVIO_TOKEN;
  if (!token) return [];
  const store = await getSetting('store');
  const from = onlyDigits(process.env.ORIGIN_CEP || store.origin_cep || '84010000');
  try {
    const sandbox = process.env.MELHOR_ENVIO_SANDBOX === 'true';
    const base = sandbox ? 'https://sandbox.melhorenvio.com.br' : 'https://melhorenvio.com.br';
    const w = Math.max(0.1, (weightG || 300) / 1000);
    const r = await fetchJson(`${base}/api/v2/me/shipment/calculate`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'EficaciaBrasil (eficaciafarmacia@gmail.com)' },
      body: JSON.stringify({
        from: { postal_code: from }, to: { postal_code: loc.cep },
        package: { height: 10, width: 15, length: 20, weight: w },
        options: { insurance_value: Math.min(subtotal, 3000), receipt: false, own_hand: false },
        services: '1,2' // 1 = PAC, 2 = SEDEX
      })
    }, 9000);
    if (!r.ok || !Array.isArray(r.data)) return [];
    return r.data.filter(s => !s.error && s.price).map(s => ({
      id: 'me-' + s.id, method: 'envio', name: `${s.company?.name || 'Correios'} ${s.name}`,
      price: Math.round(Number(s.custom_price || s.price) * 100) / 100,
      deadline: s.custom_delivery_time ? `${s.custom_delivery_time} dias úteis` : (s.delivery_time ? `${s.delivery_time} dias úteis` : ''),
      carrier: true
    }));
  } catch (e) { console.warn('[melhor-envio]', e.message); return []; }
}

// Retorna { location, options: [{id, method, name, price, deadline}] }
async function quote({ cep, subtotal = 0, weightG = 300, city, uf }) {
  const loc = await lookupCep(cep);
  if (!loc) return { error: 'CEP inválido' };
  if (loc.notFound && (city || uf)) { loc.city = String(city || '').slice(0, 80); loc.uf = String(uf || '').slice(0, 2).toUpperCase(); }
  const { rows } = await q('SELECT * FROM shipping_rules WHERE active ORDER BY position, id');
  const bestByMethod = {};
  for (const r of rows) {
    if (r.method === 'retirada') { bestByMethod['retirada:' + r.id] = r; continue; }
    if (!matches(r, loc)) continue;
    const key = r.method;
    const cur = bestByMethod[key];
    if (!cur || SPECIFICITY[r.scope] > SPECIFICITY[cur.scope]) bestByMethod[key] = r;
  }
  const options = Object.values(bestByMethod).map(r => ({
    id: 'r-' + r.id, method: r.method, name: r.name, price: priceFor(r, subtotal, weightG), deadline: r.deadline || '',
    freeAbove: r.free_above != null ? Number(r.free_above) : null
  }));
  const extra = await melhorEnvio(loc, weightG, subtotal);
  // se Melhor Envio respondeu, ele substitui as regras 'envio' genéricas fora da cidade
  let finalOptions = options;
  if (extra.length) finalOptions = options.filter(o => o.method !== 'envio').concat(extra);
  const order = { retirada: 0, entrega_local: 1, envio: 2 };
  finalOptions.sort((a, b) => order[a.method] - order[b.method] || a.price - b.price);
  return { location: loc, options: finalOptions };
}

module.exports = { quote, lookupCep, fetchJson };
