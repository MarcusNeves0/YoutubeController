# YouTube Remote

Controle o YouTube do PC pelo celular, no estilo Spotify Connect.
**Sem conta, sem cadastro.** Instale a extensão, leia o QR code com o celular e pronto.

```
[Celular] ──WebSocket──► [Cloudflare Worker + Durable Object "Sala"] ◄──WebSocket── [Extensão na aba do YouTube]
```

| Pasta        | O que é |
|--------------|---------|
| `worker/`    | Cloudflare Worker + Durable Object `Sala`. Só repassa mensagens entre o PC e o celular. |
| `web/`       | Página do celular (Cloudflare Pages): capa, título, progresso, play/pause, próxima, anterior, volume. |
| `extension/` | Extensão Chrome/Edge (Manifest V3): controla o player e mostra o QR code no popup. |

O plano completo das ideias está em [youtube-remote-plano.md](youtube-remote-plano.md).

---

## Instalação

### 0. Pré-requisitos

- **Node.js 18 ou mais novo** (necessário para o `wrangler`). No Windows:
  ```powershell
  winget install OpenJS.NodeJS.LTS
  ```
  Feche e abra o terminal depois de instalar.
- Uma conta grátis na [Cloudflare](https://dash.cloudflare.com/sign-up).

### 1. Worker (servidor de salas)

```powershell
cd worker
npm install
npx wrangler login     # abre o navegador para entrar na conta Cloudflare
npx wrangler dev       # opcional: testa localmente em http://localhost:8787
npx wrangler deploy    # sobe para a Cloudflare
```

- Se pedir para registrar um subdomínio `workers.dev`, registre (só na primeira vez).
- No final, o deploy mostra a URL, algo como `https://youtube-remote.SEU-SUBDOMINIO.workers.dev`. **Guarde essa URL.**
- Para conferir, abra `https://youtube-remote.SEU-SUBDOMINIO.workers.dev/saude` no navegador. Deve aparecer `youtube-remote ok`.

> O `wrangler.toml` usa `new_sqlite_classes`, o único tipo de Durable Object aceito no plano grátis.
> Se aparecer erro de plano no deploy, confira essa linha.

### 2. Página do celular (Cloudflare Pages)

1. Em [web/app.js](web/app.js), troque a URL do Worker na constante `WORKER_URL` pela URL do passo 1.
2. Faça commit e push para o GitHub.
3. No painel da Cloudflare: **Workers & Pages → Create → Pages → Connect to Git**, escolha este repositório e configure:
   - Framework preset: **None**
   - Build command: *(vazio)*
   - Build output directory: **`web`**
4. Depois do deploy, você terá uma URL como `https://youtube-remote.pages.dev`. **Guarde essa URL.**

*(Opcional)* Para aceitar conexões só do seu site, preencha `ORIGENS_PERMITIDAS` no [worker/wrangler.toml](worker/wrangler.toml) com a URL do Pages e rode `npx wrangler deploy` de novo. A extensão continua liberada.

### 3. Extensão (Chrome ou Edge)

1. Em [extension/config.js](extension/config.js), preencha:
   - `WORKER_URL`: a URL do Worker (passo 1)
   - `PAGES_URL`: a URL do Pages (passo 2)
2. Abra `chrome://extensions` (ou `edge://extensions`).
3. Ative o **Modo do desenvolvedor**.
4. Clique em **Carregar sem compactação** e selecione a pasta `extension`.
5. Fixe o ícone da extensão na barra para facilitar.

> Mudou o `config.js`? Clique em ↻ (recarregar) no card da extensão e recarregue as abas do YouTube.

### 4. Usar

1. Abra um vídeo em `https://www.youtube.com`.
2. Clique no ícone da extensão. Vai aparecer um QR code.
3. Leia o QR com a câmera do celular e abra o link.
4. O indicador no topo mostra:
   - 🟢 **Conectado**: tudo certo.
   - 🟡 **PC offline**: a aba do YouTube está fechada ou a extensão não está conectada.
   - 🔴 **Sem conexão**: o celular não alcança o Worker.

Dica: adicione a página à tela inicial do celular para abrir como um app.

---

## Como funciona

- Na primeira execução, a extensão gera um código de sala aleatório (`crypto.randomUUID()`) e o guarda em `chrome.storage.local`.
- O QR code aponta para `https://SEU-SITE.pages.dev/#sala=<código>`. O código vai depois do `#`, então nunca chega aos logs do servidor.
- O código funciona como senha: só quem leu o QR controla o player.
- Com várias abas do YouTube abertas, só a **última focada** fica conectada e responde.
- PC e celular reconectam sozinhos se a conexão cair (espera de 1s, 2s, 5s e 10s).
- O Worker usa a *WebSocket Hibernation API*, e os pings são respondidos automaticamente. Uma sala parada não gasta cota.

### Protocolo (JSON)

Celular → PC:
```json
{ "tipo": "cmd", "acao": "playPause" }
{ "tipo": "cmd", "acao": "proxima" }
{ "tipo": "cmd", "acao": "anterior" }
{ "tipo": "cmd", "acao": "volume", "valor": 0.7 }
{ "tipo": "cmd", "acao": "seek", "valor": 93.5 }
```

PC → Celular:
```json
{ "tipo": "estado", "titulo": "...", "canal": "...", "capa": "https://i.ytimg.com/...",
  "tocando": true, "tempo": 42.1, "duracao": 215, "volume": 0.7 }
```

Worker → Celular: `{ "tipo": "presenca", "pc": true }`, quando o PC entra ou sai.
Worker → PC: `{ "tipo": "pedirEstado" }`, quando um celular entra.
Os dois lados: `{ "tipo": "ping" }` a cada 20s, com resposta `{ "tipo": "pong" }`.

---

## Problemas comuns

| Sintoma | Solução |
|---------|---------|
| Erro de plano grátis no `wrangler deploy` | Confira se o `wrangler.toml` tem `new_sqlite_classes` (e não `new_classes`). |
| Próxima ou anterior pararam de funcionar | O YouTube mudou os seletores. Atualize o objeto `SELETORES` no topo de [extension/content.js](extension/content.js). |
| Popup avisa "Configure WORKER_URL…" | Preencha [extension/config.js](extension/config.js) e recarregue a extensão. |
| Celular fica em 🟡 | Clique na aba do YouTube no PC (para ela virar a ativa) ou recarregue a aba. |
| "Anterior" só volta ao início | Esse é o comportamento esperado depois de 3s de vídeo, igual num player de música. Fora de playlists, o YouTube não tem botão de anterior. |

**Limite do plano grátis:** 100 mil requisições por dia (as mensagens de WebSocket contam na proporção de 20:1). Para uso pessoal, sobra.

---

## Próximos passos (versão 2)

- [ ] Buscar músicas pelo celular (a extensão busca no próprio YouTube, sem API key)
- [ ] Fila de reprodução
- [ ] Botão "gerar novo código" no popup, para revogar o acesso de celulares antigos
- [ ] Publicar na Chrome Web Store
