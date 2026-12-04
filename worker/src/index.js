import { DurableObject } from "cloudflare:workers";

// Código da sala: UUID gerado por crypto.randomUUID() (ou algo parecido, 16–64 caracteres seguros).
const FORMATO_SALA = /^[A-Za-z0-9-]{16,64}$/;
const PAPEIS = new Set(["pc", "celular"]);
// Tamanho máximo por mensagem: o PC manda listas (resultados da busca, fila), então tem mais espaço.
const TAMANHO_MAXIMO = { celular: 4096, pc: 32768 };
const TIPOS_DO_CELULAR = new Set(["cmd"]);
const TIPOS_DO_PC = new Set(["estado", "resultados", "fila", "revogado"]);
const ID_VIDEO = /^[A-Za-z0-9_-]{11}$/;

// Validação de cada ação que o celular pode mandar.
const ACOES = {
  playPause: () => true,
  proxima: () => true,
  anterior: () => true,
  volume: (d) => Number.isFinite(d.valor),
  seek: (d) => Number.isFinite(d.valor),
  buscar: (d) => typeof d.texto === "string" && d.texto.trim().length > 0 && d.texto.length <= 100,
  tocar: (d) => ID_VIDEO.test(d.id),
  filaAdicionar: (d) => ID_VIDEO.test(d.id),
  filaRemover: (d) => Number.isInteger(d.indice) && d.indice >= 0 && d.indice < 100,
  filaTocar: (d) => Number.isInteger(d.indice) && d.indice >= 0 && d.indice < 100,
  filaLimpar: () => true,
};

function cabecalhosCors(origem) {
  return {
    "Access-Control-Allow-Origin": origem || "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

function origemPermitida(origem, env) {
  const lista = (env.ORIGENS_PERMITIDAS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (lista.length === 0) return true; // sem lista = aceita tudo
  if (!origem) return true; // clientes sem navegador (testes) não mandam Origin
  if (origem.startsWith("chrome-extension://")) return true;
  if (origem.startsWith("http://localhost") || origem.startsWith("http://127.0.0.1")) return true;
  return lista.includes(origem);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origem = request.headers.get("Origin");

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cabecalhosCors(origem) });
    }

    if (url.pathname === "/" || url.pathname === "/saude") {
      return new Response("youtube-remote ok", { headers: cabecalhosCors(origem) });
    }

    const partes = url.pathname.split("/").filter(Boolean);
    if (partes.length !== 2 || partes[0] !== "sala") {
      return new Response("Não encontrado", { status: 404, headers: cabecalhosCors(origem) });
    }

    const id = partes[1];
    if (!FORMATO_SALA.test(id)) {
      return new Response("Código de sala inválido", { status: 400, headers: cabecalhosCors(origem) });
    }

    const papel = url.searchParams.get("papel");
    if (!PAPEIS.has(papel)) {
      return new Response("Parâmetro 'papel' deve ser 'pc' ou 'celular'", { status: 400, headers: cabecalhosCors(origem) });
    }

    if (!origemPermitida(origem, env)) {
      return new Response("Origem não permitida", { status: 403, headers: cabecalhosCors(origem) });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Esperado um WebSocket", { status: 426, headers: cabecalhosCors(origem) });
    }

    const stub = env.SALA.get(env.SALA.idFromName(id));
    return stub.fetch(request);
  },
};

export class Sala extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // Responde ping sem acordar o Durable Object (não gasta cota com a sala parada).
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair('{"tipo":"ping"}', '{"tipo":"pong"}')
    );
  }

  async fetch(request) {
    const papel = new URL(request.url).searchParams.get("papel");
    const { 0: cliente, 1: servidor } = new WebSocketPair();

    if (papel === "pc") {
      // Só um PC por sala: a conexão nova substitui as antigas.
      for (const antigo of this.ctx.getWebSockets("pc")) {
        try { antigo.close(4000, "Substituído por outra aba"); } catch {}
      }
    }

    this.ctx.acceptWebSocket(servidor, [papel]);

    if (papel === "pc") {
      this.enviar("celular", { tipo: "presenca", pc: true });
    } else {
      const pcOnline = this.abertos("pc").length > 0;
      this.enviarPara(servidor, { tipo: "presenca", pc: pcOnline });
      // Pede para o PC mandar o estado atual para quem acabou de chegar.
      if (pcOnline) this.enviar("pc", { tipo: "pedirEstado" });
    }

    return new Response(null, { status: 101, webSocket: cliente });
  }

  async webSocketMessage(ws, mensagem) {
    const papel = this.ctx.getTags(ws)[0];
    const tamanho = typeof mensagem === "string" ? new TextEncoder().encode(mensagem).length : mensagem.byteLength;
    if (typeof mensagem !== "string" || tamanho > (TAMANHO_MAXIMO[papel] ?? 0)) {
      return this.enviarPara(ws, { tipo: "erro", motivo: "mensagem inválida ou grande demais" });
    }

    let dados;
    try {
      dados = JSON.parse(mensagem);
    } catch {
      return this.enviarPara(ws, { tipo: "erro", motivo: "JSON inválido" });
    }
    if (!dados || typeof dados !== "object") return;
    if (dados.tipo === "ping") return this.enviarPara(ws, { tipo: "pong" });

    if (papel === "celular") {
      if (!TIPOS_DO_CELULAR.has(dados.tipo)) return;
      const valida = Object.hasOwn(ACOES, dados.acao) ? ACOES[dados.acao] : null;
      if (!valida || !valida(dados)) return;
      this.enviar("pc", dados);
    } else if (papel === "pc") {
      if (!TIPOS_DO_PC.has(dados.tipo)) return;
      this.enviar("celular", dados);
    }
  }

  async webSocketClose(ws, codigo, motivo) {
    try { ws.close(codigo, motivo); } catch {}
    this.aoSair(ws);
  }

  async webSocketError(ws) {
    this.aoSair(ws);
  }

  aoSair(ws) {
    const papel = this.ctx.getTags(ws)[0];
    if (papel === "pc" && this.abertos("pc", ws).length === 0) {
      this.enviar("celular", { tipo: "presenca", pc: false });
    }
  }

  abertos(tag, ignorar) {
    return this.ctx
      .getWebSockets(tag)
      .filter((s) => s !== ignorar && s.readyState === 1); // 1 = OPEN
  }

  enviar(tag, dados) {
    const texto = JSON.stringify(dados);
    for (const s of this.abertos(tag)) {
      try { s.send(texto); } catch {}
    }
  }

  enviarPara(ws, dados) {
    try { ws.send(JSON.stringify(dados)); } catch {}
  }
}
