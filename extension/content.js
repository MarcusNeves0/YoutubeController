// Roda dentro do youtube.com e do music.youtube.com: controla o <video> e envia o estado para o celular.
// CONFIG e urlWebSocket() vêm de config.js (carregado antes, pelo manifest).
// Tudo fica dentro de uma função para o script poder ser injetado de novo na mesma aba
// (quando a extensão é atualizada) sem conflito de nomes.
(() => {
const VERSAO = 2; // o celular usa isso para saber se a extensão tem busca e fila

// Seletores de cada site: eles PODEM MUDAR. Se próxima/anterior pararem, atualize aqui.
const EH_MUSIC = location.hostname === "music.youtube.com";

const SELETORES = EH_MUSIC
  ? {
      // YouTube Music
      video: "ytmusic-player video, video.html5-main-video, video",
      proxima: "ytmusic-player-bar .next-button",
      anterior: "ytmusic-player-bar .previous-button",
      titulo: "ytmusic-player-bar .title",
      canal: "ytmusic-player-bar .byline a, ytmusic-player-bar .byline",
      capa: "ytmusic-player-bar img.image",
      curtir: "ytmusic-player-bar ytmusic-like-button-renderer #button-shape-like button",
    }
  : {
      // YouTube normal
      video: "#movie_player video.html5-main-video, video.html5-main-video, #movie_player video",
      proxima: ".ytp-next-button",
      anterior: ".ytp-prev-button",
      titulo: "#title h1, h1.ytd-watch-metadata",
      canal: "#owner #channel-name a",
      capa: null,
      // Há cópias escondidas do botão na página; usa a primeira visível.
      curtir: "ytd-watch-metadata like-button-view-model button, like-button-view-model button",
    };

// Anúncio: o player ganha a classe ad-showing; o botão "Pular" aparece depois da contagem.
// O YouTube ignora clique de script no "Pular" (testado em 12/2026). Se a pessoa ativou a
// opção no popup, o background faz um clique de verdade pela API de depuração.
const SELETOR_ANUNCIO = "#movie_player.ad-showing, #movie_player.ad-interrupting";
const SELETOR_PULAR =
  ".ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button, .ytp-ad-skip-button-container button";

const BACKOFF_MS = [1000, 2000, 5000, 10000];
const PING_MS = 20000;
const ESTADO_PERIODICO_MS = 5000;
const CODIGO_SUBSTITUIDO = 4000; // o Worker fecha com esse código quando outra aba assume

let ws = null;
let sala = null;
let ativa = false;
let tentativas = 0;
let timerReconexao = null;
let timerPing = null;
let timerEstado = null;
let timerDebounce = null;
const videosObservados = new WeakSet();
let pularAtivo = false; // opção "Pular anúncio pelo celular" do popup
// Quantos celulares estão na sala (o Worker avisa). Sem ninguém olhando, a aba não manda
// atualizações: assim o servidor hiberna e não gasta a cota do plano grátis.
// null = ainda não sabemos (ou Worker antigo): manda como antes.
let celulares = null;
const temQuemOlhe = () => celulares === null || celulares > 0;

// ---------- player ----------

function video() {
  return document.querySelector(SELETORES.video);
}

function visivel(el) {
  return !!el && el.offsetParent !== null && getComputedStyle(el).display !== "none";
}

function primeiroVisivel(seletor) {
  for (const el of document.querySelectorAll(seletor)) if (visivel(el)) return el;
  return null;
}

function emAnuncio() {
  return !!document.querySelector(SELETOR_ANUNCIO);
}

// true/false; null quando não há botão (anúncio, página sem vídeo, layout novo do YouTube).
function curtido() {
  const botao = primeiroVisivel(SELETORES.curtir);
  return botao ? botao.getAttribute("aria-pressed") === "true" : null;
}

function idDoVideo() {
  return new URL(location.href).searchParams.get("v");
}

function textoDe(seletor) {
  return seletor ? document.querySelector(seletor)?.textContent?.trim() || "" : "";
}

function capaFallback() {
  const img = SELETORES.capa && document.querySelector(SELETORES.capa)?.src;
  if (img && img.startsWith("https://")) return img;
  const id = idDoVideo();
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : "";
}

function lerEstado() {
  const v = video();
  const md = navigator.mediaSession?.metadata;
  const artes = md?.artwork ? Array.from(md.artwork) : [];
  return {
    tipo: "estado",
    titulo:
      md?.title ||
      textoDe(SELETORES.titulo) ||
      document.title.replace(/^\(\d+\)\s*/, "").replace(/ - YouTube( Music)?$/, ""),
    canal: md?.artist || textoDe(SELETORES.canal),
    capa: artes.length ? artes[artes.length - 1].src : capaFallback(),
    tocando: v ? !v.paused && !v.ended : false,
    tempo: v ? Number(v.currentTime.toFixed(1)) : 0,
    duracao: v && Number.isFinite(v.duration) ? Math.round(v.duration) : 0,
    volume: volumeDoPlayer() ?? (v ? (v.muted ? 0 : Number(v.volume.toFixed(2))) : 0),
    anuncio: emAnuncio(),
    podePular: !!primeiroVisivel(SELETOR_PULAR),
    curtido: curtido(),
    pularAtivo,
    versao: VERSAO,
  };
}

// ---------- fila ----------
// Fica no chrome.storage.local porque tocar um vídeo novo recarrega a página.

const FILA_MAX = 50;

async function lerFila() {
  const { fila } = await chrome.storage.local.get("fila");
  return Array.isArray(fila) ? fila : [];
}

async function salvarFila(fila) {
  await chrome.storage.local.set({ fila: fila.slice(0, FILA_MAX) });
  // O envio para o celular acontece no chrome.storage.onChanged.
}

function limparTexto(t, max) {
  return String(t ?? "").slice(0, max);
}

function itemDaFila(msg) {
  return {
    id: msg.id,
    titulo: limparTexto(msg.titulo, 120) || "Vídeo",
    canal: limparTexto(msg.canal, 60),
    duracao: limparTexto(msg.duracao, 10),
  };
}

async function enviarFila() {
  enviar({ tipo: "fila", itens: await lerFila() });
}

// Tira o primeiro da fila e toca. Retorna false se a fila estava vazia.
async function tocarProximoDaFila() {
  const fila = await lerFila();
  if (!fila.length) return false;
  const [proximo, ...resto] = fila;
  await salvarFila(resto);
  tocarVideo(proximo.id);
  return true;
}

function tocarVideo(id) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return;
  if (idDoVideo() === id) {
    video()?.play().catch(() => {});
    return;
  }
  const site = EH_MUSIC ? "https://music.youtube.com" : "https://www.youtube.com";
  location.assign(`${site}/watch?v=${id}`);
}

// ---------- busca ----------

async function buscar(texto) {
  const r = await mensagemExtensao({ tipo: "buscar", texto });
  enviar({ tipo: "resultados", texto, itens: r?.itens || [], erro: r ? r.erro || null : "Extensão indisponível" });
}

// ---------- comandos ----------

async function executar(msg) {
  const { acao, valor } = msg;
  const v = video();
  switch (acao) {
    case "buscar":
      buscar(String(msg.texto || "").slice(0, 100));
      return;

    case "tocar":
      tocarVideo(msg.id);
      return;

    case "filaAdicionar": {
      const fila = await lerFila();
      if (fila.length < FILA_MAX) await salvarFila([...fila, itemDaFila(msg)]);
      return;
    }

    case "filaRemover": {
      const fila = await lerFila();
      fila.splice(msg.indice, 1);
      await salvarFila(fila);
      return;
    }

    case "filaTocar": {
      const fila = await lerFila();
      const [item] = fila.splice(msg.indice, 1);
      if (!item) return;
      await salvarFila(fila);
      tocarVideo(item.id);
      return;
    }

    case "filaLimpar":
      await salvarFila([]);
      return;
  }

  switch (acao) {
    case "playPause":
      if (!v) return;
      if (v.paused) v.play().catch(() => {});
      else v.pause();
      break;

    case "proxima": {
      if (await tocarProximoDaFila()) return; // a fila tem prioridade sobre o "próximo" do YouTube
      const botao = document.querySelector(SELETORES.proxima);
      if (visivel(botao)) botao.click();
      else if (!EH_MUSIC) apertarAtalho("N", true); // Shift+N = próximo vídeo (só no YouTube normal)
      break;
    }

    case "anterior": {
      // Igual a um player de música: se já passou de 3s, volta ao início.
      const botao = document.querySelector(SELETORES.anterior);
      if (v && v.currentTime > 3) v.currentTime = 0;
      else if (visivel(botao)) botao.click();
      else if (v) v.currentTime = 0;
      break;
    }

    case "volume":
      if (!Number.isFinite(valor)) return;
      if (volumePeloPlayer(valor)) break;
      // Plano B: mexe direto no <video> (o som muda, mas a barrinha do YouTube não acompanha).
      if (!v) return;
      v.volume = Math.min(1, Math.max(0, valor));
      v.muted = v.volume === 0;
      break;

    case "pularAnuncio": {
      const botao = primeiroVisivel(SELETOR_PULAR);
      if (!botao) break;
      // Marca o botão visível para o background achar exatamente ele.
      botao.setAttribute("data-youtube-remote-pular", "");
      const r = await mensagemExtensao({ tipo: "pularAnuncio" });
      botao.removeAttribute("data-youtube-remote-pular");
      if (!r?.ok) botao.click(); // sem a permissão: o YouTube quase sempre ignora, mas não custa
      setTimeout(enviarEstado, 800);
      break;
    }

    case "curtir": {
      const botao = primeiroVisivel(SELETORES.curtir);
      if (botao) botao.click();
      setTimeout(enviarEstado, 600); // o aria-pressed muda um instante depois
      break;
    }

    case "seek":
      if (!v || !Number.isFinite(valor)) return;
      v.currentTime = Math.min(Math.max(0, valor), Number.isFinite(v.duration) ? v.duration : valor);
      break;
  }
  agendarEstado();
}

// Volume da barrinha do player (0 a 1), lido pelo pagina.js. null se não der para ler.
function volumeDoPlayer() {
  const raiz = document.documentElement;
  document.dispatchEvent(new CustomEvent("youtube-remote:ler-volume"));
  const pct = Number(raiz.dataset.youtubeRemoteVolumeAtual);
  return raiz.dataset.youtubeRemoteVolumeAtual != null && Number.isFinite(pct) ? Math.min(1, Math.max(0, pct / 100)) : null;
}

// Pede ao pagina.js (que roda dentro da página) para usar o setVolume do player.
// O evento é síncrono, então a resposta já está no DOM logo depois do dispatch.
function volumePeloPlayer(valor) {
  const raiz = document.documentElement;
  delete raiz.dataset.youtubeRemoteVolume;
  document.dispatchEvent(new CustomEvent("youtube-remote:volume", { detail: valor }));
  return raiz.dataset.youtubeRemoteVolume === "ok";
}

function apertarAtalho(tecla, shift) {
  const opcoes = { key: tecla, code: `Key${tecla}`, shiftKey: shift, bubbles: true };
  document.dispatchEvent(new KeyboardEvent("keydown", opcoes));
  document.dispatchEvent(new KeyboardEvent("keyup", opcoes));
}

function observarVideo() {
  const v = video();
  if (!v || videosObservados.has(v)) return;
  videosObservados.add(v);
  for (const ev of ["play", "pause", "ended", "volumechange", "seeked", "loadedmetadata", "durationchange"]) {
    v.addEventListener(ev, agendarEstado);
  }
  // Música nova carregada: o título/capa do mediaSession às vezes chega um pouco depois.
  v.addEventListener("loadedmetadata", () => setTimeout(enviarEstado, 1500));
  // Acabou o vídeo: se tem algo na fila, toca (antes do autoplay do YouTube).
  v.addEventListener("ended", () => {
    if (ativa) tocarProximoDaFila();
  });
}

// Detecta troca de música/vídeo nos dois sites (o YouTube Music não usa yt-navigate-finish).
let ultimaFaixa = "";
function verificarTrocaDeFaixa() {
  const md = navigator.mediaSession?.metadata;
  // Inclui anúncio e curtida: mudam sem nenhum evento do <video>.
  const faixa = `${md?.title || ""}|${md?.artist || ""}|${location.href}|${emAnuncio()}|${!!primeiroVisivel(SELETOR_PULAR)}|${curtido()}`;
  if (faixa !== ultimaFaixa) {
    ultimaFaixa = faixa;
    agendarEstado();
  }
}

// ---------- estado ----------

function enviar(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function enviarEstado(forcar) {
  observarVideo();
  if (forcar === true || temQuemOlhe()) enviar(lerEstado());
}

// Junta vários eventos seguidos numa mensagem só.
function agendarEstado() {
  clearTimeout(timerDebounce);
  timerDebounce = setTimeout(enviarEstado, 150);
}

// ---------- conexão ----------

function conectar() {
  if (!ativa || !sala) return;
  if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return;
  clearTimeout(timerReconexao);

  const socket = new WebSocket(urlWebSocket(sala, "pc"));
  ws = socket;

  socket.onopen = () => {
    tentativas = 0;
    celulares = null; // o Worker manda a contagem logo em seguida
    enviarEstado();
    enviarFila();
    clearInterval(timerPing);
    timerPing = setInterval(() => enviar({ tipo: "ping" }), PING_MS);
    clearInterval(timerEstado);
    timerEstado = setInterval(() => {
      const v = video();
      if (v && !v.paused && temQuemOlhe()) enviarEstado(); // corrige a diferença de tempo no celular
    }, ESTADO_PERIODICO_MS);
  };

  socket.onmessage = (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    if (msg.tipo === "cmd") executar(msg);
    else if (msg.tipo === "celulares") celulares = Math.max(0, Number(msg.n) || 0);
    else if (msg.tipo === "pedirEstado") {
      enviarEstado(true);
      enviarFila();
    }
  };

  socket.onclose = (ev) => {
    if (ws !== socket) return; // conexão antiga, já substituída
    ws = null;
    clearInterval(timerPing);
    clearInterval(timerEstado);
    if (ev.code === CODIGO_SUBSTITUIDO) return; // outra aba/navegador assumiu
    if (ativa) agendarReconexao();
  };
}

function agendarReconexao() {
  clearTimeout(timerReconexao);
  const espera = BACKOFF_MS[Math.min(tentativas, BACKOFF_MS.length - 1)];
  tentativas++;
  timerReconexao = setTimeout(conectar, espera);
}

function desconectar() {
  clearTimeout(timerReconexao);
  clearInterval(timerPing);
  clearInterval(timerEstado);
  const socket = ws;
  ws = null;
  if (socket) socket.close(1000, "Aba deixou de ser a ativa");
}

function definirAtiva(valor) {
  if (valor === ativa) return;
  ativa = valor;
  if (ativa) {
    tentativas = 0;
    conectar();
  } else {
    desconectar();
  }
}

// ---------- comunicação com a extensão ----------

function mensagemExtensao(msg) {
  try {
    return chrome.runtime.sendMessage(msg).catch(() => null);
  } catch {
    return Promise.resolve(null); // extensão recarregada: este script ficou órfão
  }
}

async function avisarFoco() {
  const r = await mensagemExtensao({ tipo: "foquei" });
  if (r?.ativa) definirAtiva(true);
}

chrome.runtime.onMessage.addListener((msg, _remetente, responder) => {
  if (msg?.tipo === "ping") {
    responder({ ok: true });
  } else if (msg?.tipo === "abaAtiva") {
    definirAtiva(!!msg.ativa);
  } else if (msg?.tipo === "status") {
    responder({ ativa, conectado: ws?.readyState === WebSocket.OPEN, titulo: lerEstado().titulo });
  }
});

chrome.storage.onChanged.addListener((mudancas, area) => {
  if (area === "local" && mudancas.pularAnuncio) {
    pularAtivo = !!mudancas.pularAnuncio.newValue;
    agendarEstado();
  }
  if (area === "local" && mudancas.fila && temQuemOlhe()) {
    enviar({ tipo: "fila", itens: mudancas.fila.newValue || [] });
  }
  if (area === "local" && mudancas.sala?.newValue && mudancas.sala.newValue !== sala) {
    // Código novo gerado no popup: avisa os celulares da sala antiga que o link morreu
    // (o envio sai antes do fechamento) e entra na sala nova.
    enviar({ tipo: "revogado" });
    sala = mudancas.sala.newValue;
    desconectar();
    if (ativa) conectar();
  }
});

window.addEventListener("focus", avisarFoco);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") avisarFoco();
});

// YouTube é uma SPA: a troca de vídeo não recarrega a página.
document.addEventListener("yt-navigate-finish", () => {
  observarVideo();
  agendarEstado();
  setTimeout(enviarEstado, 1500); // o mediaSession às vezes atualiza um pouco depois
});

// A extensão foi atualizada/recarregada? Então este script ficou "órfão":
// ele se desliga para não continuar respondendo com código velho.
function extensaoViva() {
  try {
    return !!chrome.runtime?.id;
  } catch {
    return false;
  }
}

// O <video> pode aparecer depois do carregamento, e a faixa pode trocar sozinha.
const timerVigia = setInterval(() => {
  if (!extensaoViva()) {
    clearInterval(timerVigia);
    ativa = false;
    desconectar();
    return;
  }
  observarVideo();
  verificarTrocaDeFaixa();
}, 1000);

(async function iniciar() {
  try {
    pularAtivo = !!(await chrome.storage.local.get("pularAnuncio")).pularAnuncio;
  } catch {}
  const r = await mensagemExtensao({ tipo: "obterSala" });
  if (!r?.sala) return;
  sala = r.sala;
  const resposta = await mensagemExtensao({ tipo: document.hasFocus() ? "foquei" : "souAtiva" });
  definirAtiva(!!resposta?.ativa);
  observarVideo();
})();
})();
