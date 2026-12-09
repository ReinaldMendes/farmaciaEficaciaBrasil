const fs = require('fs');
const path = require('path');

// carrega .env local (em produção as variáveis vêm do Railway)
try {
  const f = path.join(__dirname, '..', '.env');
  if (fs.existsSync(f)) for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch (e) {}

const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { migrate, getSetting, q } = require('./db');
const { LOCAL_DIR } = require('./uploads');
const ml = require('./ml');
const admin = require('./routes/admin');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

const origins = (process.env.FRONTEND_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
app.use(cors({ origin: origins.length ? (o, cb) => cb(null, !o || origins.includes(o) || /^http:\/\/localhost(:\d+)?$/.test(o)) : true }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
  next();
});
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));
app.use('/uploads', express.static(LOCAL_DIR, { maxAge: '30d' }));

app.use('/api/public', require('./routes/public'));
app.use('/api/admin', admin.router);

// retorno do OAuth do Mercado Livre
app.get('/api/ml/callback', async (req, res) => {
  const back = (process.env.PUBLIC_URL || '').replace(/\/$/, '') + '/admin/';
  try {
    jwt.verify(String(req.query.state || ''), admin.SECRET);
    if (!req.query.code) throw new Error(String(req.query.error_description || req.query.error || 'Autorização negada'));
    await ml.exchangeCode(String(req.query.code));
    res.redirect(back + '?ml=ok');
  } catch (e) { res.redirect(back + '?ml=erro&msg=' + encodeURIComponent(e.message)); }
});

// agenda assinável (Google Agenda / Apple / Outlook) — URL secreta
app.get('/api/agenda/feed/:token.ics', async (req, res) => {
  if (req.params.token !== (await getSetting('agenda_token', ''))) return res.status(404).end();
  const { rows } = await q(`SELECT * FROM appointments WHERE status<>'cancelado' AND starts_at > now() - interval '90 days' ORDER BY starts_at`);
  const fmt = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Farmacia Eficacia Brasil//Agenda//PT-BR', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Eficácia Brasil — Agenda'];
  for (const a of rows) out.push('BEGIN:VEVENT', `UID:eb-${a.id}@eficaciabrasil`, `DTSTAMP:${fmt(new Date())}`, `DTSTART:${fmt(a.starts_at)}`, `DTEND:${fmt(a.ends_at || a.starts_at)}`,
    `SUMMARY:${esc(a.title + (a.customer_name ? ' — ' + a.customer_name : ''))}`, `DESCRIPTION:${esc([a.kind, a.phone, a.notes].filter(Boolean).join(' · '))}`, 'END:VEVENT');
  out.push('END:VCALENDAR');
  res.type('text/calendar; charset=utf-8').send(out.join('\r\n'));
});

// SEO: páginas de produto/categoria, sitemap, robots e home (antes do estático)
app.use(require('./routes/seo'));

// front-end estático (opcional: serve tudo num único serviço)
const FRONT = path.join(__dirname, '..', '..', 'frontend');
if (fs.existsSync(FRONT)) {
  app.use(express.static(FRONT, { extensions: ['html'], setHeaders: (res, p) => { if (/sw\.js$|\.html$/.test(p)) res.set('Cache-Control', 'no-cache'); } }));
}

app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada' }));
app.use((err, req, res, next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 && !err.status ? 'Erro interno. Tente novamente.' : err.message });
});

const PORT = process.env.PORT || 3000;
migrate().then(() => app.listen(PORT, () => console.log(`API Eficácia Brasil em :${PORT}`)))
  .catch(e => { console.error('Falha ao iniciar:', e); process.exit(1); });
