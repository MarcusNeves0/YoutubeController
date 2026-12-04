// Roda "dentro" da página do YouTube (world: MAIN), onde existe a API do player.
// Os content scripts normais rodam isolados e não enxergam o movie_player.setVolume(),
// então o content.js manda o volume para cá por um evento do DOM.
//
// Usar o setVolume do próprio player faz a barrinha de volume do YouTube acompanhar
// e o YouTube guarda o valor (ele não volta ao volume antigo no próximo vídeo).
(() => {
  if (window.__youtubeRemoteVolume) return; // já foi injetado nesta aba
  window.__youtubeRemoteVolume = true;

  const raiz = document.documentElement;

  document.addEventListener("youtube-remote:volume", (e) => {
    delete raiz.dataset.youtubeRemoteVolume;
    const valor = Number(e.detail);
    if (!Number.isFinite(valor)) return;
    const pct = Math.round(Math.min(1, Math.max(0, valor)) * 100);

    const player = document.getElementById("movie_player");
    if (!player || typeof player.setVolume !== "function") return; // content.js usa o plano B

    player.setVolume(pct);
    if (pct === 0) player.mute?.();
    else player.unMute?.();

    // YouTube Music: a barrinha fica na barra de baixo e tem estado próprio.
    const barraMusic = document.querySelector("ytmusic-player-bar #volume-slider");
    if (barraMusic && "value" in barraMusic) barraMusic.value = pct;

    raiz.dataset.youtubeRemoteVolume = "ok"; // avisa o content.js que deu certo
  });

  // Leitura: o volume do <video> não é o da barrinha (o YouTube normaliza o áudio),
  // então o celular mostra o volume do player. Resposta: "80" ou "0" (mudo).
  document.addEventListener("youtube-remote:ler-volume", () => {
    delete raiz.dataset.youtubeRemoteVolumeAtual;
    const player = document.getElementById("movie_player");
    if (!player || typeof player.getVolume !== "function") return;
    const pct = player.isMuted?.() ? 0 : Number(player.getVolume());
    if (Number.isFinite(pct)) raiz.dataset.youtubeRemoteVolumeAtual = String(pct);
  });
})();
