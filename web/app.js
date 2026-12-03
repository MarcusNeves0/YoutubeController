// Página do celular: conecta na sala e manda comandos para a aba do YouTube no PC.

// URL do Worker (troque depois do deploy). Rodando em localhost, usa o `wrangler dev`.
const WORKER_URL = ["localhost", "127.0.0.1"].includes(location.hostname)
  ? "http://localhost:8787"
  : "https://youtube-remote.SEU-SUBDOMINIO.workers.dev";

const BACKOFF_MS = [1000, 2000, 5000, 10000];
const PING_MS = 20000;
const INTERVALO_VOLUME_MS = 120;

const $ = (id) => document.getElementById(id);
const el = {
  conexao: $("conexao"),
  semSala: $("sem-sala"),
  controle: $("controle"),
  capa: $("capa"),
  capaVazia: $("capa-vazia"),
  titulo: $("titulo"),
  canal: $("canal"),
  barra: $("barra"),
  tempo: $("tempo"),
  duracao: $("duracao"),
  play: $("play"),
  iconePlay: $("icone-play"),
  iconePause: $("icone-pause"),
  anterior: $("anterior"),
  proxima: $("proxima"),
  volume: $("volume"),
};

let ws = null;
let tentativas = 0;
let timerReconexao = null;
let timerPing = null;
let pcOnline = false;
let arrastandoBarra = false;
let mexendoVolume = false;
let estado = null; // último estado recebido do PC
let recebidoEm = 0; // performance.now() de quando chegou

// ---------- sala ----------

function lerSala() {
  const params = new URLSearchParams(location.hash.slice(1));
  const sala = params.get("sala");
  return sala && /^[A-Za-z0-9-]{16,64}$/.test(sala) ? sala : null;
}

const sala = lerSala();

// ---------- conexão ----------

function conectar() {
  if (!sala) return;
  if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return;
  clearTimeout(timerReconexao);

  const base = WORKER_URL.replace(/^http/, "ws").replace(/\/+$/, "");
  const socket = new WebSocket(`${base}/sala/${encodeURIComponent(sala)}?papel=celular`);
  ws = socket;

  socket.onopen = () => {
    tentativas = 0;
    clearInterval(timerPing);
    timerPing = setInterval(() => enviar({ tipo: "ping" }), PING_MS);
    atualizarConexao();
  };

  socket.onmessage = (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    if (msg.tipo === "presenca") {
      pcOnline = !!msg.pc;
      atualizarConexao();
    } else if (msg.tipo === "estado") {
      pcOnline = true;
      receberEstado(msg);
      atualizarConexao();
    }
  };

  socket.onclose = () => {
    if (ws !== socket) return;
    ws = null;
    pcOnline = false;
    clearInterval(timerPing);
    atualizarConexao();
    agendarReconexao();
  };
}

function agendarReconexao() {
  clearTimeout(timerReconexao);
  const espera = BACKOFF_MS[Math.min(tentativas, BACKOFF_MS.length - 1)];
  tentativas++;
  timerReconexao = setTimeout(conectar, espera);
}

function enviar(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function comando(acao, valor) {
  const msg = { tipo: "cmd", acao };
  if (valor !== undefined) msg.valor = valor;
  enviar(msg);
}

// O navegador do celular costuma derrubar a conexão quando a tela apaga.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && !ws) {
    tentativas = 0;
    conectar();
  }
});
window.addEventListener("online", () => {
  tentativas = 0;
  conectar();
});

// ---------- tela ----------

function atualizarConexao() {
  const aberto = ws && ws.readyState === WebSocket.OPEN;
  if (!aberto) el.conexao.textContent = "🔴 Sem conexão";
  else if (!pcOnline) el.conexao.textContent = "🟡 PC offline";
  else el.conexao.textContent = "🟢 Conectado";
  el.controle.classList.toggle("desligado", !(aberto && pcOnline));
}

function formatarTempo(s) {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const seg = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${seg}` : `${m}:${seg}`;
}

function preencher(input) {
  const max = Number(input.max) || 0;
  const p = max > 0 ? ((Number(input.value) - Number(input.min)) / (max - Number(input.min))) * 100 : 0;
  input.style.setProperty("--p", `${p}%`);
}

function tempoAtual() {
  if (!estado) return 0;
  let t = estado.tempo || 0;
  if (estado.tocando) t += (performance.now() - recebidoEm) / 1000;
  return estado.duracao ? Math.min(t, estado.duracao) : t;
}

function receberEstado(msg) {
  estado = msg;
  recebidoEm = performance.now();

  el.titulo.textContent = msg.titulo || "Sem título";
  el.canal.textContent = msg.canal || "";
  document.title = msg.titulo ? `${msg.titulo} · YouTube Remote` : "YouTube Remote";

  const capa = typeof msg.capa === "string" && /^https:\/\//.test(msg.capa) ? msg.capa : "";
  if (capa && el.capa.getAttribute("src") !== capa) el.capa.src = capa;
  el.capa.hidden = !capa;
  el.capaVazia.hidden = !!capa;

  mostrarPlay(!!msg.tocando);

  el.barra.max = msg.duracao || 0;
  el.duracao.textContent = formatarTempo(msg.duracao);

  if (!mexendoVolume && Number.isFinite(msg.volume)) {
    el.volume.value = msg.volume;
    preencher(el.volume);
  }
  desenharTempo();
}

function mostrarPlay(tocando) {
  // Elementos SVG não têm a propriedade .hidden; usa o atributo.
  el.iconePlay.toggleAttribute("hidden", tocando);
  el.iconePause.toggleAttribute("hidden", !tocando);
  el.play.setAttribute("aria-label", tocando ? "Pausar" : "Tocar");
}

function desenharTempo() {
  if (!arrastandoBarra) {
    const t = tempoAtual();
    el.barra.value = t;
    el.tempo.textContent = formatarTempo(t);
    preencher(el.barra);
  }
}

setInterval(desenharTempo, 250);

// ---------- controles ----------

el.play.addEventListener("click", () => {
  comando("playPause");
  if (estado) {
    // Atualiza na hora; o estado real chega logo depois.
    estado = { ...estado, tempo: tempoAtual(), tocando: !estado.tocando };
    recebidoEm = performance.now();
    mostrarPlay(estado.tocando);
  }
});
el.anterior.addEventListener("click", () => comando("anterior"));
el.proxima.addEventListener("click", () => comando("proxima"));

el.barra.addEventListener("input", () => {
  arrastandoBarra = true;
  el.tempo.textContent = formatarTempo(Number(el.barra.value));
  preencher(el.barra);
});
el.barra.addEventListener("change", () => {
  const valor = Number(el.barra.value);
  comando("seek", valor);
  if (estado) {
    estado = { ...estado, tempo: valor };
    recebidoEm = performance.now();
  }
  arrastandoBarra = false;
});

let ultimoVolume = 0;
let timerVolume = null;
el.volume.addEventListener("input", () => {
  mexendoVolume = true;
  preencher(el.volume);
  // Limita a quantidade de mensagens enquanto arrasta.
  const agora = performance.now();
  clearTimeout(timerVolume);
  if (agora - ultimoVolume >= INTERVALO_VOLUME_MS) {
    ultimoVolume = agora;
    comando("volume", Number(el.volume.value));
  } else {
    timerVolume = setTimeout(() => comando("volume", Number(el.volume.value)), INTERVALO_VOLUME_MS);
  }
});
el.volume.addEventListener("change", () => {
  clearTimeout(timerVolume);
  comando("volume", Number(el.volume.value));
  setTimeout(() => (mexendoVolume = false), 500);
});

// ---------- início ----------

if (sala) {
  el.controle.hidden = false;
  preencher(el.volume);
  conectar();
} else {
  el.semSala.hidden = false;
  el.conexao.hidden = true;
}

window.addEventListener("hashchange", () => location.reload());
