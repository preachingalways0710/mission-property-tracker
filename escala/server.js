// ajuda.meuibbv.com — escalas de serviço da IBBV
const path = require('path');
const fs = require('fs');
// Lê o arquivo .env, se existir (as variáveis do hPanel têm prioridade)
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const express = require('express');
const { pool, init, newToken, hashPassword, checkPassword, DEFAULT_PASSWORD } = require('./db');
const { generate } = require('./generator');

// Caminho onde o app vive, por exemplo /escala (vazio = raiz do domínio)
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '').replace(/^(?=[^/])/, '/');
const router = express.Router();
router.use(express.json());

const q = async (sql, params = []) => (await pool.query(sql, params))[0];
const one = async (sql, params = []) => (await q(sql, params))[0];

// ---------- datas ----------
const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
function monthRange(ym) {
  if (!/^\d{4}-\d{2}$/.test(ym)) throw httpError(400, 'Mês inválido');
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { y, m, first: `${ym}-01`, last: `${ym}-${String(last).padStart(2, '0')}`, days: last };
}
const br = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const todayStr = () => {
  // horário de Rondônia (UTC-4)
  const d = new Date(Date.now() - 4 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
};

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- autenticação: nome + senha ----------
async function auth(req, res, next) {
  const token = req.get('x-token');
  if (!token) return res.status(401).json({ error: 'Entre com seu nome e senha.' });
  const me = await one(
    `SELECT p.id, p.name, p.phone, p.is_admin, p.password_hash IS NOT NULL AS has_password
     FROM sessions s JOIN people p ON p.id = s.person_id WHERE s.token = ? AND p.active = 1`,
    [token]
  );
  if (!me) return res.status(401).json({ error: 'Sua sessão terminou. Entre de novo.' });
  req.me = me;
  req.sessionToken = token;
  q('UPDATE sessions SET last_seen = NOW() WHERE token = ?', [token]).catch(() => {});
  next();
}

// Limite de tentativas de senha por pessoa.
const attempts = new Map();
function recentAttempts(personId) {
  const now = Date.now();
  for (const [id, times] of attempts) {
    if (now - times.at(-1) >= 10 * 60 * 1000) attempts.delete(id);
  }
  return (attempts.get(personId) || []).filter((time) => now - time < 10 * 60 * 1000);
}
const adminOnly = (req, res, next) =>
  req.me.is_admin ? next() : res.status(403).json({ error: 'Somente o administrador.' });

async function teamOr404(id) {
  const t = await one('SELECT * FROM teams WHERE id = ?', [id]);
  if (!t) throw httpError(404, 'Equipe não encontrada');
  return t;
}

async function log(teamId, text) {
  await q('INSERT INTO activity (team_id, text) VALUES (?,?)', [teamId, text]);
}

// ---------- carregamento ----------
async function teamConfig(teamId, isAdmin) {
  const roles = await q('SELECT id, name, sort FROM roles WHERE team_id = ? AND active = 1 ORDER BY sort, id', [teamId]);
  const templates = await q('SELECT id, weekday, label, sort FROM service_templates WHERE team_id = ? ORDER BY sort, weekday, id', [teamId]);
  const pr = await q(
    `SELECT pr.person_id, pr.role_id FROM person_roles pr JOIN roles r ON r.id = pr.role_id
     WHERE r.team_id = ? AND r.active = 1`,
    [teamId]
  );
  const cols = isAdmin
    ? 'id, name, phone, active, is_admin, password_hash IS NOT NULL AS has_password'
    : 'id, name, active, is_admin';
  const all = await q(`SELECT ${cols} FROM people ORDER BY name`);
  const rolesOf = new Map();
  for (const { person_id, role_id } of pr) {
    if (!rolesOf.has(person_id)) rolesOf.set(person_id, []);
    rolesOf.get(person_id).push(role_id);
  }
  const people = all
    .map((p) => ({ ...p, roles: rolesOf.get(p.id) || [] }))
    .filter((p) => isAdmin || (p.active && p.roles.length));
  return { roles, templates, people };
}

async function ensureMonth(teamId, ym) {
  const { y, m, first, last, days } = monthRange(ym);
  const [{ n }] = await q('SELECT COUNT(*) AS n FROM services WHERE team_id = ? AND date BETWEEN ? AND ?', [teamId, first, last]);
  if (n > 0) return;
  const templates = await q('SELECT weekday, label, sort FROM service_templates WHERE team_id = ?', [teamId]);
  for (let d = 1; d <= days; d++) {
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const date = `${ym}-${String(d).padStart(2, '0')}`;
    for (const t of templates.filter((t) => t.weekday === wd)) {
      await q('INSERT IGNORE INTO services (team_id, date, label, sort) VALUES (?,?,?,?)', [teamId, date, t.label, t.sort]);
    }
  }
}

async function monthData(teamId, ym) {
  const { first, last } = monthRange(ym);
  const services = await q(
    'SELECT id, date, label, sort FROM services WHERE team_id = ? AND date BETWEEN ? AND ? ORDER BY date, sort, id',
    [teamId, first, last]
  );
  const ids = services.map((s) => s.id);
  const assignments = ids.length
    ? await q('SELECT service_id, role_id, person_id FROM assignments WHERE service_id IN (?)', [ids])
    : [];
  const unavailability = await q('SELECT person_id, date, label FROM unavailability WHERE date BETWEEN ? AND ?', [first, last]);
  const swaps = ids.length
    ? await q(
        `SELECT id, service_id, role_id, from_person_id, to_person_id, status, created_at
         FROM swaps WHERE service_id IN (?) AND status = 'open' ORDER BY created_at`,
        [ids]
      )
    : [];
  for (const s of services) s.weekday = WEEKDAYS[new Date(s.date + 'T12:00:00Z').getUTCDay()];
  return { ym, services, assignments, unavailability, swaps };
}

function isUnavailableFn(unav) {
  const set = new Set(unav.map((u) => `${u.person_id}|${u.date}|${u.label ?? '*'}`));
  return (p, date, label) => set.has(`${p}|${date}|*`) || set.has(`${p}|${date}|${label}`);
}

// ---------- API ----------
const api = express.Router();
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// Lista de nomes para a tela de entrada (só nomes)
api.get('/login-names', wrap(async (req, res) => {
  res.json(await q('SELECT id, name FROM people WHERE active = 1 ORDER BY is_admin DESC, name'));
}));

api.post('/login', wrap(async (req, res) => {
  const { personId, password } = req.body || {};
  if (!Number.isSafeInteger(personId) || personId < 1 || typeof password !== 'string') {
    throw httpError(400, 'Informe seu nome e senha.');
  }
  const failures = recentAttempts(personId);
  if (failures.length >= 10) throw httpError(429, 'Muitas tentativas. Espere alguns minutos.');
  const p = await one('SELECT id, password_hash, is_admin FROM people WHERE id = ? AND active = 1', [personId]);
  if (!p || !checkPassword(password, p.password_hash, p.is_admin)) {
    if (p) attempts.set(personId, [...failures, Date.now()]);
    throw httpError(401, 'Senha incorreta.');
  }
  const token = newToken();
  await q('INSERT INTO sessions (token, person_id) VALUES (?,?)', [token, p.id]);
  attempts.delete(personId);
  res.json({ token });
}));

api.use(wrap(auth));

api.post('/logout', wrap(async (req, res) => {
  await q('DELETE FROM sessions WHERE token = ?', [req.sessionToken]);
  res.json({ ok: true });
}));

api.post('/password', wrap(async (req, res) => {
  const { current, next } = req.body || {};
  const row = await one('SELECT password_hash FROM people WHERE id = ?', [req.me.id]);
  if (!checkPassword(current, row.password_hash, req.me.is_admin)) throw httpError(400, 'A senha atual está errada.');
  if (typeof next !== 'string' || next.length < 4 || next.length > 256) {
    throw httpError(400, 'A nova senha precisa ter de 4 a 256 caracteres.');
  }
  await q('UPDATE people SET password_hash = ? WHERE id = ?', [hashPassword(next), req.me.id]);
  // encerra as outras sessões dele
  await q('DELETE FROM sessions WHERE person_id = ? AND token <> ?', [req.me.id, req.sessionToken]);
  res.json({ ok: true });
}));

api.get('/me', wrap(async (req, res) => {
  const teams = await q('SELECT id, name, slug FROM teams ORDER BY sort, id');
  res.json({ me: req.me, teams, today: todayStr(), defaultPassword: req.me.is_admin ? DEFAULT_PASSWORD : undefined });
}));

api.get('/teams/:teamId/config', wrap(async (req, res) => {
  await teamOr404(req.params.teamId);
  res.json(await teamConfig(req.params.teamId, !!req.me.is_admin));
}));

api.get('/teams/:teamId/month/:ym', wrap(async (req, res) => {
  const teamId = Number(req.params.teamId);
  await teamOr404(teamId);
  await ensureMonth(teamId, req.params.ym);
  const data = await monthData(teamId, req.params.ym);
  if (req.me.is_admin) {
    data.activity = await q('SELECT text, created_at FROM activity WHERE team_id = ? ORDER BY id DESC LIMIT 15', [teamId]);
  }
  res.json(data);
}));

// Próximas escalas do usuário (todas as equipes)
api.get('/my', wrap(async (req, res) => {
  const today = todayStr();
  const mine = await q(
    `SELECT s.id AS service_id, s.date, s.label, s.team_id, r.id AS role_id, r.name AS role,
       (SELECT id FROM swaps w WHERE w.service_id = s.id AND w.role_id = r.id AND w.status = 'open' LIMIT 1) AS open_swap_id
     FROM assignments a JOIN services s ON s.id = a.service_id JOIN roles r ON r.id = a.role_id
     WHERE a.person_id = ? AND s.date >= ? ORDER BY s.date, s.sort LIMIT 40`,
    [req.me.id, today]
  );
  for (const s of mine) s.weekday = WEEKDAYS[new Date(s.date + 'T12:00:00Z').getUTCDay()];
  const myRoles = (await q('SELECT role_id FROM person_roles WHERE person_id = ?', [req.me.id])).map((r) => r.role_id);
  // Trocas abertas que eu posso aceitar
  let open = await q(
    `SELECT w.id, w.service_id, w.role_id, w.from_person_id, p.name AS from_name, s.date, s.label, s.team_id, r.name AS role
     FROM swaps w JOIN services s ON s.id = w.service_id JOIN roles r ON r.id = w.role_id JOIN people p ON p.id = w.from_person_id
     WHERE w.status = 'open' AND s.date >= ? AND w.from_person_id <> ? ORDER BY s.date, s.sort`,
    [today, req.me.id]
  );
  const busy = new Set(
    (await q('SELECT a.service_id FROM assignments a WHERE a.person_id = ?', [req.me.id])).map((r) => r.service_id)
  );
  const unav = isUnavailableFn(await q('SELECT person_id, date, label FROM unavailability WHERE person_id = ?', [req.me.id]));
  open = open
    .filter((o) => myRoles.includes(o.role_id) && !busy.has(o.service_id) && !unav(req.me.id, o.date, o.label))
    .map((o) => ({ ...o, weekday: WEEKDAYS[new Date(o.date + 'T12:00:00Z').getUTCDay()] }));
  const unavailability = await q(
    'SELECT date, label FROM unavailability WHERE person_id = ? AND date >= ? ORDER BY date',
    [req.me.id, today]
  );
  res.json({ mine, open, unavailability });
}));

// Arrastar e soltar: move, troca ou remove
api.post('/teams/:teamId/move', adminOnly, wrap(async (req, res) => {
  const teamId = Number(req.params.teamId);
  const { personId, from, to, ym } = req.body; // from/to: {serviceId, roleId} | null
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const get = async (slot) =>
      slot
        ? (await conn.query('SELECT person_id FROM assignments WHERE service_id = ? AND role_id = ?', [slot.serviceId, slot.roleId]))[0][0]?.person_id ?? null
        : null;
    const set = async (slot, pid) => {
      await conn.query('DELETE FROM assignments WHERE service_id = ? AND role_id = ?', [slot.serviceId, slot.roleId]);
      if (pid != null) await conn.query('INSERT INTO assignments VALUES (?,?,?)', [slot.serviceId, slot.roleId, pid]);
    };
    const touched = new Set();
    if (from && to) {
      const a = await get(from);
      const b = await get(to);
      await set(to, a);
      await set(from, b); // troca se o destino estava ocupado
      touched.add(from.serviceId).add(to.serviceId);
    } else if (to) {
      await set(to, personId);
      touched.add(to.serviceId);
    } else if (from) {
      await set(from, null);
    }
    // Validação final dos cultos afetados
    for (const sid of touched) {
      const [rows] = await conn.query(
        `SELECT a.person_id, a.role_id, p.name, r.name AS role, s.team_id,
           EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person_id = a.person_id AND pr.role_id = a.role_id) AS ok
         FROM assignments a JOIN people p ON p.id = a.person_id JOIN roles r ON r.id = a.role_id JOIN services s ON s.id = a.service_id
         WHERE a.service_id = ?`,
        [sid]
      );
      const seen = new Set();
      for (const r of rows) {
        if (r.team_id !== teamId) throw httpError(400, 'Culto de outra equipe');
        if (!r.ok) throw httpError(400, `${r.name} não serve em ${r.role}.`);
        if (seen.has(r.person_id)) throw httpError(400, `${r.name} já está neste culto.`);
        seen.add(r.person_id);
      }
    }
    // Trocas abertas sobre um espaço que mudou de dono são canceladas
    for (const slot of [from, to].filter(Boolean)) {
      await conn.query(
        `UPDATE swaps w LEFT JOIN assignments a ON a.service_id = w.service_id AND a.role_id = w.role_id
         SET w.status = 'cancelled', w.resolved_at = NOW()
         WHERE w.status = 'open' AND w.service_id = ? AND w.role_id = ? AND (a.person_id IS NULL OR a.person_id <> w.from_person_id)`,
        [slot.serviceId, slot.roleId]
      );
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  res.json(await monthData(teamId, ym));
}));

api.post('/teams/:teamId/month/:ym/generate', adminOnly, wrap(async (req, res) => {
  const teamId = Number(req.params.teamId);
  const { ym } = req.params;
  await ensureMonth(teamId, ym);
  const data = await monthData(teamId, ym);
  const cfg = await teamConfig(teamId, true);
  const eligible = new Map(
    cfg.people.filter((p) => p.active && p.roles.length).map((p) => [p.id, new Set(p.roles)])
  );
  const fixed = new Map(data.assignments.map((a) => [`${a.service_id}:${a.role_id}`, a.person_id]));
  // Cultos que já passaram não são preenchidos
  const today = todayStr();
  const result = generate({
    services: data.services.filter((s) => s.date >= today),
    roles: cfg.roles,
    eligible,
    isUnavailable: isUnavailableFn(data.unavailability),
    fixed,
  });
  for (const [k, pid] of result) {
    const [sid, rid] = k.split(':').map(Number);
    await q('INSERT INTO assignments VALUES (?,?,?) ON DUPLICATE KEY UPDATE person_id = VALUES(person_id)', [sid, rid, pid]);
  }
  await log(teamId, `Escala de ${ym.slice(5)}/${ym.slice(0, 4)} gerada automaticamente (${result.size} espaços preenchidos).`);
  res.json(await monthData(teamId, ym));
}));

api.post('/teams/:teamId/month/:ym/clear', adminOnly, wrap(async (req, res) => {
  const teamId = Number(req.params.teamId);
  const { first, last } = monthRange(req.params.ym);
  await q(
    `DELETE a FROM assignments a JOIN services s ON s.id = a.service_id
     WHERE s.team_id = ? AND s.date BETWEEN ? AND ?`,
    [teamId, first, last]
  );
  await q(
    `UPDATE swaps w JOIN services s ON s.id = w.service_id SET w.status = 'cancelled', w.resolved_at = NOW()
     WHERE w.status = 'open' AND s.team_id = ? AND s.date BETWEEN ? AND ?`,
    [teamId, first, last]
  );
  res.json(await monthData(teamId, req.params.ym));
}));

// Recria os cultos do mês a partir do modelo semanal (apaga a escala do mês)
api.post('/teams/:teamId/month/:ym/rebuild', adminOnly, wrap(async (req, res) => {
  const teamId = Number(req.params.teamId);
  const { first, last } = monthRange(req.params.ym);
  await q('DELETE FROM services WHERE team_id = ? AND date BETWEEN ? AND ?', [teamId, first, last]);
  await ensureMonth(teamId, req.params.ym);
  res.json(await monthData(teamId, req.params.ym));
}));

// ---------- indisponibilidade ----------
api.post('/unavailability', wrap(async (req, res) => {
  const { date, label = null, on } = req.body;
  const personId = req.me.is_admin && req.body.personId ? Number(req.body.personId) : req.me.id;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw httpError(400, 'Data inválida');
  if (on) {
    await q('INSERT IGNORE INTO unavailability (person_id, date, label) VALUES (?,?,?)', [personId, date, label]);
    if (label == null) await q('DELETE FROM unavailability WHERE person_id = ? AND date = ? AND label IS NOT NULL', [personId, date]);
  } else if (label == null) {
    await q('DELETE FROM unavailability WHERE person_id = ? AND date = ?', [personId, date]);
  } else {
    await q('DELETE FROM unavailability WHERE person_id = ? AND date = ? AND label = ?', [personId, date, label]);
  }
  res.json({ ok: true });
}));

// ---------- trocas ----------
api.post('/swaps', wrap(async (req, res) => {
  const { serviceId, roleId } = req.body;
  const a = await one(
    `SELECT a.*, s.team_id, s.date, s.label, r.name AS role FROM assignments a
     JOIN services s ON s.id = a.service_id JOIN roles r ON r.id = a.role_id
     WHERE a.service_id = ? AND a.role_id = ?`,
    [serviceId, roleId]
  );
  if (!a || (a.person_id !== req.me.id && !req.me.is_admin)) throw httpError(403, 'Essa escala não é sua.');
  const existing = await one("SELECT id FROM swaps WHERE service_id = ? AND role_id = ? AND status = 'open'", [serviceId, roleId]);
  if (existing) return res.json({ id: existing.id });
  const r = await q('INSERT INTO swaps (service_id, role_id, from_person_id) VALUES (?,?,?)', [serviceId, roleId, a.person_id]);
  const who = await one('SELECT name FROM people WHERE id = ?', [a.person_id]);
  await log(a.team_id, `${who.name} pediu troca: ${a.role}, ${br(a.date)} (${a.label}).`);
  res.json({ id: r.insertId });
}));

api.post('/swaps/:id/cancel', wrap(async (req, res) => {
  const w = await one("SELECT * FROM swaps WHERE id = ? AND status = 'open'", [req.params.id]);
  if (!w) throw httpError(404, 'Pedido não encontrado.');
  if (w.from_person_id !== req.me.id && !req.me.is_admin) throw httpError(403, 'Esse pedido não é seu.');
  await q("UPDATE swaps SET status = 'cancelled', resolved_at = NOW() WHERE id = ?", [w.id]);
  res.json({ ok: true });
}));

api.post('/swaps/:id/accept', wrap(async (req, res) => {
  const conn = await pool.getConnection();
  let info;
  try {
    await conn.beginTransaction();
    const [[w]] = await conn.query(
      `SELECT w.*, s.date, s.label, s.team_id, r.name AS role, p.name AS from_name FROM swaps w
       JOIN services s ON s.id = w.service_id JOIN roles r ON r.id = w.role_id JOIN people p ON p.id = w.from_person_id
       WHERE w.id = ? FOR UPDATE`,
      [req.params.id]
    );
    if (!w || w.status !== 'open') throw httpError(409, 'Alguém já aceitou ou o pedido foi cancelado.');
    const me = req.me.id;
    if (w.from_person_id === me) throw httpError(400, 'Você não pode aceitar o seu próprio pedido.');
    const [[ok]] = await conn.query('SELECT 1 AS ok FROM person_roles WHERE person_id = ? AND role_id = ?', [me, w.role_id]);
    if (!ok) throw httpError(400, `Você não está cadastrado para ${w.role}.`);
    const [[busy]] = await conn.query('SELECT 1 AS b FROM assignments WHERE service_id = ? AND person_id = ?', [w.service_id, me]);
    if (busy) throw httpError(400, 'Você já está escalado neste culto.');
    const [upd] = await conn.query(
      'UPDATE assignments SET person_id = ? WHERE service_id = ? AND role_id = ? AND person_id = ?',
      [me, w.service_id, w.role_id, w.from_person_id]
    );
    if (!upd.affectedRows) throw httpError(409, 'A escala mudou. Atualize a página.');
    await conn.query("UPDATE swaps SET status = 'accepted', to_person_id = ?, resolved_at = NOW() WHERE id = ?", [me, w.id]);
    await conn.query('INSERT INTO activity (team_id, text) VALUES (?,?)', [
      w.team_id,
      `${req.me.name} assumiu ${w.role} no lugar de ${w.from_name}, ${br(w.date)} (${w.label}).`,
    ]);
    await conn.commit();
    info = w;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  res.json({ ok: true, from_name: info.from_name });
}));

// ---------- configurações (admin) ----------
api.post('/people', adminOnly, wrap(async (req, res) => {
  const { name, phone = null } = req.body;
  if (!name?.trim()) throw httpError(400, 'Informe o nome.');
  const r = await q('INSERT INTO people (name, phone, token) VALUES (?,?,?)',
    [name.trim(), phone || null, newToken()]);
  res.json({ id: r.insertId });
}));

api.put('/people/:id', adminOnly, wrap(async (req, res) => {
  const { name, phone, active, teamId, roles } = req.body;
  const id = Number(req.params.id);
  if (name != null) await q('UPDATE people SET name = ? WHERE id = ?', [String(name).trim(), id]);
  if (phone !== undefined) await q('UPDATE people SET phone = ? WHERE id = ?', [phone ? String(phone).replace(/\D/g, '') : null, id]);
  if (active != null) {
    await q('UPDATE people SET active = ? WHERE id = ?', [active ? 1 : 0, id]);
    if (!active) await q('DELETE FROM sessions WHERE person_id = ?', [id]);
  }
  if (teamId && Array.isArray(roles)) {
    await q(
      'DELETE pr FROM person_roles pr JOIN roles r ON r.id = pr.role_id WHERE pr.person_id = ? AND r.team_id = ?',
      [id, teamId]
    );
    for (const rid of roles) {
      const r = await one('SELECT id FROM roles WHERE id = ? AND team_id = ?', [rid, teamId]);
      if (r) await q('INSERT IGNORE INTO person_roles VALUES (?,?)', [id, rid]);
    }
  }
  res.json({ ok: true });
}));

// Volta a senha para a senha inicial e encerra as sessões dele
api.post('/people/:id/reset-password', adminOnly, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const person = await one('SELECT is_admin FROM people WHERE id = ?', [id]);
  if (!person) throw httpError(404, 'Pessoa não encontrada.');
  if (person.is_admin) throw httpError(400, 'Para a senha do administrador, use "Mudar senha".');
  await q('UPDATE people SET password_hash = NULL WHERE id = ? AND is_admin = 0', [id]);
  await q('DELETE FROM sessions WHERE person_id = ?', [id]);
  res.json({ ok: true });
}));

api.post('/teams/:teamId/roles', adminOnly, wrap(async (req, res) => {
  const { name } = req.body;
  if (!name?.trim()) throw httpError(400, 'Informe o nome da função.');
  const [{ m }] = await q('SELECT COALESCE(MAX(sort), -1) AS m FROM roles WHERE team_id = ?', [req.params.teamId]);
  await q('INSERT INTO roles (team_id, name, sort) VALUES (?,?,?)', [req.params.teamId, name.trim(), m + 1]);
  res.json({ ok: true });
}));

api.put('/roles/:id', adminOnly, wrap(async (req, res) => {
  const { name, sort, active } = req.body;
  if (name != null) await q('UPDATE roles SET name = ? WHERE id = ?', [String(name).trim(), req.params.id]);
  if (sort != null) await q('UPDATE roles SET sort = ? WHERE id = ?', [Number(sort), req.params.id]);
  if (active != null) await q('UPDATE roles SET active = ? WHERE id = ?', [active ? 1 : 0, req.params.id]);
  res.json({ ok: true });
}));

api.post('/teams/:teamId/templates', adminOnly, wrap(async (req, res) => {
  const { weekday, label } = req.body;
  if (!(weekday >= 0 && weekday <= 6) || !label?.trim()) throw httpError(400, 'Informe o dia e o nome do culto.');
  const [{ m }] = await q('SELECT COALESCE(MAX(sort), -1) AS m FROM service_templates WHERE team_id = ?', [req.params.teamId]);
  await q('INSERT INTO service_templates (team_id, weekday, label, sort) VALUES (?,?,?,?)', [req.params.teamId, weekday, label.trim(), m + 1]);
  res.json({ ok: true });
}));

api.delete('/templates/:id', adminOnly, wrap(async (req, res) => {
  await q('DELETE FROM service_templates WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
}));

router.use('/api', api);

// ---------- páginas ----------
const pub = path.join(__dirname, 'public');
const indexHtml = fs
  .readFileSync(path.join(pub, 'index.html'), 'utf8')
  .replaceAll('{{BASE}}', BASE_PATH);
const spa = (req, res) => res.type('html').set('Cache-Control', 'no-cache').send(indexHtml);
router.get('/', spa);
router.get('/p/:token', (req, res) => res.redirect(BASE_PATH + '/'));
router.get('/imprimir', spa);
router.use(express.static(pub, { index: false, maxAge: '1h' }));

router.use((err, req, res, next) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Erro no servidor.' });
});

// Para usar dentro de outro app Express:
//   const escala = require('./escala/server');
//   await escala.init();
//   app.use('/escala', escala.router);   // e BASE_PATH=/escala
module.exports = { router, init, BASE_PATH };

// Rodando sozinho: node server.js
if (require.main === module) {
  const app = express();
  app.disable('x-powered-by');
  app.use(BASE_PATH || '/', router);
  if (BASE_PATH) app.get('/', (req, res) => res.redirect(BASE_PATH + '/'));
  const PORT = process.env.PORT || 3000;
  init()
    .then(() => app.listen(PORT, () => console.log(`[escala] rodando em http://localhost:${PORT}${BASE_PATH}/`)))
    .catch((e) => {
      console.error('[escala] Falha ao iniciar o banco de dados:', e.message);
      process.exit(1);
    });
}
