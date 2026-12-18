// Página do celular: conecta na sala e manda comandos para a aba do YouTube no PC.

// URL do Worker (troque depois do deploy). Rodando em localhost, usa o `wrangler dev`.
const WORKER_URL = ["localhost", "127.0.0.1"].includes(location.hostname)
  ? "http://localhost:8787"
  : "https://youtube-remote.marcusneves0.workers.dev";

const BACKOFF_MS = [1000, 2000, 5000, 10000];
const PING_MS = 20000;
const INTERVALO_VOLUME_MS = 120;

const $ = (id) => document.getElementById(id);
const el = {
  conexao: $("conexao"),
  semSala: $("sem-sala"),
  app: $("app"),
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
let revogado = false; // o PC gerou um código novo: este link não vale mais
let estado = null; // último estado recebido do PC
let recebidoEm = 0; // performance.now() de quando chegou

// ---------- sala ----------

// Cada PC é uma sala. O celular guarda a lista "Meus PCs" (sala + nome que a pessoa deu)
// e qual está em uso. Tudo fica só neste celular: não há conta.
// A sala nova vem do link do QR (#sala=...) ou do código curto.
const CHAVE_SALA = "youtube-remote:sala"; // PC em uso
const CHAVE_PCS = "youtube-remote:pcs"; // [{ sala, nome }]
const MAX_PCS = 10;
const MAX_NOME = 30;
const salaValida = (s) => typeof s === "string" && /^[A-Za-z0-9-]{16,64}$/.test(s);

function lerPcs() {
  try {
    const lista = JSON.parse(localStorage.getItem(CHAVE_PCS) || "[]");
    if (!Array.isArray(lista)) return [];
    return lista
      .filter((p) => salaValida(p?.sala))
      .map((p) => ({ sala: p.sala, nome: String(p.nome || "").trim().slice(0, MAX_NOME) || "PC" }))
      .slice(0, MAX_PCS);
  } catch {
    return [];
  }
}

function salvarPcs(lista) {
  localStorage.setItem(CHAVE_PCS, JSON.stringify(lista.slice(-MAX_PCS)));
}

function nomeLivre(lista) {
  let n = lista.length + 1;
  while (lista.some((p) => p.nome === `PC ${n}`)) n++;
  return `PC ${n}`;
}

// Põe a sala na lista (se ainda não está) e passa a usar ela.
function adicionarPc(sala) {
  const lista = lerPcs();
  if (!lista.some((p) => p.sala === sala)) {
    lista.push({ sala, nome: nomeLivre(lista) });
    salvarPcs(lista);
  }
  localStorage.setItem(CHAVE_SALA, sala);
}

function removerPc(salaRemovida) {
  salvarPcs(lerPcs().filter((p) => p.sala !== salaRemovida));
  if (localStorage.getItem(CHAVE_SALA) === salaRemovida) localStorage.removeItem(CHAVE_SALA);
}

function lerSala() {
  const doLink = new URLSearchParams(location.hash.slice(1)).get("sala");
  if (salaValida(doLink)) {
    adicionarPc(doLink);
    // Tira o código do endereço: recarregar depois não pode voltar para este PC à força.
    history.replaceState(null, "", location.pathname);
    return doLink;
  }
  const guardada = localStorage.getItem(CHAVE_SALA);
  if (!salaValida(guardada)) return null;
  adicionarPc(guardada); // quem já usava antes da lista entra como "PC 1"
  return guardada;
}

// Troca de PC (ou sai de todos, com null) e recarrega a página.
function usarPc(novaSala) {
  if (novaSala) localStorage.setItem(CHAVE_SALA, novaSala);
  else localStorage.removeItem(CHAVE_SALA);
  history.replaceState(null, "", location.pathname);
  window.scrollTo(0, 0);
  location.reload();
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
    } else if (msg.tipo === "resultados") {
      mostrarResultados(msg);
    } else if (msg.tipo === "fila") {
      mostrarFila(msg.itens);
    } else if (msg.tipo === "revogado") {
      linkDesativado();
    }
  };

  socket.onclose = () => {
    if (ws !== socket || revogado) return;
    ws = null;
    pcOnline = false;
    clearInterval(timerPing);
    atualizarConexao();
    // Em segundo plano não reconecta: volta sozinho quando a pessoa abrir o app de novo.
    if (document.visibilityState !== "hidden") agendarReconexao();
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

function comando(acao, valor, extras) {
  const msg = { tipo: "cmd", acao, ...extras };
  if (valor !== undefined) msg.valor = valor;
  enviar(msg);
}

// App em segundo plano (outro app, tela apagada): depois de um tempo, desconecta.
// Sem celular na sala, a extensão para de mandar atualizações e o servidor hiberna
// (economiza a cota do plano grátis). Ao voltar, reconecta na hora.
const DESCONECTAR_EM_SEGUNDO_PLANO_MS = 30000;
let timerSegundoPlano = null;

document.addEventListener("visibilitychange", () => {
  clearTimeout(timerSegundoPlano);
  if (document.visibilityState === "hidden") {
    timerSegundoPlano = setTimeout(() => {
      if (document.visibilityState !== "hidden" || !ws) return;
      clearTimeout(timerReconexao);
      ws.close(1000, "App em segundo plano");
    }, DESCONECTAR_EM_SEGUNDO_PLANO_MS);
    return;
  }
  // O navegador do celular também costuma derrubar a conexão quando a tela apaga.
  if (!ws && !revogado && sala) {
    tentativas = 0;
    conectar();
  }
});
window.addEventListener("online", () => {
  if (revogado) return;
  tentativas = 0;
  conectar();
});

// ---------- tela ----------

function atualizarConexao() {
  const aberto = ws && ws.readyState === WebSocket.OPEN;
  if (!aberto) el.conexao.textContent = "🔴 Sem conexão";
  else if (!pcOnline) el.conexao.textContent = "🟡 Aguardando vídeo";
  else el.conexao.textContent = "🟢 Conectado";
  el.conexao.title = !aberto
    ? "O celular está sem internet ou o servidor não respondeu. Tentando de novo…"
    : !pcOnline
      ? "Abra um vídeo no YouTube ou no YouTube Music no PC."
      : "";
  el.app.classList.toggle("desligado", !(aberto && pcOnline));
  // Lista "Meus PCs" aberta: atualiza a situação do PC em uso (sem atrapalhar quem renomeia).
  const lista = $("pcs");
  if (lista.open && !lista.querySelector(".pc-form")) desenharPcs();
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

  mostrarCurtida(msg.curtido);
  mostrarAnuncio(msg);

  if (!mexendoVolume && Number.isFinite(msg.volume)) {
    el.volume.value = msg.volume;
    preencher(el.volume);
  }
  desenharTempo();
}

// curtido: true/false, ou outro valor quando não há botão (anúncio, extensão antiga).
function mostrarCurtida(curtido) {
  const botao = $("curtir");
  botao.hidden = typeof curtido !== "boolean";
  botao.setAttribute("aria-pressed", String(!!curtido));
  botao.setAttribute("aria-label", curtido ? "Remover Gostei" : "Gostei");
  $("icone-curtir").toggleAttribute("hidden", !!curtido);
  $("icone-curtido").toggleAttribute("hidden", !curtido);
}

function mostrarAnuncio(msg) {
  // O botão só aparece se a opção "Pular anúncio pelo celular" estiver ativada no popup
  // da extensão (o YouTube ignora clique automático sem ela).
  const botao = !!(msg.podePular && msg.pularAtivo);
  $("anuncio").hidden = !msg.anuncio;
  $("pular-anuncio").hidden = !botao;
  $("anuncio-texto").textContent = !msg.podePular
    ? "Anúncio tocando no PC"
    : botao
      ? "Anúncio no PC"
      : "Anúncio no PC · já dá para pular por lá";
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

$("pular-anuncio").addEventListener("click", () => {
  comando("pularAnuncio");
  $("pular-anuncio").hidden = true;
  avisar("Pulando anúncio…");
});

let timerCurtir = null;
$("curtir").addEventListener("click", () => {
  if (typeof estado?.curtido !== "boolean") return;
  const antes = estado.curtido;
  comando("curtir");
  mostrarCurtida(!antes); // muda na hora; o estado real chega logo depois
  clearTimeout(timerCurtir);
  timerCurtir = setTimeout(() => {
    // Nada mudou no PC: quase sempre é porque o YouTube não está com login feito.
    if (estado?.curtido === antes) {
      mostrarCurtida(antes);
      avisar("Não deu para curtir. Entre na sua conta do YouTube no PC.");
    }
  }, 2500);
});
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

// ---------- link desativado ----------

function linkDesativado() {
  revogado = true;
  clearTimeout(timerReconexao);
  clearInterval(timerPing);
  const socket = ws;
  ws = null;
  socket?.close(1000, "Link desativado");
  el.app.hidden = true;
  el.conexao.hidden = true;
  document.title = "YouTube Remote";
  removerPc(sala);
  history.replaceState(null, "", location.pathname);
  mostrarSeletor(null);
  $("aviso-icone").textContent = "🔒";
  $("aviso-titulo").textContent = "Este link foi desativado";
  $("aviso-texto").textContent =
    "Um novo código foi gerado no PC. Leia o QR code atual da extensão ou digite o código que aparece lá.";
  el.semSala.hidden = false;
}

// ---------- abas ----------

const abas = document.querySelectorAll(".aba");
const paineis = ["controle", "painel-buscar", "painel-fila"].map($);

function abrirAba(id) {
  for (const p of paineis) p.hidden = p.id !== id;
  for (const a of abas) {
    const ativa = a.dataset.painel === id;
    a.classList.toggle("ativa", ativa);
    if (ativa) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}

for (const a of abas) a.addEventListener("click", () => abrirAba(a.dataset.painel));

// ---------- aviso rápido ----------

let timerToast = null;
function avisar(texto) {
  const t = $("toast");
  t.textContent = texto;
  t.hidden = false;
  clearTimeout(timerToast);
  timerToast = setTimeout(() => (t.hidden = true), 1800);
}

// ---------- itens das listas ----------

const ICONES = {
  adicionar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h12v2H3zm0 4h12v2H3zm0 4h8v2H3zm14-4v4h-4v2h4v4h2v-4h4v-2h-4v-4z"/></svg>',
  feito: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg>',
  remover: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"/></svg>',
};

// Monta um item com textContent (nunca innerHTML com dados vindos de fora).
function criarItem(item, aoTocar, acao) {
  const li = document.createElement("li");
  li.className = "item";

  const tocar = document.createElement("button");
  tocar.type = "button";
  tocar.className = "item-tocar";
  tocar.setAttribute("aria-label", `Tocar ${item.titulo}`);
  tocar.addEventListener("click", aoTocar);

  const capa = document.createElement("div");
  capa.className = "item-capa";
  const img = document.createElement("img");
  img.alt = "";
  img.loading = "lazy";
  img.referrerPolicy = "no-referrer";
  img.src = `https://i.ytimg.com/vi/${encodeURIComponent(item.id)}/mqdefault.jpg`;
  capa.append(img);
  if (item.duracao) {
    const d = document.createElement("span");
    d.className = "item-duracao";
    d.textContent = item.duracao;
    capa.append(d);
  }

  const texto = document.createElement("div");
  texto.className = "item-texto";
  const titulo = document.createElement("div");
  titulo.className = "item-titulo";
  titulo.textContent = item.titulo;
  const canal = document.createElement("div");
  canal.className = "item-canal";
  canal.textContent = item.canal || "";
  texto.append(titulo, canal);

  tocar.append(capa, texto);

  const botao = document.createElement("button");
  botao.type = "button";
  botao.className = "item-acao";
  botao.setAttribute("aria-label", acao.rotulo);
  botao.innerHTML = ICONES[acao.icone];
  botao.addEventListener("click", () => acao.executar(botao));

  li.append(tocar, botao);
  return li;
}

function tocarAgora(id) {
  comando("tocar", undefined, { id });
  avisar("Abrindo no PC…");
  abrirAba("controle");
}

// ---------- busca ----------

let ultimaBusca = "";
let timerBusca = null;
const ESPERA_BUSCA_MS = 15000;
const AVISO_ATUALIZAR = "A extensão no PC está desatualizada. Recarregue a aba do YouTube no PC (F5) e tente de novo.";

$("form-busca").addEventListener("submit", (e) => {
  e.preventDefault();
  const texto = $("campo-busca").value.trim();
  if (!texto) return;
  ultimaBusca = texto;
  $("campo-busca").blur(); // fecha o teclado do celular
  $("resultados").replaceChildren();
  $("busca-status").hidden = false;
  // Extensão antiga (sem busca) não manda "versao" no estado.
  if (estado && !(estado.versao >= 2)) {
    $("busca-status").textContent = AVISO_ATUALIZAR;
    return;
  }
  $("busca-status").textContent = "Buscando…";
  comando("buscar", undefined, { texto });
  clearTimeout(timerBusca);
  timerBusca = setTimeout(() => {
    if (ultimaBusca === texto && $("busca-status").textContent === "Buscando…") {
      $("busca-status").textContent = "O PC não respondeu. " + AVISO_ATUALIZAR.split(". ")[1];
    }
  }, ESPERA_BUSCA_MS);
});

function mostrarResultados(msg) {
  if (msg.texto !== ultimaBusca) return; // resposta de uma busca antiga
  clearTimeout(timerBusca);
  const itens = Array.isArray(msg.itens) ? msg.itens : [];
  const status = $("busca-status");
  if (msg.erro) {
    status.textContent = "Não foi possível buscar agora. Tente de novo.";
  } else if (!itens.length) {
    status.textContent = `Nada encontrado para "${msg.texto}".`;
  }
  status.hidden = !msg.erro && itens.length > 0;

  $("resultados").replaceChildren(
    ...itens.map((item) =>
      criarItem(item, () => tocarAgora(item.id), {
        icone: "adicionar",
        rotulo: `Adicionar ${item.titulo} à fila`,
        executar: (botao) => {
          comando("filaAdicionar", undefined, {
            id: item.id,
            titulo: item.titulo,
            canal: item.canal,
            duracao: item.duracao,
          });
          botao.classList.add("feito");
          botao.innerHTML = ICONES.feito;
          avisar("Adicionado à fila");
        },
      })
    )
  );
}

// ---------- fila ----------

function mostrarFila(itens) {
  itens = Array.isArray(itens) ? itens : [];
  const n = itens.length;
  $("fila-contagem").textContent = n ? `(${n})` : "";
  $("fila-status").hidden = n > 0;
  $("limpar-fila").hidden = n === 0;
  const selo = $("aba-fila-contagem");
  selo.textContent = n;
  selo.hidden = n === 0;

  $("lista-fila").replaceChildren(
    ...itens.map((item, indice) =>
      criarItem(
        item,
        () => {
          comando("filaTocar", undefined, { indice });
          avisar("Abrindo no PC…");
          abrirAba("controle");
        },
        {
          icone: "remover",
          rotulo: `Tirar ${item.titulo} da fila`,
          executar: () => comando("filaRemover", undefined, { indice }),
        }
      )
    )
  );
}

$("limpar-fila").addEventListener("click", () => comando("filaLimpar"));

// ---------- app instalável (PWA) ----------

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

// ---------- início ----------

// ---------- conectar pelo código curto ----------

const campoCodigo = $("campo-codigo");

// Deixa em maiúsculas e põe o tracinho: "k7m4qxa" -> "K7M-4QXA".
campoCodigo.addEventListener("input", () => {
  const limpo = campoCodigo.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7);
  campoCodigo.value = limpo.length > 3 ? `${limpo.slice(0, 3)}-${limpo.slice(3)}` : limpo;
  $("codigo-erro").textContent = "";
});

$("form-codigo").addEventListener("submit", async (e) => {
  e.preventDefault();
  const codigo = campoCodigo.value.replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const erro = $("codigo-erro");
  if (codigo.length !== 7) {
    erro.textContent = "O código tem 7 letras e números.";
    return;
  }
  $("botao-codigo").disabled = true;
  erro.textContent = "";
  try {
    const r = await fetch(`${WORKER_URL.replace(/\/+$/, "")}/parear/usar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ codigo }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && salaValida(d.sala)) {
      adicionarPc(d.sala);
      campoCodigo.blur(); // fecha o teclado antes de recarregar
      usarPc(d.sala);
      return;
    }
    erro.textContent = d.erro || "Código inválido ou expirado.";
  } catch {
    erro.textContent = "Sem conexão. Verifique a internet do celular.";
  }
  $("botao-codigo").disabled = false;
});

// ---------- meus PCs ----------

const dialogoPcs = $("pcs");
const ICONE_RENOMEAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>';
const ICONE_REMOVER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>';
let onlinePorSala = {}; // resposta do /presenca: { sala: true/false }
let presencaCarregada = false;

// Botão do topo: mostra o nome do PC em uso, ou "Meus PCs" quando não há um em uso.
function mostrarSeletor(salaAtual) {
  const lista = lerPcs();
  const atual = lista.find((p) => p.sala === salaAtual);
  $("trocar").hidden = !atual && lista.length === 0;
  $("marca").hidden = !$("trocar").hidden;
  $("nome-pc").textContent = atual ? atual.nome : "Meus PCs";
  $("trocar").setAttribute("aria-label", atual ? `PC em uso: ${atual.nome}. Trocar de PC` : "Meus PCs");
}

async function carregarPresenca() {
  const salas = lerPcs().map((p) => p.sala);
  if (!salas.length) return;
  try {
    const r = await fetch(`${WORKER_URL.replace(/\/+$/, "")}/presenca`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ salas }),
    });
    const d = await r.json();
    onlinePorSala = d && typeof d.online === "object" ? d.online : {};
  } catch {
    onlinePorSala = {};
  }
  presencaCarregada = true;
  if (dialogoPcs.open) desenharPcs();
}

function situacaoDoPc(p) {
  const emUso = p.sala === sala;
  const conectado = emUso && ws?.readyState === WebSocket.OPEN;
  const online = conectado ? pcOnline : !!onlinePorSala[p.sala];
  let texto;
  if (emUso && !conectado) texto = "Em uso · sem conexão";
  else if (emUso) texto = online ? "Em uso · com vídeo aberto" : "Em uso · aguardando vídeo";
  else if (!presencaCarregada) texto = "Verificando…";
  else texto = online ? "Com vídeo aberto" : "Sem vídeo aberto";
  return { emUso, online, texto };
}

function desenharPcs() {
  const ul = $("lista-pcs");
  ul.textContent = "";
  for (const p of lerPcs()) {
    const { emUso, online, texto } = situacaoDoPc(p);
    const li = document.createElement("li");
    li.className = "pc" + (emUso ? " atual" : "");

    const escolher = document.createElement("button");
    escolher.type = "button";
    escolher.className = "pc-escolher";
    const ponto = document.createElement("span");
    ponto.className = "pc-ponto" + (online ? " online" : "");
    const textos = document.createElement("span");
    textos.className = "pc-textos";
    const nome = document.createElement("span");
    nome.className = "pc-nome";
    nome.textContent = p.nome;
    const sub = document.createElement("span");
    sub.className = "pc-sub";
    sub.textContent = texto;
    textos.append(nome, sub);
    escolher.append(ponto, textos);
    escolher.setAttribute("aria-label", `${p.nome}: ${texto}`);
    escolher.addEventListener("click", () => {
      if (emUso) dialogoPcs.close();
      else usarPc(p.sala);
    });

    const renomear = document.createElement("button");
    renomear.type = "button";
    renomear.className = "pc-acao";
    renomear.innerHTML = ICONE_RENOMEAR;
    renomear.setAttribute("aria-label", `Renomear ${p.nome}`);
    renomear.addEventListener("click", () => editarNome(li, p));

    const remover = document.createElement("button");
    remover.type = "button";
    remover.className = "pc-acao";
    remover.innerHTML = ICONE_REMOVER;
    remover.setAttribute("aria-label", `Remover ${p.nome}`);
    let timerConfirmar = null;
    remover.addEventListener("click", () => {
      // Dois toques: o primeiro só pergunta.
      if (!remover.classList.contains("confirmar")) {
        remover.classList.add("confirmar");
        remover.textContent = "Remover?";
        timerConfirmar = setTimeout(desenharPcs, 3000);
        return;
      }
      clearTimeout(timerConfirmar);
      removerPc(p.sala);
      if (emUso) {
        const resto = lerPcs();
        usarPc(resto.length ? resto[0].sala : null);
        return;
      }
      desenharPcs();
      mostrarSeletor(sala);
    });

    li.append(escolher, renomear, remover);
    ul.append(li);
  }
}

function editarNome(li, p) {
  const form = document.createElement("form");
  form.className = "pc-form";
  const campo = document.createElement("input");
  campo.type = "text";
  campo.value = p.nome;
  campo.maxLength = MAX_NOME;
  campo.setAttribute("aria-label", "Nome do PC");
  campo.enterKeyHint = "done";
  const salvar = document.createElement("button");
  salvar.type = "submit";
  salvar.textContent = "Salvar";
  form.append(campo, salvar);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const novo = campo.value.trim().slice(0, MAX_NOME);
    if (novo) {
      salvarPcs(lerPcs().map((x) => (x.sala === p.sala ? { ...x, nome: novo } : x)));
    }
    campo.blur();
    desenharPcs();
    mostrarSeletor(sala);
  });
  campo.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      desenharPcs();
    }
  });
  li.textContent = "";
  li.append(form);
  campo.focus();
  campo.select();
}

$("trocar").addEventListener("click", () => {
  presencaCarregada = false;
  desenharPcs();
  dialogoPcs.showModal();
  carregarPresenca();
});
$("pcs-fechar").addEventListener("click", () => dialogoPcs.close());
// Toque fora da caixa fecha.
dialogoPcs.addEventListener("click", (e) => {
  if (e.target === dialogoPcs) dialogoPcs.close();
});
$("pcs-adicionar").addEventListener("click", () => {
  // Tela de conectar, sem esquecer os PCs da lista.
  if (sala) usarPc(null);
  else dialogoPcs.close();
});

mostrarSeletor(sala);
if (sala) {
  el.app.hidden = false;
  preencher(el.volume);
  conectar();
} else {
  el.semSala.hidden = false;
  el.conexao.hidden = true;
}

window.addEventListener("hashchange", () => location.reload());

// ---------- página sempre no topo ----------
// O app ocupa a tela inteira e não rola (as abas ficam presas embaixo). Mas o teclado
// empurra a página para cima e, ao recarregar, o navegador restaura essa posição:
// as abas ficavam fora da tela, sem como rolar de volta. Aqui ela volta sempre para o topo.
if ("scrollRestoration" in history) history.scrollRestoration = "manual";

function voltarAoTopo() {
  if (document.activeElement?.tagName === "INPUT") return; // teclado aberto: deixa como está
  if (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop) {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }
  ajustarAltura();
}

// Rede de segurança: se a barra de abas passou da parte visível da tela, prende o app
// na altura visível de verdade (visualViewport). Volta ao normal quando não precisa mais.
function ajustarAltura() {
  const abas = document.querySelector(".abas");
  const visivel = window.visualViewport?.height || window.innerHeight;
  if (!abas || el.app.hidden) return;
  const fundo = abas.getBoundingClientRect().bottom;
  if (fundo > visivel + 1) document.body.style.height = `${Math.round(visivel)}px`;
  else if (document.body.style.height && Math.abs(visivel - window.innerHeight) < 1) document.body.style.height = "";
}
voltarAoTopo();
window.addEventListener("load", voltarAoTopo);
window.addEventListener("resize", () => setTimeout(voltarAoTopo, 150));
// Alguns celulares só acertam o tamanho da tela um instante depois de recarregar.
for (const ms of [300, 1000, 2500]) setTimeout(voltarAoTopo, ms);
window.addEventListener("pageshow", voltarAoTopo);
document.addEventListener("focusout", () => setTimeout(voltarAoTopo, 150));
window.visualViewport?.addEventListener("resize", () => setTimeout(voltarAoTopo, 150));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") voltarAoTopo();
});
