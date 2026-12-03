# YouTube Remote — Controle do YouTube do PC pelo celular

Projeto para controlar uma aba do YouTube no PC usando o celular, no estilo Spotify Connect.
**Sem conta, sem cadastro, sem pedir dados.** A pessoa instala a extensão, lê um QR code e pronto.

---

## 1. Arquitetura

```
[Celular]  ──WebSocket──►  [Cloudflare Worker + Durable Object "Sala"]  ◄──WebSocket──  [Extensão na aba do YouTube]
 página no Pages                    (repassa mensagens)                                     (controla o player)
```

- **Extensão (Chrome/Edge, Manifest V3):** controla o player do YouTube e envia o estado (título, capa, tempo).
- **Worker + Durable Object:** cada "sala" é um Durable Object. Ele só repassa mensagens entre o PC e o celular.
- **Página do celular (Cloudflare Pages):** HTML + JavaScript com os botões de controle.

**Como a pessoa se conecta:**
1. A extensão gera um código de sala aleatório (`crypto.randomUUID()`), que fica salvo em `chrome.storage.local`.
2. O popup da extensão mostra um QR code com `https://SEU-SITE.pages.dev/#sala=<codigo>`.
3. O celular abre o link, e os dois entram na mesma sala.

O código da sala funciona como "senha". Só quem leu o QR consegue controlar. Ele vai depois do `#` para não aparecer em logs de servidor.

---

## 2. Estrutura do repositório

```
youtube-remote/
├── worker/                 # Cloudflare Worker + Durable Object
│   ├── src/index.js
│   ├── wrangler.toml
│   └── package.json
├── web/                    # Página do celular (Cloudflare Pages)
│   ├── index.html
│   ├── app.js
│   └── style.css
├── extension/              # Extensão Chrome/Edge
│   ├── manifest.json
│   ├── content.js          # roda dentro do youtube.com
│   ├── popup.html
│   ├── popup.js            # mostra o QR code
│   └── lib/qrcode.js       # biblioteca de QR **local** (MV3 não permite código remoto)
└── README.md
```

---

## 3. Configuração do Worker (IMPORTANTE)

O plano grátis da Cloudflare **só aceita Durable Objects com SQLite**.
Use `new_sqlite_classes`, **nunca** `new_classes`. Esse foi o erro da tentativa anterior.

Durable Objects **não se criam pelo painel**. Eles são declarados aqui e sobem com o deploy.

```toml
name = "youtube-remote"
main = "src/index.js"
compatibility_date = "2026-12-01"

[[durable_objects.bindings]]
name = "SALA"
class_name = "Sala"

[[migrations]]
tag = "v1"
new_sqlite_classes = ["Sala"]
```

**Requisitos do Worker:**
- Rota `GET /sala/:id` faz o upgrade para WebSocket e encaminha para o Durable Object `SALA.idFromName(id)`.
- Usar a **WebSocket Hibernation API** (`this.ctx.acceptWebSocket(ws, [tag])`, `webSocketMessage`, `webSocketClose`) para não gastar cota com a sala parada.
- Marcar cada conexão com a tag `"pc"` ou `"celular"`. Mensagens do celular vão para o PC, e as do PC vão para o celular.
- Validar o tamanho das mensagens (rejeitar acima de alguns KB) e o formato do código da sala.
- Liberar CORS/origem para o domínio do Pages.

---

## 4. Protocolo de mensagens (JSON)

**Celular → PC (comandos):**
```json
{ "tipo": "cmd", "acao": "playPause" }
{ "tipo": "cmd", "acao": "proxima" }
{ "tipo": "cmd", "acao": "anterior" }
{ "tipo": "cmd", "acao": "volume", "valor": 0.7 }
{ "tipo": "cmd", "acao": "seek", "valor": 93.5 }
```

**PC → Celular (estado):**
```json
{ "tipo": "estado", "titulo": "...", "canal": "...", "capa": "https://i.ytimg.com/...",
  "tocando": true, "tempo": 42.1, "duracao": 215, "volume": 0.7 }
```

**Os dois lados:** `{ "tipo": "ping" }` a cada ~20s para manter a conexão viva.

---

## 5. Extensão — detalhes

- `content_scripts` com `matches: ["https://www.youtube.com/*"]`.
- Controlar o elemento `<video>` direto (`play()`, `pause()`, `volume`, `currentTime`). Isso é estável.
- Próxima e anterior: clicar em `.ytp-next-button` / `.ytp-prev-button` (esses seletores **podem mudar**, então isole-os num objeto `SELETORES`).
- Título e canal: ler do `navigator.mediaSession.metadata`, que é mais estável que o HTML da página.
- O YouTube é uma SPA, então detectar a troca de vídeo pelo evento `yt-navigate-finish` e reenviar o estado.
- Reconectar sozinho quando a conexão cair (backoff: 1s, 2s, 5s, 10s).
- Se houver mais de uma aba do YouTube aberta, só a última focada responde.

---

## 6. Página do celular — detalhes

- Ler o código da sala do `location.hash`. Se não houver, mostrar "Leia o QR code da extensão".
- Mostrar capa, título, barra de progresso, botões grandes (anterior / play-pause / próxima) e o volume.
- Indicador de conexão: 🟢 conectado / 🟡 PC offline / 🔴 sem conexão.
- Visual mobile-first, botões fáceis de tocar e tema escuro.
- Reconexão automática igual à da extensão.

---

## 7. Passo a passo para rodar

1. **Criar o repositório** no GitHub com a estrutura acima.
2. **Worker:**
   ```bash
   cd worker
   npm install
   npx wrangler login        # abre o navegador para entrar na conta Cloudflare
   npx wrangler dev          # testa localmente
   npx wrangler deploy       # sobe para a Cloudflare
   ```
   Se pedir para registrar o subdomínio workers.dev, registre (é só na primeira vez).
3. **Página do celular:** no painel da Cloudflare, vá em Workers & Pages → Create → Pages → conectar o repositório GitHub, com a pasta de saída `web`. Colocar a URL do Worker numa constante em `web/app.js`.
4. **Extensão:** abrir `chrome://extensions` → ativar o "Modo do desenvolvedor" → "Carregar sem compactação" → selecionar a pasta `extension`. Colocar a URL do Worker e a do Pages em constantes no topo do `content.js` e do `popup.js`.
5. **Testar:** abrir um vídeo no YouTube → clicar na extensão → ler o QR com o celular → controlar.

---

## 8. Escopo

**Versão 1 (fazer primeiro):**
- [ ] Worker com sala e repasse de mensagens
- [ ] Extensão: tocar/pausar, próxima, anterior, volume, seek, envio de estado
- [ ] Popup com QR code
- [ ] Página do celular com controles e o que está tocando
- [ ] Reconexão automática

**Versão 2 (depois que a v1 funcionar):**
- [ ] Busca de músicas pelo celular (a extensão busca no próprio YouTube, sem API key)
- [ ] Fila de reprodução
- [ ] Botão "gerar novo código" no popup (para revogar o acesso de celulares antigos)
- [ ] Publicar a extensão na Chrome Web Store

---

## 9. Problemas conhecidos / atenção

- **Erro de plano grátis no deploy:** confira se está `new_sqlite_classes` no `wrangler.toml`.
- **Seletores do YouTube mudam:** se próxima/anterior pararem de funcionar, atualize o objeto `SELETORES` no `content.js`.
- **Limite do plano grátis:** 100 mil requisições por dia (mensagens WebSocket recebidas contam 20:1). Para uso pessoal, sobra.

---

## Prompt para começar no Claude Code

> Leia o arquivo `youtube-remote-plano.md` e implemente a **Versão 1** do projeto seguindo a estrutura, a configuração do `wrangler.toml` (com `new_sqlite_classes`) e o protocolo de mensagens descritos. Comece pelo Worker, depois a extensão e por último a página do celular. No final, escreva o README com o passo a passo de instalação.
