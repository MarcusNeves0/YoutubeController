// Página /instalar: mostra a versão do zip e copia o endereço chrome://extensions
// (navegadores não deixam abrir chrome:// por link).

fetch("/extension-versao.json", { cache: "no-store" })
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => {
    if (!d?.versao) return;
    const kb = Math.max(1, Math.round(d.bytes / 1024));
    document.getElementById("detalhes").textContent =
      `Versão ${d.versao} · ${kb} KB · para Google Chrome e Microsoft Edge no computador`;
  })
  .catch(() => {});

for (const botao of document.querySelectorAll("[data-copiar]")) {
  botao.addEventListener("click", async () => {
    const texto = document.getElementById(botao.dataset.copiar).textContent;
    try {
      await navigator.clipboard.writeText(texto);
      botao.textContent = "Copiado!";
    } catch {
      botao.textContent = "Selecione e copie";
    }
    setTimeout(() => (botao.textContent = "Copiar"), 1800);
  });
}

// Veio pelo aviso "Nova versão" da extensão: abre direto a resposta de como atualizar.
if (location.hash === "#atualizar") {
  const d = document.getElementById("atualizar");
  if (d) {
    d.open = true;
    d.scrollIntoView({ block: "center" });
  }
}
