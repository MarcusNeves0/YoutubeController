// Service worker: guarda o código da sala e decide qual aba do YouTube responde
// (só a última focada mantém a conexão aberta).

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

chrome.runtime.onInstalled.addListener(() => {
  obterSala();
});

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

      case "obterAbaAtiva":
        return { abaAtiva: await obterAbaAtiva() };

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
