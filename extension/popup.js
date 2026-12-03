// Mostra o QR code da sala e o status da aba do YouTube que está respondendo.

(async function () {
  const elQr = document.getElementById("qr");
  const elLink = document.getElementById("link");
  const elStatus = document.getElementById("status");

  const { sala } = await chrome.runtime.sendMessage({ tipo: "obterSala" });
  const link = `${CONFIG.PAGES_URL.replace(/\/+$/, "")}/#sala=${sala}`;

  elQr.innerHTML = QR.svg(link, { borda: 3 });
  elLink.value = link;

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
