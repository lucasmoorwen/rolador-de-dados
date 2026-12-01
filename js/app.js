/*
 * app.js — INTERFACE
 * -------------------------------------------------------------
 * Liga os botões da tela ao motor (js/dados.js) e cuida do histórico.
 *
 * Organização:
 *   1. Utilidades (armazenamento, aviso, confirmação)
 *   2. Preferências (o que o app lembra entre uma visita e outra)
 *   3. Componentes genéricos (abas, seletor − valor +, caixa de resultado)
 *   4. Histórico
 *   5. Uma seção por aba: RPG, Magic, Parada, Narrativos, Meus dados
 */
(function () {
  'use strict';

  const VERSAO = 'v0.8';
  const CHAVE_HIST = 'rolador.historico.v1';
  const CHAVE_PREF = 'rolador.preferencias.v1';
  const CHAVE_MEUS = 'rolador.meusdados.v1';
  const MAX_HIST = 200;

  const $ = (sel, raiz) => (raiz || document).querySelector(sel);
  const $$ = (sel, raiz) => Array.from((raiz || document).querySelectorAll(sel));

  const NOMES_ABA = { rpg: 'RPG', magic: 'Magic', parada: 'Parada', narrativo: 'Narrativos', meus: 'Meus dados' };

  // ===========================================================
  // 1. UTILIDADES
  // ===========================================================

  // Em aba anônima o localStorage pode falhar: o app funciona, só não guarda.
  const armazem = {
    ler(chave, padrao) {
      try {
        const v = localStorage.getItem(chave);
        return v ? JSON.parse(v) : padrao;
      } catch (e) { return padrao; }
    },
    gravar(chave, valor) {
      try { localStorage.setItem(chave, JSON.stringify(valor)); } catch (e) { /* sem espaço ou bloqueado */ }
    }
  };

  let timerAviso;
  function avisar(msg) {
    const el = $('#aviso');
    el.textContent = msg;
    el.classList.add('visivel');
    clearTimeout(timerAviso);
    timerAviso = setTimeout(() => el.classList.remove('visivel'), 1800);
  }

  // Janela de confirmação. Uso: if (await confirmar({...})) { ... }
  function confirmar({ titulo, texto, ok }) {
    const dlg = $('#dlg-confirmar');
    $('#dlg-titulo').textContent = titulo;
    $('#dlg-texto').textContent = texto;
    $('#dlg-ok').textContent = ok || 'Confirmar';
    dlg.returnValue = '';
    dlg.showModal();
    return new Promise(resolve => {
      dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
    });
  }

  const sinal = n => (n >= 0 ? '+' : '−') + Math.abs(n);       // +3 / −2
  const plural = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);

  // ===========================================================
  // 2. PREFERÊNCIAS
  // ===========================================================
  const PADRAO = {
    aba: 'rpg',
    rpg: { qtd: 1, bonus: 0, modo: 'normal', dados3d: true },
    magic: { vidaInicial: 20, vida: 20, veneno: 0, lealdade: 3, mais: 0, menos: 0 },
    parada: { preset: 'cofd', qtd: 5, lados: 10, alvo: 8, explode: true, cancela: false, glitch: false,
              savLados: 6, savBonus: 0, savSelvagem: true },
    narr: { fateBonus: 0, simb: { habilidade: 2, proficiencia: 0, impulso: 0, dificuldade: 2, desafio: 0, reves: 0 } },
    meus: { qtd: 1 }
  };

  // Junta o salvo com o padrão. Se uma versão nova criar um campo, ele
  // vem do padrão; se o salvo tiver um tipo errado, também.
  function mesclar(padrao, salvo) {
    const out = {};
    Object.keys(padrao).forEach(k => {
      const p = padrao[k];
      const s = salvo ? salvo[k] : undefined;
      if (p && typeof p === 'object') out[k] = mesclar(p, s && typeof s === 'object' ? s : {});
      else out[k] = (s === undefined || typeof s !== typeof p) ? p : s;
    });
    return out;
  }

  const pref = mesclar(PADRAO, armazem.ler(CHAVE_PREF, {}));
  function salvarPref() { armazem.gravar(CHAVE_PREF, pref); }

  // ===========================================================
  // 3a. ABAS
  // ===========================================================
  function trocarAba(aba, focar) {
    if (!NOMES_ABA[aba]) aba = 'rpg';
    pref.aba = aba;
    salvarPref();
    document.body.dataset.aba = aba;
    $$('.aba').forEach(b => {
      const ativa = b.dataset.aba === aba;
      b.setAttribute('aria-selected', String(ativa));
      b.tabIndex = ativa ? 0 : -1;
      if (ativa && focar) b.focus();
    });
    $$('.painel').forEach(p => { p.hidden = p.id !== 'painel-' + aba; });
    const cor = getComputedStyle(document.body).getPropertyValue('--cor-aba').trim();
    const meta = $('meta[name="theme-color"]');
    if (meta && cor) meta.setAttribute('content', cor);
  }

  function iniciarAbas() {
    $$('.aba').forEach(b => b.addEventListener('click', () => trocarAba(b.dataset.aba)));
    // Setas do teclado trocam de aba (padrão de acessibilidade para tablist)
    $('.abas').addEventListener('keydown', e => {
      const abas = $$('.aba');
      const i = abas.findIndex(b => b.dataset.aba === pref.aba);
      let novo = null;
      if (e.key === 'ArrowRight') novo = (i + 1) % abas.length;
      if (e.key === 'ArrowLeft') novo = (i - 1 + abas.length) % abas.length;
      if (e.key === 'Home') novo = 0;
      if (e.key === 'End') novo = abas.length - 1;
      if (novo !== null) { e.preventDefault(); trocarAba(abas[novo].dataset.aba, true); }
    });
  }

  // ===========================================================
  // 3b. SELETOR GENÉRICO (− valor +)
  // No HTML: <div data-seletor="nome"> com botões data-passo e um <output>.
  // Aqui: SELETORES[nome] = { min, max, ler(), gravar(v), fmt(v) }
  // min/max podem ser funções (ex.: o alvo da parada depende do dado).
  // ===========================================================
  const SELETORES = {};
  const valorDe = x => (typeof x === 'function' ? x() : x);

  function desenharSeletores() {
    $$('[data-seletor]').forEach(el => {
      const c = SELETORES[el.dataset.seletor];
      if (!c) return;
      const v = c.ler();
      $('output', el).textContent = c.fmt ? c.fmt(v) : String(v);
      // desliga − ou + quando chegou no limite
      $$('[data-passo]', el).forEach(b => {
        const passo = Number(b.dataset.passo);
        b.disabled = passo < 0 ? v <= valorDe(c.min) : v >= valorDe(c.max);
      });
    });
  }

  function iniciarSeletores() {
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-seletor] [data-passo]');
      if (!b) return;
      const c = SELETORES[b.closest('[data-seletor]').dataset.seletor];
      if (!c) return;
      const v = Math.min(valorDe(c.max), Math.max(valorDe(c.min), c.ler() + Number(b.dataset.passo)));
      c.gravar(v);
      salvarPref();
      desenharTudo();
    });
  }

  // HTML de um seletor (usado nas listas montadas pelo JavaScript)
  function htmlSeletor(nome, rotulo) {
    return '<div class="seletor-ctrl" role="group" aria-label="' + rotulo + '" data-seletor="' + nome + '">' +
      '<button class="btn-neutro" data-passo="-1" aria-label="Menos um: ' + rotulo + '">−</button>' +
      '<output class="seletor-valor">0</output>' +
      '<button class="btn-neutro" data-passo="1" aria-label="Mais um: ' + rotulo + '">+</button></div>';
  }

  // Grupo de chips de escolha única (role="radio")
  function marcarChips(seletor, atributo, valor) {
    $$(seletor + ' .chip').forEach(c => c.setAttribute('aria-checked', String(c.dataset[atributo] === String(valor))));
  }

  // ===========================================================
  // 3c. CAIXA DE RESULTADO (igual em todas as abas)
  // r = { titulo, numero, numeroTexto?, detalhe?, faces?, selo?, estadoSelo? }
  // faces = [{ texto, classe?, dado?, rotulo? }]
  // ===========================================================
  function mostrarResultado(painel, r) {
    $('.res-titulo', painel).textContent = r.titulo;
    const num = $('.res-numero', painel);
    num.textContent = r.numero;
    num.classList.toggle('texto', !!r.numeroTexto);
    $('.res-detalhe', painel).textContent = r.detalhe || ' ';

    const faces = $('.res-faces', painel);
    if (faces) {
      faces.textContent = '';
      faces.hidden = !(r.faces && r.faces.length);
      (r.faces || []).forEach(f => {
        const li = document.createElement('li');
        li.className = 'face ' + (f.classe || '');
        li.textContent = f.texto;
        if (f.dado) li.dataset.dado = f.dado;
        if (f.rotulo) { li.title = f.rotulo; li.setAttribute('aria-label', f.rotulo); }
        faces.appendChild(li);
      });
    }

    const selo = $('.res-selo', painel);
    selo.hidden = !r.selo;
    if (r.selo) {
      selo.textContent = r.selo;
      selo.dataset.estado = r.estadoSelo || 'destaque';
    }
    const btnLimpar = $('.btn-limpar-res', painel);
    if (btnLimpar) btnLimpar.hidden = false;
    // reinicia a animação
    painel.classList.remove('rolou');
    void painel.offsetWidth;
    painel.classList.add('rolou');
    garantirVisivel(painel);
  }

  // Se o botão de rolar estava lá embaixo, a caixa de resultado pode estar
  // fora da tela. Nesse caso, rola a página até ela (só nesse caso, para
  // não ficar "pulando" quando já dá para ver o resultado).
  function garantirVisivel(painel) {
    const r = painel.getBoundingClientRect();
    const abas = $('.abas').getBoundingClientRect();
    const topoLivre = abas.top < 10 ? abas.bottom : 0;                   // PC: abas fixas no topo
    const baseLivre = abas.top > 10 ? abas.top : window.innerHeight;     // celular: abas no rodapé
    const visivel = r.top >= topoLivre && r.top + Math.min(r.height, 160) <= baseLivre;
    if (visivel) return;
    const suave = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    painel.scrollIntoView({ behavior: suave ? 'smooth' : 'auto', block: 'start' });
  }

  // Volta a caixa ao estado inicial. NÃO mexe no histórico.
  function limparResultado(painel) {
    $('.res-titulo', painel).textContent = painel.dataset.tituloInicial || '';
    const num = $('.res-numero', painel);
    num.textContent = '–';
    num.classList.remove('texto');
    $('.res-detalhe', painel).textContent = ' ';
    $('.res-selo', painel).hidden = true;
    const faces = $('.res-faces', painel);
    if (faces) { faces.textContent = ''; faces.hidden = true; }
    painel.classList.remove('rolou');
    $$('.btn-repetir, .btn-limpar-res', painel).forEach(b => { b.hidden = true; });
  }

  // Limpezas extras de cada caixa (ex.: o RPG também apaga os dados 3D)
  const AO_LIMPAR = {};

  function iniciarCaixasResultado() {
    $$('.resultado').forEach(painel => {
      const btn = $('.btn-limpar-res', painel);
      if (!btn) return;
      btn.addEventListener('click', () => {
        limparResultado(painel);
        if (AO_LIMPAR[painel.id]) AO_LIMPAR[painel.id]();
        // o botão some; devolvemos o foco para a aba ativa
        const aba = $('.aba[aria-selected="true"]');
        if (aba) aba.focus();
      });
    });
  }

  // ===========================================================
  // 4. HISTÓRICO
  // item = { quando (ISO), aba, titulo, detalhe, total, estado }
  // ===========================================================
  let historico = armazem.ler(CHAVE_HIST, []);
  if (!Array.isArray(historico)) historico = [];

  function registrar(item) {
    item.quando = new Date().toISOString();
    historico.unshift(item);
    if (historico.length > MAX_HIST) historico.length = MAX_HIST;
    armazem.gravar(CHAVE_HIST, historico);
    desenharHistorico();
  }

  function horaCurta(iso) {
    return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function desenharHistorico() {
    const lista = $('#hist-lista');
    lista.textContent = '';
    const frag = document.createDocumentFragment();
    historico.forEach(h => {
      const li = document.createElement('li');
      li.className = 'hist-item';
      li.dataset.aba = h.aba;
      if (h.estado) li.dataset.estado = h.estado;

      const topo = document.createElement('div');
      topo.className = 'hist-topo';
      const hora = document.createElement('span');
      hora.className = 'hist-hora';
      hora.textContent = horaCurta(h.quando) + ' · ';
      const tit = document.createElement('span');
      tit.className = 'hist-titulo';
      tit.textContent = h.titulo;
      topo.append(hora, tit);

      const det = document.createElement('div');
      det.className = 'hist-detalhe';
      det.textContent = h.detalhe;

      const tot = document.createElement('div');
      tot.className = 'hist-total';
      tot.textContent = h.total;

      li.append(topo, tot, det);
      frag.appendChild(li);
    });
    lista.appendChild(frag);
    $('#hist-vazio').hidden = historico.length > 0;
    $('#hist-qtd').textContent = historico.length ? '(' + historico.length + ')' : '';
    ['#hist-copiar', '#hist-baixar', '#hist-limpar'].forEach(s => { $(s).disabled = historico.length === 0; });
  }

  // Texto do histórico (mais antigo primeiro, como um diário de sessão)
  function historicoComoTexto() {
    const linhas = historico.slice().reverse().map(h => {
      const d = new Date(h.quando);
      const data = d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR');
      return data + ' | ' + (NOMES_ABA[h.aba] || h.aba) + ' | ' + h.titulo + ' | ' + h.detalhe + ' | Resultado: ' + h.total;
    });
    return 'Histórico — Rolador de Dados\n' + linhas.join('\n') + '\n';
  }

  async function copiarHistorico() {
    const texto = historicoComoTexto();
    try {
      await navigator.clipboard.writeText(texto);
    } catch (e) {
      // Plano B para navegadores sem permissão de área de transferência
      const ta = document.createElement('textarea');
      ta.value = texto;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e2) { avisar('Não consegui copiar'); ta.remove(); return; }
      ta.remove();
    }
    avisar('Histórico copiado!');
  }

  function baixarHistorico() {
    // O ﻿ (BOM) faz o Bloco de Notas do Windows mostrar os acentos certos
    const blob = new Blob(['﻿' + historicoComoTexto()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const hoje = new Date();
    const p = n => String(n).padStart(2, '0');
    a.href = url;
    a.download = 'historico-dados_' + hoje.getFullYear() + '-' + p(hoje.getMonth() + 1) + '-' + p(hoje.getDate()) + '_' + p(hoje.getHours()) + 'h' + p(hoje.getMinutes()) + '.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    avisar('Arquivo baixado');
  }

  function iniciarHistorico() {
    $('#hist-copiar').addEventListener('click', copiarHistorico);
    $('#hist-baixar').addEventListener('click', baixarHistorico);
    $('#hist-limpar').addEventListener('click', async () => {
      const ok = await confirmar({
        titulo: 'Limpar o histórico?',
        texto: 'Todas as rolagens salvas neste aparelho serão apagadas. Isso não pode ser desfeito.',
        ok: 'Limpar tudo'
      });
      if (!ok) return;
      historico = [];
      armazem.gravar(CHAVE_HIST, historico);
      desenharHistorico();
      avisar('Histórico limpo');
    });
    desenharHistorico();
  }

  // ===========================================================
  // 5a. ABA RPG
  // ===========================================================
  let ultimaRolagemRpg = null; // para o botão "Repetir"
  let palco3d = null;          // dados 3D (js/dados3d.js), só na aba RPG
  let rolagemAtual = 0;        // número da rolagem; evita mostrar um resultado "atrasado"
  const MAX_DADOS_3D = 12;

  // Converte o resultado do motor na lista de dados 3D.
  // Devolve null quando não dá para mostrar em 3D (dF, d3, muitos dados...).
  function listaPara3D(r) {
    const lista = [];
    let possivel = true;
    r.partes.forEach(p => {
      if (p.tipo !== 'dados') return;
      p.rolagens.forEach(x => {
        if (p.lados === 100) lista.push(...Dados3D.percentil(x.valor, !x.mantido));
        else if (Dados3D.TIPOS.includes('d' + p.lados)) lista.push({ tipo: 'd' + p.lados, resultado: x.valor, apagado: !x.mantido });
        else possivel = false;
      });
    });
    return possivel && lista.length && lista.length <= MAX_DADOS_3D ? lista : null;
  }

  SELETORES['rpg-qtd'] = { min: 1, max: 20, ler: () => pref.rpg.qtd, gravar: v => { pref.rpg.qtd = v; } };
  SELETORES['rpg-bonus'] = { min: -20, max: 30, ler: () => pref.rpg.bonus, gravar: v => { pref.rpg.bonus = v; }, fmt: sinal };

  function desenharRpg() {
    const r = pref.rpg;
    const b3d = $('#rpg-3d');
    b3d.setAttribute('aria-pressed', String(r.dados3d));
    b3d.textContent = r.dados3d ? '🎲 3D ligado' : '3D desligado';
    marcarChips('#rpg-modo', 'modo', r.modo);
    $$('#rpg-bonus-rapido .chip').forEach(c => c.setAttribute('aria-pressed', String(Number(c.dataset.bonus) === r.bonus)));
    $('#rpg-dica-modo').hidden = r.modo === 'normal';
  }

  function rolarRpg(formula, modo) {
    const r = Dados.rolarFormula(formula, { modo });
    // O modo só faz efeito se houver um "1d20" na fórmula
    const usouModo = modo !== 'normal' && r.partes.some(p => p.manter && p.lados === 20 && p.qtd === 2);
    const titulo = r.formula + (usouModo ? ' (' + modo + ')' : '');
    let selo = null, estadoSelo = null, estado = null;
    if (r.critico) { selo = '★ CRÍTICO! 20 natural'; estadoSelo = 'sucesso'; estado = 'sucesso'; }
    else if (r.falhaCritica) { selo = '✖ FALHA CRÍTICA — 1 natural'; estadoSelo = 'perigo'; estado = 'perigo'; }
    const painel = $('#res-rpg');
    const final = { titulo, numero: r.total, detalhe: r.detalhe, selo, estadoSelo };
    const item = { aba: 'rpg', titulo, detalhe: r.detalhe, total: r.total, estado };
    $('#rpg-repetir').hidden = false;
    ultimaRolagemRpg = { formula, modo };

    const id = ++rolagemAtual;
    const lista = pref.rpg.dados3d && palco3d ? listaPara3D(r) : null;
    const canvas = $('#rpg-palco');
    if (!lista) {
      canvas.hidden = true;
      mostrarResultado(painel, final);
      registrar(item);
      return r;
    }
    // Com 3D: os dados rolam e o total só aparece quando eles param
    canvas.hidden = false;
    mostrarResultado(painel, { titulo, numero: '…', detalhe: 'rolando…' });
    palco3d.rolar(lista, { cor: getComputedStyle(document.documentElement).getPropertyValue('--cor-rpg').trim() })
      .then(() => {
        registrar(item); // entra no histórico mesmo se foi interrompida por outra rolagem
        if (id === rolagemAtual) mostrarResultado(painel, final);
      });
    return r;
  }

  function iniciarRpg() {
    $$('#rpg-dados .btn-dado').forEach(b => b.addEventListener('click', () => {
      const { qtd, bonus } = pref.rpg;
      const formula = qtd + 'd' + b.dataset.lados + (bonus ? (bonus > 0 ? '+' : '-') + Math.abs(bonus) : '');
      rolarRpg(formula, pref.rpg.modo);
    }));

    $$('#rpg-modo .chip').forEach(c => c.addEventListener('click', () => {
      pref.rpg.modo = c.dataset.modo;
      salvarPref(); desenharTudo();
    }));

    $$('#rpg-bonus-rapido .chip').forEach(c => c.addEventListener('click', () => {
      pref.rpg.bonus = Number(c.dataset.bonus);
      salvarPref(); desenharTudo();
    }));

    $('#rpg-form').addEventListener('submit', e => {
      e.preventDefault();
      const campo = $('#rpg-formula');
      const erro = $('#rpg-formula-erro');
      try {
        rolarRpg(campo.value, pref.rpg.modo);
        erro.textContent = '';
        campo.removeAttribute('aria-invalid');
      } catch (err) {
        erro.textContent = err.message;
        campo.setAttribute('aria-invalid', 'true');
      }
    });

    $('#rpg-repetir').addEventListener('click', () => {
      if (ultimaRolagemRpg) rolarRpg(ultimaRolagemRpg.formula, ultimaRolagemRpg.modo);
    });

    if (window.Dados3D) palco3d = Dados3D.criar($('#rpg-palco'));
    $('#rpg-3d').addEventListener('click', () => {
      pref.rpg.dados3d = !pref.rpg.dados3d;
      if (!pref.rpg.dados3d) $('#rpg-palco').hidden = true;
      salvarPref(); desenharTudo();
    });
    AO_LIMPAR['res-rpg'] = () => {
      rolagemAtual++;                 // o resultado da animação em curso não deve reaparecer
      $('#rpg-palco').hidden = true;
      if (palco3d) palco3d.limpar();  // encerra a animação (a rolagem ainda vai para o histórico)
    };
  }

  // ===========================================================
  // 5b. ABA MAGIC
  // ===========================================================
  const LIMITES_MAGIC = { vida: [-999, 999], veneno: [0, 99], lealdade: [0, 99], mais: [0, 99], menos: [0, 99] };

  function partidaEmAndamento() {
    const m = pref.magic;
    return m.vida !== m.vidaInicial || m.veneno > 0 || m.mais > 0 || m.menos > 0 || m.lealdade !== 3;
  }

  function novaPartida(vidaInicial) {
    const m = pref.magic;
    m.vidaInicial = vidaInicial;
    Object.assign(m, { vida: vidaInicial, veneno: 0, lealdade: 3, mais: 0, menos: 0 });
    salvarPref(); desenharTudo();
    avisar('Nova partida: ' + vidaInicial + ' de vida');
  }

  function ajustarContador(nome, passo) {
    const m = pref.magic;
    const [min, max] = LIMITES_MAGIC[nome];
    m[nome] = Math.min(max, Math.max(min, m[nome] + passo));
    let anulados = 0;
    if (nome === 'mais' || nome === 'menos') {
      const r = Dados.anularContadores(m.mais, m.menos);
      anulados = m.mais - r.mais;
      m.mais = r.mais;
      m.menos = r.menos;
    }
    salvarPref(); desenharTudo();
    if (anulados) avisar('+1/+1 e −1/−1 se anularam');
  }

  function desenharMagic() {
    const m = pref.magic;
    Object.keys(LIMITES_MAGIC).forEach(nome => {
      const el = $('[data-contador="' + nome + '"] .contador-valor');
      if (el) el.textContent = m[nome];
    });
    const liq = m.mais - m.menos;
    $('#magic-modificador').textContent = sinal(liq) + '/' + sinal(liq);
    const aviso = (nome, txt) => { $('[data-contador="' + nome + '"] .contador-aviso').textContent = txt; };
    aviso('vida', m.vida <= 0 ? '✖ Vida zerada: derrota!' : '');
    aviso('veneno', m.veneno >= 10 ? '✖ 10 venenos: derrota!' : '');
    aviso('lealdade', m.lealdade === 0 ? '✖ Lealdade 0: o planeswalker vai para o cemitério' : '');
    marcarChips('#magic-vida-inicial', 'vida', m.vidaInicial);
  }

  const PLANAR_DESC = {
    'Planeswalk': 'Mude para o próximo plano',
    'Caos': 'Acontece o efeito de caos do plano atual',
    'Em branco': 'Nada acontece'
  };

  function rolarMagic(tipo) {
    const painel = $('#res-magic');
    if (tipo === 'moeda') {
      const r = Dados.jogarMoeda();
      mostrarResultado(painel, { titulo: '🪙 Moeda', numero: r.resultado, numeroTexto: true });
      registrar({ aba: 'magic', titulo: 'Moeda', detalhe: r.resultado, total: r.resultado });
    } else if (tipo === 'planar') {
      const r = Dados.rolarPlanar();
      const destaque = r.resultado !== 'Em branco';
      mostrarResultado(painel, {
        titulo: '🌀 Dado planar', numero: r.resultado, numeroTexto: true, detalhe: PLANAR_DESC[r.resultado],
        selo: destaque ? (r.resultado === 'Caos' ? '✸ CAOS' : '⟁ PLANESWALK') : null, estadoSelo: 'destaque'
      });
      registrar({ aba: 'magic', titulo: 'Dado planar', detalhe: PLANAR_DESC[r.resultado], total: r.resultado });
    } else {
      const r = Dados.rolarFormula('1' + tipo);
      mostrarResultado(painel, { titulo: '🎲 ' + tipo, numero: r.total, detalhe: r.detalhe });
      registrar({ aba: 'magic', titulo: tipo, detalhe: r.detalhe, total: r.total });
    }
  }

  function iniciarMagic() {
    $$('#magic-rolagens [data-magic]').forEach(b => b.addEventListener('click', () => rolarMagic(b.dataset.magic)));

    // botões −5, −1, +1... de todos os contadores
    $('#painel-magic').addEventListener('click', e => {
      const b = e.target.closest('[data-contador] [data-passo]');
      if (b) ajustarContador(b.closest('[data-contador]').dataset.contador, Number(b.dataset.passo));
    });

    $$('#magic-vida-inicial .chip').forEach(c => c.addEventListener('click', async () => {
      const vida = Number(c.dataset.vida);
      if (vida === pref.magic.vidaInicial && !partidaEmAndamento()) return;
      if (partidaEmAndamento()) {
        const ok = await confirmar({
          titulo: 'Começar nova partida?',
          texto: 'Vida volta para ' + vida + ' e veneno, lealdade e marcadores são zerados.',
          ok: 'Nova partida'
        });
        if (!ok) return;
      }
      novaPartida(vida);
    }));

    $('#magic-nova').addEventListener('click', async () => {
      const ok = await confirmar({
        titulo: 'Começar nova partida?',
        texto: 'Vida volta para ' + pref.magic.vidaInicial + ' e veneno, lealdade e marcadores são zerados.',
        ok: 'Nova partida'
      });
      if (ok) novaPartida(pref.magic.vidaInicial);
    });
  }

  // ===========================================================
  // 5c. ABA PARADA (conta sucessos) + SAVAGE WORLDS
  // ===========================================================
  const PRESETS = {
    cofd: { nome: 'Chronicles', lados: 10, alvo: 8, explode: true, cancela: false, glitch: false,
            desc: 'Chronicles of Darkness / Mundo das Trevas novo: d10, sucesso com 8 ou mais. O 10 "explode": conta e rola outro dado.' },
    vampiro: { nome: 'Vampiro clássico', lados: 10, alvo: 6, explode: false, cancela: true, glitch: false,
               desc: 'Vampiro: A Máscara (edições clássicas): d10 contra a dificuldade (6 é o padrão). Cada 1 anula um sucesso; só 1 e nenhum sucesso = desastre.' },
    shadowrun: { nome: 'Shadowrun', lados: 6, alvo: 5, explode: false, cancela: false, glitch: true,
                 desc: 'Shadowrun: d6, sucesso (hit) com 5 ou 6. Se mais da metade dos dados der 1, é glitch: algo dá errado.' },
    livre: { nome: 'Livre', desc: 'Ajuste o dado e as regras como quiser.' }
  };

  SELETORES['parada-qtd'] = { min: 1, max: 30, ler: () => pref.parada.qtd, gravar: v => { pref.parada.qtd = v; } };
  SELETORES['parada-alvo'] = {
    min: 2, max: () => pref.parada.lados, ler: () => pref.parada.alvo,
    gravar: v => { pref.parada.alvo = v; pref.parada.preset = 'livre'; }, fmt: v => v + '+'
  };
  SELETORES['sav-bonus'] = { min: -6, max: 10, ler: () => pref.parada.savBonus, gravar: v => { pref.parada.savBonus = v; }, fmt: sinal };

  function desenharParada() {
    const p = pref.parada;
    marcarChips('#parada-presets', 'preset', p.preset);
    $('#parada-desc').textContent = PRESETS[p.preset].desc;
    marcarChips('#parada-lados', 'lados', p.lados);
    $$('#parada-regras .chip').forEach(c => c.setAttribute('aria-pressed', String(!!p[c.dataset.regra])));
    marcarChips('#sav-lados', 'lados', p.savLados);
    $('#sav-selvagem').setAttribute('aria-pressed', String(p.savSelvagem));
  }

  const SELO_PARADA = {
    sucesso: ['sucesso', 'sucesso'],
    falha: ['✖ Nenhum sucesso', 'perigo'],
    desastre: ['✖ DESASTRE: falha crítica', 'perigo'],
    glitch: ['⚠ GLITCH: algo dá errado', 'destaque'],
    'glitch-critico': ['☠︎ GLITCH CRÍTICO', 'perigo']
  };

  function rolarParadaUI() {
    const p = pref.parada;
    const r = Dados.rolarParada({
      qtd: p.qtd, lados: p.lados, alvo: p.alvo,
      explodeEm: p.explode ? p.lados : null, unsCancelam: p.cancela, glitch: p.glitch
    });
    const umContaContra = p.cancela || p.glitch;
    const faces = r.rolagens.map(x => ({
      texto: String(x.valor),
      classe: [x.sucesso ? 'sucesso' : '', x.valor === 1 && !x.extra && umContaContra ? 'falha' : '', x.extra ? 'extra' : ''].join(' '),
      rotulo: x.valor + (x.sucesso ? ', sucesso' : '') + (x.extra ? ', dado extra da explosão' : '')
    }));
    let [selo, estadoSelo] = SELO_PARADA[r.estado];
    if (r.estado === 'sucesso') selo = '✔ ' + plural(r.sucessos, 'sucesso', 'sucessos');
    const nomePreset = p.preset !== 'livre' ? PRESETS[p.preset].nome + ' · ' : '';
    const titulo = nomePreset + p.qtd + 'd' + p.lados + ', sucesso com ' + p.alvo + '+';
    // O selo já diz quantos sucessos; o detalhe só explica quando algum 1 anulou sucessos
    const detalhe = p.cancela && r.uns ? plural(r.uns, 'dado 1 anulou', 'dados 1 anularam') + ' sucessos' : '';
    mostrarResultado($('#res-parada'), { titulo, numero: r.sucessos, faces, detalhe, selo, estadoSelo });
    const estado = r.estado === 'sucesso' ? 'sucesso' : (r.estado === 'glitch' ? null : 'perigo');
    registrar({ aba: 'parada', titulo, detalhe: r.detalhe, total: plural(r.sucessos, 'sucesso', 'sucessos'), estado });
  }

  function rolarSavageUI() {
    const p = pref.parada;
    const r = Dados.rolarSavage({ lados: p.savLados, bonus: p.savBonus, selvagem: p.savSelvagem });
    const faces = r.traco.valores.map((v, i) => ({
      texto: String(v), classe: (i > 0 ? 'extra ' : '') + (r.usaSelvagem ? 'descartado' : ''),
      rotulo: 'd' + p.savLados + ': ' + v + (i > 0 ? ' (explosão)' : '')
    }));
    if (r.selvagem) {
      r.selvagem.valores.forEach((v, i) => faces.push({
        texto: String(v), classe: 'selvagem ' + (i > 0 ? 'extra ' : '') + (r.usaSelvagem ? '' : 'descartado'),
        rotulo: 'dado selvagem: ' + v + (i > 0 ? ' (explosão)' : '')
      }));
    }
    let selo, estadoSelo, estado;
    if (r.estado === 'falha-critica') { selo = '☠︎ FALHA CRÍTICA (dois 1)'; estadoSelo = 'perigo'; estado = 'perigo'; }
    else if (r.estado === 'falha') { selo = '✖ Falha (menos de 4)'; estadoSelo = 'perigo'; estado = 'perigo'; }
    else {
      selo = '✔ Sucesso' + (r.ampliacoes ? ' + ' + plural(r.ampliacoes, 'ampliação', 'ampliações') : '');
      estadoSelo = 'sucesso'; estado = 'sucesso';
    }
    const titulo = 'Savage · d' + p.savLados + (p.savBonus ? ' ' + sinal(p.savBonus) : '') + (p.savSelvagem ? ' + selvagem' : '');
    mostrarResultado($('#res-parada'), { titulo, numero: r.total, faces, detalhe: r.detalhe, selo, estadoSelo });
    registrar({ aba: 'parada', titulo, detalhe: r.detalhe, total: r.total, estado });
  }

  function iniciarParada() {
    $$('#parada-presets .chip').forEach(c => c.addEventListener('click', () => {
      const p = pref.parada;
      const preset = PRESETS[c.dataset.preset];
      p.preset = c.dataset.preset;
      if (preset.lados) Object.assign(p, { lados: preset.lados, alvo: preset.alvo, explode: preset.explode, cancela: preset.cancela, glitch: preset.glitch });
      salvarPref(); desenharTudo();
    }));
    $$('#parada-lados .chip').forEach(c => c.addEventListener('click', () => {
      const p = pref.parada;
      p.lados = Number(c.dataset.lados);
      p.alvo = Math.min(p.alvo, p.lados);
      p.preset = 'livre';
      salvarPref(); desenharTudo();
    }));
    $$('#parada-regras .chip').forEach(c => c.addEventListener('click', () => {
      const p = pref.parada;
      p[c.dataset.regra] = !p[c.dataset.regra];
      p.preset = 'livre';
      salvarPref(); desenharTudo();
    }));
    $('#parada-rolar').addEventListener('click', rolarParadaUI);

    $$('#sav-lados .chip').forEach(c => c.addEventListener('click', () => {
      pref.parada.savLados = Number(c.dataset.lados);
      salvarPref(); desenharTudo();
    }));
    $('#sav-selvagem').addEventListener('click', () => {
      pref.parada.savSelvagem = !pref.parada.savSelvagem;
      salvarPref(); desenharTudo();
    });
    $('#sav-rolar').addEventListener('click', rolarSavageUI);
  }

  // ===========================================================
  // 5d. ABA NARRATIVOS: Fate e dados de símbolos
  // ===========================================================
  SELETORES['fate-bonus'] = { min: -5, max: 10, ler: () => pref.narr.fateBonus, gravar: v => { pref.narr.fateBonus = v; }, fmt: sinal };

  const SIMB_ORDEM = ['habilidade', 'proficiencia', 'impulso', 'dificuldade', 'desafio', 'reves'];
  const SIMB_ICONE = { s: '✓', a: '▲', t: '★', f: '✗', h: '▼', d: '☠︎' };
  const SIMB_NOME = { s: 'sucesso', a: 'vantagem', t: 'triunfo', f: 'falha', h: 'ameaça', d: 'desespero' };

  function rolarFateUI() {
    const r = Dados.rolarFate(pref.narr.fateBonus);
    const faces = r.faces.map(v => ({
      texto: v > 0 ? '+' : v < 0 ? '−' : '0',
      classe: v > 0 ? 'sucesso' : v < 0 ? 'falha' : '',
      rotulo: v > 0 ? 'mais' : v < 0 ? 'menos' : 'em branco'
    }));
    const titulo = '4dF' + (r.bonus ? ' ' + sinal(r.bonus) : '');
    mostrarResultado($('#res-narrativo'), {
      titulo, numero: sinal(r.total), faces, detalhe: r.detalhe, selo: r.escada, estadoSelo: 'destaque'
    });
    registrar({ aba: 'narrativo', titulo: 'Fate ' + titulo, detalhe: r.detalhe, total: sinal(r.total) + ' ' + r.escada });
  }

  function descreverSimbolos(r) {
    const partes = [];
    if (r.sucessoLiq > 0) partes.push(plural(r.sucessoLiq, 'sucesso', 'sucessos'));
    else if (r.sucessoLiq < 0) partes.push(plural(-r.sucessoLiq, 'falha', 'falhas'));
    else partes.push('0 sucesso');
    if (r.vantagemLiq > 0) partes.push(plural(r.vantagemLiq, 'vantagem', 'vantagens'));
    else if (r.vantagemLiq < 0) partes.push(plural(-r.vantagemLiq, 'ameaça', 'ameaças'));
    if (r.triunfos) partes.push('★ ' + plural(r.triunfos, 'triunfo', 'triunfos'));
    if (r.desesperos) partes.push('☠︎ ' + plural(r.desesperos, 'desespero', 'desesperos'));
    return partes.join(' · ');
  }

  function rolarSimbolosUI() {
    let r;
    try { r = Dados.rolarSimbolos(pref.narr.simb); }
    catch (e) { avisar(e.message); return; }
    const faces = r.faces.map(f => ({
      texto: f.face ? f.face.split('').map(c => SIMB_ICONE[c]).join('') : '—',
      dado: f.tipo,
      rotulo: Dados.DADOS_SIMBOLOS[f.tipo].nome + ': ' + (f.face ? f.face.split('').map(c => SIMB_NOME[c]).join(' e ') : 'em branco')
    }));
    const titulo = SIMB_ORDEM.filter(t => pref.narr.simb[t] > 0)
      .map(t => pref.narr.simb[t] + ' ' + Dados.DADOS_SIMBOLOS[t].nome).join(' + ');
    const sucesso = r.sucessoLiq > 0;
    let selo = null, estadoSelo = null;
    if (r.triunfos && r.desesperos) { selo = '★ Triunfo e ☠︎ Desespero!'; estadoSelo = 'destaque'; }
    else if (r.triunfos) { selo = '★ TRIUNFO!'; estadoSelo = 'sucesso'; }
    else if (r.desesperos) { selo = '☠︎ DESESPERO!'; estadoSelo = 'perigo'; }
    const detalhe = descreverSimbolos(r);
    mostrarResultado($('#res-narrativo'), {
      titulo, numero: sucesso ? 'Sucesso' : 'Falha', numeroTexto: true, faces, detalhe, selo, estadoSelo
    });
    registrar({ aba: 'narrativo', titulo: 'Símbolos: ' + titulo, detalhe, total: sucesso ? 'Sucesso' : 'Falha', estado: sucesso ? 'sucesso' : 'perigo' });
  }

  function iniciarNarrativo() {
    // Monta a lista de dados de símbolos a partir do motor (não repete dados no HTML)
    const lista = $('#simb-lista');
    lista.innerHTML = SIMB_ORDEM.map((tipo, i) => {
      const d = Dados.DADOS_SIMBOLOS[tipo];
      const bom = i < 3;
      SELETORES['simb-' + tipo] = { min: 0, max: 6, ler: () => pref.narr.simb[tipo], gravar: v => { pref.narr.simb[tipo] = v; } };
      return '<div class="simb-linha' + (i === 3 ? ' separa' : '') + '">' +
        '<span class="simb-cor" data-dado="' + tipo + '" aria-hidden="true"></span>' +
        '<span class="simb-nome">' + d.nome + '<small>d' + d.lados + ' · ' + (bom ? 'a seu favor' : 'contra você') + '</small></span>' +
        htmlSeletor('simb-' + tipo, d.nome) + '</div>';
    }).join('');

    $('#fate-rolar').addEventListener('click', rolarFateUI);
    $('#simb-rolar').addEventListener('click', rolarSimbolosUI);
    $('#simb-zerar').addEventListener('click', () => {
      SIMB_ORDEM.forEach(t => { pref.narr.simb[t] = 0; });
      salvarPref(); desenharTudo();
    });
  }

  // ===========================================================
  // 5e. ABA MEUS DADOS
  // ===========================================================
  const LIM_MEUS = { nome: 30, face: 40, minFaces: 2, maxFaces: 50 };
  const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // Na primeira visita, dois exemplos para mostrar o que dá para fazer
  let meus = armazem.ler(CHAVE_MEUS, null);
  if (!Array.isArray(meus)) {
    meus = [
      { id: novoId(), nome: 'Oráculo (sim/não)', faces: ['Sim', 'Não', 'Sim, e…', 'Não, e…', 'Sim, mas…', 'Não, mas…'] },
      { id: novoId(), nome: 'Emoções', faces: ['😀', '😢', '😡', '😱', '😴', '🤩'] }
    ];
    armazem.gravar(CHAVE_MEUS, meus);
  }
  let editandoId = null;

  SELETORES['meus-qtd'] = { min: 1, max: 10, ler: () => pref.meus.qtd, gravar: v => { pref.meus.qtd = v; } };

  // "uma por linha"; se vier tudo numa linha só, separa por vírgula
  function lerFaces(texto) {
    let faces = texto.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (faces.length === 1) faces = faces[0].split(',').map(s => s.trim()).filter(Boolean);
    return faces;
  }

  function desenharMeus() {
    const lista = $('#meus-lista');
    lista.textContent = '';
    meus.forEach(d => {
      const li = document.createElement('li');
      li.className = 'meu-dado';
      li.dataset.id = d.id;
      const nome = document.createElement('div');
      nome.className = 'meu-nome';
      nome.textContent = d.nome;
      const faces = document.createElement('div');
      faces.className = 'meu-faces';
      const previa = d.faces.join(' · ');
      faces.textContent = d.faces.length + ' faces: ' + (previa.length > 80 ? previa.slice(0, 80) + '…' : previa);
      const acoes = document.createElement('div');
      acoes.className = 'meu-acoes';
      const botao = (txt, acao, classe, rotulo) => {
        const b = document.createElement('button');
        b.className = classe;
        b.textContent = txt;
        b.dataset.acao = acao;
        b.setAttribute('aria-label', rotulo);
        return b;
      };
      acoes.append(
        botao('🎲 Rolar', 'rolar', 'btn-primario', 'Rolar ' + d.nome),
        botao('✎', 'editar', 'btn-neutro', 'Editar ' + d.nome),
        botao('🗑', 'excluir', 'btn-neutro btn-perigo', 'Excluir ' + d.nome)
      );
      li.append(nome, faces, acoes);
      lista.appendChild(li);
    });
    $('#meus-vazio').hidden = meus.length > 0;
  }

  function rolarMeu(d) {
    const qtd = pref.meus.qtd;
    const r = Dados.rolarPersonalizado(d.faces, qtd);
    const titulo = d.nome + (qtd > 1 ? ' ×' + qtd : '');
    let numero, numeroTexto, faces = null, detalhe;
    if (qtd === 1) {
      numero = r.resultados[0];
      numeroTexto = r.total === null;
      detalhe = '1 de ' + d.faces.length + ' faces';
    } else if (r.total !== null) {
      numero = r.total; numeroTexto = false;
      faces = r.resultados.map(t => ({ texto: t }));
      detalhe = r.resultados.join(' + ') + ' = ' + r.total;
    } else {
      numero = r.resultados.join(' · '); numeroTexto = true;
      detalhe = qtd + ' dados de ' + d.faces.length + ' faces';
    }
    mostrarResultado($('#res-meus'), { titulo, numero, numeroTexto, faces, detalhe });
    registrar({ aba: 'meus', titulo, detalhe: r.detalhe, total: r.total !== null ? r.total : r.resultados.join(', ') });
  }

  function limparForm() {
    editandoId = null;
    $('#meus-form').reset();
    $('#meus-form-titulo').textContent = 'Criar dado';
    $('#meus-salvar').textContent = 'Salvar dado';
    $('#meus-cancelar').hidden = true;
    $('#meus-erro').textContent = '';
    $$('#meus-form .campo').forEach(c => c.removeAttribute('aria-invalid'));
  }

  function salvarMeu(e) {
    e.preventDefault();
    const nomeEl = $('#meus-nome'), facesEl = $('#meus-faces'), erro = $('#meus-erro');
    const nome = nomeEl.value.trim();
    const faces = lerFaces(facesEl.value);
    $$('#meus-form .campo').forEach(c => c.removeAttribute('aria-invalid'));
    const falhar = (msg, campo) => { erro.textContent = msg; campo.setAttribute('aria-invalid', 'true'); campo.focus(); };
    if (!nome) return falhar('Dê um nome ao dado.', nomeEl);
    if (faces.length < LIM_MEUS.minFaces) return falhar('O dado precisa de pelo menos 2 faces.', facesEl);
    if (faces.length > LIM_MEUS.maxFaces) return falhar('No máximo ' + LIM_MEUS.maxFaces + ' faces.', facesEl);
    const longa = faces.find(f => f.length > LIM_MEUS.face);
    if (longa) return falhar('A face "' + longa.slice(0, 20) + '…" passa de ' + LIM_MEUS.face + ' letras.', facesEl);

    if (editandoId) {
      const d = meus.find(x => x.id === editandoId);
      if (d) { d.nome = nome; d.faces = faces; }
    } else {
      meus.push({ id: novoId(), nome: nome.slice(0, LIM_MEUS.nome), faces });
    }
    armazem.gravar(CHAVE_MEUS, meus);
    avisar(editandoId ? 'Dado atualizado' : 'Dado criado');
    limparForm();
    desenharMeus();
  }

  function iniciarMeus() {
    $('#meus-form').addEventListener('submit', salvarMeu);
    $('#meus-cancelar').addEventListener('click', limparForm);
    $('#meus-lista').addEventListener('click', async e => {
      const b = e.target.closest('[data-acao]');
      if (!b) return;
      const d = meus.find(x => x.id === b.closest('.meu-dado').dataset.id);
      if (!d) return;
      if (b.dataset.acao === 'rolar') rolarMeu(d);
      if (b.dataset.acao === 'editar') {
        editandoId = d.id;
        $('#meus-nome').value = d.nome;
        $('#meus-faces').value = d.faces.join('\n');
        $('#meus-form-titulo').textContent = 'Editar "' + d.nome + '"';
        $('#meus-salvar').textContent = 'Salvar alterações';
        $('#meus-cancelar').hidden = false;
        $('#meus-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
        $('#meus-nome').focus({ preventScroll: true });
      }
      if (b.dataset.acao === 'excluir') {
        const ok = await confirmar({ titulo: 'Excluir "' + d.nome + '"?', texto: 'O dado será apagado deste aparelho. O histórico das rolagens continua.', ok: 'Excluir' });
        if (!ok) return;
        meus = meus.filter(x => x.id !== d.id);
        armazem.gravar(CHAVE_MEUS, meus);
        if (editandoId === d.id) limparForm();
        desenharMeus();
        avisar('Dado excluído');
      }
    });
    desenharMeus();
  }

  // ===========================================================
  // INÍCIO
  // ===========================================================
  function desenharTudo() {
    desenharRpg();
    desenharMagic();
    desenharParada();
    desenharSeletores();
  }

  function iniciar() {
    $('#versao').textContent = VERSAO;
    iniciarAbas();
    iniciarSeletores();
    iniciarCaixasResultado();
    iniciarHistorico();
    iniciarRpg();
    iniciarMagic();
    iniciarParada();
    iniciarNarrativo();
    iniciarMeus();
    desenharTudo();
    trocarAba(pref.aba);
    iniciarPwa();
  }

  // ===========================================================
  // PWA: modo offline e botão "Instalar"
  // ===========================================================
  function iniciarPwa() {
    // O service worker só funciona via http(s), não abrindo o arquivo direto (file://)
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch(() => { /* sem offline, o resto funciona */ });
    }
    // Chrome/Edge avisam quando o app pode ser instalado; guardamos o aviso
    // e mostramos o nosso botão (fica mais visível que o menu do navegador).
    let pedidoInstalar = null;
    const btn = $('#btn-instalar');
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      pedidoInstalar = e;
      btn.hidden = false;
    });
    btn.addEventListener('click', async () => {
      if (!pedidoInstalar) return;
      pedidoInstalar.prompt();
      await pedidoInstalar.userChoice;
      pedidoInstalar = null;
      btn.hidden = true;
    });
    window.addEventListener('appinstalled', () => { btn.hidden = true; avisar('App instalado!'); });
  }

  // Gancho só para os testes automáticos
  window.__rolador = { VERSAO, get historico() { return historico; }, Dados, get palco3d() { return palco3d; } };

  iniciar();
})();
