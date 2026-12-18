# YouTube Remote

Controle o YouTube e o YouTube Music do PC pelo celular, no estilo Spotify Connect.
**Sem conta, sem cadastro, sem pedir dados.** Instale a extensão, leia o QR code com o celular e pronto.

👉 **[Como instalar](#instalação-passo-a-passo)** · **[Página de instalação](https://youtubecontroller.pages.dev/instalar)** · **[Baixar extension.zip](https://youtubecontroller.pages.dev/extension.zip)**

## O que dá para fazer pelo celular

- Ver o que está tocando: capa, título, canal e o tempo do vídeo
- Tocar e pausar
- Pular para a próxima ou voltar para a anterior
- Avançar ou voltar no vídeo pela barra de progresso
- Ajustar o volume
- **Curtir** o vídeo (precisa estar com login no YouTube do PC)
- **Pular anúncio** quando o YouTube liberar o botão "Pular" (opcional, desligado por padrão: ative no popup da extensão em "Pular anúncio pelo celular". Ao pular, o Chrome mostra por um instante a faixa "começou a depurar este navegador")
- **Buscar músicas e vídeos** e tocar na hora
- **Vários PCs** (casa, trabalho…): toque no nome do PC no topo para trocar, renomear ou adicionar outro
- **Montar uma fila**: quando o vídeo atual acaba (ou você aperta "próxima"), toca o próximo da fila

## Instalação (passo a passo)

Não precisa de conta nem de cadastro. Cada pessoa instala a extensão no próprio PC, e a **sessão** (a "sala" que liga o PC ao celular) é criada sozinha na primeira vez que a extensão roda.

### 1. Baixe a extensão

Baixe o arquivo **[extension.zip](https://youtubecontroller.pages.dev/extension.zip)** (ou use a [página de instalação](https://youtubecontroller.pages.dev/instalar), que tem este mesmo passo a passo).
O zip é gerado automaticamente a cada deploy, então é sempre a versão mais nova da extensão.

### 2. Extraia num lugar fixo

Clique com o botão direito no `extension.zip` → **"Extrair tudo…"** e escolha uma pasta que você não vai apagar, por exemplo `Documentos\YouTube Remote`.

> ⚠️ **Não deixe na pasta Downloads nem apague a pasta depois.** O Chrome lê a extensão direto dessa pasta toda vez que abre. Se ela sumir ou mudar de lugar, a extensão para de funcionar.

Depois de extrair, você terá uma pasta chamada **`extension`** com o arquivo `manifest.json` dentro.

### 3. Carregue no Chrome ou no Edge

1. Abra `chrome://extensions` (no Edge: `edge://extensions`).
2. Ative o **Modo do desenvolvedor** (canto superior direito no Chrome; menu lateral no Edge).
3. Clique em **"Carregar sem compactação"** e selecione a pasta **`extension`** (a que tem o `manifest.json`).
4. Clique no ícone de quebra-cabeça 🧩 na barra do navegador e **fixe** o YouTube Remote, para o ícone ficar sempre visível.

### 4. Conecte o celular (gera a sua sessão)

1. Abra um vídeo no [YouTube](https://www.youtube.com) ou uma música no [YouTube Music](https://music.youtube.com).
2. Clique no ícone do YouTube Remote. Aparecem um **QR code** e um **código curto** (ex.: `K7M-4QXA`).
3. No celular, faça **uma** das duas coisas:
   - leia o **QR code** com a câmera; **ou**
   - abra **[youtubecontroller.pages.dev](https://youtubecontroller.pages.dev)** e digite o **código curto**. Ele vale por 10 minutos e funciona uma vez só.
4. Pronto. O topo da tela do celular mostra:
   - 🟢 **Conectado**: tudo certo.
   - 🟡 **Aguardando vídeo**: o celular está conectado, só falta abrir o YouTube ou o YouTube Music no PC.
   - 🔴 **Sem conexão**: o celular está sem internet.

O celular **lembra o seu PC**: nas próximas vezes é só abrir o site (ou o app). Para conectar em outro PC, toque em **"Trocar PC"**.

### 5. (Opcional) Instale como app no celular

- **Android (Chrome):** abra o site e toque em ⋮ → **"Instalar app"**.
- **iPhone (Safari):** Compartilhar → **"Adicionar à Tela de Início"**. Depois abra o app e **digite o código curto lá dentro** uma vez, porque o app do iPhone não enxerga o que foi feito no Safari.

O app abre em tela cheia, com ícone próprio, já conectado ao seu PC.

### Atualizar para uma versão nova

Quando sair uma versão nova, o popup da extensão mostra uma faixa amarela **"Nova versão disponível"** (a partir da versão 1.5.0).

1. Baixe o [`extension.zip`](https://youtubecontroller.pages.dev/extension.zip) de novo.
2. Extraia **por cima da mesma pasta** (substituindo os arquivos).
3. Em `chrome://extensions`, clique em **↻** no card do YouTube Remote.

As abas do YouTube abertas recebem a versão nova sozinhas, e a sua sessão continua a mesma (o celular não precisa conectar de novo).

### Tirar o acesso de alguém

Passou o QR ou o link para alguém e quer cortar o acesso? No popup da extensão, clique em **"Gerar novo código"** (duas vezes, para confirmar). Todos os celulares conectados são desconectados na hora, e você conecta o seu de novo com o QR ou o código novo.

### Problemas comuns

| Problema | Solução |
|----------|---------|
| "Arquivo de manifesto ausente ou ilegível" ao carregar | Você selecionou a pasta errada. Selecione a pasta **`extension`**, a que tem o `manifest.json` dentro (não a pasta de fora). |
| A extensão sumiu ou mostra erro | A pasta foi apagada ou movida. Extraia o zip de novo no mesmo lugar e clique em ↻, ou carregue de novo. |
| Celular fica em 🟡 Aguardando vídeo | Abra (ou clique em) uma aba do YouTube no PC. Se não resolver, aperte F5 nessa aba. |
| "Código inválido ou expirado" | O código curto vale 10 minutos e uma vez só. Abra o popup de novo e use o código que estiver aparecendo. |
| A busca diz que a extensão está desatualizada | Aperte F5 na aba do YouTube no PC. |

## Fila pelo PC

No PC também dá para colocar na fila: clique com o **botão direito** numa miniatura de vídeo (ou na página de um vídeo) e escolha **"Adicionar à fila do YouTube Remote"**. O item aparece na hora na aba **Fila** do celular, e o ícone da extensão mostra quantos itens tem na fila.

> O **"Adicionar à fila" do próprio YouTube** (menu ⋮ dos vídeos) é uma fila separada, do site, e **não** aparece no celular. Use a opção do YouTube Remote.

## Como funciona

```
[Celular] ──► [Servidor de salas na Cloudflare] ◄── [Extensão na aba do YouTube]
```

- A extensão cria um código de sala aleatório, guardado só no seu navegador.
- O QR code leva esse código para o celular, e os dois entram na mesma "sala".
- O servidor só repassa os comandos e o que está tocando. Ele não guarda nada.
- O código funciona como senha: só quem leu o QR consegue controlar o player.
- O código curto vale **10 minutos e uma vez só**, e o servidor limita as tentativas por IP. Mesmo tentando adivinhar, a chance de acertar é praticamente nula.
- Passou o QR para alguém e quer tirar o acesso? No popup da extensão, clique em **"Gerar novo código"**. Os celulares com o link antigo são desconectados na hora.
- Com várias abas abertas (YouTube e YouTube Music), só a última que você usou responde.
- Se a conexão cair, PC e celular reconectam sozinhos.
- A busca é feita pela própria extensão no YouTube, sem API key e sem conta.
- A fila fica salva no navegador do PC, então não se perde se a página recarregar.

## Estrutura

| Pasta        | O que é |
|--------------|---------|
| `extension/` | Extensão Chrome/Edge: controla o player e mostra o QR code. |
| `web/`       | Site: a página do celular com os controles e a página `/instalar`. |
| `scripts/`   | `gerar-zip.py`: monta o `extension.zip` no build do Pages. |
| `worker/`    | Servidor de salas (Cloudflare Worker + Durable Object). |

## Próximos passos

- [ ] Publicar na Chrome Web Store

## Privacidade

Sem conta, sem cookies e sem ferramentas de análise. O servidor só repassa os comandos entre o celular e o PC, sem gravar nada. Os detalhes estão na [política de privacidade](https://youtubecontroller.pages.dev/privacidade).

## Hospedar o seu próprio servidor

Por padrão, a extensão usa o servidor deste projeto. Para usar o seu (com a sua própria cota grátis da Cloudflare), siga o [SETUP.md](SETUP.md).

## Licença

[MIT](LICENSE). O YouTube Remote é um projeto independente, sem ligação com o YouTube ou o Google.
