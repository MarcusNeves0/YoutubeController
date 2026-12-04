/*
 * Busca no YouTube sem API key: baixa a página de resultados e lê o `ytInitialData`
 * que o próprio YouTube coloca nela.
 *
 * ATENÇÃO: se a busca parar de funcionar, o YouTube mudou o formato da página.
 * Tudo o que depende desse formato está neste arquivo.
 */
(function (global) {
  "use strict";

  const MAX_RESULTADOS = 12;
  const ID_VIDEO = /^[A-Za-z0-9_-]{11}$/;
  const DURACAO = /^\d{1,2}(:\d{2}){1,2}$/;

  function cortar(texto, max) {
    texto = String(texto || "").replace(/\s+/g, " ").trim();
    return texto.length > max ? texto.slice(0, max - 1) + "…" : texto;
  }

  // Extrai o objeto JSON que começa logo depois de `marcador`, contando chaves.
  function extrairJson(html, marcadores) {
    for (const marcador of marcadores) {
      const inicio = html.indexOf(marcador);
      if (inicio < 0) continue;
      const abre = html.indexOf("{", inicio + marcador.length);
      if (abre < 0) continue;
      let nivel = 0, emTexto = false, escape = false;
      for (let i = abre; i < html.length; i++) {
        const c = html[i];
        if (emTexto) {
          if (escape) escape = false;
          else if (c === "\\") escape = true;
          else if (c === '"') emTexto = false;
        } else if (c === '"') emTexto = true;
        else if (c === "{") nivel++;
        else if (c === "}" && --nivel === 0) {
          try {
            return JSON.parse(html.slice(abre, i + 1));
          } catch {
            break;
          }
        }
      }
    }
    return null;
  }

  // Percorre o JSON inteiro chamando `visitar(chave, valor)` em cada objeto.
  function percorrer(no, visitar, profundidade = 0) {
    if (!no || typeof no !== "object" || profundidade > 60) return;
    if (Array.isArray(no)) {
      for (const item of no) percorrer(item, visitar, profundidade + 1);
      return;
    }
    for (const [chave, valor] of Object.entries(no)) {
      if (visitar(chave, valor) === false) continue; // não desce dentro do item já lido
      percorrer(valor, visitar, profundidade + 1);
    }
  }

  function textoDe(t) {
    if (!t) return "";
    if (typeof t === "string") return t;
    if (t.simpleText) return t.simpleText;
    if (t.content) return t.content;
    if (Array.isArray(t.runs)) return t.runs.map((r) => r.text).join("");
    return "";
  }

  function primeiraDuracao(no) {
    let achou = "";
    percorrer(no, (_chave, valor) => {
      if (!achou && typeof valor === "string" && DURACAO.test(valor)) achou = valor;
    });
    return achou;
  }

  // Formato clássico: { videoRenderer: { videoId, title, ownerText, lengthText } }
  function deVideoRenderer(v) {
    if (!ID_VIDEO.test(v?.videoId)) return null;
    return {
      id: v.videoId,
      titulo: textoDe(v.title),
      canal: textoDe(v.ownerText) || textoDe(v.longBylineText) || textoDe(v.shortBylineText),
      duracao: textoDe(v.lengthText) || (v.badges ? "AO VIVO" : ""),
    };
  }

  // Formato novo: { lockupViewModel: { contentId, contentType, metadata: {...} } }
  function deLockup(l) {
    if (!ID_VIDEO.test(l?.contentId)) return null;
    if (l.contentType && l.contentType !== "LOCKUP_CONTENT_TYPE_VIDEO") return null;
    const meta = l.metadata?.lockupMetadataViewModel;
    const linhas = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
    const canal = linhas[0]?.metadataParts?.[0]?.text?.content || "";
    return {
      id: l.contentId,
      titulo: textoDe(meta?.title),
      canal,
      duracao: primeiraDuracao(l.contentImage),
    };
  }

  function extrairResultados(html) {
    const dados = extrairJson(html, ["var ytInitialData = ", 'window["ytInitialData"] = ', "ytInitialData = "]);
    if (!dados) return [];
    const vistos = new Set();
    const itens = [];
    percorrer(dados, (chave, valor) => {
      if (itens.length >= MAX_RESULTADOS) return false;
      let item = null;
      if (chave === "videoRenderer") item = deVideoRenderer(valor);
      else if (chave === "lockupViewModel") item = deLockup(valor);
      else return true;
      if (item && item.titulo && !vistos.has(item.id)) {
        vistos.add(item.id);
        itens.push({
          id: item.id,
          titulo: cortar(item.titulo, 120),
          canal: cortar(item.canal, 60),
          duracao: cortar(item.duracao, 10),
        });
      }
      return false;
    });
    return itens;
  }

  async function buscar(texto) {
    const url = "https://www.youtube.com/results?search_query=" + encodeURIComponent(texto) + "&hl=pt-BR";
    const resposta = await fetch(url, { credentials: "include" });
    if (!resposta.ok) throw new Error("YouTube respondeu " + resposta.status);
    return extrairResultados(await resposta.text());
  }

  global.BuscaYouTube = { buscar, extrairResultados };
})(typeof globalThis !== "undefined" ? globalThis : this);
