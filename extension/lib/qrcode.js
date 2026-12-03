/*
 * Gerador de QR Code mínimo e local (Manifest V3 não permite código remoto).
 * Modo byte (UTF-8), correção de erro nível M, versões 1 a 10 (até 213 bytes),
 * o que sobra para uma URL com o código da sala.
 *
 * Uso:
 *   const qr = QR.gerar("https://exemplo.com");   // { tamanho, modulos: boolean[][], mascara, versao }
 *   elemento.innerHTML = QR.svg("https://exemplo.com", { borda: 4 });
 */
(function (global) {
  "use strict";

  // Tabelas da norma para o nível M (índice = versão).
  const ECC_POR_BLOCO = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  const NUM_BLOCOS = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
  const BITS_NIVEL_M = 0; // L=1, M=0, Q=3, H=2
  const VERSAO_MAX = 10;

  function bit(x, i) {
    return ((x >>> i) & 1) !== 0;
  }

  function modulosBrutos(ver) {
    let r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      const n = Math.floor(ver / 7) + 2;
      r -= (25 * n - 10) * n - 55;
      if (ver >= 7) r -= 36;
    }
    return r;
  }

  function codewordsDeDados(ver) {
    return Math.floor(modulosBrutos(ver) / 8) - ECC_POR_BLOCO[ver] * NUM_BLOCOS[ver];
  }

  // ---- Reed-Solomon sobre GF(256), polinômio 0x11D ----
  function mulGF(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }

  function divisorRS(grau) {
    const r = new Array(grau).fill(0);
    r[grau - 1] = 1;
    let raiz = 1;
    for (let i = 0; i < grau; i++) {
      for (let j = 0; j < r.length; j++) {
        r[j] = mulGF(r[j], raiz);
        if (j + 1 < r.length) r[j] ^= r[j + 1];
      }
      raiz = mulGF(raiz, 0x02);
    }
    return r;
  }

  function restoRS(dados, divisor) {
    const r = divisor.map(() => 0);
    for (const b of dados) {
      const fator = b ^ r.shift();
      r.push(0);
      divisor.forEach((coef, i) => (r[i] ^= mulGF(coef, fator)));
    }
    return r;
  }

  function adicionarEccEIntercalar(dados, ver) {
    const numBlocos = NUM_BLOCOS[ver];
    const eccLen = ECC_POR_BLOCO[ver];
    const total = Math.floor(modulosBrutos(ver) / 8);
    const numCurtos = numBlocos - (total % numBlocos);
    const lenCurto = Math.floor(total / numBlocos);
    const div = divisorRS(eccLen);
    const blocos = [];
    for (let i = 0, k = 0; i < numBlocos; i++) {
      const d = dados.slice(k, k + lenCurto - eccLen + (i < numCurtos ? 0 : 1));
      k += d.length;
      const ecc = restoRS(d, div);
      if (i < numCurtos) d.push(0);
      blocos.push(d.concat(ecc));
    }
    const r = [];
    for (let i = 0; i < blocos[0].length; i++) {
      blocos.forEach((bl, j) => {
        if (i !== lenCurto - eccLen || j >= numCurtos) r.push(bl[i]);
      });
    }
    return r;
  }

  // ---- Codificação dos dados ----
  function codificar(bytes) {
    let ver = 1;
    for (; ver <= VERSAO_MAX; ver++) {
      const bitsContagem = ver <= 9 ? 8 : 16;
      if (4 + bitsContagem + bytes.length * 8 <= codewordsDeDados(ver) * 8) break;
    }
    if (ver > VERSAO_MAX) throw new Error("Texto grande demais para o QR code");

    const bits = [];
    const anexar = (valor, n) => {
      for (let i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1);
    };
    anexar(0b0100, 4); // modo byte
    anexar(bytes.length, ver <= 9 ? 8 : 16);
    for (const b of bytes) anexar(b, 8);

    const capacidade = codewordsDeDados(ver) * 8;
    anexar(0, Math.min(4, capacidade - bits.length));
    anexar(0, (8 - (bits.length % 8)) % 8);
    for (let pad = 0xec; bits.length < capacidade; pad ^= 0xec ^ 0x11) anexar(pad, 8);

    const dados = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dados.push(b);
    }
    return { ver, dados };
  }

  // ---- Montagem da matriz ----
  function Matriz(ver) {
    this.ver = ver;
    this.tamanho = ver * 4 + 17;
    this.m = [];
    this.funcao = [];
    for (let i = 0; i < this.tamanho; i++) {
      this.m.push(new Array(this.tamanho).fill(false));
      this.funcao.push(new Array(this.tamanho).fill(false));
    }
  }

  Matriz.prototype.fixo = function (x, y, escuro) {
    this.m[y][x] = escuro;
    this.funcao[y][x] = true;
  };

  Matriz.prototype.posicoesAlinhamento = function () {
    if (this.ver === 1) return [];
    const n = Math.floor(this.ver / 7) + 2;
    const passo = Math.ceil((this.ver * 4 + 4) / (n * 2 - 2)) * 2;
    const r = [6];
    for (let p = this.tamanho - 7; r.length < n; p -= passo) r.splice(1, 0, p);
    return r;
  };

  Matriz.prototype.desenharPadroes = function () {
    const t = this.tamanho;
    for (let i = 0; i < t; i++) {
      this.fixo(6, i, i % 2 === 0);
      this.fixo(i, 6, i % 2 === 0);
    }
    const localizador = (x, y) => {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && xx < t && yy >= 0 && yy < t) this.fixo(xx, yy, d !== 2 && d !== 4);
        }
      }
    };
    localizador(3, 3);
    localizador(t - 4, 3);
    localizador(3, t - 4);

    const pos = this.posicoesAlinhamento();
    const n = pos.length;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            this.fixo(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
          }
        }
      }
    }

    this.desenharFormato(0); // reserva a área; o valor real vem depois
    this.desenharVersao();
  };

  Matriz.prototype.desenharFormato = function (mascara) {
    const dados = (BITS_NIVEL_M << 3) | mascara;
    let rem = dados;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((dados << 10) | rem) ^ 0x5412;
    const t = this.tamanho;

    for (let i = 0; i <= 5; i++) this.fixo(8, i, bit(bits, i));
    this.fixo(8, 7, bit(bits, 6));
    this.fixo(8, 8, bit(bits, 7));
    this.fixo(7, 8, bit(bits, 8));
    for (let i = 9; i < 15; i++) this.fixo(14 - i, 8, bit(bits, i));

    for (let i = 0; i < 8; i++) this.fixo(t - 1 - i, 8, bit(bits, i));
    for (let i = 8; i < 15; i++) this.fixo(8, t - 15 + i, bit(bits, i));
    this.fixo(8, t - 8, true); // módulo escuro fixo
  };

  Matriz.prototype.desenharVersao = function () {
    if (this.ver < 7) return;
    let rem = this.ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (this.ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const cor = bit(bits, i);
      const a = this.tamanho - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.fixo(a, b, cor);
      this.fixo(b, a, cor);
    }
  };

  Matriz.prototype.desenharCodewords = function (dados) {
    const t = this.tamanho;
    let i = 0;
    for (let dir = t - 1; dir >= 1; dir -= 2) {
      if (dir === 6) dir = 5;
      for (let v = 0; v < t; v++) {
        for (let j = 0; j < 2; j++) {
          const x = dir - j;
          const subindo = ((dir + 1) & 2) === 0;
          const y = subindo ? t - 1 - v : v;
          if (!this.funcao[y][x] && i < dados.length * 8) {
            this.m[y][x] = bit(dados[i >>> 3], 7 - (i & 7));
            i++;
          }
        }
      }
    }
  };

  const MASCARAS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x, y) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];

  Matriz.prototype.aplicarMascara = function (k) {
    const f = MASCARAS[k];
    for (let y = 0; y < this.tamanho; y++) {
      for (let x = 0; x < this.tamanho; x++) {
        if (!this.funcao[y][x] && f(x, y)) this.m[y][x] = !this.m[y][x];
      }
    }
  };

  Matriz.prototype.penalidade = function () {
    const t = this.tamanho;
    const m = this.m;
    let total = 0;

    const addHistorico = (len, h) => {
      if (h[0] === 0) len += t;
      h.pop();
      h.unshift(len);
    };
    const contarPadroes = (h) => {
      const n = h[1];
      const nucleo = n > 0 && h[2] === n && h[3] === n * 3 && h[4] === n && h[5] === n;
      return (nucleo && h[0] >= n * 4 && h[6] >= n ? 1 : 0) + (nucleo && h[6] >= n * 4 && h[0] >= n ? 1 : 0);
    };
    const terminar = (cor, len, h) => {
      if (cor) {
        addHistorico(len, h);
        len = 0;
      }
      len += t;
      addHistorico(len, h);
      return contarPadroes(h);
    };
    const linha = (get) => {
      let cor = false, run = 0;
      const h = [0, 0, 0, 0, 0, 0, 0];
      for (let i = 0; i < t; i++) {
        if (get(i) === cor) {
          run++;
          if (run === 5) total += 3;
          else if (run > 5) total++;
        } else {
          addHistorico(run, h);
          if (!cor) total += contarPadroes(h) * 40;
          cor = get(i);
          run = 1;
        }
      }
      total += terminar(cor, run, h) * 40;
    };

    for (let y = 0; y < t; y++) linha((x) => m[y][x]);
    for (let x = 0; x < t; x++) linha((y) => m[y][x]);

    for (let y = 0; y < t - 1; y++) {
      for (let x = 0; x < t - 1; x++) {
        const c = m[y][x];
        if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) total += 3;
      }
    }

    let escuros = 0;
    for (const row of m) for (const c of row) if (c) escuros++;
    const area = t * t;
    const k = Math.ceil(Math.abs(escuros * 20 - area * 10) / area) - 1;
    total += k * 10;
    return total;
  };

  function gerar(texto, opcoes) {
    const forcarMascara = opcoes && Number.isInteger(opcoes.mascara) ? opcoes.mascara : -1;
    const bytes = Array.from(new TextEncoder().encode(texto));
    const { ver, dados } = codificar(bytes);
    const codewords = adicionarEccEIntercalar(dados, ver);

    const mat = new Matriz(ver);
    mat.desenharPadroes();
    mat.desenharCodewords(codewords);

    let mascara = forcarMascara;
    if (mascara < 0) {
      let menor = Infinity;
      for (let k = 0; k < 8; k++) {
        mat.aplicarMascara(k);
        mat.desenharFormato(k);
        const p = mat.penalidade();
        if (p < menor) {
          menor = p;
          mascara = k;
        }
        mat.aplicarMascara(k); // desfaz (XOR)
      }
    }
    mat.aplicarMascara(mascara);
    mat.desenharFormato(mascara);

    return { versao: ver, mascara, tamanho: mat.tamanho, modulos: mat.m };
  }

  function svg(texto, opcoes) {
    const borda = (opcoes && opcoes.borda) ?? 4;
    const qr = gerar(texto, opcoes);
    const lado = qr.tamanho + borda * 2;
    let caminho = "";
    for (let y = 0; y < qr.tamanho; y++) {
      for (let x = 0; x < qr.tamanho; x++) {
        if (qr.modulos[y][x]) caminho += `M${x + borda},${y + borda}h1v1h-1z`;
      }
    }
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" shape-rendering="crispEdges">` +
      `<rect width="100%" height="100%" fill="#fff"/>` +
      `<path d="${caminho}" fill="#000"/></svg>`
    );
  }

  global.QR = { gerar, svg };
})(typeof globalThis !== "undefined" ? globalThis : this);
