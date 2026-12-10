// Mensalidade da plataforma (hospedagem e armazenamento de fotos) — Pix estático com QR Code.
const QRCode = require('qrcode');

const cfg = () => ({
  amount: Number(String(process.env.BILLING_AMOUNT || '49.90').replace(',', '.')),
  dueDay: Math.min(28, Math.max(1, parseInt(process.env.BILLING_DUE_DAY || '10', 10) || 10)),
  start: /^\d{4}-\d{2}$/.test(process.env.BILLING_START || '') ? process.env.BILLING_START : '2027-01',   // 1ª cobrança (AAAA-MM)
  pixKey: String(process.env.BILLING_PIX_KEY || '58970471000102').replace(/\s/g, ''),                       // CNPJ (só números)
  name: process.env.BILLING_NAME || 'RM Gestão',
  city: process.env.BILLING_CITY || 'Ponta Grossa',
  phone: String(process.env.BILLING_PHONE || '5542991562593').replace(/\D/g, ''),
  enabled: String(process.env.BILLING_ENABLED || 'true') !== 'false'
});

const ascii = (s, n) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]/g, '').toUpperCase().trim().slice(0, n);
const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v;
function crc16(str) {   // CRC16/CCITT-FALSE (padrão do BR Code)
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) { crc ^= str.charCodeAt(i) << 8; for (let j = 0; j < 8; j++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF; }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
function pixPayload({ key, amount, name, city, txid = '***' }) {
  const p = tlv('00', '01') + tlv('01', '12') + tlv('26', tlv('00', 'br.gov.bcb.pix') + tlv('01', key)) + tlv('52', '0000') + tlv('53', '986')
    + tlv('54', Number(amount).toFixed(2)) + tlv('58', 'BR') + tlv('59', ascii(name, 25)) + tlv('60', ascii(city, 15)) + tlv('62', tlv('05', txid)) + '6304';
  return p + crc16(p);
}

const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const label = (m) => { const [y, mo] = m.split('-'); return `${MONTHS[+mo - 1]}/${y}`; };

// estado do ciclo atual (o mês de hoje); aviso começa 7 dias antes do vencimento
function status(paidMap, now = new Date()) {
  const c = cfg(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate()), month = ym(today);
  const due = new Date(today.getFullYear(), today.getMonth(), c.dueDay), days = Math.round((due - today) / 86400000);
  const started = month >= c.start;
  const paid = !!paidMap[month];
  let state = 'em_dia';
  if (!c.enabled || !started) state = 'nao_iniciada';
  else if (paid) state = 'pago';
  else if (days < 0) state = 'atrasado';
  else if (days <= 7) state = 'vence_em_breve';
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  return { state, month, month_label: label(month), due_date: due.toISOString().slice(0, 10), days_to_due: days, remind: ['atrasado', 'vence_em_breve'].includes(state),
    first_charge: c.start, first_charge_label: label(c.start), next_month: ym(nextMonth), paid_at: paid ? paidMap[month].at : null };
}

async function info(paidMap) {
  const c = cfg(), st = status(paidMap);
  const payload = pixPayload({ key: c.pixKey, amount: c.amount, name: c.name, city: c.city });
  const qr = await QRCode.toString(payload, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#06303a', light: '#ffffff' } });
  const msg = `Olá! Segue o comprovante da mensalidade da plataforma (hospedagem e armazenamento de fotos) da Farmácia Eficácia Brasil, referente a ${st.month_label} — R$ ${c.amount.toFixed(2).replace('.', ',')}.`;
  return { ...st, amount: c.amount, due_day: c.dueDay, receiver: c.name, pix_key: c.pixKey, pix_payload: payload, qr_svg: qr,
    phone: c.phone, whatsapp_url: `https://wa.me/${c.phone}?text=${encodeURIComponent(msg)}`, enabled: c.enabled,
    description: 'Hospedagem e armazenamento de fotos da plataforma', history: Object.entries(paidMap).sort().reverse().slice(0, 12).map(([m, v]) => ({ month: m, label: label(m), at: v.at })) };
}
module.exports = { info, status, pixPayload, crc16, cfg, ym };
