// Importa os produtos do site antigo (data/produtos-eficacia.json). Pode rodar de novo: atualiza por slug.
// Uso: npm run import:produtos
const fs = require('fs'), path = require('path');
try { const f = path.join(__dirname, '..', '.env'); if (fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/i); if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } } catch (e) {}
const { q, migrate, pool } = require('./db');
const { slugify, searchText } = require('./util');
const ICONS = { 'Skin Care': '✦', 'Detox': '☘', 'Suplementos': '◈', 'Beleza e Cabelos': '❖', 'Florais': '✿', 'Bem-estar e Cuidados': '❋' };

(async () => {
  await migrate();
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'produtos-eficacia.json'), 'utf8'));
  const cats = {}; let pos = (await q('SELECT COALESCE(MAX(position),0)+1 n FROM categories')).rows[0].n;
  let created = 0, updated = 0;
  for (const p of data) {
    if (!cats[p.category]) {
      const slug = slugify(p.category); let r = await q('SELECT id FROM categories WHERE slug=$1', [slug]);
      if (!r.rowCount) r = await q('INSERT INTO categories(name,slug,icon,position) VALUES($1,$2,$3,$4) RETURNING id', [p.category, slug, ICONS[p.category] || '✦', pos++]);
      cats[p.category] = r.rows[0].id;
    }
    const images = JSON.stringify((p.images || []).map(url => ({ url, public_id: '' })));
    const st = searchText({ name: p.name, tags: 'importado', short_desc: p.short_desc || '', description: p.description || '', sku: '' }, p.category);
    const ex = await q('SELECT id, images FROM products WHERE slug=$1', [p.slug]);
    if (ex.rowCount) {   // não sobrescreve fotos/descrição já editadas no painel
      await q('UPDATE products SET name=$2, price=$3, category_id=$4, search_text=$5, updated_at=now() WHERE id=$1', [ex.rows[0].id, p.name, p.price, cats[p.category], st]);
      if (!(ex.rows[0].images || []).length && p.images.length) await q('UPDATE products SET images=$2 WHERE id=$1', [ex.rows[0].id, images]);
      if (p.description) await q("UPDATE products SET description=$2, short_desc=$3 WHERE id=$1 AND COALESCE(description,'')=''", [ex.rows[0].id, p.description, p.short_desc || '']);
      updated++;
    } else {
      await q(`INSERT INTO products(name,slug,price,category_id,images,tags,brand,weight_g,search_text,active,description,short_desc) VALUES($1,$2,$3,$4,$5,'importado','',150,$6,true,$7,$8)`,
        [p.name, p.slug, p.price, cats[p.category], images, st, p.description || '', p.short_desc || '']);
      created++;
    }
  }
  console.log(`Importação concluída: ${created} criados, ${updated} atualizados.`); await pool.end();
})().catch(e => { console.error(e); process.exit(1); });
