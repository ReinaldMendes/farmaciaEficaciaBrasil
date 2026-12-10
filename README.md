# Farmácia Eficácia Brasil — Catálogo + Painel

Catálogo online (PWA instalável) com carrinho, frete por CEP e envio do pedido para o WhatsApp da loja, mais painel administrativo com pedidos, produtos com fotos, categorias, frete, **módulo Mercado Livre** e **agenda**.

**Stack:** Node/Express · PostgreSQL (Railway) · Cloudinary (fotos) · front-end estático sem build (Vercel ou servido pela própria API).

```
eficacia/
├─ backend/    API (Express + Postgres)         → Railway
│  └─ src/     db, rotas públicas/admin, frete, Mercado Livre, agenda
└─ frontend/   Catálogo (index.html) + /admin    → Vercel (ou servido pela API)
   └─ assets/  logo, emblema, ícones do app/navegador, fotos demo
```

## 1. Rodar localmente
```bash
cd backend && cp .env.example .env     # preencha DATABASE_URL, JWT_SECRET, ADMIN_*
npm install && npm start               # http://localhost:3000 (catálogo) · /admin (painel)
npm run seed:demo                      # opcional: 16 produtos demonstrativos para apresentar ao cliente
```
No primeiro start o sistema cria as tabelas, as categorias padrão, as regras de frete padrão e o usuário admin (`ADMIN_EMAIL` / `ADMIN_PASSWORD`).

## 2. Deploy

### Opção A — tudo no Railway (mais simples)
1. Novo projeto no Railway → **Deploy from repo** (raiz do repositório) + plugin **PostgreSQL**.
2. Variáveis (veja `backend/.env.example`): `DATABASE_URL` (referência ao Postgres), `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `CLOUDINARY_*`, `PUBLIC_URL`.
3. O `package.json` da raiz instala o backend e inicia o servidor, que também entrega o catálogo e o painel. Aponte o domínio `eficaciabrasil.com.br` para o serviço.

### Opção B — front na Vercel + API no Railway (como na Loja Florescer)
1. Railway: serviço com **Root Directory = `backend`**, mais `FRONTEND_ORIGIN=https://seu-dominio` e `PUBLIC_URL=https://seu-dominio`.
2. Vercel: projeto com **Root Directory = `frontend`**. Edite `frontend/config.js` → `window.EB_API = 'https://SUA-API.up.railway.app'`.
3. Painel em `https://seu-dominio/admin/`.

## 3. Primeiro acesso
Entre em `/admin/` com `ADMIN_EMAIL` / `ADMIN_PASSWORD` e **troque a senha** (Configurações). Depois:
1. **Configurações** → confira WhatsApp (`5542988114145`), telefone, e-mail, endereço, horário e o texto de **Sobre**.
2. **Categorias** → ajuste as categorias padrão (aparecem na lateral do catálogo).
3. **Produtos** → cadastre com fotos (Cloudinary). Se usou `seed:demo`, exclua os produtos demonstrativos (palavra-chave “demo”).
4. **Frete** → ajuste valores e prazos (seção 5).

## 4. Fluxo do cliente
Catálogo com **rolagem infinita** e categorias na lateral → carrinho → entrega (retirada na loja ou CEP com cálculo de frete) → dados + receita opcional → **“Finalizar no WhatsApp”**. O pedido é gravado no banco (preços e frete são recalculados no servidor) e o cliente é levado ao WhatsApp da loja com a mensagem pronta (itens, total, endereço, pagamento, link da receita). No painel o pedido aparece com os dados e o contato do cliente (botão “Chamar” no WhatsApp), status, rastreio e anotações internas.

## 5. Frete
- Regras editáveis em **Frete**: retirada, entrega local (por cidade/faixa de CEP), envio por UF ou Brasil; valor base + valor por kg extra; grátis acima de X; prazo em texto. Vale a regra mais específica de cada modalidade.
- Consulta de CEP: ViaCEP (BrasilAPI de reserva). Se o CEP não for localizado, o cliente informa cidade/UF.
- **Cotação real (Correios/transportadoras):** defina `MELHOR_ENVIO_TOKEN` (e `ORIGIN_CEP`). PAC/SEDEX passam a ser exibidos fora das cidades de entrega local.

## 6. Mercado Livre
1. Em https://developers.mercadolivre.com.br crie um aplicativo. Em **Redirect URI** cadastre exatamente `https://SUA-API/api/ml/callback` (valor sugerido no painel).
2. Painel → **Mercado Livre** → App ID, Client Secret e Redirect URI → **Salvar** → **Conectar conta**. (Também funciona por variáveis `ML_APP_ID`, `ML_CLIENT_SECRET`, `ML_REDIRECT_URI`.)
3. Em cada produto: **Publicar no ML** → título (60 caracteres), categoria (“Sugerir pelo título”), tipo de anúncio, quantidade e atributos obrigatórios da categoria (marca, GTIN…). Depois: **atualizar preço/estoque**, **pausar/reativar**, **sincronizar status** e abrir o anúncio.
4. Tokens são renovados automaticamente.

> ⚠️ O Mercado Livre proíbe ou restringe medicamentos (inclusive manipulados e de venda sob prescrição). Publique apenas itens permitidos (dermocosméticos, cosméticos, suplementos regularizados etc.).
>
> O módulo foi validado contra uma API simulada, não contra a real (sem credenciais). Os primeiros anúncios podem exigir ajuste de atributos por categoria — o painel exibe a mensagem de erro devolvida pelo Mercado Livre.

## 7. Agenda
Compromissos (atendimento, consulta, retirada, entrega, manipulação) em calendário mensal, com atalho “Agendar” dentro do pedido. Há um **endereço ICS secreto** (somente leitura) para assinar no Google Agenda/Outlook/Apple. A tabela já tem o campo `google_event_id` para a futura integração de escrita com a API do Google Calendar.

## 8. App e ícones
`manifest.webmanifest` + `sw.js`: o catálogo é instalável (“Baixar app” no cabeçalho; no iPhone mostra o passo “Adicionar à Tela de Início”). Favicon, ícones 192/512, ícone maskable, apple-touch e imagem de compartilhamento (og) estão em `frontend/assets/`.

## 9. Segurança e observações
- Login com JWT (12 h), senha com bcrypt, limite de tentativas, validação e recálculo de preços/frete no servidor, uploads restritos a imagem/PDF.
- Sem `CLOUDINARY_*`, as fotos ficam no disco do servidor (só para testes — no Railway o disco é temporário).
- Conteúdo regulatório: o catálogo avisa que manipulados dependem de prescrição; revise textos e promoções com o responsável técnico (ANVISA/CFF).

## SEO

O backend gera, já com HTML pronto (rastreável pelo Google):

- `/produto/<slug>` — página de cada produto (título, descrição, canonical, JSON-LD `Product`/`Breadcrumb`, produtos relacionados);
- `/categoria/<slug>` — página de cada categoria (JSON-LD `CollectionPage`/`ItemList`);
- `/sitemap.xml` (com imagens) e `/robots.txt` (bloqueia `/admin` e `/api`);
- home com `canonical`, `WebSite` (busca) e `Pharmacy` completos, mais links para categorias e destaques no rodapé.

Requisitos: defina `PUBLIC_URL=https://www.seudominio.com.br` no Railway (as URLs do sitemap/canonical usam essa variável)
e sirva o site pelo Railway (opção A). Na opção B (Vercel), adicione em `frontend/vercel.json` rewrites de `/produto/*`,
`/categoria/*`, `/sitemap.xml` e `/robots.txt` para a URL do Railway.

Depois do deploy: Google Search Console → adicionar o domínio → enviar `https://seudominio/sitemap.xml`.
Preencha a descrição e as fotos de cada produto no painel: páginas sem texto rendem pouco no Google.

## Banners promocionais

Painel → **Banners**: envie a imagem (1600×600 no computador; 1000×800 no celular, opcional), defina título, texto e botão sobre a imagem (opcional),
link (catálogo, categoria, WhatsApp da loja ou qualquer endereço), período (começa/termina), ordem e liga/desliga.
Os banners no ar aparecem em um carrossel abaixo da faixa inicial do site (automático quando há 2 ou mais; setas, pontos e deslizar no celular).
Cada banner conta os cliques. Imagens vão para o Cloudinary (pasta `eficacia/banners`) ou para `/uploads` se o Cloudinary não estiver configurado.
API: `GET /api/public/banners` (público) e `/api/admin/banners` (CRUD, exige login).

## Tour guiado do painel
Na primeira entrada no painel abre sozinho um tour de 12 passos (Painel, Pedidos, Produtos, Categorias, Banners, Mercado Livre, Frete, Agenda, Configurações, Ver catálogo). Setas do teclado navegam, Esc fecha. Fica salvo no navegador (`eb_tour_v1`) para não reaparecer; o botão **✨ Tour guiado** no menu lateral reabre quando quiser. Para editar os textos, veja a lista `TOUR` em `frontend/admin/admin.js`.

## Edição direta dos textos do site
No painel, o botão **✏️ Editar textos no site** (menu lateral) abre o site em modo de edição: os textos editáveis ganham contorno dourado; é só clicar, alterar e clicar fora (salva sozinho). `*palavra*` vira destaque dourado; **Restaurar original** volta ao texto de fábrica; Esc cancela. Visitantes não veem nada disso (precisa do login do painel; o token vai só no `#editar=` da URL e é apagado na hora).
- Textos editáveis = elementos com `data-edit="chave"` em `frontend/index.html` (adicione o atributo para liberar outro texto).
- Guardados em `settings.texts` (rotas `PUT /api/admin/texts`, entregues em `GET /api/public/config`); o servidor já injeta no HTML da home (bom para o Google). "Sobre nós" (título e texto) grava nos mesmos campos da tela Configurações.
- Nomes, descrições e preços de **produtos** continuam sendo editados em Produtos.

## Miniatura ao compartilhar o link
Home e categorias usam `frontend/assets/og-eficacia.jpg` (1200x630, logo oficial); páginas de produto usam a foto do produto (JPG 1200x630 quando a foto está no Cloudinary — rode `npm run rehost:images`). Defina `PUBLIC_URL` no Railway (endereço final com https). Se o WhatsApp mostrar a miniatura antiga, limpe o cache em https://developers.facebook.com/tools/debug/ (Depurador de Compartilhamento) informando o link.

## Mensalidade da plataforma (Pix)
Aba **Mensalidade** no painel: valor, QR Code Pix, Pix copia e cola, botão **Enviar comprovante** (abre o WhatsApp com a mensagem pronta) e **marcar como pago**. Um aviso aparece no topo do painel 7 dias antes do vencimento (amarelo) e depois dele (vermelho), até o mês ser marcado como pago. O QR é Pix estático (valor fixo, chave CNPJ) e é gerado no servidor.
Ajustes por variáveis no Railway (opcionais; entre parênteses o padrão): `BILLING_AMOUNT` (49.90), `BILLING_DUE_DAY` (10), `BILLING_START` (2027-01 = mês da 1ª cobrança), `BILLING_PIX_KEY` (58970471000102), `BILLING_NAME` (RM Gestão), `BILLING_CITY` (Ponta Grossa), `BILLING_PHONE` (5542991562593), `BILLING_ENABLED` (true; `false` desliga tudo).
Obs.: "marcar como pago" é informado pela cliente — confira o comprovante recebido no WhatsApp.
