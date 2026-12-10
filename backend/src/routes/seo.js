// SEO técnico: páginas de produto/categoria renderizadas no servidor, sitemap, robots e home com canonical + JSON-LD.
const fs = require('fs');
const path = require('path');
const express = require('express');
const { q, getSetting } = require('../db');
const { wrap, money, onlyDigits } = require('../util');

const router = express.Router();
const FRONT = path.join(__dirname, '..', '..', '..', 'frontend');
const SITE = 'Farmácia Eficácia Brasil';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…'; };

function baseUrl(req) {
  const env = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
  return env || `${req.protocol}://${req.get('host')}`;
}
const abs = (base, u) => !u ? '' : /^https?:\/\//.test(u) ? u : base + (u.startsWith('/') ? u : '/' + u);
function cdnImg(u, w) {
  if (/res\.cloudinary\.com/.test(u) && u.includes('/upload/') && !/\/upload\/[a-z_]+,/.test(u)) return u.replace('/upload/', `/upload/f_auto,q_auto,c_fill,ar_1:1,w_${w}/`);
  return u;
}
// imagem de compartilhamento: JPG 1200x630 (WhatsApp/Facebook não leem WEBP de forma confiável) — só dá para converter quando a foto está no Cloudinary
function ogImg(u) {
  if (/res\.cloudinary\.com/.test(u) && u.includes('/upload/') && !/\/upload\/[a-z_]+,/.test(u)) return u.replace('/upload/', '/upload/f_jpg,q_85,c_pad,b_white,w_1200,h_630/');
  return u;
}
const firstImg = (p, base, w = 900) => { const i = (p.images || [])[0]; return i && i.url ? abs(base, cdnImg(i.url, w)) : abs(base, '/assets/og-eficacia.jpg'); };

const priceOf = (p) => (p.promo_price != null && Number(p.promo_price) < Number(p.price)) ? Number(p.promo_price) : Number(p.price);
const hasPrice = (p) => !p.price_on_request && Number(p.price) > 0;

async function loadStore() { return (await getSetting('store')) || {}; }

function waLink(store, text) {
  return `https://wa.me/${onlyDigits(store.whatsapp)}?text=${encodeURIComponent(text)}`;
}

function pharmacyLd(store, base) {
  return {
    '@context': 'https://schema.org', '@type': 'Pharmacy', '@id': base + '/#farmacia', name: store.name || SITE, url: base + '/',
    description: 'Farmácia de manipulação em Ponta Grossa desde 2002: fórmulas personalizadas humanas e veterinárias, homeopatia, fitoterápicos, florais, aromaterapia, suplementação e dermocosméticos.',
    telephone: '+55' + onlyDigits(store.phone), email: store.email, image: abs(base, '/assets/og-eficacia.jpg'), logo: abs(base, '/assets/logo.png'),
    address: { '@type': 'PostalAddress', streetAddress: 'Rua Dr. Francisco Búrzio, 687, lojas 02 a 04', addressLocality: 'Ponta Grossa', addressRegion: 'PR', addressCountry: 'BR' },
    areaServed: [{ '@type': 'City', name: 'Ponta Grossa' }, { '@type': 'Country', name: 'Brasil' }],
    openingHoursSpecification: [
      { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], opens: '08:00', closes: '18:00' },
      { '@type': 'OpeningHoursSpecification', dayOfWeek: 'Saturday', opens: '08:00', closes: '12:00' }],
    contactPoint: [{ '@type': 'ContactPoint', contactType: 'customer service', telephone: '+' + onlyDigits(store.whatsapp), availableLanguage: 'pt-BR' }],
    ...(store.instagram ? { sameAs: [store.instagram] } : {})
  };
}

// ---------------- layout compartilhado das páginas SEO ----------------
function shell({ base, title, desc, canonical, image, type = 'website', ld = [], body, noindex = false }) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="${noindex ? 'noindex,follow' : 'index,follow,max-image-preview:large,max-snippet:-1'}">
<link rel="canonical" href="${esc(canonical)}">
<meta name="theme-color" content="#06303a">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/assets/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/assets/favicon-32.png">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<meta property="og:site_name" content="${SITE}">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:alt" content="${esc(title)}">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(image)}">
<meta property="og:locale" content="pt_BR">
<meta name="twitter:card" content="summary_large_image">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500;1,600&family=Manrope:wght@400;500;600;700;800&family=Nunito:wght@800;900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/style.css">
<link rel="stylesheet" href="/seo.css">
${ld.map(jsonLd).join('\n')}
</head>
<body class="seo">
<header class="top is-stuck"><div class="top__in">
  <a class="brand" href="/" aria-label="${SITE} — início"><img class="brand__logo" src="/assets/logo-eficacia-sm.png" alt="Eficácia Brasil — Farmácia de manipulação" width="130" height="66"></a>
  <nav class="nav" aria-label="Principal"><a href="/#catalogo">Catálogo</a><a href="/#como">Como pedir</a><a href="/#sobre">Sobre</a><a href="/#contato">Contato</a></nav>
</div></header>
<main class="seo__main">${body}</main>
<footer class="foot"><div class="foot__in">
  <img src="/assets/logo.png" alt="${SITE}" width="190" loading="lazy">
  <p>Rua Dr. Francisco Búrzio, 687 – lojas 02 a 04 – Ponta Grossa/PR · (42) 3028-2800</p>
  <section class="brands" aria-labelledby="brandsT">
    <h2 id="brandsT">Conheça também nossas marcas</h2>
    <ul>
      <li><a href="https://wa.me/5542988114145?text=Ol%C3%A1%21%20Vim%20pelo%20site%20e%20gostaria%20de%20falar%20sobre%20a%20Efic%C3%A1cia%20Brasil%20Qu%C3%ADmica%20%28distribuidora%29." target="_blank" rel="noopener" aria-label="Eficácia Brasil Química — Distribuidora — falar no WhatsApp"><img src="/assets/marca-quimica.png" alt="Eficácia Brasil Química — Distribuidora" width="520" height="137" loading="lazy"></a></li>
      <li><a href="https://wa.me/5542988114145?text=Ol%C3%A1%21%20Vim%20pelo%20site%20e%20gostaria%20de%20falar%20sobre%20a%20Efic%C3%A1cia%20Brasil%20Pet%20%28manipula%C3%A7%C3%A3o%20veterin%C3%A1ria%29." target="_blank" rel="noopener" aria-label="Eficácia Brasil Pet — Farmácia de manipulação veterinária — falar no WhatsApp"><img src="/assets/marca-pet.png" alt="Eficácia Brasil Pet — Farmácia de manipulação veterinária" width="520" height="88" loading="lazy"></a></li>
      <li><a href="https://wa.me/5542988114145?text=Ol%C3%A1%21%20Vim%20pelo%20site%20e%20gostaria%20de%20saber%20sobre%20os%20cursos%20e%20eventos%20da%20Efic%C3%A1cia%20Brasil." target="_blank" rel="noopener" aria-label="Eficácia Brasil — Cursos e eventos — falar no WhatsApp"><img src="/assets/marca-cursos.png" alt="Eficácia Brasil — Cursos e eventos" width="520" height="103" loading="lazy"></a></li>
    </ul>
    <p>Toque em uma marca para falar com a gente no WhatsApp.</p>
  </section>
  <p class="foot__legal">Medicamentos manipulados são produzidos mediante prescrição. Imagens ilustrativas. Todo medicamento deve ser usado com orientação de profissional habilitado.</p>
  <p class="foot__copy">© ${new Date().getFullYear()} ${SITE}</p>
  <a class="foot__made" href="https://wa.me/5542991562593?text=Ol%C3%A1!%20Vi%20o%20site%20da%20Farm%C3%A1cia%20Efic%C3%A1cia%20Brasil%20e%20gostaria%20de%20falar%20com%20a%20RM%20Gest%C3%A3o." target="_blank" rel="noopener" aria-label="Criado por RM Gestão — falar no WhatsApp"><span>Criado por</span><img src="/assets/rm-gestao.png" alt="RM Gestão" width="44" height="44" loading="lazy"><b>RM Gestão</b></a>
</div></footer>
</body></html>`;
}

const crumbs = (items) => `<nav class="crumbs" aria-label="Você está em"><ol>${items.map((c, i) => `<li>${c.url ? `<a href="${c.url}">${esc(c.name)}</a>` : `<span aria-current="page">${esc(c.name)}</span>`}</li>`).join('')}</ol></nav>`;
const crumbLd = (base, items) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, ...(c.url ? { item: base + c.url } : {}) })) });

function miniCard(p, base) {
  const im = (p.images || [])[0];
  return `<article class="card sc"><a class="sc__a" href="/produto/${esc(p.slug)}">
    <div class="card__img">${im ? `<img class="p" src="${esc(cdnImg(im.url, 420))}" alt="${esc(p.name)}" loading="lazy" width="420" height="420">` : '<img class="ph" src="/assets/emblem.png" alt="">'}</div>
    <div class="card__b"><span class="card__cat">${esc(p.category_name || '')}</span><h3 class="card__n">${esc(p.name)}</h3>
    <div class="price">${hasPrice(p) ? `<b>${money(priceOf(p))}</b>` : '<span class="consult">Sob consulta</span>'}</div></div></a></article>`;
}

const PCOLS = `p.id,p.name,p.slug,p.short_desc,p.description,p.price,p.promo_price,p.images,p.brand,p.sku,p.stock,p.requires_prescription,p.price_on_request,p.updated_at,
  c.name AS category_name,c.slug AS category_slug`;

// ---------------- /produto/:slug ----------------
router.get('/produto/:slug', wrap(async (req, res) => {
  const base = baseUrl(req); const store = await loadStore();
  const { rows } = await q(`SELECT ${PCOLS} FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.active AND p.slug=$1`, [req.params.slug]);
  const p = rows[0];
  if (!p) {
    res.status(404).set('Cache-Control', 'no-cache').type('html').send(shell({ base, title: 'Produto não encontrado — ' + SITE, desc: 'Este produto não está mais disponível.', canonical: base + '/', image: abs(base, '/assets/og-eficacia.jpg'), noindex: true,
      body: `<section class="seo__wrap"><h1>Produto não encontrado</h1><p>Este item não está mais disponível. <a href="/#catalogo">Veja o catálogo completo</a>.</p></section>` }));
    return;
  }
  const url = `${base}/produto/${p.slug}`;
  const cat = p.category_name;
  const title = clip(`${p.name}${cat ? ' · ' + cat : ''} | Eficácia Brasil Ponta Grossa`, 70);
  const descSrc = p.short_desc || p.description || '';
  const desc = clip(descSrc ? `${p.name}: ${descSrc}` : `${p.name} na ${SITE}, farmácia de manipulação em Ponta Grossa. Peça pelo WhatsApp e receba por retirada ou entrega.`, 158);
  const imgs = (p.images || []).filter(i => i && i.url);
  const out = p.stock != null && p.stock <= 0;
  const ld = [pharmacyLd(store, base), crumbLd(base, [{ name: 'Início', url: '/' }, ...(cat ? [{ name: cat, url: '/categoria/' + p.category_slug }] : []), { name: p.name }])];
  const product = { '@context': 'https://schema.org', '@type': 'Product', name: p.name, description: clip(p.description || p.short_desc || desc, 500), url,
    image: imgs.length ? imgs.slice(0, 5).map(i => abs(base, cdnImg(i.url, 900))) : [abs(base, '/assets/og-eficacia.jpg')], ...(p.sku ? { sku: p.sku } : {}), ...(p.brand ? { brand: { '@type': 'Brand', name: p.brand } } : {}), ...(cat ? { category: cat } : {}) };
  if (hasPrice(p)) product.offers = { '@type': 'Offer', url, priceCurrency: 'BRL', price: priceOf(p).toFixed(2), availability: out ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition',
    seller: { '@type': 'Organization', name: SITE } };
  ld.push(product);
  const related = (await q(`SELECT ${PCOLS} FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.active AND p.id<>$1 AND ($2::text IS NULL OR c.slug=$2) ORDER BY p.featured DESC, p.created_at DESC LIMIT 4`, [p.id, p.category_slug || null])).rows;
  const paras = String(p.description || p.short_desc || '').split(/\n{2,}|\r\n\r\n/).map(s => s.trim()).filter(Boolean);
  const msg = `Olá! Tenho interesse em: ${p.name}${hasPrice(p) ? ' (' + money(priceOf(p)) + ')' : ''}. ${url}`;
  const body = `<article class="seo__wrap pdp" itemscope>
    ${crumbs([{ name: 'Início', url: '/' }, ...(cat ? [{ name: cat, url: '/categoria/' + p.category_slug }] : []), { name: p.name }])}
    <div class="pdp__grid">
      <div class="pdp__media">${imgs.length ? imgs.slice(0, 4).map((i, k) => `<img src="${esc(cdnImg(i.url, 900))}" alt="${esc(p.name + (k ? ' — foto ' + (k + 1) : ''))}" width="900" height="900" ${k ? 'loading="lazy"' : 'fetchpriority="high"'}>`).join('') : '<img class="ph" src="/assets/emblem.png" alt="">'}</div>
      <div class="pdp__info">
        ${cat ? `<a class="card__cat" href="/categoria/${esc(p.category_slug)}">${esc(cat)}</a>` : ''}
        <h1>${esc(p.name)}</h1>
        ${p.short_desc ? `<p class="pdp__lead">${esc(p.short_desc)}</p>` : ''}
        <div class="pdp__price">${hasPrice(p) ? (p.promo_price != null && Number(p.promo_price) < Number(p.price) ? `<s>${money(p.price)}</s> ` : '') + `<b>${money(priceOf(p))}</b>` : '<b class="consult">Sob consulta</b>'}</div>
        ${p.requires_prescription ? '<p class="pdp__rx">Produto vendido mediante apresentação de receita.</p>' : ''}
        ${out ? '<p class="pdp__rx">Produto esgotado no momento.</p>' : ''}
        <div class="pdp__cta">
          ${out ? '' : `<a class="btn btn--gold" href="/#/p/${esc(p.slug)}">Adicionar ao carrinho</a>`}
          <a class="btn btn--wa" href="${esc(waLink(store, msg))}" target="_blank" rel="noopener">Pedir pelo WhatsApp</a>
        </div>
        <ul class="pdp__facts"><li>Farmácia de manipulação em Ponta Grossa desde 2002</li><li>Retirada na loja ou entrega para várias regiões do Brasil</li><li>Atendimento farmacêutico individual</li></ul>
        ${paras.length ? `<div class="pdp__desc"><h2>Sobre o produto</h2>${paras.map(t => `<p>${esc(t)}</p>`).join('')}</div>` : ''}
      </div>
    </div>
    ${related.length ? `<section class="pdp__rel"><h2>Veja também${cat ? ' em ' + esc(cat) : ''}</h2><div class="sgrid">${related.map(r => miniCard(r, base)).join('')}</div></section>` : ''}
  </article>`;
  res.set('Cache-Control', 'public, max-age=300').type('html').send(shell({ base, title, desc, canonical: url, image: ((i) => i && i.url ? abs(base, ogImg(i.url)) : abs(base, '/assets/og-eficacia.jpg'))((p.images || [])[0]), type: 'product', ld, body }));
}));

// ---------------- /categoria/:slug ----------------
router.get('/categoria/:slug', wrap(async (req, res) => {
  const base = baseUrl(req); const store = await loadStore();
  const c = (await q('SELECT id,name,slug FROM categories WHERE active AND slug=$1', [req.params.slug])).rows[0];
  if (!c) return res.status(404).set('Cache-Control', 'no-cache').type('html').send(shell({ base, title: 'Categoria não encontrada — ' + SITE, desc: 'Categoria indisponível.', canonical: base + '/', image: abs(base, '/assets/og-eficacia.jpg'), noindex: true,
    body: `<section class="seo__wrap"><h1>Categoria não encontrada</h1><p><a href="/#catalogo">Veja o catálogo completo</a>.</p></section>` }));
  const items = (await q(`SELECT ${PCOLS} FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.active AND c.id=$1 ORDER BY p.featured DESC, p.created_at DESC LIMIT 200`, [c.id])).rows;
  const cats = (await q('SELECT name,slug FROM categories WHERE active ORDER BY position,name')).rows;
  const url = `${base}/categoria/${c.slug}`;
  const title = clip(`${c.name} em Ponta Grossa | ${SITE}`, 70);
  const desc = clip(`${c.name} na ${SITE}, farmácia de manipulação em Ponta Grossa desde 2002. ${items.length} produto${items.length === 1 ? '' : 's'} com atendimento farmacêutico, retirada na loja ou entrega.`, 158);
  const ld = [pharmacyLd(store, base), crumbLd(base, [{ name: 'Início', url: '/' }, { name: c.name }]),
    { '@context': 'https://schema.org', '@type': 'CollectionPage', name: c.name, url, isPartOf: { '@type': 'WebSite', name: SITE, url: base + '/' },
      mainEntity: { '@type': 'ItemList', numberOfItems: items.length, itemListElement: items.slice(0, 50).map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${base}/produto/${p.slug}`, name: p.name })) } }];
  const body = `<section class="seo__wrap">
    ${crumbs([{ name: 'Início', url: '/' }, { name: c.name }])}
    <h1>${esc(c.name)}</h1>
    <p class="pdp__lead">${esc(c.name)} da ${SITE}, farmácia de manipulação em Ponta Grossa/PR. Escolha online e finalize o pedido pelo WhatsApp, com retirada na loja ou entrega.</p>
    <nav class="catnav" aria-label="Categorias">${cats.map(k => `<a href="/categoria/${esc(k.slug)}"${k.slug === c.slug ? ' aria-current="true"' : ''}>${esc(k.name)}</a>`).join('')}</nav>
    ${items.length ? `<div class="sgrid">${items.map(p => miniCard(p, base)).join('')}</div>` : '<p>Em breve, novos produtos nesta categoria. <a href="/#catalogo">Ver catálogo completo</a>.</p>'}
  </section>`;
  res.set('Cache-Control', 'public, max-age=300').type('html').send(shell({ base, title, desc, canonical: url, image: abs(base, '/assets/og-eficacia.jpg'), ld, body }));
}));

// ---------------- robots.txt e sitemap.xml ----------------
router.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /api/\n\nSitemap: ${baseUrl(req)}/sitemap.xml\n`);
});

router.get('/sitemap.xml', wrap(async (req, res) => {
  const base = baseUrl(req);
  const cats = (await q('SELECT slug FROM categories WHERE active ORDER BY position,name')).rows;
  const prods = (await q('SELECT slug,images,updated_at FROM products WHERE active ORDER BY id')).rows;
  const d = (t) => new Date(t).toISOString().slice(0, 10);
  const u = [`<url><loc>${base}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`];
  for (const c of cats) u.push(`<url><loc>${base}/categoria/${esc(c.slug)}</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>`);
  for (const p of prods) {
    const ims = (p.images || []).filter(i => i && i.url).slice(0, 5).map(i => `<image:image><image:loc>${esc(abs(base, cdnImg(i.url, 900)))}</image:loc></image:image>`).join('');
    u.push(`<url><loc>${base}/produto/${esc(p.slug)}</loc><lastmod>${d(p.updated_at)}</lastmod><changefreq>weekly</changefreq><priority>0.7</priority>${ims}</url>`);
  }
  res.set('Cache-Control', 'public, max-age=900').type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${u.join('\n')}\n</urlset>`);
}));

// ---------------- home com canonical, JSON-LD e links rastreáveis ----------------
let homeTpl = null;
const renderTxt = (v) => esc(v).replace(/\n/g, '<br>').replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
function applyTexts(html, texts) {   // textos editados no site já vão no HTML (bom para o Google e sem "pisca")
  for (const [k, v] of Object.entries(texts || {})) {
    if (!/^[a-z0-9._-]{1,60}$/.test(k) || k === 'about.title' || k === 'about.body') continue;
    const re = new RegExp(`(<([a-z0-9]+)[^>]*data-edit="${k.replace(/\./g, '\\.')}"[^>]*>)[\\s\\S]*?(</\\2>)`);
    html = html.replace(re, (m, a, t, c) => a + renderTxt(String(v)) + c);
  }
  return html;
}
router.get(['/', '/index.html'], wrap(async (req, res, next) => {
  if (!homeTpl) { try { homeTpl = fs.readFileSync(path.join(FRONT, 'index.html'), 'utf8'); } catch (e) { return next(); } }
  if (req.query.orig === '1') return res.set('Cache-Control', 'no-store').type('html').send(homeTpl);   // texto original (para "restaurar" no editor)
  const base = baseUrl(req); const store = await loadStore();
  const cats = (await q(`SELECT c.name,c.slug FROM categories c WHERE c.active AND EXISTS (SELECT 1 FROM products p WHERE p.category_id=c.id AND p.active) ORDER BY c.position,c.name`)).rows;
  const feat = (await q('SELECT name,slug FROM products WHERE active ORDER BY featured DESC, created_at DESC LIMIT 16')).rows;
  const website = { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE, url: base + '/', inLanguage: 'pt-BR',
    potentialAction: { '@type': 'SearchAction', target: base + '/?q={search_term_string}', 'query-input': 'required name=search_term_string' } };
  const head = `<link rel="canonical" href="${base}/">\n<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">\n<meta property="og:url" content="${base}/">\n<meta property="og:site_name" content="${SITE}">\n<meta name="twitter:card" content="summary_large_image">\n${jsonLd(website)}\n`;
  const nav = `<nav class="foot__nav" aria-label="Navegue pelas categorias e produtos"><h2>Categorias</h2><ul>${cats.map(c => `<li><a href="/categoria/${esc(c.slug)}">${esc(c.name)}</a></li>`).join('')}</ul>
    ${feat.length ? `<h2>Produtos em destaque</h2><ul>${feat.map(p => `<li><a href="/produto/${esc(p.slug)}">${esc(p.name)}</a></li>`).join('')}</ul>` : ''}</nav>\n`;
  let html = homeTpl
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, jsonLd(pharmacyLd(store, base)))
    .replace(/content="\/assets\/og-eficacia\.jpg"/g, `content="${abs(base, '/assets/og-eficacia.jpg')}"`)
    .replace('</head>', head + '</head>')
    .replace('<a class="foot__made"', nav + '<a class="foot__made"');
  html = applyTexts(html, await getSetting('texts', {}));
  res.set('Cache-Control', 'no-cache').type('html').send(html);
}));

module.exports = router;
