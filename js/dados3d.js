/*
 * dados3d.js — DADOS 3D (motor próprio, sem bibliotecas)
 * -------------------------------------------------------------
 * Desenha poliedros num <canvas> 2D: gira cada ponto em 3D, projeta
 * na tela com perspectiva e pinta só as faces viradas para a câmera.
 *
 * IMPORTANTE: o sorteio NÃO acontece aqui. Quem sorteia é o js/dados.js
 * (crypto, sem viés). Este arquivo só anima o dado até parar com a face
 * sorteada virada para você.
 *
 * Uso:
 *   const palco = Dados3D.criar(canvas);
 *   palco.rolar([{ tipo: 'd20', resultado: '17' }], { cor: '#2353C0' }).then(...)
 */
(function (raiz) {
  'use strict';

  const PHI = (1 + Math.sqrt(5)) / 2; // proporção áurea (aparece no d12 e no d20)

  // ===========================================================
  // 1. Vetores 3D: [x, y, z]
  // ===========================================================
  const V = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: a => Math.hypot(a[0], a[1], a[2]),
    norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
    media: lista => V.mul(lista.reduce(V.add, [0, 0, 0]), 1 / lista.length)
  };

  // ===========================================================
  // 2. Quatérnios: [w, x, y, z] — o jeito mais estável de guardar
  //    e "misturar" rotações 3D (sem o travamento dos ângulos de Euler)
  // ===========================================================
  const Q = {
    mul: (a, b) => [
      a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
      a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
      a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
      a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]
    ],
    eixo: (e, ang) => {
      const n = V.norm(e), s = Math.sin(ang / 2);
      return [Math.cos(ang / 2), n[0] * s, n[1] * s, n[2] * s];
    },
    // gira o vetor v pelo quatérnio q
    girar: (q, v) => {
      const u = [q[1], q[2], q[3]];
      const uv = V.cross(u, v);
      const uuv = V.cross(u, uv);
      return V.add(v, V.mul(V.add(V.mul(uv, q[0]), uuv), 2));
    },
    // caminho mais curto entre duas rotações (t de 0 a 1)
    slerp: (a, b, t) => {
      let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
      if (d < 0) { b = b.map(x => -x); d = -d; }
      if (d > 0.9995) {
        const r = a.map((x, i) => x + (b[i] - x) * t);
        const l = Math.hypot(...r);
        return r.map(x => x / l);
      }
      const th = Math.acos(d), s = Math.sin(th);
      const ka = Math.sin((1 - t) * th) / s, kb = Math.sin(t * th) / s;
      return a.map((x, i) => x * ka + b[i] * kb);
    },
    // rotação que leva os eixos (r, u, n) do dado para (x, y, z) da tela
    deLinhas: (r, u, n) => {
      const m = [r, u, n];
      const tr = m[0][0] + m[1][1] + m[2][2];
      let w, x, y, z, s;
      if (tr > 0) {
        s = 0.5 / Math.sqrt(tr + 1); w = 0.25 / s;
        x = (m[2][1] - m[1][2]) * s; y = (m[0][2] - m[2][0]) * s; z = (m[1][0] - m[0][1]) * s;
      } else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
        s = 2 * Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]);
        w = (m[2][1] - m[1][2]) / s; x = 0.25 * s; y = (m[0][1] + m[1][0]) / s; z = (m[0][2] + m[2][0]) / s;
      } else if (m[1][1] > m[2][2]) {
        s = 2 * Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]);
        w = (m[0][2] - m[2][0]) / s; x = (m[0][1] + m[1][0]) / s; y = 0.25 * s; z = (m[1][2] + m[2][1]) / s;
      } else {
        s = 2 * Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]);
        w = (m[1][0] - m[0][1]) / s; x = (m[0][2] + m[2][0]) / s; y = (m[1][2] + m[2][1]) / s; z = 0.25 * s;
      }
      return [w, x, y, z];
    },
    // rotação aleatória uniforme (só visual, por isso Math.random)
    aleatorio: () => {
      const u1 = Math.random(), u2 = Math.random() * 2 * Math.PI, u3 = Math.random() * 2 * Math.PI;
      const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
      return [a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3)];
    }
  };

  // ===========================================================
  // 3. Sólidos: vértices de cada dado
  // ===========================================================
  function verticesDe(tipo) {
    const S = [1, -1];
    const out = [];
    switch (tipo) {
      case 'd4': return [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
      case 'd6':
        S.forEach(x => S.forEach(y => S.forEach(z => out.push([x, y, z]))));
        return out;
      case 'd8': return [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      case 'd10': {
        // Trapezoedro pentagonal: dois "polos" e um anel de 10 pontos em zigue-zague.
        // A altura h dos polos é calculada para cada face (pipa) ficar plana.
        const c = Math.cos(Math.PI / 5), z0 = 0.105, h = z0 * (1 + c) / (1 - c);
        out.push([0, 0, h], [0, 0, -h]);
        for (let k = 0; k < 10; k++) {
          const a = k * Math.PI / 5;
          out.push([Math.cos(a), Math.sin(a), k % 2 === 0 ? z0 : -z0]);
        }
        return out;
      }
      case 'd12': {
        S.forEach(x => S.forEach(y => S.forEach(z => out.push([x, y, z]))));
        const a = 1 / PHI, b = PHI;
        S.forEach(s1 => S.forEach(s2 => { out.push([0, s1 * a, s2 * b], [s1 * a, s2 * b, 0], [s1 * b, 0, s2 * a]); }));
        return out;
      }
      case 'd20':
        S.forEach(s1 => S.forEach(s2 => { out.push([0, s1, s2 * PHI], [s1, s2 * PHI, 0], [s1 * PHI, 0, s2]); }));
        return out;
    }
    throw new Error('Dado 3D desconhecido: ' + tipo);
  }

  // Acha as faces sozinho: um plano que passa por 3 vértices é FACE
  // quando todos os outros vértices ficam do mesmo lado dele.
  // (É lento para muitos pontos, mas aqui são no máximo 20 — instantâneo.)
  function facesDe(vs) {
    const faces = [];
    const n = vs.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
      let nor = V.cross(V.sub(vs[j], vs[i]), V.sub(vs[k], vs[i]));
      if (V.len(nor) < 1e-9) continue;
      nor = V.norm(nor);
      let d = V.dot(nor, vs[i]);
      let acima = 0, abaixo = 0;
      vs.forEach(v => { const s = V.dot(nor, v) - d; if (s > 1e-6) acima++; else if (s < -1e-6) abaixo++; });
      if (acima && abaixo) continue;
      if (acima) { nor = V.mul(nor, -1); d = -d; } // normal sempre para fora
      if (faces.some(f => V.dot(f.normal, nor) > 1 - 1e-6)) continue;
      const idx = [];
      vs.forEach((v, m) => { if (Math.abs(V.dot(nor, v) - d) < 1e-4) idx.push(m); });
      const centro = V.media(idx.map(m => vs[m]));
      const e1 = V.norm(V.sub(vs[idx[0]], centro));
      const e2 = V.cross(nor, e1);
      const ang = m => { const w = V.sub(vs[m], centro); return Math.atan2(V.dot(w, e2), V.dot(w, e1)); };
      idx.sort((p, q) => ang(p) - ang(q)); // anti-horário visto de fora
      faces.push({ normal: nor, idx, centro });
    }
    return faces;
  }

  // Numeração como nos dados reais: faces opostas somam n + 1.
  function numerar(faces) {
    const n = faces.length;
    const valor = new Array(n);
    if (n === 4) { faces.forEach((f, i) => { valor[i] = i + 1; }); return valor; }
    const livres = faces.map((f, i) => i);
    let k = 1;
    while (livres.length) {
      const i = livres.shift();
      let oposta = livres[0], menor = 2;
      livres.forEach(j => { const d = V.dot(faces[i].normal, faces[j].normal); if (d < menor) { menor = d; oposta = j; } });
      livres.splice(livres.indexOf(oposta), 1);
      valor[i] = k; valor[oposta] = n + 1 - k; k++;
    }
    return valor;
  }

  // Tamanho visual e tamanho do número em cada dado (ajustados olhando os prints)
  // inclinacao/guinada: quanto o dado parado fica "deitado" para mostrar as laterais
  // (o d4 e o d6 parados de frente pareceriam um triângulo e um quadrado chapados)
  const AJUSTE = {
    d4:  { escala: 1.15, fonte: 1.05, inclinacao: 0.8,  guinada: 0.3 },
    d6:  { escala: 1.12, fonte: 1.05, inclinacao: 0.5,  guinada: 0.35 },
    d8:  { escala: 1.12, fonte: 1.05, inclinacao: 0.35, guinada: 0.15 },
    d10: { escala: 1.08, fonte: 0.95, inclinacao: 0.3,  guinada: 0 },
    d12: { escala: 1.08, fonte: 0.95, inclinacao: 0.3,  guinada: 0 },
    d20: { escala: 1.1,  fonte: 1.1,  inclinacao: 0.3,  guinada: 0 }
  };

  const cacheSolidos = {};
  function solido(tipo) {
    if (cacheSolidos[tipo]) return cacheSolidos[tipo];
    let vs = verticesDe(tipo);
    const R = Math.max(...vs.map(V.len));
    vs = vs.map(v => V.mul(v, AJUSTE[tipo].escala / R)); // todos do mesmo "tamanho"
    const faces = facesDe(vs);
    faces.forEach(f => {
      const pts = f.idx.map(m => vs[m]);
      // "cima" do número: no d6 aponta para o meio de uma aresta (número reto);
      // no d10, para o polo; nos outros, para um vértice.
      let alvo;
      if (tipo === 'd6') alvo = V.mul(V.add(pts[0], pts[1]), 0.5);
      else if (tipo === 'd10') alvo = pts.reduce((a, b) => (V.len(V.sub(b, f.centro)) > V.len(V.sub(a, f.centro)) ? b : a));
      else alvo = pts[0];
      let u = V.sub(alvo, f.centro);
      u = V.norm(V.sub(u, V.mul(f.normal, V.dot(u, f.normal))));
      f.cima = u;
      f.direita = V.cross(u, f.normal);
      // raio do maior círculo que cabe na face (limita o tamanho do número)
      f.inraio = Math.min(...pts.map((p, i) => {
        const e = V.norm(V.sub(pts[(i + 1) % pts.length], p));
        const w = V.sub(f.centro, p);
        return V.len(V.sub(w, V.mul(e, V.dot(w, e))));
      }));
      // no d10 o número fica um pouco deslocado para a parte larga da pipa
      if (tipo === 'd10') f.centroTexto = V.add(f.centro, V.mul(u, -f.inraio * 0.15));
      else f.centroTexto = f.centro;
    });
    const valores = numerar(faces);
    cacheSolidos[tipo] = { tipo, vertices: vs, faces, valores };
    return cacheSolidos[tipo];
  }

  // ===========================================================
  // 4. Cores e luz
  // ===========================================================
  const LUZ = V.norm([-0.35, 0.6, 0.75]);

  function hexParaRgb(hex) {
    const h = hex.replace('#', '');
    return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16));
  }
  function luminancia(rgb) {
    const c = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function estiloDe(cor) {
    const rgb = hexParaRgb(cor);
    const claro = luminancia(rgb) > 0.4;
    return {
      rgb,
      texto: claro ? '#161A20' : '#FFFFFF',
      borda: claro ? 'rgba(22,26,32,.35)' : 'rgba(0,0,0,.28)'
    };
  }
  function sombrear(rgb, luz) {
    const k = 0.62 + 0.38 * luz;          // luz difusa
    const brilho = Math.pow(luz, 12) * 0.28; // reflexo
    const c = rgb.map(v => Math.round(Math.min(255, v * k + (255 - v * k) * brilho)));
    return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
  }

  // ===========================================================
  // 5. Desenho de um dado
  // ===========================================================
  const DIST_CAMERA = 5; // quanto menor, mais "perspectiva"

  // destaque: 0 = rolando, 1 = parado (números das outras faces esmaecem)
  function desenharDado(ctx, d, q, cx, cy, tam, estilo, alpha, destaque) {
    const s = d.solido;
    const P = v => { const k = tam * DIST_CAMERA / (DIST_CAMERA - v[2]); return [cx + v[0] * k, cy - v[1] * k]; };
    const pts = s.vertices.map(v => P(Q.girar(q, v)));
    const camera = [0, 0, DIST_CAMERA];

    const visiveis = s.faces.map((f, i) => ({ f, i, n: Q.girar(q, f.normal), c: Q.girar(q, f.centro) }))
      .filter(o => V.dot(o.n, V.sub(camera, o.c)) > 0)
      .sort((a, b) => a.c[2] - b.c[2]);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, tam * 0.025);
    visiveis.forEach(o => {
      ctx.beginPath();
      o.f.idx.forEach((m, k) => (k ? ctx.lineTo(pts[m][0], pts[m][1]) : ctx.moveTo(pts[m][0], pts[m][1])));
      ctx.closePath();
      ctx.fillStyle = sombrear(estilo.rgb, Math.max(0, V.dot(o.n, LUZ)));
      ctx.fill();
      ctx.strokeStyle = estilo.borda;
      ctx.stroke();

      // Número: desenhado "colado" na face com uma transformação afim
      const rot = d.rotulos[s.valores[o.i] - 1];
      const texto = (rot === '6' || rot === '9') && s.faces.length > 6 ? rot + '.' : rot; // 6. e 9. não se confundem
      const k = o.f.inraio * AJUSTE[s.tipo].fonte * (texto.length >= 2 ? 0.78 : 1);
      const c = Q.girar(q, o.f.centroTexto);
      const p0 = P(c);
      const pr = P(V.add(c, V.mul(Q.girar(q, o.f.direita), k)));
      const pu = P(V.add(c, V.mul(Q.girar(q, o.f.cima), k)));
      ctx.save();
      ctx.transform((pr[0] - p0[0]) / 100, (pr[1] - p0[1]) / 100, -(pu[0] - p0[0]) / 100, -(pu[1] - p0[1]) / 100, p0[0], p0[1]);
      ctx.font = '800 100px system-ui, "Segoe UI", Roboto, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = estilo.texto;
      if (o.i !== d.indiceFace) ctx.globalAlpha = alpha * (1 - 0.5 * destaque);
      ctx.fillText(texto, 0, 6);
      ctx.restore();
    });
    ctx.restore();
  }

  // ===========================================================
  // 6. Palco: anima vários dados juntos
  // ===========================================================
  const facilitar = t => 1 - Math.pow(1 - t, 3); // desacelera no fim

  function rotulosPadrao(n) { return Array.from({ length: n }, (_, i) => String(i + 1)); }

  // Rotação final: face do resultado para a câmera, número em pé,
  // com um leve giro aleatório para não parecer "carimbado".
  function rotacaoFinal(s, indiceFace) {
    const f = s.faces[indiceFace];
    const alinhar = Q.deLinhas(f.direita, f.cima, f.normal);
    const aj = AJUSTE[s.tipo];
    const giro = Q.eixo([0, 0, 1], (Math.random() - 0.5) * 0.5);
    const guinada = Q.eixo([0, 1, 0], aj.guinada * (Math.random() < 0.5 ? -1 : 1));
    // vemos o dado um pouco de cima (inclinação no eixo x)
    return Q.mul(Q.eixo([1, 0, 0], -aj.inclinacao), Q.mul(guinada, Q.mul(giro, alinhar)));
  }

  function criar(canvas) {
    const ctx = canvas.getContext('2d');
    let cena = [];
    let inicio = 0, raf = 0, aoTerminar = null;
    let cor = '#2353C0';

    function medir() {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(raiz.devicePixelRatio || 1, 2);
      const W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      return { W, H };
    }

    // Escolhe colunas x linhas que deixam os dados maiores
    function grade(n, W, H) {
      let melhor = { cols: 1, rows: n, cel: 0 };
      for (let cols = 1; cols <= n; cols++) {
        const rows = Math.ceil(n / cols);
        const cel = Math.min(W / cols, H / rows);
        if (cel > melhor.cel) melhor = { cols, rows, cel };
      }
      return melhor;
    }

    function quadro(agora) {
      const { W, H } = medir();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (!cena.length) return true;
      const g = grade(cena.length, W, H);
      const tam = Math.min(g.cel * 0.34, H * 0.3);
      const estilo = estiloDe(cor);
      const offX = (W - g.cols * g.cel) / 2 + g.cel / 2;
      const offY = (H - g.rows * g.cel) / 2 + g.cel / 2;
      let terminou = true;

      cena.forEach((d, i) => {
        const t = d.dur <= 0 ? 1 : Math.min(1, Math.max(0, (agora - inicio - d.atraso) / d.dur));
        if (t < 1) terminou = false;
        const e = facilitar(t);
        // gira "sobrando" no começo e perde força até parar exatamente no resultado
        const q = Q.mul(Q.eixo(d.eixo, (1 - e) * d.voltas * 2 * Math.PI), Q.slerp(d.q0, d.qT, e));
        const col = i % g.cols, lin = Math.floor(i / g.cols);
        // na última linha, centraliza os que sobraram
        const naLinha = lin === g.rows - 1 ? cena.length - lin * g.cols : g.cols;
        const ajusteX = (g.cols - naLinha) * g.cel / 2;
        const cx = offX + col * g.cel + ajusteX + (1 - e) * d.dx * g.cel;
        const cyBase = offY + lin * g.cel + tam * 0.1;
        const pulo = Math.abs(Math.sin(t * Math.PI * 2.5)) * Math.pow(1 - t, 2) * g.cel * 0.35;
        // sombra no "chão"
        ctx.save();
        ctx.globalAlpha = (d.apagado ? 0.35 : 1) * (0.16 - 0.08 * Math.min(1, pulo / (g.cel * 0.2)));
        ctx.fillStyle = '#161A20';
        ctx.beginPath();
        ctx.ellipse(cx, cyBase + tam * 1.05, tam * 0.95, tam * 0.22, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        const destaque = Math.max(0, Math.min(1, (t - 0.85) / 0.15)); // esmaece no finalzinho
        desenharDado(ctx, d, q, cx, cyBase - pulo, tam, estilo, d.apagado ? 0.35 : 1, destaque);
        d.qAtual = q;
      });
      return terminou;
    }

    function laco(agora) {
      const fim = quadro(agora);
      if (fim) {
        raf = 0;
        if (aoTerminar) { const f = aoTerminar; aoTerminar = null; f(); }
      } else {
        raf = raiz.requestAnimationFrame(laco);
      }
    }

    /*
     * lista: [{ tipo: 'd6', resultado: '4', rotulos?: [...], apagado?: bool }]
     * opcoes: { cor: '#hex', duracao: ms (0 = sem animação) }
     */
    function rolar(lista, opcoes) {
      opcoes = opcoes || {};
      if (opcoes.cor) cor = opcoes.cor;
      const semMovimento = raiz.matchMedia && raiz.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const dur = semMovimento ? 0 : (opcoes.duracao !== undefined ? opcoes.duracao : 1100);
      cena = lista.map((item, i) => {
        const s = solido(item.tipo);
        const rotulos = item.rotulos || rotulosPadrao(s.faces.length);
        const valorDaFace = rotulos.indexOf(String(item.resultado)) + 1;
        if (valorDaFace < 1) throw new Error('Resultado "' + item.resultado + '" não existe no ' + item.tipo);
        const indiceFace = s.valores.indexOf(valorDaFace);
        return {
          solido: s, rotulos, resultado: String(item.resultado), apagado: !!item.apagado, indiceFace,
          q0: Q.aleatorio(), qT: rotacaoFinal(s, indiceFace),
          eixo: V.norm([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]),
          voltas: 1.2 + Math.random() * 1.3,
          dx: (Math.random() - 0.5) * 0.6,
          atraso: dur ? i * 70 : 0,
          dur: dur ? dur + Math.random() * 250 : 0
        };
      });
      if (raf) raiz.cancelAnimationFrame(raf);
      if (aoTerminar) { const f = aoTerminar; aoTerminar = null; f(); } // rolagem anterior foi interrompida
      return new Promise(resolve => {
        aoTerminar = resolve;
        inicio = raiz.performance.now();
        raf = raiz.requestAnimationFrame(laco);
      });
    }

    function limpar() {
      cena = [];
      if (raf) { raiz.cancelAnimationFrame(raf); raf = 0; }
      quadro(0);
      // quem estava esperando a rolagem terminar não pode ficar esperando para sempre
      if (aoTerminar) { const f = aoTerminar; aoTerminar = null; f(); }
    }

    // Redesenha parado quando a tela muda de tamanho
    if (raiz.ResizeObserver) new raiz.ResizeObserver(() => { if (!raf) quadro(Infinity); }).observe(canvas);

    // Para os testes: qual face está mais virada para a câmera em cada dado
    function facesFrontais() {
      return cena.map(d => {
        let melhor = -2, rot = null;
        d.solido.faces.forEach((f, i) => {
          const z = Q.girar(d.qAtual || d.qT, f.normal)[2];
          if (z > melhor) { melhor = z; rot = d.rotulos[d.solido.valores[i] - 1]; }
        });
        return rot;
      });
    }

    return { rolar, limpar, facesFrontais, definirCor: c => { cor = c; if (!raf) quadro(Infinity); } };
  }

  // Quais dados existem em 3D
  const TIPOS = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];

  // Converte um resultado de d100 em dois d10 (dezenas + unidades), como na mesa
  function percentil(valor, apagado) {
    const uni = valor % 10;
    const dez = ((valor - uni) % 100) / 10; // 100 → "00" + "0"
    return [
      { tipo: 'd10', rotulos: ['00', '10', '20', '30', '40', '50', '60', '70', '80', '90'], resultado: String(dez * 10).padStart(2, '0'), apagado },
      { tipo: 'd10', rotulos: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], resultado: String(uni), apagado }
    ];
  }

  const Dados3D = { criar, TIPOS, percentil, _solido: solido };
  if (typeof module !== 'undefined' && module.exports) module.exports = Dados3D;
  else raiz.Dados3D = Dados3D;
})(typeof globalThis !== 'undefined' ? globalThis : this);
