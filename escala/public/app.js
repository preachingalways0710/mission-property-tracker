/* Ajuda IBBV: escalas de serviço */
(() => {
  'use strict';

  // ---------- utilidades ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const WD_SHORT = { Domingo: 'Dom', Segunda: 'Seg', Terça: 'Ter', Quarta: 'Qua', Quinta: 'Qui', Sexta: 'Sex', Sábado: 'Sáb' };
  const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  const COLORS = ['#7B68EE', '#1FA971', '#E58A1F', '#2D9CDB', '#E5484D', '#9B51E0', '#0F9D9A', '#D6409F', '#5B6B8C', '#C2850C'];
  const ddmm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const monthName = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
  const shiftMonth = (ym, n) => {
    const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1));
    return d.toISOString().slice(0, 7);
  };
  const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const colorOf = (id) => COLORS[id % COLORS.length];
  const BP = window.BASE_PATH || '';
  const BASE = location.origin + BP;

  function toast(msg, err = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'show' + (err ? ' err' : '');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (t.className = ''), 2800);
  }

  // ---------- estado ----------
  const S = {
    token: null, me: null, teams: [], teamId: null, today: null,
    ym: null, cfg: null, month: null, my: null,
    view: null, // 'board' | 'mine' | 'avail' | 'full'
  };

  async function api(path, opts = {}) {
    const res = await fetch(BP + '/api' + path, {
      method: opts.method || 'GET',
      headers: { 'x-token': S.token || '', 'content-type': 'application/json' },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(data.error || 'Erro');
      e.status = res.status;
      if (res.status === 401 && S.me && path !== '/login') {
        S.me = null;
        loginScreen(data.error);
      }
      throw e;
    }
    return data;
  }

  // ---------- início ----------
  async function boot() {
    const route = location.pathname.slice(BP.length) || '/';
    try { S.token = localStorage.getItem('escala_token'); } catch (_) {}
    if (!S.token) return loginScreen();
    try {
      const r = await api('/me');
      Object.assign(S, { me: r.me, teams: r.teams, today: r.today, defaultPassword: r.defaultPassword });
    } catch (e) {
      if (e.status === 401) return loginScreen();
      throw e;
    }
    S.teamId = S.teams[0]?.id;
    const params = new URLSearchParams(location.search);
    let saved = null;
    try { saved = localStorage.getItem('escala_ym'); } catch (_) {}
    S.ym = params.get('m') || saved || S.today.slice(0, 7);
    if (route === '/imprimir') return printPage();
    S.view = S.me.is_admin ? 'board' : 'mine';
    await loadAll();
    render();
  }

  function setToken(t) {
    S.token = t;
    try { t ? localStorage.setItem('escala_token', t) : localStorage.removeItem('escala_token'); } catch (_) {}
  }

  async function loginScreen(msg) {
    S.me = null;
    setToken(null);
    let names = [];
    try { names = await api('/login-names'); } catch (_) {}
    let last = null;
    try { last = localStorage.getItem('escala_last_person'); } catch (_) {}
    $('#app').innerHTML = `
      <div class="login">
        <form class="login-card" id="loginForm" autocomplete="on">
          <img src="${BP}/icon.svg" width="56" height="56" alt="">
          <h1>Escala IBBV</h1>
          <p class="note">Entre com o seu nome e a sua senha.</p>
          ${msg ? `<p class="login-err">${esc(msg)}</p>` : ''}
          <label>Seu nome
            <select id="lp" class="field" required>
              <option value="">Escolha o seu nome…</option>
              ${names.map((n) => `<option value="${n.id}" ${String(n.id) === last ? 'selected' : ''}>${esc(n.name)}</option>`).join('')}
            </select>
          </label>
          <label>Senha
            <input id="lw" class="field" type="password" inputmode="text" autocomplete="current-password" required>
          </label>
          <button class="btn primary big" type="submit">Entrar</button>
          <p class="note">Esqueceu a senha? Fale com o pastor.</p>
        </form>
      </div>`;
    $('#loginForm').onsubmit = async (e) => {
      e.preventDefault();
      const personId = Number($('#lp').value);
      const btn = $('#loginForm button');
      btn.disabled = true;
      try {
        const r = await api('/login', { method: 'POST', body: { personId, password: $('#lw').value } });
        setToken(r.token);
        try { localStorage.setItem('escala_last_person', String(personId)); } catch (_) {}
        await boot();
      } catch (err) {
        btn.disabled = false;
        $('#lw').value = '';
        toast(err.message, true);
        $('#lw').focus();
      }
    };
  }

  function accountModal() {
    modal(`
      <div class="modal-head"><div><h3>${esc(S.me.name)}</h3><div class="sub">Sua conta</div></div>
        <button class="btn icon x" data-close aria-label="Fechar">✕</button></div>
      <form id="pwForm" class="pw-form">
        <h3 style="font-size:15px">Mudar senha</h3>
        <label>Senha atual<input class="field" type="password" id="pwCur" autocomplete="current-password" required></label>
        <label>Nova senha<input class="field" type="password" id="pwNew" autocomplete="new-password" minlength="4" required></label>
        <label>Repita a nova senha<input class="field" type="password" id="pwNew2" autocomplete="new-password" minlength="4" required></label>
        <button class="btn primary" type="submit">Salvar nova senha</button>
      </form>
      <div class="row-actions" style="margin-top:18px;border-top:1px solid var(--line);padding-top:14px">
        <button class="btn danger" id="logout">Sair</button>
      </div>`, (o, close) => {
      $('#pwForm', o).onsubmit = async (e) => {
        e.preventDefault();
        if ($('#pwNew', o).value !== $('#pwNew2', o).value) return toast('As duas senhas novas não são iguais.', true);
        try {
          await api('/password', { method: 'POST', body: { current: $('#pwCur', o).value, next: $('#pwNew', o).value } });
          close();
          toast('Senha alterada.');
        } catch (err) { toast(err.message, true); }
      };
      $('#logout', o).onclick = async () => {
        try { await api('/logout', { method: 'POST' }); } catch (_) {}
        close();
        loginScreen();
      };
    });
  }

  async function loadAll() {
    const [cfg, month] = await Promise.all([
      api(`/teams/${S.teamId}/config`),
      api(`/teams/${S.teamId}/month/${S.ym}`),
    ]);
    S.cfg = cfg;
    S.month = month;
    if (!S.me.is_admin) S.my = await api('/my');
  }
  async function reloadMonth() {
    S.month = await api(`/teams/${S.teamId}/month/${S.ym}`);
  }

  // ---------- índices ----------
  const person = (id) => S.cfg.people.find((p) => p.id === id);
  const rotation = () => S.cfg.people.filter((p) => p.active && p.roles.length);
  function assignMap() {
    const m = new Map();
    for (const a of S.month.assignments) m.set(`${a.service_id}:${a.role_id}`, a.person_id);
    return m;
  }
  function unavailable(pid, date, label) {
    return S.month.unavailability.some((u) => u.person_id === pid && u.date === date && (u.label == null || u.label === label));
  }
  function openSwap(sid, rid) {
    return S.month.swaps.find((w) => w.service_id === sid && w.role_id === rid);
  }
  function weeks(services) {
    const out = [];
    let cur = null;
    for (const s of services) {
      const d = new Date(s.date + 'T12:00:00Z');
      const sunday = new Date(d);
      sunday.setUTCDate(d.getUTCDate() - d.getUTCDay());
      const key = sunday.toISOString().slice(0, 10);
      if (!cur || cur.key !== key) out.push((cur = { key, services: [] }));
      cur.services.push(s);
    }
    return out;
  }

  // ---------- desenho geral ----------
  function render() {
    const admin = !!S.me.is_admin;
    const tabs = admin
      ? [['board', 'Quadro']]
      : [['mine', 'Minhas escalas'], ['avail', 'Disponibilidade'], ['full', 'Escala do mês']];
    const team = S.teams.find((t) => t.id === S.teamId);
    $('#app').innerHTML = `
      <div class="topbar">
        <div class="brand"><img src="${BP}/icon.svg" alt=""> Escala <small>IBBV</small></div>
        <div class="spacer"></div>
        <button class="who-btn" id="account" aria-label="Minha conta"><span class="av" style="background:${colorOf(S.me.id)}">${esc(initials(S.me.name))}</span><span class="who">${esc(S.me.name)}</span></button>
      </div>
      <nav class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${S.view === k ? 'on' : ''}">${l}</button>`).join('')}
        <span style="flex:1"></span>
        ${S.teams.length > 1 ? `<select id="team" class="btn small" style="margin:6px 0">${S.teams.map((t) => `<option value="${t.id}" ${t.id === S.teamId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>` : `<button disabled style="cursor:default">${esc(team?.name || '')}</button>`}
      </nav>
      <main id="main"></main>`;
    $$('.tabs [data-tab]').forEach((b) => (b.onclick = () => { S.view = b.dataset.tab; render(); }));
    $('#account').onclick = accountModal;
    const teamSel = $('#team');
    if (teamSel) teamSel.onchange = async () => { S.teamId = Number(teamSel.value); await loadAll(); render(); };
    if (S.view === 'board') renderBoard();
    else if (S.view === 'mine') renderMine();
    else if (S.view === 'avail') renderAvail();
    else renderBoard(true);
  }

  function monthNav() {
    return `<div class="month-nav">
      <button class="btn icon" data-m="-1" aria-label="Mês anterior">‹</button>
      <h2>${monthName(S.ym)}</h2>
      <button class="btn icon" data-m="1" aria-label="Próximo mês">›</button>
    </div>`;
  }
  function bindMonthNav(after) {
    $$('[data-m]').forEach((b) => (b.onclick = async () => {
      S.ym = shiftMonth(S.ym, Number(b.dataset.m));
      try { localStorage.setItem('escala_ym', S.ym); } catch (_) {}
      await reloadMonth();
      after();
    }));
  }

  function chip(pid, { drag = false, small = false } = {}) {
    const p = person(pid);
    if (!p) return '';
    const me = p.id === S.me.id ? ' me' : '';
    return `<span class="chip${drag ? ' drag' : ''}${me}" data-pid="${p.id}">
      <span class="av" style="background:${colorOf(p.id)}">${esc(initials(p.name))}</span>
      <span class="nm">${esc(p.name)}</span></span>`;
  }

  // ---------- quadro ----------
  function renderBoard(readOnly = false) {
    const admin = !!S.me.is_admin && !readOnly;
    const A = assignMap();
    const roles = S.cfg.roles;
    const counts = new Map();
    for (const a of S.month.assignments) counts.set(a.person_id, (counts.get(a.person_id) || 0) + 1);
    const filled = S.month.assignments.length;
    const total = S.month.services.length * roles.length;

    const cards = (s) => {
      const tagCls = s.weekday === 'Quarta' ? 'quarta' : s.label.toLowerCase().includes('noite') ? 'noite' : '';
      const n = roles.filter((r) => A.has(`${s.id}:${r.id}`)).length;
      const unav = rotation().filter((p) => unavailable(p.id, s.date, s.label)).map((p) => p.name);
      const past = s.date < S.today ? ' past' : '';
      return `<div class="card${past}" data-sid="${s.id}">
        <div class="card-head">
          <span class="date">${WD_SHORT[s.weekday] || s.weekday} ${ddmm(s.date)}</span>
          <span class="tag ${tagCls}">${esc(s.label)}</span>
          <span class="full ${n === roles.length ? 'done' : ''}">${n === roles.length ? '✓ completo' : `${n}/${roles.length}`}</span>
        </div>
        <div class="slots">
          ${roles.map((r) => {
            const pid = A.get(`${s.id}:${r.id}`);
            const sw = openSwap(s.id, r.id);
            const flags = [];
            if (pid && unavailable(pid, s.date, s.label)) flags.push('<span class="flag bad" title="Marcou indisponível">indisp.</span>');
            if (sw) flags.push('<span class="flag warn" title="Pediu troca">troca</span>');
            return `<div class="slot${admin ? ' clickable' : ''}" data-sid="${s.id}" data-rid="${r.id}">
              <span class="role">${esc(r.name)}</span>
              <span class="holder">${pid ? chip(pid, { drag: admin }) : `<span class="placeholder">${admin ? 'Arraste ou toque' : '—'}</span>`}${flags.join('')}</span>
            </div>`;
          }).join('')}
        </div>
        ${unav.length ? `<div class="card-foot">Indisponível: <b>${unav.map(esc).join(', ')}</b></div>` : ''}
      </div>`;
    };

    const board = weeks(S.month.services).map((w, i) => {
      const first = w.services[0].date, last = w.services[w.services.length - 1].date;
      return `<section class="week">
        <div class="week-head"><b>Semana ${i + 1}</b><span>${ddmm(first)}${first !== last ? '–' + ddmm(last) : ''}</span></div>
        <div class="cards">${w.services.map(cards).join('')}</div>
      </section>`;
    }).join('');

    const toolbar = admin
      ? `<div class="toolbar">${monthNav()}
          <button class="btn primary" id="gen">⚡ <span class="lbl">Gerar automaticamente</span></button>
          <button class="btn" id="wa">💬 <span class="lbl">WhatsApp</span></button>
          <a class="btn" id="print" href="${BP}/imprimir?m=${S.ym}" target="_blank" rel="noopener">🖨 <span class="lbl">Imprimir</span></a>
          <button class="btn" id="cfg">⚙ <span class="lbl">Configurações</span></button>
          <button class="btn danger" id="clear"><span class="lbl">Limpar mês</span><span aria-hidden="true">✕</span></button>
          <span class="pill" style="margin-left:auto">${filled}/${total} preenchidos</span>
        </div>`
      : `<div class="toolbar">${monthNav()}
          <a class="btn" href="${BP}/imprimir?m=${S.ym}" target="_blank" rel="noopener">🖨 <span class="lbl">Imprimir</span></a>
        </div>`;

    const side = admin
      ? `<aside class="side">
          <div class="drop-out" data-out="1">
            <h3>Equipe · ${monthName(S.ym).split(' ')[0]}</h3>
            <div class="people-list">
              ${rotation().map((p) => `<div class="person-row">${chip(p.id, { drag: true })}<span class="count" title="Escalas neste mês">${counts.get(p.id) || 0}</span></div>`).join('')}
            </div>
          </div>
          <p class="hint">Arraste um nome para um espaço. Solte em cima de outro nome para trocar os dois. Arraste de volta para cá para tirar da escala. No celular, segure o nome por um instante antes de arrastar, ou toque no espaço.</p>
          ${S.month.activity?.length ? `<div class="activity"><h3>Atividade</h3><ul>${S.month.activity.map((a) => `<li>${esc(a.text)}</li>`).join('')}</ul></div>` : ''}
        </aside>`
      : '';

    $('#main').innerHTML = `${toolbar}
      <div class="${admin ? 'layout' : ''}">${side}
        <div class="board-wrap">${S.month.services.length ? `<div class="board">${board}</div>` : '<p class="muted">Nenhum culto neste mês. Confira os cultos fixos em Configurações.</p>'}</div>
      </div>`;

    bindMonthNav(() => renderBoard(readOnly));
    if (!admin) return;
    $('#gen').onclick = async () => {
      const b = $('#gen'); b.disabled = true;
      try { S.month = await api(`/teams/${S.teamId}/month/${S.ym}/generate`, { method: 'POST' }); renderBoard(); toast('Espaços vazios preenchidos.'); }
      catch (e) { toast(e.message, true); b.disabled = false; }
    };
    $('#clear').onclick = async () => {
      if (!confirm(`Limpar toda a escala de ${monthName(S.ym)}?`)) return;
      S.month = await api(`/teams/${S.teamId}/month/${S.ym}/clear`, { method: 'POST' });
      renderBoard();
    };
    $('#wa').onclick = whatsappModal;
    $('#cfg').onclick = () => settingsModal('people');
    $$('.slot.clickable').forEach((el) => el.addEventListener('click', (e) => {
      if (DnD.justDropped) return;
      slotPicker(Number(el.dataset.sid), Number(el.dataset.rid));
    }));
    DnD.bind();
  }

  // ---------- regras para soltar ----------
  // Retorna 'ok' | 'warn' | 'bad'
  function dropState(pid, to, from) {
    const A = assignMap();
    const p = person(pid);
    if (!p || !p.roles.includes(to.rid)) return 'bad';
    const svcHas = (sid, who, exclude) => S.cfg.roles.some((r) => {
      const k = `${sid}:${r.id}`;
      return A.get(k) === who && !exclude.includes(k);
    });
    const toKey = `${to.sid}:${to.rid}`;
    const fromKey = from ? `${from.sid}:${from.rid}` : null;
    if (fromKey === toKey) return 'bad';
    if (svcHas(to.sid, pid, [fromKey, toKey].filter(Boolean))) return 'bad';
    const other = A.get(toKey);
    if (from && other != null) {
      const q = person(other);
      if (!q || !q.roles.includes(from.rid)) return 'bad';
      if (svcHas(from.sid, other, [fromKey, toKey])) return 'bad';
    }
    const svc = S.month.services.find((s) => s.id === to.sid);
    if (unavailable(pid, svc.date, svc.label)) return 'warn';
    return 'ok';
  }

  async function doMove(personId, from, to) {
    try {
      S.month = await api(`/teams/${S.teamId}/move`, {
        method: 'POST',
        body: {
          personId, ym: S.ym,
          from: from ? { serviceId: from.sid, roleId: from.rid } : null,
          to: to ? { serviceId: to.sid, roleId: to.rid } : null,
        },
      });
      S.month.activity = S.month.activity || [];
      renderBoard();
    } catch (e) {
      toast(e.message, true);
      await reloadMonth();
      renderBoard();
    }
  }

  // ---------- arrastar e soltar (mouse e toque) ----------
  const DnD = {
    s: null,
    justDropped: false,
    bind() {
      $$('#main .chip.drag').forEach((c) => c.addEventListener('pointerdown', DnD.down));
    },
    down(e) {
      if (e.button > 0) return;
      const chipEl = e.currentTarget;
      const slot = chipEl.closest('.slot');
      DnD.s = {
        pid: Number(chipEl.dataset.pid),
        from: slot ? { sid: Number(slot.dataset.sid), rid: Number(slot.dataset.rid) } : null,
        x: e.clientX, y: e.clientY, chipEl, started: false, touch: e.pointerType !== 'mouse', id: e.pointerId,
      };
      if (DnD.s.touch) DnD.s.timer = setTimeout(() => DnD.start(DnD.s.x, DnD.s.y), 230);
      window.addEventListener('pointermove', DnD.move, { passive: false });
      window.addEventListener('pointerup', DnD.up);
      window.addEventListener('pointercancel', DnD.cancel);
    },
    start(x, y) {
      const s = DnD.s;
      if (!s || s.started) return;
      s.started = true;
      const g = s.chipEl.cloneNode(true);
      g.classList.add('ghost');
      document.body.appendChild(g);
      s.ghost = g;
      document.body.classList.add('dragging');
      if (navigator.vibrate) try { navigator.vibrate(15); } catch (_) {}
      $$('.slot').forEach((el) => {
        const to = { sid: Number(el.dataset.sid), rid: Number(el.dataset.rid) };
        el.classList.add(dropState(s.pid, to, s.from));
      });
      DnD.place(x, y);
    },
    place(x, y) {
      const s = DnD.s;
      s.ghost.style.left = x + 'px';
      s.ghost.style.top = y + 'px';
      $$('.slot.hover, .drop-out.hover').forEach((el) => el.classList.remove('hover'));
      const el = document.elementFromPoint(x, y);
      const slot = el?.closest('.slot');
      const out = el?.closest('.drop-out');
      if (slot && !slot.classList.contains('bad')) slot.classList.add('hover');
      if (out && s.from) out.classList.add('hover');
      s.target = slot && !slot.classList.contains('bad') ? slot : out && s.from ? 'out' : null;
      // rolagem automática perto das bordas
      const wrap = $('.board-wrap');
      if (wrap) {
        const r = wrap.getBoundingClientRect();
        if (x > r.right - 40) wrap.scrollLeft += 12;
        else if (x < r.left + 40) wrap.scrollLeft -= 12;
      }
      if (y > window.innerHeight - 50) window.scrollBy(0, 12);
      else if (y < 120) window.scrollBy(0, -12);
    },
    move(e) {
      const s = DnD.s;
      if (!s || e.pointerId !== s.id) return;
      const dist = Math.hypot(e.clientX - s.x, e.clientY - s.y);
      if (!s.started) {
        if (s.touch) {
          if (dist > 8) DnD.cancel(); // é rolagem, não arrasto
          return;
        }
        if (dist > 5) DnD.start(e.clientX, e.clientY);
        else return;
      }
      e.preventDefault();
      DnD.place(e.clientX, e.clientY);
    },
    async up(e) {
      const s = DnD.s;
      if (!s) return;
      const started = s.started;
      const target = s.target;
      DnD.cleanup();
      if (!started) return;
      DnD.justDropped = true;
      setTimeout(() => (DnD.justDropped = false), 50);
      if (target === 'out') return doMove(s.pid, s.from, null);
      if (target) {
        const to = { sid: Number(target.dataset.sid), rid: Number(target.dataset.rid) };
        if (target.classList.contains('warn')) {
          const p = person(s.pid);
          if (!confirm(`${p.name} marcou que não pode neste culto. Escalar mesmo assim?`)) return;
        }
        return doMove(s.pid, s.from, to);
      }
    },
    cancel() { DnD.cleanup(); },
    cleanup() {
      const s = DnD.s;
      if (!s) return;
      clearTimeout(s.timer);
      s.ghost?.remove();
      document.body.classList.remove('dragging');
      $$('.slot').forEach((el) => el.classList.remove('ok', 'warn', 'bad', 'hover'));
      $$('.drop-out').forEach((el) => el.classList.remove('hover'));
      window.removeEventListener('pointermove', DnD.move);
      window.removeEventListener('pointerup', DnD.up);
      window.removeEventListener('pointercancel', DnD.cancel);
      DnD.s = null;
    },
  };
  // Impede a rolagem da página enquanto arrasta no celular
  document.addEventListener('touchmove', (e) => { if (DnD.s?.started) e.preventDefault(); }, { passive: false });
  document.addEventListener('contextmenu', (e) => { if (DnD.s) e.preventDefault(); });

  // ---------- modais ----------
  function modal(html, onMount) {
    const o = document.createElement('div');
    o.className = 'overlay';
    o.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    o.addEventListener('click', (e) => { if (e.target === o) close(); });
    const close = () => { o.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(o);
    $$('[data-close]', o).forEach((b) => (b.onclick = close));
    onMount?.(o, close);
    return close;
  }

  // Toque num espaço: escolher quem serve
  function slotPicker(sid, rid) {
    const s = S.month.services.find((x) => x.id === sid);
    const role = S.cfg.roles.find((r) => r.id === rid);
    const A = assignMap();
    const current = A.get(`${sid}:${rid}`);
    const counts = new Map();
    for (const a of S.month.assignments) counts.set(a.person_id, (counts.get(a.person_id) || 0) + 1);
    const inSvc = (pid) => S.cfg.roles.find((r) => r.id !== rid && A.get(`${sid}:${r.id}`) === pid);
    const list = rotation().map((p) => {
      let why = `${counts.get(p.id) || 0} no mês`;
      let disabled = false;
      let from = null;
      if (!p.roles.includes(rid)) { why = `não faz ${role.name}`; disabled = true; }
      else if (p.id === current) { why = 'já está aqui'; disabled = true; }
      else {
        const other = inSvc(p.id);
        if (other) {
          from = { sid, rid: other.id };
          const st = dropState(p.id, { sid, rid }, from);
          if (st === 'bad') { why = `já está em ${other.name}`; disabled = true; }
          else why = `troca com ${other.name}`;
        }
        if (!disabled && unavailable(p.id, s.date, s.label)) why = '⚠ marcou indisponível';
      }
      return { p, why, disabled, from };
    });
    modal(`
      <div class="modal-head"><div><h3>${esc(role.name)}</h3>
        <div class="sub">${esc(s.weekday)} ${ddmm(s.date)} · ${esc(s.label)}</div></div>
        <button class="btn icon x" data-close aria-label="Fechar">✕</button></div>
      <div class="pick">${list.map((x, i) => `<button data-i="${i}" ${x.disabled ? 'disabled' : ''}>${chip(x.p.id)}<span class="why">${esc(x.why)}</span></button>`).join('')}</div>
      <div class="row-actions">${current ? '<button class="btn danger" id="rm">Tirar da escala</button>' : ''}</div>
    `, (o, close) => {
      $$('.pick [data-i]', o).forEach((b) => (b.onclick = () => {
        const x = list[Number(b.dataset.i)];
        close();
        doMove(x.p.id, x.from, { sid, rid });
      }));
      const rm = $('#rm', o);
      if (rm) rm.onclick = () => { close(); doMove(current, { sid, rid }, null); };
    });
  }

  function whatsappText() {
    const A = assignMap();
    const team = S.teams.find((t) => t.id === S.teamId);
    const lines = [`*${team.name} · ${monthName(S.ym)}*`, ''];
    for (const s of S.month.services) {
      lines.push(`*${WD_SHORT[s.weekday]} ${ddmm(s.date)} · ${s.label}*`);
      for (const r of S.cfg.roles) {
        const pid = A.get(`${s.id}:${r.id}`);
        lines.push(`${r.name}: ${pid ? person(pid).name : '—'}`);
      }
      lines.push('');
    }
    lines.push(`Precisa trocar? Entre em ${BASE.replace(/^https?:\/\//, '')}`);
    return lines.join('\n');
  }

  function whatsappModal() {
    const text = whatsappText();
    modal(`
      <div class="modal-head"><div><h3>Mensagem para o WhatsApp</h3>
        <div class="sub">Copie e cole no grupo, ou abra direto no WhatsApp.</div></div>
        <button class="btn icon x" data-close aria-label="Fechar">✕</button></div>
      <textarea class="wa" readonly>${esc(text)}</textarea>
      <div class="row-actions">
        <button class="btn primary" id="copy">Copiar</button>
        <a class="btn green" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">Abrir no WhatsApp</a>
      </div>`, (o) => {
      $('#copy', o).onclick = async () => {
        try { await navigator.clipboard.writeText(text); toast('Copiado.'); }
        catch (_) { $('textarea', o).select(); document.execCommand('copy'); toast('Copiado.'); }
      };
    });
  }

  // ---------- configurações ----------
  function settingsModal(tab) {
    const roles = S.cfg.roles;
    const inviteText = (p) => `Olá, ${p.name}! A escala de cultos da IBBV agora está no site ${BASE}/ . Para entrar, escolha o seu nome e use a senha ${S.defaultPassword}. Depois você pode mudar a senha tocando no seu nome, no alto da tela.`;
    const panes = {
      people: () => `
        ${S.cfg.people.filter((p) => !p.is_admin || p.roles.length).map((p) => `
          <div class="cfg-person ${p.active ? '' : 'inactive'}" data-pid="${p.id}">
            <div class="top">
              <span class="av" style="background:${colorOf(p.id)};width:28px;height:28px;border-radius:50%;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700">${esc(initials(p.name))}</span>
              <input type="text" class="name" value="${esc(p.name)}" aria-label="Nome">
              <input type="tel" class="phone" value="${esc(p.phone || '')}" placeholder="WhatsApp: 5569999999999" aria-label="WhatsApp">
            </div>
            <div class="checks">${roles.map((r) => `<label><input type="checkbox" value="${r.id}" ${p.roles.includes(r.id) ? 'checked' : ''}> ${esc(r.name)}</label>`).join('')}
              <label style="margin-left:auto"><input type="checkbox" class="active" ${p.active ? 'checked' : ''}> Ativo</label></div>
            <div class="row-actions" style="margin-top:0">
              <button class="btn small primary save">Salvar</button>
              <span class="flag ${p.has_password ? 'ok' : 'warn'}" style="align-self:center">${p.has_password ? 'senha própria' : `senha inicial (${esc(S.defaultPassword)})`}</span>
              ${p.has_password ? '<button class="btn small resetpw">Redefinir senha</button>' : ''}
              ${p.phone ? `<a class="btn small green" target="_blank" rel="noopener" href="https://wa.me/${esc(p.phone)}?text=${encodeURIComponent(inviteText(p))}">Avisar no WhatsApp</a>` : ''}
            </div>
          </div>`).join('')}
        <div class="cfg-line" style="margin-top:14px">
          <input class="field" id="newName" placeholder="Nome do novo irmão">
          <button class="btn primary" id="addPerson">Adicionar</button>
        </div>
        <p class="note">Cada um entra escolhendo o próprio nome. A senha inicial é ${esc(S.defaultPassword)}; cada um pode mudar a sua tocando no próprio nome, no alto da tela. "Redefinir senha" volta para ${esc(S.defaultPassword)}. Coloque o WhatsApp (55 + DDD + número) para enviar o convite.</p>`,
      roles: () => `
        ${roles.map((r, i) => `<div class="cfg-line" data-rid="${r.id}">
          <input class="field rname" value="${esc(r.name)}">
          <button class="btn icon up" ${i === 0 ? 'disabled' : ''} aria-label="Subir">↑</button>
          <button class="btn icon down" ${i === roles.length - 1 ? 'disabled' : ''} aria-label="Descer">↓</button>
          <button class="btn small rsave">Salvar</button>
          <button class="btn small danger roff">Desativar</button>
        </div>`).join('')}
        <div class="cfg-line" style="margin-top:14px"><input class="field" id="newRole" placeholder="Nova função"><button class="btn primary" id="addRole">Adicionar</button></div>
        <p class="note">Depois de criar uma função, marque em Pessoas quem pode servir nela.</p>`,
      services: () => `
        ${S.cfg.templates.map((t) => `<div class="cfg-line"><span class="field" style="border:0">${WEEKDAYS[t.weekday]} · ${esc(t.label)}</span><button class="btn small danger" data-tdel="${t.id}">Remover</button></div>`).join('')}
        <div class="cfg-line" style="margin-top:14px">
          <select class="field" id="tWd">${WEEKDAYS.map((w, i) => `<option value="${i}">${w}</option>`).join('')}</select>
          <input class="field" id="tLabel" placeholder="Manhã, Noite…">
          <button class="btn primary" id="addT">Adicionar</button>
        </div>
        <p class="note">Os cultos fixos valem para os meses que ainda não foram abertos. Para aplicar a ${monthName(S.ym)}, use o botão abaixo (apaga a escala deste mês).</p>
        <button class="btn danger" id="rebuild">Recriar os cultos de ${monthName(S.ym)}</button>`,
    };
    const labels = { people: 'Pessoas', roles: 'Funções', services: 'Cultos fixos' };
    const close = modal(`
      <div class="modal-head"><h3>Configurações</h3><button class="btn icon x" data-close aria-label="Fechar">✕</button></div>
      <div class="seg">${Object.entries(labels).map(([k, l]) => `<button data-seg="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div id="pane">${panes[tab]()}</div>`, (o, closeFn) => bindSettings(o, closeFn, tab));

    async function refresh(nextTab) {
      S.cfg = await api(`/teams/${S.teamId}/config`);
      await reloadMonth();
      close();
      renderBoard();
      settingsModal(nextTab);
    }

    function bindSettings(o, closeFn, tab) {
      $$('[data-seg]', o).forEach((b) => (b.onclick = () => { closeFn(); settingsModal(b.dataset.seg); }));
      // pessoas
      $$('.cfg-person', o).forEach((box) => {
        const pid = Number(box.dataset.pid);
        const p = person(pid);
        $('.save', box).onclick = async () => {
          try {
            await api(`/people/${pid}`, {
              method: 'PUT',
              body: {
                name: $('.name', box).value, phone: $('.phone', box).value,
                active: $('.active', box).checked, teamId: S.teamId,
                roles: $$('.checks input[value]', box).filter((c) => c.checked).map((c) => Number(c.value)),
              },
            });
            toast('Salvo.');
            refresh('people');
          } catch (e) { toast(e.message, true); }
        };
        const rp = $('.resetpw', box);
        if (rp) rp.onclick = async () => {
          if (!confirm(`Voltar a senha de ${p.name} para ${S.defaultPassword}?`)) return;
          try { await api(`/people/${pid}/reset-password`, { method: 'POST' }); toast(`Senha de ${p.name} voltou para ${S.defaultPassword}.`); refresh('people'); }
          catch (e) { toast(e.message, true); }
        };
      });
      const addP = $('#addPerson', o);
      if (addP) addP.onclick = async () => {
        const name = $('#newName', o).value.trim();
        if (!name) return;
        const r = await api('/people', { method: 'POST', body: { name } });
        await api(`/people/${r.id}`, { method: 'PUT', body: { teamId: S.teamId, roles: S.cfg.roles.map((x) => x.id) } });
        refresh('people');
      };
      // funções
      $$('[data-rid]', o).forEach((line) => {
        const rid = Number(line.dataset.rid);
        const idx = roles.findIndex((r) => r.id === rid);
        $('.rsave', line).onclick = async () => { await api(`/roles/${rid}`, { method: 'PUT', body: { name: $('.rname', line).value } }); refresh('roles'); };
        $('.roff', line).onclick = async () => {
          if (!confirm('Desativar esta função? Ela some do quadro.')) return;
          await api(`/roles/${rid}`, { method: 'PUT', body: { active: false } }); refresh('roles');
        };
        const swapWith = async (j) => {
          const other = roles[j];
          await api(`/roles/${rid}`, { method: 'PUT', body: { sort: j } });
          await api(`/roles/${other.id}`, { method: 'PUT', body: { sort: idx } });
          refresh('roles');
        };
        $('.up', line).onclick = () => swapWith(idx - 1);
        $('.down', line).onclick = () => swapWith(idx + 1);
      });
      const addR = $('#addRole', o);
      if (addR) addR.onclick = async () => {
        const name = $('#newRole', o).value.trim();
        if (!name) return;
        await api(`/teams/${S.teamId}/roles`, { method: 'POST', body: { name } });
        refresh('roles');
      };
      // cultos fixos
      $$('[data-tdel]', o).forEach((b) => (b.onclick = async () => { await api(`/templates/${b.dataset.tdel}`, { method: 'DELETE' }); refresh('services'); }));
      const addT = $('#addT', o);
      if (addT) addT.onclick = async () => {
        const label = $('#tLabel', o).value.trim();
        if (!label) return;
        await api(`/teams/${S.teamId}/templates`, { method: 'POST', body: { weekday: Number($('#tWd', o).value), label } });
        refresh('services');
      };
      const rb = $('#rebuild', o);
      if (rb) rb.onclick = async () => {
        if (!confirm(`Recriar os cultos de ${monthName(S.ym)}? A escala deste mês será apagada.`)) return;
        await api(`/teams/${S.teamId}/month/${S.ym}/rebuild`, { method: 'POST' });
        refresh('services');
      };
    }
  }

  // ---------- página do membro ----------
  function renderMine() {
    const { mine, open } = S.my;
    const first = S.me.name.split(' ')[0];
    $('#main').innerHTML = `<div class="page">
      <h2>Olá, ${esc(first)}</h2>
      <h2>Minhas próximas escalas</h2>
      <div class="list">${mine.length ? mine.slice(0, S.showAll ? 40 : 6).map((m) => `
        <div class="item">
          <div class="grow"><div class="when">${esc(m.weekday)} ${ddmm(m.date)} · ${esc(m.label)}</div><div class="what">${esc(m.role)}</div></div>
          ${m.open_swap_id
            ? `<span class="flag warn">Troca pedida</span><button class="btn small" data-cancel="${m.open_swap_id}">Cancelar pedido</button>`
            : `<button class="btn small" data-ask="${m.service_id}:${m.role_id}">Pedir troca</button>`}
        </div>`).join('') : '<p class="muted">Você não está escalado nos próximos cultos.</p>'}</div>
      ${mine.length > 6 && !S.showAll ? `<button class="btn small" id="more" style="margin-top:10px">Mostrar todas (${mine.length})</button>` : ''}

      <h2>Trocas que você pode assumir</h2>
      <div class="list">${open.length ? open.map((o) => `
        <div class="item">
          <div class="grow"><div class="when">${esc(o.weekday)} ${ddmm(o.date)} · ${esc(o.label)}</div>
          <div class="what">${esc(o.role)} · no lugar de ${esc(o.from_name)}</div></div>
          <button class="btn small primary" data-accept="${o.id}">Assumir</button>
        </div>`).join('') : '<p class="muted">Nenhum pedido de troca aberto para você agora.</p>'}</div>
      <p class="note" style="margin-top:22px">Dica: no celular, use "Adicionar à tela inicial" para abrir como aplicativo.</p>
    </div>`;

    const more = $('#more');
    if (more) more.onclick = () => { S.showAll = true; renderMine(); };
    $$('[data-ask]').forEach((b) => (b.onclick = async () => {
      const [serviceId, roleId] = b.dataset.ask.split(':').map(Number);
      const m = mine.find((x) => x.service_id === serviceId && x.role_id === roleId);
      if (!confirm(`Pedir troca de ${m.role} em ${m.weekday} ${ddmm(m.date)} (${m.label})? Você continua escalado até alguém assumir.`)) return;
      try {
        await api('/swaps', { method: 'POST', body: { serviceId, roleId } });
        S.my = await api('/my');
        renderMine();
        const text = `Preciso de troca: *${m.role}*, ${m.weekday} ${ddmm(m.date)} (${m.label}). Quem puder assumir, entre em ${BASE.replace(/^https?:\/\//, '')} e toque em "Assumir".`;
        modal(`
          <div class="modal-head"><div><h3>Pedido enviado</h3><div class="sub">Quem puder assumir verá o pedido quando entrar na escala. Avise no grupo para agilizar.</div></div>
          <button class="btn icon x" data-close aria-label="Fechar">✕</button></div>
          <div class="row-actions"><a class="btn green" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">Avisar no WhatsApp</a></div>`);
      } catch (e) { toast(e.message, true); }
    }));
    $$('[data-cancel]').forEach((b) => (b.onclick = async () => {
      await api(`/swaps/${b.dataset.cancel}/cancel`, { method: 'POST' });
      S.my = await api('/my');
      renderMine();
    }));
    $$('[data-accept]').forEach((b) => (b.onclick = async () => {
      const o = open.find((x) => String(x.id) === b.dataset.accept);
      if (!confirm(`Assumir ${o.role} em ${o.weekday} ${ddmm(o.date)} (${o.label})?`)) return;
      try {
        await api(`/swaps/${o.id}/accept`, { method: 'POST' });
        toast('Pronto! A escala foi atualizada.');
        S.my = await api('/my');
        await reloadMonth();
        renderMine();
      } catch (e) {
        toast(e.message, true);
        S.my = await api('/my');
        renderMine();
      }
    }));
  }

  function renderAvail() {
    const byDay = new Map();
    for (const s of S.month.services) {
      if (!byDay.has(s.date)) byDay.set(s.date, []);
      byDay.get(s.date).push(s);
    }
    const mine = S.month.unavailability.filter((u) => u.person_id === S.me.id);
    const isOff = (date, label) => mine.some((u) => u.date === date && (u.label == null || u.label === label));
    $('#main').innerHTML = `<div class="toolbar">${monthNav()}</div>
      <div class="page">
        <p class="note">Toque no culto em que você <b>não pode</b> servir. Ele fica vermelho. A escala automática não coloca você nesses cultos.</p>
        <div class="avail">${[...byDay.entries()].map(([date, svcs]) => `
          <div class="avail-day"><span class="d">${WD_SHORT[svcs[0].weekday]} ${ddmm(date)}</span>
            ${svcs.map((s) => {
              const off = isOff(date, s.label);
              const past = date < S.today;
              return `<button class="toggle ${off ? 'off' : ''}" ${past ? 'disabled' : ''} data-d="${date}" data-l="${esc(s.label)}">${off ? '✕ Não posso' : '✓'} ${esc(s.label)}</button>`;
            }).join('')}
          </div>`).join('') || '<p class="muted">Nenhum culto neste mês.</p>'}</div>
      </div>`;
    bindMonthNav(renderAvail);
    $$('.toggle[data-d]').forEach((b) => (b.onclick = async () => {
      const date = b.dataset.d, label = b.dataset.l;
      const off = isOff(date, label);
      const svcs = byDay.get(date);
      try {
        if (off) {
          // se estava marcado o dia inteiro, desmarca o dia e mantém os outros cultos
          const whole = mine.some((u) => u.date === date && u.label == null);
          if (whole) {
            await api('/unavailability', { method: 'POST', body: { date, on: false } });
            for (const s of svcs) if (s.label !== label) await api('/unavailability', { method: 'POST', body: { date, label: s.label, on: true } });
          } else {
            await api('/unavailability', { method: 'POST', body: { date, label, on: false } });
          }
        } else {
          await api('/unavailability', { method: 'POST', body: { date, label, on: true } });
        }
        await reloadMonth();
        renderAvail();
      } catch (e) { toast(e.message, true); }
    }));
  }

  // ---------- impressão ----------
  async function printPage() {
    const [cfg, month] = await Promise.all([api(`/teams/${S.teamId}/config`), api(`/teams/${S.teamId}/month/${S.ym}`)]);
    S.cfg = cfg; S.month = month;
    const A = assignMap();
    const team = S.teams.find((t) => t.id === S.teamId);
    let prevWeek = null;
    const rows = month.services.map((s) => {
      const d = new Date(s.date + 'T12:00:00Z');
      const wk = new Date(d); wk.setUTCDate(d.getUTCDate() - d.getUTCDay());
      const key = wk.toISOString().slice(0, 10);
      const ws = prevWeek && prevWeek !== key ? ' week-start' : '';
      prevWeek = key;
      return `<tr class="${s.weekday === 'Quarta' ? 'quarta' : ''}${ws}">
        <td class="dt">${ddmm(s.date)}</td><td>${esc(s.weekday)} · ${esc(s.label)}</td>
        ${cfg.roles.map((r) => { const p = A.get(`${s.id}:${r.id}`); return `<td>${p ? esc(person(p).name) : ''}</td>`; }).join('')}
      </tr>`;
    }).join('');
    document.title = `${team.name} · ${monthName(S.ym)}`;
    $('#app').innerHTML = `
      <div class="print-bar"><button class="btn primary" onclick="window.print()">🖨 Imprimir</button></div>
      <div class="print-page">
        <header><div class="church">Igreja Batista Bíblica do Vale</div><h1>${esc(team.name)} · ${monthName(S.ym)}</h1></header>
        <table class="escala"><thead><tr><th>Data</th><th>Culto</th>${cfg.roles.map((r) => `<th>${esc(r.name)}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody></table>
        <footer>Não pode servir no seu dia? Entre em ${esc(BASE.replace(/^https?:\/\//, ''))} e peça troca.</footer>
      </div>`;
  }

  boot().catch((e) => {
    console.error(e);
    $('#app').innerHTML = `<div class="empty-page"><h1>Algo deu errado</h1><p>${esc(e.message)}</p></div>`;
  });
})();
