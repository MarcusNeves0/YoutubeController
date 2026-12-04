# Configuração (só para quem mantém o projeto)

Estes passos são feitos **uma vez só**, pelo dono do projeto. Eles colocam no ar o servidor (Worker) e a página do celular (Pages).
Quem só vai usar não precisa de nada disso: instala a extensão e lê o QR code.

## 0. Pré-requisitos

- **Node.js 18 ou mais novo** (necessário para o `wrangler`). No Windows:
  ```powershell
  winget install OpenJS.NodeJS.LTS
  ```
  Feche e abra o terminal depois de instalar.
- Uma conta grátis na [Cloudflare](https://dash.cloudflare.com/sign-up).

## 1. Worker (servidor de salas)

```powershell
cd worker
npm install
npx wrangler login     # abre o navegador para entrar na conta Cloudflare
npx wrangler dev       # opcional: testa localmente em http://localhost:8787
npx wrangler deploy    # sobe para a Cloudflare
```

- Se pedir para registrar um subdomínio `workers.dev`, registre (só na primeira vez).
- O deploy mostra a URL, algo como `https://youtube-remote.SEU-SUBDOMINIO.workers.dev`.
- Para conferir, abra `<url>/saude` no navegador. Deve aparecer `youtube-remote ok`.

> O `wrangler.toml` usa `new_sqlite_classes`, o único tipo de Durable Object aceito no plano grátis.

## 2. Página do celular (Cloudflare Pages)

1. Em [web/app.js](web/app.js), troque a constante `WORKER_URL` pela URL do Worker.
2. Faça commit e push.
3. No painel da Cloudflare: **Workers & Pages → Create → Pages → Connect to Git**, escolha este repositório e configure:
   - Framework preset: **None**
   - Build command: **`python3 scripts/gerar-zip.py`** (gera o `extension.zip` e a página `/instalar` usa ele)
   - Build output directory: **`web`**
4. Guarde a URL gerada, algo como `https://youtube-remote.pages.dev`.

*(Opcional)* Para aceitar conexões só do seu site, preencha `ORIGENS_PERMITIDAS` em [worker/wrangler.toml](worker/wrangler.toml) com a URL do Pages, `https://www.youtube.com` e `https://music.youtube.com`, e faça o deploy de novo.

## 3. Extensão

1. Em [extension/config.js](extension/config.js), preencha `WORKER_URL` e `PAGES_URL`.
2. Abra `chrome://extensions` (ou `edge://extensions`) e ative o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e selecione a pasta `extension`.

> Mudou o `config.js`? Recarregue a extensão (↻) e as abas do YouTube.

## Problemas comuns

| Sintoma | Solução |
|---------|---------|
| Erro de plano grátis no deploy | Confira se o `wrangler.toml` tem `new_sqlite_classes` (e não `new_classes`). |
| Próxima ou anterior pararam de funcionar | O YouTube (ou o Music) mudou os seletores. Atualize `SELETORES` em [extension/content.js](extension/content.js). |
| A busca pelo celular parou de funcionar | O YouTube mudou o formato da página de resultados. Tudo o que depende dele está em [extension/lib/busca.js](extension/lib/busca.js). |
| Popup avisa "Configure WORKER_URL…" | Preencha [extension/config.js](extension/config.js) e recarregue a extensão. |

**Limite do plano grátis:** 100 mil requisições por dia (as mensagens de WebSocket contam na proporção de 20:1). Para uso pessoal, sobra.
