# YouTube Remote

Controle o YouTube e o YouTube Music do PC pelo celular, no estilo Spotify Connect.
**Sem conta, sem cadastro, sem pedir dados.** Instale a extensão, leia o QR code com o celular e pronto.

## O que dá para fazer pelo celular

- Ver o que está tocando: capa, título, canal e o tempo do vídeo
- Tocar e pausar
- Pular para a próxima ou voltar para a anterior
- Avançar ou voltar no vídeo pela barra de progresso
- Ajustar o volume
- **Buscar músicas e vídeos** e tocar na hora
- **Montar uma fila**: quando o vídeo atual acaba (ou você aperta "próxima"), toca o próximo da fila

## Fila pelo PC

No PC também dá para colocar na fila: clique com o **botão direito** numa miniatura de vídeo (ou na página de um vídeo) e escolha **"Adicionar à fila do YouTube Remote"**. O item aparece na hora na aba **Fila** do celular, e o ícone da extensão mostra quantos itens tem na fila.

## Como usar

1. Instale a extensão YouTube Remote no Chrome ou no Edge.
2. Abra um vídeo no YouTube ou uma música no YouTube Music.
3. Clique no ícone da extensão. Vai aparecer um QR code.
4. Leia o QR com a câmera do celular **ou** abra `youtubecontroller.pages.dev` no celular e digite o código curto que aparece embaixo do QR (ex.: `K7M-4QXA`).

O celular lembra o PC: nas próximas vezes é só abrir o site. Para conectar em outro PC, toque em **"Trocar PC"**.

O indicador no topo da tela do celular mostra:
- 🟢 **Conectado**: tudo certo.
- 🟡 **PC offline**: nenhuma aba do YouTube ou do YouTube Music aberta.
- 🔴 **Sem conexão**: o celular está sem internet.

### Instalar como app no celular

- **Android (Chrome):** abra o site e toque em ⋮ → **"Instalar app"** (ou no aviso "Instalar" que aparece embaixo).
- **iPhone (Safari):** toque em Compartilhar → **"Adicionar à Tela de Início"**. No iPhone, o app instalado não vê o que foi feito no Safari, então conecte **dentro do app** digitando o código curto uma vez.

Depois disso o app abre em tela cheia, já conectado ao seu PC.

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
| `web/`       | Página que abre no celular, com os controles. |
| `worker/`    | Servidor de salas (Cloudflare Worker + Durable Object). |

## Próximos passos

- [ ] Publicar na Chrome Web Store
