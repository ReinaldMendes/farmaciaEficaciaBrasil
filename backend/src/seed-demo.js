// Popula o catálogo com produtos DEMONSTRATIVOS (para apresentar ao cliente). Apague-os depois pelo painel.
// Uso: npm run seed:demo
const fs = require('fs'), path = require('path');
try { const f = path.join(__dirname, '..', '.env'); if (fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/i); if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } } catch (e) {}
const { q, migrate, pool } = require('./db');
const { slugify, searchText } = require('./util');

const P = [
  ['Sérum Facial Vitamina C', 'Dermocosméticos', 89.9, 79.9, 'Textura leve, absorção rápida. Frasco 30 ml.', 'dropper-gold', true, false, 'Fluido de uso diário, em frasco conta-gotas de vidro âmbar.'],
  ['Creme Hidratante Facial', 'Dermocosméticos', 74, null, 'Hidratação confortável para o dia a dia.', 'jar-teal', false, false, 'Creme de textura sedosa, indicado para uso diário.'],
  ['Protetor Solar FPS 50', 'Dermocosméticos', 69.9, null, 'Toque seco, sem resíduo esbranquiçado.', 'tube-amber', false, false, 'Protetor solar facial de uso diário.'],
  ['Colágeno Hidrolisado — 30 sachês', 'Suplementos', 98, 89, 'Sabor neutro, fácil de misturar.', 'box-rose', true, false, 'Suplemento em sachês individuais.'],
  ['Ômega 3 — 60 cápsulas', 'Suplementos', 64.9, null, 'Cápsulas fáceis de engolir.', 'pot-gold', false, false, 'Suplemento alimentar em cápsulas.'],
  ['Magnésio Dimalato — 90 cápsulas', 'Suplementos', 79.9, null, 'Fórmula manipulada em cápsulas.', 'pot-teal', false, true, 'Produzido sob prescrição, na dosagem indicada pelo profissional.'],
  ['Camomila e Melissa — 60 cápsulas', 'Fitoterápicos', 52, null, 'Extratos secos padronizados.', 'pot-green', false, true, 'Fitoterápico em cápsulas, manipulado conforme prescrição.'],
  ['Valeriana — 60 cápsulas', 'Fitoterápicos', 48.5, null, 'Manipulado conforme prescrição.', 'pot-ink', false, true, 'Fitoterápico em cápsulas, manipulado conforme prescrição.'],
  ['Fórmula Homeopática Individualizada', 'Homeopatia', 0, null, 'Preparada sob medida, conforme a sua receita.', 'dropper-ink', true, true, 'Envie a sua receita pelo WhatsApp e receba o orçamento da fórmula.'],
  ['Floral de Bach — Frasco 30 ml', 'Florais e Oligoterapia', 39.9, null, 'Combinações personalizadas.', 'dropper-green', false, false, 'Essências florais em solução alcoólica.'],
  ['Óleo Essencial de Lavanda — 10 ml', 'Aromaterapia', 42, null, 'Aroma suave e envolvente.', 'dropper-rose', false, false, 'Óleo essencial para difusores e aromatizadores.'],
  ['Blend Relax para Difusor', 'Aromaterapia', 56, 49.9, 'Mistura exclusiva da casa.', 'spray-teal', true, false, 'Blend de óleos essenciais para aromatizar ambientes.'],
  ['Shampoo Antiqueda', 'Cabelos', 68, null, 'Limpeza suave do couro cabeludo.', 'tube-green', false, false, 'Shampoo de uso diário.'],
  ['Tônico Capilar', 'Cabelos', 84, null, 'Aplicação diária no couro cabeludo.', 'spray-gold', false, false, 'Tônico em spray com válvula spray.'],
  ['Ômega Pet — 60 cápsulas', 'Veterinária', 59, null, 'Para cães e gatos, conforme orientação do veterinário.', 'pot-amber', false, true, 'Suplemento veterinário manipulado sob prescrição.'],
  ['Chá Relaxante da Casa — 40 g', 'Bem-estar', 29.9, null, 'Blend de ervas selecionadas.', 'box-green', false, false, 'Mistura de ervas para infusão.']
];
(async () => {
  await migrate();
  const cats = (await q('SELECT id,name FROM categories')).rows; const byName = Object.fromEntries(cats.map(c => [c.name, c.id]));
  let n = 0;
  for (const [name, cat, price, promo, short, img, feat, rx, desc] of P) {
    const slug = slugify(name);
    if ((await q('SELECT 1 FROM products WHERE slug=$1', [slug])).rowCount) continue;
    const p = { name, brand: 'Eficácia Brasil', tags: 'demo', short_desc: short, description: desc + '\n\n(Produto demonstrativo — edite ou exclua pelo painel.)', sku: '' };
    await q(`INSERT INTO products(name,slug,short_desc,description,price,promo_price,category_id,images,brand,tags,stock,featured,requires_prescription,price_on_request,weight_g,search_text)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [name, slug, short, p.description, price, promo, byName[cat] || null, JSON.stringify([{ url: `/assets/demo/${img}.svg`, public_id: '' }]), p.brand, 'demo', 25, feat, rx, price === 0, 150, searchText(p, cat)]);
    n++;
  }
  console.log(`${n} produtos demonstrativos criados.`); await pool.end();
})();
