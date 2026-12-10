// Mostra o QR code da sala e o status da aba do YouTube que está respondendo.

// ---------- aviso de versão nova ----------
// Extensão instalada pela pasta não se atualiza sozinha. O site publica a versão do zip
// em /extension-versao.json (gerado no build); se for maior que a instalada, avisa.

function versaoMaior(a, b) {
  const pa = String(a).split(".").map(Number);
  const pb = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

async function verificarAtualizacao() {
  const site = CONFIG.PAGES_URL.replace(/\/+$/, "");
  const instalada = chrome.runtime.getManifest().version;
  try {
    const r = await fetch(`${site}/extension-versao.json`, { cache: "no-store" });
    if (!r.ok) return;
    const { versao } = await r.json();
    if (!/^\d+(\.\d+){0,3}$/.test(versao) || !versaoMaior(versao, instalada)) return;
    const el = document.getElementById("atualizar");
    document.getElementById("atualizar-versao").textContent = versao;
    el.href = `${site}/instalar#atualizar`;
    el.title = `Você está na versão ${instalada}`;
    el.hidden = false;
  } catch {
    // Sem internet ou site fora do ar: só não mostra o aviso.
  }
}

verificarAtualizacao();

// ---------- opção: pular anúncio pelo celular ----------
// Pede a permissão opcional "debugger" só para quem quiser. O background usa para fazer
// um clique de verdade no "Pular" (o YouTube ignora clique de script).
const PERMISSAO_PULAR = { permissions: ["debugger"] };
let pularAtivo = false;

function mostrarPular() {
  const botao = document.getElementById("pular-botao");
  botao.textContent = pularAtivo ? "Desativar" : "Ativar";
  botao.classList.toggle("ativo", pularAtivo);
  document.getElementById("pular-descricao").textContent = pularAtivo
    ? "Ativado. Ao pular, o Chrome mostra por um instante a faixa \u201ccomeçou a depurar este navegador\u201d. É normal."
    : "Usa uma permissão extra do Chrome (depuração), só para clicar no \u201cPular\u201d quando o YouTube liberar.";
}

chrome.permissions.contains(PERMISSAO_PULAR).then((ativo) => {
  pularAtivo = ativo;
  mostrarPular();
});

document.getElementById("pular-botao").addEventListener("click", async () => {
  // O pedido de permissão precisa sair direto do clique, sem esperar nada antes.
  const pedido = pularAtivo
    ? chrome.permissions.remove(PERMISSAO_PULAR).then((removeu) => !removeu)
    : chrome.permissions.request(PERMISSAO_PULAR);
  pularAtivo = !!(await pedido.catch(() => pularAtivo));
  await chrome.storage.local.set({ pularAnuncio: pularAtivo });
  mostrarPular();
});

(async function () {
  const elQr = document.getElementById("qr");
  const elLink = document.getElementById("link");
  const elStatus = document.getElementById("status");

  let link = "";
  function mostrarSala(sala) {
    link = `${CONFIG.PAGES_URL.replace(/\/+$/, "")}/#sala=${sala}`;
    elQr.innerHTML = QR.svg(link, { borda: 3 });
    elLink.value = link;
  }

  const { sala } = await chrome.runtime.sendMessage({ tipo: "obterSala" });
  mostrarSala(sala);

  // ---------- código curto ----------
  const elCodigo = document.getElementById("codigo-curto");
  const elValidade = document.getElementById("validade");
  document.getElementById("site").textContent = CONFIG.PAGES_URL.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  let expiraEm = 0;
  let timerValidade = null;

  async function carregarCodigoCurto() {
    elCodigo.textContent = "···-····";
    elValidade.textContent = "";
    const r = await chrome.runtime.sendMessage({ tipo: "codigoCurto" });
    if (!r?.codigo) {
      elCodigo.textContent = "—";
      elValidade.textContent = r?.erro || "Não foi possível gerar o código";
      return;
    }
    elCodigo.textContent = `${r.codigo.slice(0, 3)}-${r.codigo.slice(3)}`;
    expiraEm = r.expiraEm;
    atualizarValidade();
  }

  function atualizarValidade() {
    clearTimeout(timerValidade);
    const resta = Math.max(0, Math.round((expiraEm - Date.now()) / 1000));
    if (resta <= 60) return carregarCodigoCurto(); // quase vencendo: pega outro
    const m = Math.floor(resta / 60);
    const s = String(resta % 60).padStart(2, "0");
    elValidade.textContent = `Vale por ${m}:${s} · funciona uma vez`;
    timerValidade = setTimeout(atualizarValidade, 1000);
  }

  carregarCodigoCurto();

  // Dois cliques para confirmar (evita trocar o código sem querer).
  const elNovo = document.getElementById("novo-codigo");
  let timerConfirmar = null;
  elNovo.addEventListener("click", async () => {
    if (!elNovo.classList.contains("confirmar")) {
      elNovo.classList.add("confirmar");
      elNovo.textContent = "Clique de novo para confirmar";
      timerConfirmar = setTimeout(() => {
        elNovo.classList.remove("confirmar");
        elNovo.textContent = "Gerar novo código";
      }, 4000);
      return;
    }
    clearTimeout(timerConfirmar);
    const r = await chrome.runtime.sendMessage({ tipo: "novoCodigo" });
    mostrarSala(r.sala);
    carregarCodigoCurto();
    elNovo.classList.remove("confirmar");
    elNovo.textContent = "Novo código gerado ✓";
    setTimeout(() => (elNovo.textContent = "Gerar novo código"), 2500);
  });

  document.getElementById("copiar").addEventListener("click", async (e) => {
    await navigator.clipboard.writeText(link);
    e.target.textContent = "Copiado!";
    setTimeout(() => (e.target.textContent = "Copiar"), 1500);
  });

  if (CONFIG.WORKER_URL.includes("SEU-SUBDOMINIO")) {
    elStatus.textContent = "⚠️ Configure WORKER_URL e PAGES_URL em config.js";
    elStatus.classList.add("erro");
    return;
  }

  const { abaAtiva } = await chrome.runtime.sendMessage({ tipo: "obterAbaAtiva" });
  let status = null;
  if (abaAtiva != null) {
    status = await chrome.tabs.sendMessage(abaAtiva, { tipo: "status" }).catch(() => null);
  }

  if (!status) {
    elStatus.textContent = "Abra o YouTube ou o YouTube Music para começar.";
  } else if (status.conectado) {
    elStatus.textContent = `🟢 Conectado: ${status.titulo || "YouTube"}`;
  } else {
    elStatus.textContent = "🔴 Sem conexão com o servidor (tentando de novo…)";
    elStatus.classList.add("erro");
  }
})();
