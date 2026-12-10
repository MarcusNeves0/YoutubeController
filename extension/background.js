// Service worker: guarda o código da sala e decide qual aba do YouTube responde
// (só a última focada mantém a conexão aberta).

importScripts("config.js", "lib/busca.js");

const PADROES_YOUTUBE = ["https://www.youtube.com/*", "https://music.youtube.com/*"];

async function obterSala() {
  let { sala } = await chrome.storage.local.get("sala");
  if (!sala) {
    sala = crypto.randomUUID();
    await chrome.storage.local.set({ sala });
  }
  return sala;
}

async function obterAbaAtiva() {
  const { abaAtiva } = await chrome.storage.session.get("abaAtiva");
  return abaAtiva ?? null;
}

async function definirAbaAtiva(tabId) {
  await chrome.storage.session.set({ abaAtiva: tabId });
  const abas = await chrome.tabs.query({ url: PADROES_YOUTUBE });
  for (const aba of abas) {
    chrome.tabs.sendMessage(aba.id, { tipo: "abaAtiva", ativa: aba.id === tabId }).catch(() => {});
  }
}

// A aba ainda existe e continua no YouTube (com o content script respondendo)?
async function abaResponde(tabId) {
  if (tabId == null) return false;
  try {
    const r = await chrome.tabs.sendMessage(tabId, { tipo: "ping" });
    return r?.ok === true;
  } catch {
    return false;
  }
}

// O Chrome não atualiza o script das abas que já estavam abertas quando a extensão
// é instalada ou atualizada. Injeta a versão nova nelas (a velha se desliga sozinha).
async function injetarNasAbasAbertas() {
  const abas = await chrome.tabs.query({ url: PADROES_YOUTUBE });
  for (const aba of abas) {
    chrome.scripting
      .executeScript({ target: { tabId: aba.id }, files: ["config.js", "content.js"] })
      .catch(() => {}); // aba descartada/carregando: recebe o script normal ao recarregar
    chrome.scripting
      .executeScript({ target: { tabId: aba.id }, files: ["pagina.js"], world: "MAIN" })
      .catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await obterSala();
  criarMenus();
  atualizarSelo();
  injetarNasAbasAbertas();
});

chrome.runtime.onStartup.addListener(atualizarSelo);

// ---------- código curto (ex.: K7M-4QXA) para digitar no celular ----------
// Vale 10 minutos e uma vez só. Enquanto ainda vale, o popup mostra o mesmo código.

async function obterCodigoCurto() {
  const sala = await obterSala();
  const { codigoCurto } = await chrome.storage.session.get("codigoCurto");
  if (codigoCurto?.sala === sala && codigoCurto.expiraEm - Date.now() > 60 * 1000) return codigoCurto;
  try {
    const r = await fetch(`${CONFIG.WORKER_URL.replace(/\/+$/, "")}/parear/criar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sala }),
    });
    const d = await r.json();
    if (!r.ok || !d.codigo) return { erro: d.erro || "Não foi possível gerar o código" };
    const novo = { sala, codigo: d.codigo, expiraEm: d.expiraEm };
    await chrome.storage.session.set({ codigoCurto: novo });
    return novo;
  } catch {
    return { erro: "Sem conexão com o servidor" };
  }
}

// ---------- fila pelo PC: botão direito -> "Adicionar à fila do YouTube Remote" ----------

const FILA_MAX = 50;
const PAGINAS_DE_VIDEO = [
  "https://www.youtube.com/watch*",
  "https://music.youtube.com/watch*",
  "https://www.youtube.com/shorts/*",
];

function criarMenus() {
  chrome.contextMenus.removeAll(() => {
    // Clicando com o botão direito num link/miniatura de vídeo.
    chrome.contextMenus.create({
      id: "fila-link",
      title: "Adicionar à fila do YouTube Remote",
      contexts: ["link"],
      documentUrlPatterns: PADROES_YOUTUBE,
      targetUrlPatterns: [...PAGINAS_DE_VIDEO, "https://youtu.be/*"],
    });
    // Clicando com o botão direito na própria página de um vídeo.
    chrome.contextMenus.create({
      id: "fila-pagina",
      title: "Adicionar este vídeo à fila do YouTube Remote",
      contexts: ["page"],
      documentUrlPatterns: PAGINAS_DE_VIDEO,
    });
  });
}

function idDaUrl(texto) {
  try {
    const url = new URL(texto);
    let id = url.searchParams.get("v");
    if (!id && url.hostname === "youtu.be") id = url.pathname.slice(1);
    if (!id && url.pathname.startsWith("/shorts/")) id = url.pathname.split("/")[2];
    return /^[A-Za-z0-9_-]{11}$/.test(id || "") ? id : null;
  } catch {
    return null;
  }
}

// Título e canal pelo oEmbed público do YouTube (sem API key).
async function dadosDoVideo(id) {
  try {
    const alvo = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${alvo}`);
    if (!r.ok) throw new Error();
    const d = await r.json();
    return { titulo: String(d.title || "").slice(0, 120), canal: String(d.author_name || "").slice(0, 60) };
  } catch {
    return { titulo: "", canal: "" };
  }
}

chrome.contextMenus.onClicked.addListener(async (info) => {
  const id = idDaUrl(info.menuItemId === "fila-link" ? info.linkUrl : info.pageUrl);
  if (!id) return;
  const { titulo, canal } = await dadosDoVideo(id);
  const { fila } = await chrome.storage.local.get("fila");
  const atual = Array.isArray(fila) ? fila : [];
  if (atual.length >= FILA_MAX) return;
  // Salvar no storage já avisa o celular (a aba ativa escuta essa mudança).
  await chrome.storage.local.set({ fila: [...atual, { id, titulo: titulo || "Vídeo", canal, duracao: "" }] });
});

// Mostra no ícone da extensão quantos itens tem na fila.
async function atualizarSelo() {
  const { fila } = await chrome.storage.local.get("fila");
  const n = Array.isArray(fila) ? fila.length : 0;
  await chrome.action.setBadgeBackgroundColor({ color: "#ff0033" });
  await chrome.action.setBadgeText({ text: n ? String(n) : "" });
}

chrome.storage.onChanged.addListener((mudancas, area) => {
  if (area === "local" && mudancas.fila) atualizarSelo();
});

// ---------- pular anúncio (opcional) ----------
// O YouTube ignora clique feito por script no "Pular". Com a permissão opcional "debugger",
// a extensão faz um clique de verdade: conecta na aba, clica e já desconecta. A faixa
// "começou a depurar este navegador" do Chrome aparece só nesse instante.
// Só funciona quando o próprio YouTube já mostra o botão "Pular".
const PERMISSAO_PULAR = { permissions: ["debugger"] };
let pulando = false;

function pularAtivo() {
  return chrome.permissions.contains(PERMISSAO_PULAR);
}

// O content script não consegue consultar permissões: fica um espelho no storage.
async function sincronizarPular() {
  await chrome.storage.local.set({ pularAnuncio: await pularAtivo() });
}
chrome.permissions.onAdded.addListener(sincronizarPular);
chrome.permissions.onRemoved.addListener(sincronizarPular);
chrome.runtime.onStartup.addListener(sincronizarPular);
chrome.runtime.onInstalled.addListener(sincronizarPular);

async function cliqueReal(tabId, seletor) {
  if (!(await pularAtivo())) return { ok: false, erro: "desativado" };
  if (pulando) return { ok: false, erro: "ocupado" };
  pulando = true;
  const alvo = { tabId };
  try {
    await chrome.debugger.attach(alvo, "1.3");
    const cdp = (metodo, params) => chrome.debugger.sendCommand(alvo, metodo, params);
    const { root } = await cdp("DOM.getDocument", { depth: 0 });
    const { nodeId } = await cdp("DOM.querySelector", { nodeId: root.nodeId, selector: seletor });
    if (!nodeId) return { ok: false, erro: "botão não encontrado" };
    const { quads } = await cdp("DOM.getContentQuads", { nodeId });
    const q = quads?.[0];
    if (!q) return { ok: false, erro: "botão sem posição" };
    const x = (q[0] + q[2] + q[4] + q[6]) / 4;
    const y = (q[1] + q[3] + q[5] + q[7]) / 4;
    await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: String(e?.message || e) };
  } finally {
    await chrome.debugger.detach(alvo).catch(() => {});
    pulando = false;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, responder) => {
  (async () => {
    switch (msg?.tipo) {
      case "obterSala":
        return { sala: await obterSala() };

      case "foquei": {
        if (!sender.tab) return {};
        if ((await obterAbaAtiva()) !== sender.tab.id) await definirAbaAtiva(sender.tab.id);
        return { ativa: true };
      }

      case "souAtiva": {
        if (!sender.tab) return { ativa: false };
        const atual = await obterAbaAtiva();
        if (atual !== sender.tab.id && !(await abaResponde(atual))) {
          await definirAbaAtiva(sender.tab.id);
          return { ativa: true };
        }
        return { ativa: atual === sender.tab.id };
      }

      // Troca o código da sala: os celulares conectados com o link antigo perdem o acesso.
      case "novoCodigo": {
        const sala = crypto.randomUUID();
        await chrome.storage.local.set({ sala });
        await chrome.storage.session.remove("codigoCurto");
        return { sala };
      }

      case "codigoCurto":
        return obterCodigoCurto();

      case "obterAbaAtiva":
        return { abaAtiva: await obterAbaAtiva() };

      case "pularAnuncio":
        if (!sender.tab) return { ok: false };
        return cliqueReal(sender.tab.id, "[data-youtube-remote-pular]");

      // A busca roda aqui (e não na aba) porque a aba do YouTube Music não pode
      // baixar páginas do www.youtube.com; o service worker pode, pela host_permission.
      case "buscar":
        try {
          return { itens: await BuscaYouTube.buscar(String(msg.texto || "").slice(0, 100)) };
        } catch (e) {
          return { itens: [], erro: String(e?.message || e) };
        }

      default:
        return {};
    }
  })().then(responder);
  return true; // resposta assíncrona
});

// Se a aba que estava respondendo fechar, passa para a aba do YouTube usada mais recentemente.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  if ((await obterAbaAtiva()) !== tabId) return;
  const abas = await chrome.tabs.query({ url: PADROES_YOUTUBE });
  abas.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
  if (abas.length) await definirAbaAtiva(abas[0].id);
  else await chrome.storage.session.remove("abaAtiva");
});
