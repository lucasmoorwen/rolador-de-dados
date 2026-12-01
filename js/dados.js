/*
 * dados.js — MOTOR DE DADOS
 * -------------------------------------------------------------
 * Só regras de rolagem: não mexe na tela (HTML).
 * Funciona no navegador (window.Dados) e no Node (require), e por
 * isso os testes rodam sem abrir navegador.
 */
(function (raiz) {
  'use strict';

  // ===========================================================
  // 1. GERADOR DE NÚMEROS ALEATÓRIOS
  // ===========================================================

  // Sorteia um inteiro de 1 a n com crypto.getRandomValues, sem viés.
  // Por que "sem viés"? 2^32 não é divisível por n (ex.: 6). Se usássemos
  // só "x % n", as primeiras faces sairiam um pouquinho mais. Por isso
  // descartamos os x que caem na "sobra" final e sorteamos de novo.
  function sortearCripto(n) {
    const limite = Math.floor(0x100000000 / n) * n;
    const buf = new Uint32Array(1);
    let x;
    do {
      raiz.crypto.getRandomValues(buf);
      x = buf[0];
    } while (x >= limite);
    return (x % n) + 1;
  }

  let sortear = sortearCripto;

  // Nos testes trocamos o gerador por uma sequência conhecida.
  function definirGerador(fn) { sortear = fn || sortearCripto; }

  // Limites de segurança (evitam travar o celular com "9999d9999")
  const MAX_QTD = 100;
  const MAX_LADOS = 1000;
  const MAX_EXPLOSOES = 50;

  // ===========================================================
  // 2. RPG: FÓRMULAS (ex.: "2d6+1d4+3", "4d6kh3", "2d20kl1", "4dF")
  // ===========================================================

  // Cada termo: sinal, e depois "NdX[kh|klK]" ou um número solto.
  const RE_TERMO = /([+-])?\s*(?:(\d*)\s*d\s*(\d+|%|f)(?:\s*(kh|kl)\s*(\d+))?|(\d+))/giy;

  function interpretarFormula(texto) {
    const limpo = String(texto || '').trim().toLowerCase();
    if (!limpo) throw new Error('Fórmula vazia');
    const termos = [];
    RE_TERMO.lastIndex = 0;
    let pos = 0;
    while (pos < limpo.length) {
      // pula espaços
      if (/\s/.test(limpo[pos])) { pos++; continue; }
      RE_TERMO.lastIndex = pos;
      const m = RE_TERMO.exec(limpo);
      if (!m) throw new Error('Não entendi a fórmula perto de "' + limpo.slice(pos) + '"');
      if (termos.length > 0 && !m[1]) throw new Error('Falta "+" ou "-" antes de "' + m[0].trim() + '"');
      const sinal = m[1] === '-' ? -1 : 1;
      if (m[6] !== undefined) {
        termos.push({ tipo: 'num', sinal, valor: parseInt(m[6], 10) });
      } else {
        const qtd = m[2] === '' || m[2] === undefined ? 1 : parseInt(m[2], 10);
        let lados = m[3];
        if (lados === '%') lados = 100;
        else if (lados === 'f') lados = 'F';
        else lados = parseInt(lados, 10);
        if (qtd < 1 || qtd > MAX_QTD) throw new Error('Quantidade de dados deve ser de 1 a ' + MAX_QTD);
        if (lados !== 'F' && (lados < 2 || lados > MAX_LADOS)) throw new Error('Dados devem ter de 2 a ' + MAX_LADOS + ' lados');
        const termo = { tipo: 'dados', sinal, qtd, lados };
        if (m[4]) {
          const k = parseInt(m[5], 10);
          if (k < 1 || k > qtd) throw new Error('Manter ' + k + ' de ' + qtd + ' dados não faz sentido');
          termo.manter = { modo: m[4], qtd: k };
        }
        termos.push(termo);
      }
      pos = RE_TERMO.lastIndex;
    }
    return termos;
  }

  function rolarFace(lados) {
    if (lados === 'F') return sortear(3) - 2; // -1, 0, +1
    return sortear(lados);
  }

  function nomeTermo(t) {
    if (t.tipo === 'num') return String(t.valor);
    let s = (t.qtd === 1 ? '1' : t.qtd) + 'd' + (t.lados === 'F' ? 'F' : t.lados);
    if (t.manter) s += t.manter.modo + t.manter.qtd;
    return s;
  }

  function faceFate(v) { return v > 0 ? '+' : v < 0 ? '−' : '0'; }

  /*
   * rolarFormula("1d20+5", { modo: 'vantagem' | 'desvantagem' | 'normal' })
   * Com vantagem/desvantagem, todo termo "1d20" vira "2d20kh1"/"2d20kl1".
   * Retorna { formula, total, partes, critico, falhaCritica, detalhe }.
   */
  function rolarFormula(texto, opcoes) {
    const modo = (opcoes && opcoes.modo) || 'normal';
    const termos = interpretarFormula(texto);
    let total = 0;
    let critico = false;
    let falhaCritica = false;

    const partes = termos.map(function (t0) {
      const t = Object.assign({}, t0);
      if (t.tipo === 'num') {
        total += t.sinal * t.valor;
        return t;
      }
      if (modo !== 'normal' && t.lados === 20 && t.qtd === 1 && !t.manter) {
        t.qtd = 2;
        t.manter = { modo: modo === 'vantagem' ? 'kh' : 'kl', qtd: 1 };
      }
      const valores = [];
      for (let i = 0; i < t.qtd; i++) valores.push(rolarFace(t.lados));

      // marca quais dados contam (mantidos)
      let mantidos = valores.map(function () { return true; });
      if (t.manter) {
        const ordem = valores.map(function (v, i) { return { v, i }; })
          .sort(function (a, b) { return t.manter.modo === 'kh' ? b.v - a.v : a.v - b.v; });
        mantidos = valores.map(function () { return false; });
        for (let k = 0; k < t.manter.qtd; k++) mantidos[ordem[k].i] = true;
      }
      const rolagens = valores.map(function (v, i) { return { valor: v, mantido: mantidos[i] }; });
      const subtotal = rolagens.reduce(function (s, r) { return s + (r.mantido ? r.valor : 0); }, 0);
      total += t.sinal * subtotal;

      // Crítico / falha só fazem sentido quando o resultado é UM d20
      const contados = rolagens.filter(function (r) { return r.mantido; });
      if (t.lados === 20 && contados.length === 1) {
        if (contados[0].valor === 20) critico = true;
        if (contados[0].valor === 1) falhaCritica = true;
      }
      t.rolagens = rolagens;
      t.subtotal = subtotal;
      t.nome = nomeTermo(t);
      return t;
    });

    return {
      tipo: 'formula',
      formula: termos.map(function (t, i) { return (i === 0 ? (t.sinal < 0 ? '-' : '') : (t.sinal < 0 ? ' - ' : ' + ')) + nomeTermo(t); }).join(''),
      modo,
      total,
      partes,
      critico,
      falhaCritica,
      detalhe: detalharPartes(partes) + ' = ' + total
    };
  }

  // Texto legível: "2d20kh1 [17, 4✗] + 3"
  function detalharPartes(partes) {
    return partes.map(function (p, i) {
      const sinal = i === 0 ? (p.sinal < 0 ? '−' : '') : (p.sinal < 0 ? ' − ' : ' + ');
      if (p.tipo === 'num') return sinal + p.valor;
      const vals = p.rolagens.map(function (r) {
        const v = p.lados === 'F' ? faceFate(r.valor) : r.valor;
        return r.mantido ? String(v) : v + '✗';
      }).join(', ');
      return sinal + p.nome + ' [' + vals + ']';
    }).join('');
  }

  // ===========================================================
  // 3. PARADA DE DADOS (conta sucessos)
  // ===========================================================
  /*
   * rolarParada({ qtd, lados, alvo, explodeEm, unsCancelam, glitch })
   *  - alvo: valor mínimo para ser sucesso (ex.: 8 em Chronicles)
   *  - explodeEm: a partir desse valor rola um dado extra (ex.: 10)
   *  - unsCancelam: cada 1 tira um sucesso (Vampiro clássico)
   *  - glitch: regra do Shadowrun (mais da metade dos dados em 1)
   */
  function rolarParada(op) {
    const qtd = op.qtd, lados = op.lados, alvo = op.alvo;
    if (!(qtd >= 1 && qtd <= MAX_QTD)) throw new Error('Quantidade de dados deve ser de 1 a ' + MAX_QTD);
    if (!(lados >= 2 && lados <= MAX_LADOS)) throw new Error('Lados inválidos');
    if (!(alvo >= 1 && alvo <= lados)) throw new Error('O alvo deve estar entre 1 e ' + lados);
    const explodeEm = op.explodeEm && op.explodeEm > 1 && op.explodeEm <= lados ? op.explodeEm : null;

    const rolagens = [];
    let fila = qtd;
    let extras = 0;
    while (fila > 0) {
      fila--;
      const v = sortear(lados);
      const extra = rolagens.length >= qtd;
      rolagens.push({ valor: v, sucesso: v >= alvo, extra });
      if (explodeEm && v >= explodeEm && extras < MAX_EXPLOSOES) { fila++; extras++; }
    }
    const brutos = rolagens.filter(function (r) { return r.sucesso; }).length;
    // Só os dados originais contam como "1" para cancelar/glitch
    const uns = rolagens.filter(function (r) { return !r.extra && r.valor === 1; }).length;

    let sucessos = brutos;
    let estado = sucessos > 0 ? 'sucesso' : 'falha';
    if (op.unsCancelam) {
      sucessos = Math.max(0, brutos - uns);
      if (brutos === 0 && uns > 0) estado = 'desastre';
      else estado = sucessos > 0 ? 'sucesso' : 'falha';
    }
    if (op.glitch && uns > qtd / 2) {
      estado = sucessos === 0 ? 'glitch-critico' : 'glitch';
    }
    return {
      tipo: 'parada',
      qtd, lados, alvo, explodeEm,
      rolagens, sucessos, uns, estado,
      total: sucessos,
      detalhe: rolagens.map(function (r) { return (r.sucesso ? r.valor + '✔' : String(r.valor)) + (r.extra ? '↻' : ''); }).join(', ')
    };
  }

  // ===========================================================
  // 4. DADO EXPLOSIVO (Savage Worlds): no valor máximo, rola de novo e soma
  // ===========================================================
  function rolarExplosivo(lados) {
    const valores = [];
    let v;
    do {
      v = sortear(lados);
      valores.push(v);
    } while (v === lados && valores.length <= MAX_EXPLOSOES);
    return { valores, soma: valores.reduce(function (a, b) { return a + b; }, 0) };
  }

  /*
   * rolarSavage({ lados, bonus, selvagem })
   * Dado de característica + (opcional) dado selvagem d6, fica o maior.
   * Sucesso com 4+, cada 4 acima é uma "ampliação" (raise).
   * Falha crítica: os dois dados com 1 natural (apenas com dado selvagem).
   */
  function rolarSavage(op) {
    const bonus = op.bonus || 0;
    const tracoD = rolarExplosivo(op.lados);
    const selv = op.selvagem ? rolarExplosivo(6) : null;
    const usaSelvagem = selv && selv.soma > tracoD.soma;
    const base = usaSelvagem ? selv.soma : tracoD.soma;
    const total = base + bonus;
    const falhaCritica = !!selv && tracoD.valores[0] === 1 && selv.valores[0] === 1;
    const ampliacoes = total >= 4 ? Math.floor((total - 4) / 4) : 0;
    let estado = falhaCritica ? 'falha-critica' : total >= 4 ? 'sucesso' : 'falha';
    const fmt = function (r) { return r.valores.join('+') + (r.valores.length > 1 ? ' 💥' : ''); };
    let detalhe = 'd' + op.lados + ' [' + fmt(tracoD) + ']';
    if (selv) detalhe += ' | selvagem d6 [' + fmt(selv) + ']' + (usaSelvagem ? ' ← usado' : '');
    if (bonus) detalhe += (bonus > 0 ? ' + ' : ' − ') + Math.abs(bonus);
    detalhe += ' = ' + total;
    return { tipo: 'savage', traco: tracoD, selvagem: selv, usaSelvagem, total, ampliacoes, estado, detalhe };
  }

  // ===========================================================
  // 5. FATE / FUDGE: 4dF + bônus, com a "escada" de adjetivos
  // ===========================================================
  const ESCADA_FATE = {
    8: 'Lendário', 7: 'Épico', 6: 'Fantástico', 5: 'Excepcional', 4: 'Ótimo',
    3: 'Bom', 2: 'Razoável', 1: 'Regular', 0: 'Medíocre', '-1': 'Ruim', '-2': 'Terrível'
  };
  function nomeEscada(n) {
    if (n > 8) return 'Além de Lendário';
    if (n < -2) return 'Abaixo de Terrível';
    return ESCADA_FATE[n];
  }
  function rolarFate(bonus, qtd) {
    bonus = bonus || 0;
    qtd = qtd || 4;
    const faces = [];
    for (let i = 0; i < qtd; i++) faces.push(sortear(3) - 2);
    const soma = faces.reduce(function (a, b) { return a + b; }, 0);
    const total = soma + bonus;
    return {
      tipo: 'fate', faces, soma, bonus, total,
      escada: nomeEscada(total),
      detalhe: qtd + 'dF [' + faces.map(faceFate).join(' ') + ']' + (bonus ? (bonus > 0 ? ' + ' : ' − ') + Math.abs(bonus) : '') + ' = ' + (total > 0 ? '+' : '') + total + ' (' + nomeEscada(total) + ')'
    };
  }

  // ===========================================================
  // 6. DADOS DE SÍMBOLOS (estilo Genesys / Star Wars FFG)
  // Letras: s = sucesso, a = vantagem, t = triunfo,
  //         f = falha,   h = ameaça,   d = desespero, '' = branco
  // ===========================================================
  const DADOS_SIMBOLOS = {
    impulso:     { nome: 'Impulso',     lados: 6,  faces: ['', '', 's', 'sa', 'aa', 'a'] },
    habilidade:  { nome: 'Habilidade',  lados: 8,  faces: ['', 's', 's', 'ss', 'a', 'a', 'sa', 'aa'] },
    proficiencia:{ nome: 'Proficiência',lados: 12, faces: ['', 's', 's', 'ss', 'ss', 'a', 'sa', 'sa', 'sa', 'aa', 'aa', 't'] },
    reves:       { nome: 'Revés',       lados: 6,  faces: ['', '', 'f', 'f', 'h', 'h'] },
    dificuldade: { nome: 'Dificuldade', lados: 8,  faces: ['', 'f', 'ff', 'h', 'h', 'h', 'hh', 'fh'] },
    desafio:     { nome: 'Desafio',     lados: 12, faces: ['', 'f', 'f', 'ff', 'ff', 'h', 'h', 'fh', 'fh', 'hh', 'hh', 'd'] }
  };

  function rolarSimbolos(qtds) {
    const faces = [];
    const cont = { s: 0, a: 0, t: 0, f: 0, h: 0, d: 0 };
    Object.keys(DADOS_SIMBOLOS).forEach(function (tipo) {
      const n = qtds[tipo] || 0;
      for (let i = 0; i < n; i++) {
        const face = DADOS_SIMBOLOS[tipo].faces[sortear(DADOS_SIMBOLOS[tipo].lados) - 1];
        faces.push({ tipo, face });
        for (const c of face) cont[c]++;
      }
    });
    if (faces.length === 0) throw new Error('Escolha pelo menos um dado');
    // Triunfo também conta como sucesso; desespero também conta como falha.
    const sucessoLiq = (cont.s + cont.t) - (cont.f + cont.d);
    const vantagemLiq = cont.a - cont.h;
    return {
      tipo: 'simbolos', faces, contagem: cont,
      sucessoLiq, vantagemLiq,
      triunfos: cont.t, desesperos: cont.d,
      estado: sucessoLiq > 0 ? 'sucesso' : 'falha',
      total: sucessoLiq
    };
  }

  // ===========================================================
  // 7. MAGIC: moeda, dado planar, contadores
  // ===========================================================
  function jogarMoeda() {
    const r = sortear(2) === 1 ? 'Cara' : 'Coroa';
    return { tipo: 'moeda', resultado: r, detalhe: r };
  }

  // Dado planar: 1 face Planeswalk, 1 face Caos, 4 faces em branco
  function rolarPlanar() {
    const v = sortear(6);
    const resultado = v === 1 ? 'Planeswalk' : v === 2 ? 'Caos' : 'Em branco';
    return { tipo: 'planar', valor: v, resultado, detalhe: resultado };
  }

  // Regra 704.5q: +1/+1 e -1/-1 na mesma criatura se anulam em pares.
  function anularContadores(mais, menos) {
    const n = Math.min(mais, menos);
    return { mais: mais - n, menos: menos - n };
  }

  // ===========================================================
  // 8. DADOS PERSONALIZADOS
  // ===========================================================
  function rolarPersonalizado(faces, qtd) {
    if (!Array.isArray(faces) || faces.length < 2) throw new Error('O dado precisa de pelo menos 2 faces');
    qtd = qtd || 1;
    if (qtd < 1 || qtd > MAX_QTD) throw new Error('Quantidade inválida');
    const resultados = [];
    for (let i = 0; i < qtd; i++) resultados.push(faces[sortear(faces.length) - 1]);
    // Se todas as faces forem números, soma.
    const numericas = faces.every(function (f) { return /^-?\d+$/.test(String(f).trim()); });
    const total = numericas ? resultados.reduce(function (s, f) { return s + parseInt(f, 10); }, 0) : null;
    return { tipo: 'personalizado', resultados, total, detalhe: resultados.join(', ') + (total !== null && qtd > 1 ? ' = ' + total : '') };
  }

  // ===========================================================
  const Dados = {
    definirGerador,
    interpretarFormula,
    rolarFormula,
    rolarParada,
    rolarExplosivo,
    rolarSavage,
    rolarFate,
    nomeEscada,
    DADOS_SIMBOLOS,
    rolarSimbolos,
    jogarMoeda,
    rolarPlanar,
    anularContadores,
    rolarPersonalizado,
    LIMITES: { MAX_QTD, MAX_LADOS }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Dados;
  else raiz.Dados = Dados;
})(typeof globalThis !== 'undefined' ? globalThis : this);
