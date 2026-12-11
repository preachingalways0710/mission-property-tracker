// Gera uma escala equilibrada para os espaços vazios de um mês.
// Regras fixas: só funções permitidas, uma função por pessoa em cada culto,
// ninguém escalado quando marcou indisponível.
// Equilíbrio: total parecido entre todos, cada função dividida entre quem pode,
// evitar a mesma função em cultos seguidos.

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * @param {object} p
 * @param {Array<{id:number,date:string,label:string}>} p.services ordenados
 * @param {Array<{id:number}>} p.roles
 * @param {Map<number, Set<number>>} p.eligible personId -> roleIds
 * @param {(personId:number, date:string, label:string)=>boolean} p.isUnavailable
 * @param {Map<string, number>} p.fixed "serviceId:roleId" -> personId (já preenchidos)
 * @returns {Map<string, number>} somente os novos preenchimentos
 */
function generate({ services, roles, eligible, isUnavailable, fixed }) {
  const people = [...eligible.keys()];
  const roleIds = roles.map((r) => r.id);
  const eligibleFor = new Map(roleIds.map((rid) => [rid, people.filter((p) => eligible.get(p).has(rid))]));

  const emptySlots = services.map((s) =>
    roleIds.filter((rid) => !fixed.has(`${s.id}:${rid}`) && eligibleFor.get(rid).length > 0)
  );

  function cost(plan) {
    const total = new Map(people.map((p) => [p, 0]));
    const byRole = new Map();
    let c = 0;
    let prev = null;
    for (const s of services) {
      const cur = new Map(); // person -> role
      for (const rid of roleIds) {
        const p = plan.get(`${s.id}:${rid}`);
        if (p == null) {
          if (eligibleFor.get(rid).length) c += 1000;
          continue;
        }
        if (!total.has(p)) continue;
        total.set(p, total.get(p) + 1);
        byRole.set(`${p}:${rid}`, (byRole.get(`${p}:${rid}`) || 0) + 1);
        cur.set(p, rid);
        if (prev && prev.get(p) === rid) c += 3;
      }
      prev = cur;
    }
    const vals = [...total.values()];
    const avg = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
    c += 4 * vals.reduce((a, v) => a + (v - avg) ** 2, 0);
    for (const rid of roleIds) {
      const el = eligibleFor.get(rid);
      if (!el.length) continue;
      const counts = el.map((p) => byRole.get(`${p}:${rid}`) || 0);
      const ra = counts.reduce((a, b) => a + b, 0) / el.length;
      c += counts.reduce((a, v) => a + (v - ra) ** 2, 0);
    }
    return c;
  }

  // Preenche os espaços vazios de um culto com uma escolha aleatória válida
  function fillService(plan, si, totals) {
    const s = services[si];
    const used = new Set();
    for (const rid of roleIds) {
      const p = fixed.get(`${s.id}:${rid}`);
      if (p != null) used.add(p);
    }
    for (const rid of emptySlots[si]) plan.delete(`${s.id}:${rid}`);
    const order = shuffle([...emptySlots[si]]).sort(
      (a, b) => eligibleFor.get(a).length - eligibleFor.get(b).length
    );
    for (const rid of order) {
      const cands = eligibleFor
        .get(rid)
        .filter((p) => !used.has(p) && !isUnavailable(p, s.date, s.label));
      if (!cands.length) continue;
      let best = null;
      let bestScore = Infinity;
      for (const p of cands) {
        const score = (totals ? totals.get(p) || 0 : 0) + Math.random() * 1.5;
        if (score < bestScore) {
          bestScore = score;
          best = p;
        }
      }
      plan.set(`${s.id}:${rid}`, best);
      used.add(best);
      if (totals) totals.set(best, (totals.get(best) || 0) + 1);
    }
  }

  let best = null;
  let bestCost = Infinity;
  const restarts = services.length ? 300 : 0;
  for (let r = 0; r < restarts; r++) {
    const plan = new Map(fixed);
    const totals = new Map();
    for (const p of fixed.values()) totals.set(p, (totals.get(p) || 0) + 1);
    for (let si = 0; si < services.length; si++) fillService(plan, si, totals);
    // melhoria local
    let c = cost(plan);
    for (let it = 0; it < 200; it++) {
      const si = Math.floor(Math.random() * services.length);
      if (!emptySlots[si].length) continue;
      const backup = emptySlots[si].map((rid) => [rid, plan.get(`${services[si].id}:${rid}`)]);
      fillService(plan, si, null);
      const nc = cost(plan);
      if (nc <= c) c = nc;
      else
        for (const [rid, p] of backup) {
          const k = `${services[si].id}:${rid}`;
          if (p == null) plan.delete(k);
          else plan.set(k, p);
        }
    }
    if (c < bestCost) {
      bestCost = c;
      best = plan;
    }
  }

  const result = new Map();
  if (best) for (const [k, p] of best) if (!fixed.has(k)) result.set(k, p);
  return result;
}

module.exports = { generate };
