// Mostra o QR code da sala e o status da aba do YouTube que está respondendo.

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
