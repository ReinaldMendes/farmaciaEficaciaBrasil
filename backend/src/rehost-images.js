// Copia as fotos que ainda apontam para o site antigo (Nuvemshop) para o SEU Cloudinary.
// O próprio Cloudinary baixa a imagem pela URL, então funciona em qualquer ambiente. Rode ANTES de desativar o site antigo.
// Uso: npm run rehost:images   (precisa de CLOUDINARY_* configurado)
const fs = require('fs'), path = require('path');
try { const f = path.join(__dirname, '..', '.env'); if (fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/i); if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } } catch (e) {}
const { q, pool } = require('./db');
const { hasCloud } = require('./uploads');
(async () => {
  if (!hasCloud) { console.error('Configure CLOUDINARY_* antes.'); process.exit(1); }
  const cloudinary = require('cloudinary').v2;
  if (!process.env.CLOUDINARY_URL) cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true });
  const { rows } = await q('SELECT id, images FROM products'); let ok = 0, fail = 0;
  for (const p of rows) {
    let changed = false; const imgs = [];
    for (const im of p.images || []) {
      if (im.public_id || !/^https:\/\//.test(im.url) || /res\.cloudinary\.com/.test(im.url)) { imgs.push(im); continue; }
      try { const r = await cloudinary.uploader.upload(im.url, { folder: 'eficacia/produtos' }); imgs.push({ url: r.secure_url, public_id: r.public_id }); changed = true; ok++; }
      catch (e) { imgs.push(im); fail++; console.warn('falhou', im.url, e.message); }
    }
    if (changed) await q('UPDATE products SET images=$2 WHERE id=$1', [p.id, JSON.stringify(imgs)]);
  }
  console.log(`Fotos copiadas: ${ok}. Falhas: ${fail}.`); await pool.end();
})();
