import { DurableObject } from "cloudflare:workers";

// Código da sala: UUID gerado por crypto.randomUUID() (ou algo parecido, 16–64 caracteres seguros).
const FORMATO_SALA = /^[A-Za-z0-9-]{16,64}$/;
const PAPEIS = new Set(["pc", "celular"]);
// Tamanho máximo por mensagem: o PC manda listas (resultados da busca, fila), então tem mais espaço.
const TAMANHO_MAXIMO = { celular: 4096, pc: 32768 };
const TIPOS_DO_CELULAR = new Set(["cmd"]);
const TIPOS_DO_PC = new Set(["estado", "resultados", "fila", "revogado"]);
const ID_VIDEO = /^[A-Za-z0-9_-]{11}$/;

const MAX_PRESENCA = 10; // PCs consultados por vez na lista do celular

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
  curtir: () => true,
  pularAnuncio: () => true,
};

// ---------- código curto de pareamento ----------
// Sem 0/O, 1/I/L e 5/S para ninguém confundir ao digitar no celular.
const ALFABETO_CODIGO = "ABCDEFGHJKMNPQRTUVWXYZ2346789";
const TAMANHO_CODIGO = 7;
const VALIDADE_CODIGO_MS = 10 * 60 * 1000; // 10 minutos
const LIMITE_RESGATE = { tentativas: 10, janelaMs: 60 * 1000 }; // por IP, por minuto
const LIMITE_CRIACAO = { tentativas: 20, janelaMs: 60 * 1000 };
const FORMATO_CODIGO = new RegExp(`^[${ALFABETO_CODIGO}]{${TAMANHO_CODIGO}}$`);

function gerarCodigoCurto() {
  // Amostragem por rejeição: todos os caracteres com a mesma chance.
  const limite = 256 - (256 % ALFABETO_CODIGO.length);
  let codigo = "";
  while (codigo.length < TAMANHO_CODIGO) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < limite && codigo.length < TAMANHO_CODIGO) codigo += ALFABETO_CODIGO[b % ALFABETO_CODIGO.length];
    }
  }
  return codigo;
}

function normalizarCodigo(texto) {
  return String(texto || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function json(dados, status, origem) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { "Content-Type": "application/json", ...cabecalhosCors(origem) },
  });
}

async function dentroDoLimite(env, chave, limite) {
  const stub = env.PAREAMENTO.get(env.PAREAMENTO.idFromName(chave));
  return stub.contar(limite.tentativas, limite.janelaMs);
}

async function lerJson(request) {
  if (Number(request.headers.get("Content-Length") || 0) > 1024) return null;
  try {
    return await request.json();
  } catch {
    return null;
  }
}

// POST /parear/criar  { sala }   -> { codigo, expiraEm }   (chamado pela extensão)
// POST /parear/usar   { codigo } -> { sala }               (chamado pelo celular; vale uma vez)
async function rotaPareamento(acao, request, env, origem) {
  const ip = request.headers.get("CF-Connecting-IP") || "sem-ip";
  const corpo = await lerJson(request);
  if (!corpo) return json({ erro: "Pedido inválido" }, 400, origem);

  if (acao === "criar") {
    if (!FORMATO_SALA.test(corpo.sala || "")) return json({ erro: "Sala inválida" }, 400, origem);
    if (!(await dentroDoLimite(env, "criar:" + ip, LIMITE_CRIACAO))) {
      return json({ erro: "Muitos pedidos. Espere um minuto." }, 429, origem);
    }
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      const codigo = gerarCodigoCurto();
      const stub = env.PAREAMENTO.get(env.PAREAMENTO.idFromName("codigo:" + codigo));
      const expiraEm = await stub.guardar(corpo.sala, VALIDADE_CODIGO_MS);
      if (expiraEm) return json({ codigo, expiraEm }, 200, origem);
    }
    return json({ erro: "Tente de novo" }, 503, origem);
  }

  if (acao === "usar") {
    if (!(await dentroDoLimite(env, "usar:" + ip, LIMITE_RESGATE))) {
      return json({ erro: "Muitas tentativas. Espere um minuto e tente de novo." }, 429, origem);
    }
    const codigo = normalizarCodigo(corpo.codigo);
    if (!FORMATO_CODIGO.test(codigo)) return json({ erro: "Código inválido ou expirado" }, 404, origem);
    const stub = env.PAREAMENTO.get(env.PAREAMENTO.idFromName("codigo:" + codigo));
    const sala = await stub.resgatar();
    if (!sala) return json({ erro: "Código inválido ou expirado" }, 404, origem);
    return json({ sala }, 200, origem);
  }

  return json({ erro: "Não encontrado" }, 404, origem);
}

function cabecalhosCors(origem) {
  return {
    "Access-Control-Allow-Origin": origem || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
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

    if (partes.length === 2 && partes[0] === "parear") {
      if (request.method !== "POST") return json({ erro: "Use POST" }, 405, origem);
      if (!origemPermitida(origem, env)) return json({ erro: "Origem não permitida" }, 403, origem);
      return rotaPareamento(partes[1], request, env, origem);
    }

    // Lista "Meus PCs" do celular: diz quais salas têm um PC conectado agora.
    // POST para os códigos das salas não irem na URL (e nos logs).
    if (partes.length === 1 && partes[0] === "presenca") {
      if (request.method !== "POST") return json({ erro: "Use POST" }, 405, origem);
      if (!origemPermitida(origem, env)) return json({ erro: "Origem não permitida" }, 403, origem);
      let corpo;
      try {
        corpo = await request.json();
      } catch {
        return json({ erro: "JSON inválido" }, 400, origem);
      }
      const salas = Array.isArray(corpo?.salas)
        ? [...new Set(corpo.salas.filter((s) => typeof s === "string" && FORMATO_SALA.test(s)))].slice(0, MAX_PRESENCA)
        : [];
      const online = {};
      await Promise.all(
        salas.map(async (s) => {
          try {
            online[s] = await env.SALA.get(env.SALA.idFromName(s)).pcOnline();
          } catch {
            online[s] = false;
          }
        })
      );
      return json({ online }, 200, origem);
    }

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
      // O PC só manda atualizações quando tem celular olhando (economiza a cota do plano grátis:
      // sem mensagens, o Durable Object hiberna e não conta tempo).
      this.enviarPara(servidor, { tipo: "celulares", n: this.abertos("celular").length });
    } else {
      const pcOnline = this.abertos("pc").length > 0;
      this.enviarPara(servidor, { tipo: "presenca", pc: pcOnline });
      if (pcOnline) {
        this.enviar("pc", { tipo: "celulares", n: this.abertos("celular").length });
        // Pede para o PC mandar o estado atual para quem acabou de chegar.
        this.enviar("pc", { tipo: "pedirEstado" });
      }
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
    } else if (papel === "celular") {
      this.enviar("pc", { tipo: "celulares", n: this.abertos("celular", ws).length });
    }
  }

  // RPC usado pela rota /presenca.
  pcOnline() {
    return this.abertos("pc").length > 0;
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

// Um objeto por código curto ("codigo:K7M4QXA") e um por IP no limitador ("usar:1.2.3.4").
// Tudo apaga sozinho com um alarme quando vence.
export class Pareamento extends DurableObject {
  // Guarda a sala deste código. Retorna a data de validade, ou null se o código já está em uso.
  async guardar(sala, validadeMs) {
    const atual = await this.ctx.storage.get("expira");
    if (atual && atual > Date.now()) return null;
    const expira = Date.now() + validadeMs;
    await this.ctx.storage.put({ sala, expira });
    await this.ctx.storage.setAlarm(expira);
    return expira;
  }

  // Devolve a sala uma única vez (o código morre ao ser usado).
  async resgatar() {
    const dados = await this.ctx.storage.get(["sala", "expira"]);
    const sala = dados.get("sala");
    const expira = dados.get("expira");
    if (!sala) return null;
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
    return expira > Date.now() ? sala : null;
  }

  // Limitador: conta pedidos numa janela de tempo. Retorna false se passou do limite.
  async contar(limite, janelaMs) {
    const agora = Date.now();
    let janela = await this.ctx.storage.get("janela");
    if (!janela || agora - janela.inicio >= janelaMs) janela = { inicio: agora, n: 0 };
    janela.n++;
    await this.ctx.storage.put("janela", janela);
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(janela.inicio + janelaMs);
    return janela.n <= limite;
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}
