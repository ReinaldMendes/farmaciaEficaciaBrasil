const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const ssl = process.env.DATABASE_SSL === 'true' ||
  (process.env.DATABASE_URL && /railway|neon|supabase|render/.test(process.env.DATABASE_URL) && process.env.DATABASE_SSL !== 'false')
  ? { rejectUnauthorized: false } : false;

const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl, max: 10 });
const q = (text, params) => pool.query(text, params);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS admins (
  id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS settings ( key TEXT PRIMARY KEY, value JSONB NOT NULL );
CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, icon TEXT DEFAULT '',
  position INT DEFAULT 0, active BOOLEAN DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL,
  short_desc TEXT DEFAULT '', description TEXT DEFAULT '',
  price NUMERIC(10,2) NOT NULL DEFAULT 0, promo_price NUMERIC(10,2),
  category_id INT REFERENCES categories(id) ON DELETE SET NULL,
  images JSONB NOT NULL DEFAULT '[]', sku TEXT DEFAULT '', brand TEXT DEFAULT '', tags TEXT DEFAULT '',
  stock INT, active BOOLEAN DEFAULT TRUE, featured BOOLEAN DEFAULT FALSE,
  requires_prescription BOOLEAN DEFAULT FALSE, price_on_request BOOLEAN DEFAULT FALSE,
  weight_g INT DEFAULT 300, search_text TEXT DEFAULT '',
  ml_item_id TEXT, ml_status TEXT, ml_permalink TEXT, ml_category_id TEXT,
  ml_listing_type TEXT DEFAULT 'gold_special', ml_attributes JSONB DEFAULT '[]', ml_title TEXT,
  ml_last_error TEXT, ml_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS products_cat_idx ON products(category_id);
CREATE INDEX IF NOT EXISTS products_active_idx ON products(active);
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY, code TEXT UNIQUE NOT NULL, status TEXT NOT NULL DEFAULT 'novo',
  customer_name TEXT NOT NULL, customer_phone TEXT NOT NULL, customer_email TEXT DEFAULT '',
  customer_doc TEXT DEFAULT '',
  delivery_method TEXT NOT NULL DEFAULT 'retirada', shipping_label TEXT DEFAULT '',
  shipping_cost NUMERIC(10,2) DEFAULT 0, shipping_deadline TEXT DEFAULT '',
  cep TEXT DEFAULT '', street TEXT DEFAULT '', number TEXT DEFAULT '', complement TEXT DEFAULT '',
  district TEXT DEFAULT '', city TEXT DEFAULT '', uf TEXT DEFAULT '',
  subtotal NUMERIC(10,2) NOT NULL DEFAULT 0, total NUMERIC(10,2) NOT NULL DEFAULT 0,
  items JSONB NOT NULL DEFAULT '[]', notes TEXT DEFAULT '', internal_notes TEXT DEFAULT '',
  prescription_url TEXT DEFAULT '', payment_pref TEXT DEFAULT '',
  tracking_code TEXT DEFAULT '', created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_created_idx ON orders(created_at DESC);
CREATE TABLE IF NOT EXISTS shipping_rules (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'envio',        -- retirada | entrega_local | envio
  scope TEXT NOT NULL DEFAULT 'all',           -- city | cep_range | uf | all
  scope_value TEXT DEFAULT '',
  price NUMERIC(10,2) DEFAULT 0, price_per_kg NUMERIC(10,2) DEFAULT 0, free_above NUMERIC(10,2),
  deadline TEXT DEFAULT '', active BOOLEAN DEFAULT TRUE, position INT DEFAULT 0
);
CREATE TABLE IF NOT EXISTS banners (
  id SERIAL PRIMARY KEY, title TEXT DEFAULT '', subtitle TEXT DEFAULT '', button_label TEXT DEFAULT '', link_url TEXT DEFAULT '',
  image_url TEXT NOT NULL, image_public_id TEXT DEFAULT '', mobile_url TEXT DEFAULT '', mobile_public_id TEXT DEFAULT '',
  show_text BOOLEAN DEFAULT TRUE, text_theme TEXT DEFAULT 'light',
  active BOOLEAN DEFAULT TRUE, starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ, position INT DEFAULT 0, clicks INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS appointments (
  id SERIAL PRIMARY KEY, title TEXT NOT NULL, kind TEXT DEFAULT 'atendimento',
  customer_name TEXT DEFAULT '', phone TEXT DEFAULT '',
  starts_at TIMESTAMPTZ NOT NULL, ends_at TIMESTAMPTZ, status TEXT DEFAULT 'agendado',
  notes TEXT DEFAULT '', order_id INT REFERENCES orders(id) ON DELETE SET NULL,
  google_event_id TEXT, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS appt_start_idx ON appointments(starts_at);
`;

const DEFAULT_SETTINGS = {
  store: {
    name: 'Farmácia Eficácia Brasil',
    tagline: 'Farmácia de manipulação',
    whatsapp: '5542988114145',
    phone: '(42) 3028-2800',
    email: 'eficaciafarmacia@gmail.com',
    address: 'Rua Dr. Francisco Búrzio, 687 – lojas 02 a 04 – Ponta Grossa/PR',
    hours: 'Seg a Sex 8h–18h · Sáb 8h–12h',
    instagram: '',
    origin_cep: '84010000',
    min_order: 0,
    pix_note: 'Pagamento combinado com a equipe pelo WhatsApp (Pix, cartão ou link de pagamento).',
    about_title: 'Ciência, tradição e cuidado individual',
    about: 'Farmácia de manipulação em Ponta Grossa desde 2002, a Farmácia Eficácia Brasil une ciência, inovação e atendimento farmacêutico humanizado.\n\nProduzimos fórmulas personalizadas humanas e veterinárias, homeopatia, fitoterápicos, florais, oligoterapia, aromaterapia, suplementação e dermocosméticos, em cápsulas, sachês, suspensões e pastas, conforme prescrição.\n\nOnde encontrar farmácia de manipulação em Ponta Grossa? Aqui, com qualidade, segurança e cuidado individualizado para cada pessoa e cada animal. Procura onde manipular fórmulas veterinárias ou homeopatia? Conte com a experiência e a tradição da Eficácia Brasil.\n\nAtendemos presencialmente e online, com entrega para várias regiões do Brasil.'
  }
};

const DEFAULT_CATEGORIES = [
  ['Dermocosméticos', '✦'], ['Suplementos', '◈'], ['Fitoterápicos', '❋'], ['Homeopatia', '◌'],
  ['Florais e Oligoterapia', '✿'], ['Aromaterapia', '❍'], ['Veterinária', '✚'], ['Cabelos', '❖'], ['Bem-estar', '☘']
];
const DEFAULT_SHIPPING = [
  ['Retirar na loja', 'retirada', 'all', '', 0, 0, null, 'Pronto em até 1 dia útil', 1],
  ['Entrega em Ponta Grossa', 'entrega_local', 'city', 'Ponta Grossa', 12, 0, 250, 'No mesmo dia ou dia útil seguinte', 2],
  ['Envio para o Paraná', 'envio', 'uf', 'PR', 22, 4, 350, '2 a 5 dias úteis', 3],
  ['Envio para todo o Brasil', 'envio', 'all', '', 35, 6, 450, '4 a 9 dias úteis', 4]
];

const { slugify, normalize } = require('./util');

async function migrate() {
  await q(SCHEMA);
  // seed settings
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    await q('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT (key) DO NOTHING', [k, v]);
  }
  await q(`INSERT INTO settings(key,value) VALUES('agenda_token',$1) ON CONFLICT (key) DO NOTHING`,
    [JSON.stringify(require('crypto').randomBytes(18).toString('hex'))]);
  const c = await q('SELECT COUNT(*)::int n FROM categories');
  if (!c.rows[0].n) {
    let i = 0;
    for (const [name, icon] of DEFAULT_CATEGORIES)
      await q('INSERT INTO categories(name,slug,icon,position) VALUES($1,$2,$3,$4)', [name, slugify(name), icon, i++]);
  }
  const s = await q('SELECT COUNT(*)::int n FROM shipping_rules');
  if (!s.rows[0].n) {
    for (const r of DEFAULT_SHIPPING)
      await q(`INSERT INTO shipping_rules(name,method,scope,scope_value,price,price_per_kg,free_above,deadline,position)
               VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`, r);
  }
  const a = await q('SELECT COUNT(*)::int n FROM admins');
  if (!a.rows[0].n) {
    const email = (process.env.ADMIN_EMAIL || 'admin@eficacia.local').toLowerCase();
    const pass = process.env.ADMIN_PASSWORD || 'admin123';
    await q('INSERT INTO admins(email,name,password_hash) VALUES($1,$2,$3)', [email, 'Administrador', bcrypt.hashSync(pass, 10)]);
    console.log(`[seed] Admin criado: ${email}` + (process.env.ADMIN_PASSWORD ? '' : '  (senha padrão admin123 — TROQUE!)'));
  }
}

async function getSetting(key, fallback = {}) {
  const r = await q('SELECT value FROM settings WHERE key=$1', [key]);
  return r.rows[0] ? r.rows[0].value : fallback;
}
async function setSetting(key, value) {
  await q('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2', [key, value]);
}

module.exports = { pool, q, migrate, getSetting, setSetting };
