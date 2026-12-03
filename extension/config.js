// Ajuste estas duas URLs depois do deploy (veja o README).
// Para testar localmente com `npx wrangler dev`, use WORKER_URL = "http://localhost:8787".
const CONFIG = {
  WORKER_URL: "https://youtube-remote.SEU-SUBDOMINIO.workers.dev",
  PAGES_URL: "https://youtube-remote.pages.dev",
};

// http -> ws, https -> wss
function urlWebSocket(sala, papel) {
  const base = CONFIG.WORKER_URL.replace(/^http/, "ws").replace(/\/+$/, "");
  return `${base}/sala/${encodeURIComponent(sala)}?papel=${papel}`;
}
