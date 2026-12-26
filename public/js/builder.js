(() => {
  const CW = 132,
    CH = 148,
    PG = 36,
    UG = 34,
    RH = 236,
    LOGO = document.querySelector('#home img').getAttribute('src'),
    SITE = document.querySelector('#home b').textContent;
  const BOOT = JSON.parse(document.getElementById('boot').textContent),
    LIVE = BOOT.mode === 'tree',
    API = '/api/trees/' + BOOT.tree;
  const $ = (s, from = document) => from.querySelector(s),
    $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt() + ';');
  const svg = (d) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    undo: svg('<path d="M4 9h10a6 6 0 010 12h-3M4 9l5-5M4 9l5 5"/>'),
    redo: svg('<path d="M20 9H10a6 6 0 000 12h3M20 9l-5-5M20 9l-5 5"/>'),
    connect: svg('<circle cx="5" cy="12" r="3"/><circle cx="19" cy="12" r="3"/><path d="M8 12h8"/>'),
    arrange: svg(
      '<rect x="9" y="3" width="6" height="5"/><rect x="3" y="16" width="6" height="5"/><rect x="15" y="16" width="6" height="5"/><path d="M12 8v4M6 16v-4h12v4"/>',
    ),
    members: svg('<circle cx="10" cy="10" r="6"/><path d="M15 15l6 6"/>'),
    invite: svg('<circle cx="9" cy="8" r="4"/><path d="M2 21c0-5 3-7 7-7s7 2 7 7M19 6v6M16 9h6"/>'),
    m: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8" r="5"/><path d="M2 24c0-7 4-10 10-10s10 3 10 10z"/></svg>',
    f: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C7 2 5.500 6 5.500 10c0 3-1 4.500-2 5.500h17c-1-1-2-2.500-2-5.500 0-4-1.500-8-6.500-8z"/><path d="M2 24c0-6 4-8.500 10-8.500S22 18 22 24z"/></svg>',
  };
  /* ---------- data: people + relationships ---------- */
  /* rel.type: parent (a is parent of b), partner (a,b), sibling (a,b; only while parents are unknown) */
  let S = { me: null, people: {}, rels: [], manual: false },
    viewer = null,
    sel = null,
    editing = false,
    z = 1,
    cam = { x: 0, y: 0 },
    past = [],
    future = [],
    link = null,
    q = '',
    org = { x: 0, y: 0 },
    ids = [];
  const P = (id) => S.people[id],
    nm = (p) => p?.name || 'Name not added',
    first = (p) => nm(p).split(' ')[0];
  const parents = (id) => S.rels.filter((r) => r.type === 'parent' && r.b === id).map((r) => r.a),
    kids = (id) => S.rels.filter((r) => r.type === 'parent' && r.a === id).map((r) => r.b);
  const pair = (t, id) => S.rels.filter((r) => r.type === t && (r.a === id || r.b === id)).map((r) => (r.a === id ? r.b : r.a)),
    partners = (id) => pair('partner', id);
  const sibs = (id) => [...new Set([...pair('sibling', id), ...parents(id).flatMap(kids)])].filter((x) => x !== id);
  const isAnc = (a, b, seen = new Set()) => parents(b).some((p) => p === a || (!seen.has(p) && (seen.add(p), isAnc(a, p, seen))));
  const newId = (k) => k + [...crypto.getRandomValues(new Uint8Array(10))].map((n) => n.toString(16).padStart(2, '0')).join('');
  function person(o) {
    const id = newId('p');
    S.people[id] = {
      id,
      name: '',
      g: 'm',
      photo: '',
      fb: '',
      ig: '',
      li: '',
      email: '',
      phone: '',
      addr: '',
      about: '',
      priv: 'family',
      access: 'none',
      joined: false,
      invite: null,
      x: 0,
      y: 0,
      ...o,
    };
    return id;
  }
  function problem(t, a, b) {
    if (a === b) return 'Choose two different people.';
    const A = P(a),
      B = P(b),
      has = (t, x, y) => S.rels.some((r) => r.type === t && r.a === x && r.b === y);
    if (t === 'parent') {
      if (has(t, a, b)) return `${nm(A)} is already a parent of ${nm(B)}.`;
      if (parents(b).length > 1) return `${nm(B)} already has two parents. Remove one first.`;
      if (isAnc(b, a)) return `${nm(B)} is an ancestor of ${nm(A)}, so this cannot be saved.`;
      if (partners(a).includes(b)) return 'They are saved as partners. Remove that first.';
      if (sibs(a).includes(b)) return 'They are saved as siblings. Remove that first.';
    }
    if (t === 'partner') {
      if (partners(a).includes(b)) return 'They are already partners.';
      if (isAnc(a, b) || isAnc(b, a)) return 'A parent or grandparent cannot be saved as a partner.';
      if (sibs(a).includes(b)) return 'They are saved as siblings. Remove that first.';
    }
    if (t === 'sibling') {
      if (sibs(a).includes(b)) return 'They are already siblings.';
      if (isAnc(a, b) || isAnc(b, a)) return 'A parent or grandparent cannot be saved as a sibling.';
      if (partners(a).includes(b)) return 'They are saved as partners. Remove that first.';
      if (parents(a).length && parents(b).length) return 'They already have different parents. Change the parents first.';
      const [w, o] = parents(a).length ? [a, b] : [b, a];
      if (parents(w).some((p) => p === o || isAnc(o, p))) return 'This does not fit with the relationships already saved.';
    }
    return '';
  }
  function relate(t, a, b) {
    const e = problem(t, a, b);
    if (e) return e;
    if (t === 'sibling') {
      const pa = parents(a),
        pb = parents(b);
      if (pa.length || pb.length) {
        const [w, o] = pa.length ? [pa, b] : [pb, a];
        for (const p of w) relate('parent', p, o);
        return '';
      }
    }
    S.rels.push({ id: newId('r'), type: t, a, b });
    if (t === 'parent')
      for (const s of pair('sibling', b)) {
        S.rels = S.rels.filter((r) => !(r.type === 'sibling' && [r.a, r.b].includes(b) && [r.a, r.b].includes(s)));
        for (const p of parents(b)) if (!problem('parent', p, s)) relate('parent', p, s);
      }
    return '';
  }
  /* relationship label, worked out from the saved data */
  function up(id) {
    const m = new Map([[id, 0]]),
      qv = [id];
    while (qv.length) {
      const x = qv.shift(),
        d = m.get(x) + 1;
      for (const y of [...parents(x), ...S.rels.filter((r) => r.type === 'sibling' && (r.a === x || r.b === x)).map((r) => '~' + r.id)])
        if (!m.has(y)) {
          m.set(y, d);
          if (y[0] !== '~') qv.push(y);
        }
    }
    return m;
  }
  function blood(a, b) {
    const A = up(a),
      B = up(b);
    let best = null;
    for (const [k, u] of A)
      if (B.has(k)) {
        const d = B.get(k);
        if (!best || u + d < best[0] + best[1]) best = [u, d];
      }
    if (!best) return '';
    const [u, d] = best,
      m = P(b).g === 'm',
      w = (x, y) => (m ? x : y),
      gr = (n) => 'Great-'.repeat(Math.max(0, n));
    let s = '';
    if (u === 0 && d === 0) return 'You';
    if (d === 0) s = u === 1 ? w('Father', 'Mother') : gr(u - 2) + w('Grandfather', 'Grandmother');
    else if (u === 0) s = d === 1 ? w('Son', 'Daughter') : gr(d - 2) + w('Grandson', 'Granddaughter');
    else if (u === 1 && d === 1) s = w('Brother', 'Sister');
    else if (d === 1) s = gr(u - 2) + w('Uncle', 'Aunt');
    else if (u === 1) s = gr(d - 2) + w('Nephew', 'Niece');
    else s = 'Cousin';
    return s.replace(/-G/g, '-g');
  }
  function kin(id, from = viewer || S.me) {
    if (id === from) return 'You';
    const b = blood(from, id);
    if (b) return b;
    const m = P(id).g === 'm',
      w = (x, y) => (m ? x : y);
    if (partners(from).includes(id)) return w('Husband', 'Wife');
    for (const p of partners(id)) {
      const k = blood(from, p);
      if (k) {
        if (k === 'You') continue;
        if (/other$|ister$/.test(k) && /^(Brother|Sister)$/.test(k)) return w('Brother', 'Sister') + '-in-law';
        if (/^(Son|Daughter)$/.test(k)) return w('Son', 'Daughter') + '-in-law';
        if (/uncle$|aunt$/i.test(k)) return w('Uncle', 'Aunt');
        return k + '’s partner';
      }
    }
    for (const p of partners(from)) {
      const k = blood(p, id);
      if (k) {
        if (/^(Father|Mother|Brother|Sister)$/.test(k)) return k + '-in-law';
        if (/^(Son|Daughter)$/.test(k)) return 'Step' + k.toLowerCase();
        return 'Partner’s ' + k.toLowerCase();
      }
    }
    const seen = new Set([from]),
      s = [from];
    while (s.length) {
      const x = s.pop();
      for (const y of near(x))
        if (!seen.has(y)) {
          seen.add(y);
          s.push(y);
        }
    }
    return seen.has(id) ? 'Relative' : 'Not connected';
  }
  const near = (id) => [...parents(id), ...kids(id), ...partners(id), ...pair('sibling', id)];
  /* ---------- roles and privacy ---------- */
  const role = () => P(viewer)?.access || 'none',
    canEdit = (id) => ['admin', 'editor'].includes(role()) || id === viewer,
    canTree = () => ['admin', 'editor'].includes(role()),
    isAdmin = () => role() === 'admin';
  const PRIV = { family: 'Family members who have joined', editors: 'Admins and editors only', me: 'Only this person' };
  function canSee(p) {
    if (LIVE) return !p.hidden;
    if (p.id === viewer) return true;
    if (p.priv === 'family') return !!P(viewer)?.joined;
    if (p.priv === 'editors') return canTree();
    return !p.joined && isAdmin();
  }
  const ROLE = { none: 'No login', viewer: 'Viewer', editor: 'Editor', admin: 'Admin' };
  /* ---------- plan ---------- */
  let plan = { name: 'Sample', memberLimit: null, invites: true, watermark: true, allThemes: true },
    treeTitle = '';
  const limit = () => (LIVE ? plan.memberLimit : null),
    owner = () => !LIVE || P(viewer)?.owner,
    planName = () => plan.name;
  function upgrade(t, m) {
    openD(
      `<div class="in">${head(t)}<p>${esc(m)}</p>${owner() ? '<a class="b go" href="/pricing">See plans</a>' : '<p class="note">The person who created this tree can upgrade the plan.</p>'}<button type="button" class="b" data-do="closed">Not now</button></div>`,
    );
  }
  /* ---------- undo, save ---------- */
  const copy = () => ({
    me: S.me,
    manual: S.manual,
    rels: S.rels.map((r) => ({ ...r })),
    people: Object.fromEntries(Object.entries(S.people).map(([k, p]) => [k, { ...p }])),
  });
  function snap() {
    past.push(copy());
    if (past.length > 80) past.shift();
    future = [];
  }
  const SERVER = ['joined', 'access', 'invite', 'hidden', 'owner'];
  function travel(from, to) {
    if (!from.length) return;
    to.push(copy());
    const now = S.people;
    S = from.pop();
    /* undo never changes who has joined or been invited: that lives on the server */
    if (LIVE) {
      for (const p of Object.values(S.people))
        if (now[p.id]) {
          for (const k of SERVER) p[k] = now[p.id][k];
          if (p.hidden) for (const k of ['email', 'phone', 'addr', 'priv']) p[k] = now[p.id][k];
        }
      for (const p of Object.values(now)) if (p.joined && !S.people[p.id]) S.people[p.id] = p;
    } else if (!P(viewer)?.joined) viewer = S.me;
    if (!P(sel)) sel = null;
    editing = false;
    draw();
  }
  /* ---------- saving to the server ---------- */
  let version = 0,
    saved = '',
    saving = false,
    saveTimer,
    waitMs = 2000,
    ready = false;
  const LOST = 'No connection. Check your internet and try again.';
  async function call(method, path, body) {
    const raw = body instanceof Blob;
    let res;
    try {
      res = await fetch(path, {
        method,
        headers: body ? { 'Content-Type': raw ? body.type : 'application/json' } : {},
        body: raw ? body : body && JSON.stringify(body),
      });
    } catch {
      throw Object.assign(new Error(LOST), { status: 0 });
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      location.href = '/login?next=/trees/' + BOOT.tree;
      throw Object.assign(new Error('Sign in to continue.'), { status: 401 });
    }
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: res.status, code: data.code });
    return data;
  }
  const slim = (p) => ({
    id: p.id,
    name: p.name,
    g: p.g,
    photo: p.photo,
    fb: p.fb,
    ig: p.ig,
    li: p.li,
    email: p.email,
    phone: p.phone,
    addr: p.addr,
    about: p.about,
    priv: p.priv,
    x: p.x,
    y: p.y,
  });
  const state = () =>
    canTree() ? JSON.stringify({ handPlaced: S.manual, people: Object.values(S.people).map(slim), rels: S.rels }) : JSON.stringify(slim(P(viewer)));
  function showSave(t, bad) {
    const e = $('#save');
    e.textContent = t;
    e.classList.toggle('bad', !!bad);
  }
  function store() {
    if (!LIVE || !ready) return;
    if (state() === saved) {
      if (!saving) showSave('Saved');
      return;
    }
    showSave('Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => flush().catch(() => {}), 500);
  }
  async function flush() {
    clearTimeout(saveTimer);
    if (!LIVE) return;
    if (saving) return saving;
    const now = state();
    if (now === saved) return;
    saving = (async () => {
      try {
        const data = canTree() ? await call('PUT', API, { version, ...JSON.parse(now) }) : await call('PUT', API + '/me', JSON.parse(now));
        version = data.version;
        saved = now;
        waitMs = 2000;
      } catch (e) {
        if (e.status === 0 || e.status >= 500 || e.status === 429) {
          showSave('Not saved yet, trying again', true);
          clearTimeout(saveTimer);
          saveTimer = setTimeout(() => flush().catch(() => {}), waitMs);
          waitMs = Math.min(waitMs * 2, 30000);
          throw e;
        }
        if (e.status === 401) throw e;
        if (e.status === 404) {
          saved = now;
          location.href = '/families';
          throw e;
        }
        if (e.status === 409) {
          merge(JSON.parse(saved), JSON.parse(now), await call('GET', API));
          toast('Someone else changed the tree too. Both changes are kept.');
        } else {
          await load();
          toast(e.message);
          throw e;
        }
      } finally {
        saving = null;
      }
      if (state() !== saved) return flush();
      showSave('Saved');
    })();
    return saving;
  }
  const settled = async () => {
    while (saving || state() !== saved) await flush();
  };
  function take(d) {
    const old = sel;
    S = { me: d.tree.root, manual: d.tree.handPlaced, rels: d.rels, people: Object.fromEntries(d.people.map((p) => [p.id, p])) };
    viewer = d.tree.you;
    plan = d.tree.plan;
    PO = Poster.clean(d.tree.poster);
    version = d.tree.version;
    treeTitle = d.tree.name;
    past = [];
    future = [];
    editing = false;
    link = null;
    sel = P(old) ? old : null;
    saved = state();
    ready = true;
  }
  /* another person saved first: put this person's changes on top of the latest tree */
  function merge(base, mine, latest) {
    take(latest);
    const was = new Map(base.people.map((p) => [p.id, p])),
      kept = new Set(mine.people.map((p) => p.id)),
      relWas = new Set(base.rels.map((r) => r.id)),
      relKept = new Set(mine.rels.map((r) => r.id));
    for (const p of mine.people) {
      const b = was.get(p.id),
        now = P(p.id);
      if (!b) S.people[p.id] = { ...p, joined: false, access: 'none', invite: null };
      else if (now) for (const k in p) if (p[k] !== b[k]) now[k] = p[k];
    }
    for (const p of base.people) if (!kept.has(p.id) && P(p.id) && !P(p.id).joined) delete S.people[p.id];
    S.rels = S.rels.filter((r) => (relKept.has(r.id) || !relWas.has(r.id)) && P(r.a) && P(r.b));
    for (const r of mine.rels) if (!relWas.has(r.id) && P(r.a) && P(r.b) && !problem(r.type, r.a, r.b)) S.rels.push(r);
    S.manual = mine.handPlaced;
    draw();
  }
  async function load() {
    take(await call('GET', API));
    draw();
  }
  /* refresh who has joined or been invited, after an action that only the server records */
  async function sync() {
    const d = await call('GET', API);
    if (d.tree.version !== version || state() !== saved) {
      take(d);
      return draw();
    }
    for (const p of d.people) if (P(p.id)) Object.assign(P(p.id), p);
    saved = state();
    draw();
  }
  addEventListener('beforeunload', (e) => {
    if (LIVE && ready && (saving || state() !== saved)) {
      flush()?.catch(() => {});
      e.preventDefault();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && ready) flush()?.catch(() => {});
  });
  let tt;
  function toast(m, undo) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(m)}</span>${undo ? '<button data-do="undo">Undo</button>' : ''}`;
    t.hidden = false;
    clearTimeout(tt);
    tt = setTimeout(() => (t.hidden = true), 5000);
  }
  /* ---------- auto arrange ---------- */
  function component(start, gen) {
    const out = [start],
      seen = new Set(out);
    gen[start] = 0;
    for (let i = 0; i < out.length; i++) {
      const x = out[i],
        go = (y, d) => {
          if (!seen.has(y)) {
            seen.add(y);
            gen[y] = gen[x] + d;
            out.push(y);
          }
        };
      partners(x).forEach((y) => go(y, 0));
      pair('sibling', x).forEach((y) => go(y, 0));
      parents(x).forEach((y) => go(y, -1));
      kids(x).forEach((y) => go(y, 1));
    }
    return out;
  }
  function layout(list, gen) {
    const uo = {},
      units = [],
      par = {},
      kid = {},
      sib = {},
      prt = {};
    for (const id of list) {
      par[id] = parents(id);
      kid[id] = kids(id);
      sib[id] = pair('sibling', id);
      prt[id] = partners(id);
    }
    for (const id of list) {
      if (uo[id]) continue;
      const m = [id];
      uo[id] = 1;
      for (let i = 0; i < m.length; i++)
        for (const y of prt[m[i]])
          if (!uo[y] && gen[y] === gen[id]) {
            uo[y] = 1;
            m.push(y);
          }
      if (m.length === 2 && P(m[0]).g === 'f' && P(m[1]).g === 'm') m.reverse();
      if (m.length > 2) {
        const h = m.reduce((a, b) => (prt[b].length > prt[a].length ? b : a));
        m.splice(m.indexOf(h), 1);
        m.splice(1, 0, h);
      }
      const u = { m, g: gen[id], x: 0, w: m.length * CW + (m.length - 1) * PG };
      units.push(u);
      m.forEach((i) => (uo[i] = u));
    }
    const rows = [...new Set(units.map((u) => u.g))].sort((a, b) => a - b).map((g) => units.filter((u) => u.g === g));
    const off = (u, id) => u.m.indexOf(id) * (CW + PG) - u.w / 2 + CW / 2,
      X = (id) => uo[id].x + off(uo[id], id),
      avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    const place = (row, t) => {
      let c = 0;
      const cs = row.map((u, i) => (i ? (c += (row[i - 1].w + u.w) / 2 + UG) : 0)),
        bl = [];
      row.forEach((u, i) => {
        bl.push({ s: t[i] - cs[i], n: 1 });
        while (bl.length > 1 && bl.at(-2).s / bl.at(-2).n > bl.at(-1).s / bl.at(-1).n) {
          const b = bl.pop();
          bl.at(-1).s += b.s;
          bl.at(-1).n += b.n;
        }
      });
      let i = 0;
      for (const b of bl) for (let k = 0; k < b.n; k++, i++) row[i].x = b.s / b.n + cs[i];
    };
    const aim = (u, dir, sort) => {
      const t = [];
      for (const id of u.m) {
        if (dir <= 0) {
          if (par[id].length) t.push(avg(par[id].map(X)) - off(u, id));
        }
        if (!par[id].length && !u.m.some((i) => kid[i].length))
          for (const s of sib[id]) if (uo[s] !== u) t.push(X(s) - off(u, id) + (uo[s].x > u.x ? -1 : 1) * (sort ? 2 : CW + UG));
      }
      if (dir >= 0) {
        const seen = new Set();
        for (const id of u.m)
          for (const k of kid[id])
            if (!seen.has(k)) {
              seen.add(k);
              t.push(X(k) - avg(par[k].filter((p) => uo[p] === u).map((p) => off(u, p))));
            }
      }
      return t.length ? avg(t) : null;
    };
    const cost = () => {
      let c = 0;
      for (const row of rows) {
        const e = [];
        for (const u of row)
          for (const id of u.m)
            if (par[id].length) {
              const a = avg(par[id].map(X)),
                b = X(id);
              c += Math.abs(a - b);
              e.push([a, b]);
            } else for (const s of sib[id]) c += Math.abs(X(s) - X(id));
        for (let i = 0; i < e.length; i++) for (let j = 0; j < i; j++) if ((e[i][0] - e[j][0]) * (e[i][1] - e[j][1]) < -1) c += 300;
      }
      return c;
    };
    rows.forEach((r) =>
      place(
        r,
        r.map(() => 0),
      ),
    );
    let best = null;
    const keep = () => {
      const c = cost();
      if (!best || c < best.c - 1) best = { c, rows: rows.map((r) => [...r]), m: units.map((u) => [...u.m]), x: units.map((u) => u.x) };
    };
    for (let it = 0; it < 30; it++) {
      const dir = it % 2 ? 1 : -1,
        seq = dir < 0 ? rows : [...rows].reverse();
      for (const row of seq) {
        if (dir < 0)
          for (const u of row)
            if (u.m.length === 2) {
              const [a, b] = u.m.map((i) => (par[i].length ? avg(par[i].map(X)) : null));
              if (a != null && b != null && a > b + 1) u.m.reverse();
            }
        const k = new Map(row.map((u, i) => [u, [aim(u, dir, 1) ?? u.x, i]]));
        if (it < 22) row.sort((a, b) => (Math.abs(k.get(a)[0] - k.get(b)[0]) < 1 ? k.get(a)[1] - k.get(b)[1] : k.get(a)[0] - k.get(b)[0]));
        place(
          row,
          row.map((u) => aim(u, dir) ?? u.x),
        );
      }
      keep();
    }
    best.rows.forEach((r, i) => (rows[i] = r));
    units.forEach((u, i) => {
      u.m = best.m[i];
      u.x = best.x[i];
    });
    for (let i = 0; i < 60; i++)
      for (const row of i % 2 ? rows : [...rows].reverse())
        place(
          row,
          row.map((u) => aim(u, 0) ?? u.x),
        );
    const o = {};
    for (const id of list) o[id] = { x: X(id), y: gen[id] * RH };
    return o;
  }
  function arrange(all) {
    const done = new Set(),
      home = { ...P(S.me) };
    let right = -Infinity;
    const starts = [S.me, ...Object.keys(S.people)];
    for (const s of starts) {
      if (done.has(s)) continue;
      const gen = {},
        list = component(s, gen);
      list.forEach((i) => done.add(i));
      if (s !== S.me && !all) {
        const hits = () =>
          list.some((i) =>
            Object.values(S.people).some(
              (p) => !list.includes(p.id) && done.has(p.id) && Math.abs(p.x - P(i).x) < CW + 16 && Math.abs(p.y - P(i).y) < CH + 30,
            ),
          );
        let g = 0;
        while (hits() && g++ < 400) list.forEach((i) => (P(i).y += 40));
        continue;
      }
      const o = layout(list, gen);
      let dx, dy;
      if (s === S.me) {
        dx = home.x - o[s].x;
        dy = home.y - o[s].y;
      } else {
        const top = Math.min(...list.map((i) => o[i].y));
        dx = right + CW + 90 - Math.min(...list.map((i) => o[i].x));
        dy = home.y - top;
      }
      for (const i of list) {
        P(i).x = o[i].x + dx;
        P(i).y = o[i].y + dy;
        right = Math.max(right, P(i).x);
      }
    }
    S.manual = false;
  }
  function nearSpot(id, a, dy, dx) {
    const p = P(id);
    p.x = a.x + dx;
    p.y = a.y + dy;
    let g = 0;
    while (g++ < 300 && Object.values(S.people).some((o) => o.id !== id && Math.abs(o.x - p.x) < CW + 16 && Math.abs(o.y - p.y) < CH + 30))
      p.x += dx < 0 ? -40 : 40;
  }
  /* ---------- drawing ---------- */
  const face = (p, s) =>
    `<span class="av ${p.g}"${s ? ` style="--s:${s}px;--t:${{ 32: 14, 40: 18, 42: 18, 48: 20, 56: 24, 60: 26, 76: 32, 84: 36 }[s] || 18}px"` : ''}>${p.photo ? `<img src="${esc(p.photo)}" alt="" draggable="false">` : p.name ? esc(p.name[0].toUpperCase()) : IC[p.g]}</span>`;
  function lines() {
    let o = '',
      h = '';
    const fx = (p) => p.x - org.x,
      fy = (p) => p.y - org.y,
      add = (d, rs, c = '') => {
        o += `<path class="${c}${rs.some((r) => r.a === sel || r.b === sel) ? ' hot' : ''}" d="${d}"/>`;
        h += `<path class="hit" data-rel="${rs.map((r) => r.id).join()}" d="${d}"/>`;
      };
    for (const r of S.rels)
      if (r.type !== 'parent') {
        const [a, b] = [P(r.a), P(r.b)].sort((m, n) => m.x - n.x);
        if (r.type === 'sibling') {
          const y = Math.min(fy(a), fy(b)) - CH / 2 - 22;
          add(`M${fx(a)} ${fy(a) - CH / 2}V${y}H${fx(b)}V${fy(b) - CH / 2}`, [r], 'sib');
        } else {
          const blocked = Object.values(S.people).some((p) => p !== a && p !== b && Math.abs(p.y - a.y) < CH / 2 && p.x > a.x && p.x < b.x);
          if (Math.abs(a.y - b.y) < 4 && !blocked) add(`M${fx(a)} ${fy(a)}H${fx(b)}`, [r]);
          else if (blocked && Math.abs(a.y - b.y) < 4) {
            const y = fy(a) + CH / 2 + 14;
            add(`M${fx(a) + 40} ${fy(a) + CH / 2 - 4}V${y}H${fx(b) - 40}V${fy(b) + CH / 2 - 4}`, [r]);
          } else {
            const m = (fx(a) + fx(b)) / 2;
            add(`M${fx(a)} ${fy(a)}H${m}V${fy(b)}H${fx(b)}`, [r]);
          }
        }
      }
    const by = {};
    for (const r of S.rels) if (r.type === 'parent') (by[r.b] ??= []).push(r);
    const lane = {};
    let li = 0;
    for (const c in by) {
      const rs = by[c],
        k = rs
          .map((r) => r.a)
          .sort()
          .join(),
        C = P(c);
      lane[k] ??= li++ % 3;
      const cx = fx(C),
        ct = fy(C) - CH / 2,
        ps = rs.map((r) => P(r.a));
      const tight =
        ps.length === 2 && partners(ps[0].id).includes(ps[1].id) && Math.abs(ps[0].y - ps[1].y) < 4 && Math.abs(ps[0].x - ps[1].x) < CW * 2;
      const bus = ct - 18 - lane[k] * 9;
      if (tight) add(`M${(fx(ps[0]) + fx(ps[1])) / 2} ${fy(ps[0])}V${bus}H${cx}V${ct}`, rs);
      else rs.forEach((r, i) => add(`M${fx(ps[i])} ${fy(ps[i]) + CH / 2}V${bus}H${cx}V${ct}`, [r]));
    }
    return o + h;
  }
  function draw() {
    store();
    const me = P(S.me),
      V = P(viewer),
      all = Object.values(S.people),
      vw = $('#sc').clientWidth,
      vh = $('#sc').clientHeight;
    ids = all.map((p) => p.id);
    $('#fam').textContent =
      `${treeName()} · ${limit() ? `${all.length} of ${limit()} members` : all.length + ' member' + (all.length > 1 ? 's' : '')}`;
    $('#meb').innerHTML = face(V, 40) + `<div>${esc(nm(V))}<small>${ROLE[V.access]}</small></div>`;
    const px = (vw * 0.6) / z,
      py = (vh * 0.6) / z,
      xs = all.map((p) => p.x),
      ys = all.map((p) => p.y);
    org = { x: Math.min(...xs) - CW / 2 - px, y: Math.min(...ys) - CH / 2 - py };
    const W = Math.max(...xs) + CW / 2 + px - org.x,
      H = Math.max(...ys) + CH / 2 + py - org.y;
    $('#stage').style.cssText = `width:${W * z}px;height:${H * z}px`;
    const w = $('#world');
    w.style.cssText = `width:${W}px;height:${H}px;transform:scale(${z})`;
    const ed = canTree();
    w.innerHTML =
      `<svg width="${W}" height="${H}">${lines()}</svg>` +
      all
        .map(
          (p) =>
            `<div class="card${p.id === sel ? ' sel' : ''}${q && !nm(p).toLowerCase().includes(q) ? ' dim' : ''}${link?.a === p.id ? ' drop' : ''}" role="button" tabindex="0" data-id="${p.id}" style="left:${p.x - org.x - CW / 2}px;top:${p.y - org.y - CH / 2}px" aria-label="${esc(nm(p) + ', ' + kin(p.id))}">${face(p)}<strong class="${p.name ? '' : 'no'}">${esc(nm(p))}</strong><em>${esc(kin(p.id))}</em>${p.joined && p.id !== S.me ? '<span class="bdg" title="Joined"></span>' : p.invite ? '<span class="bdg w" title="Invited"></span>' : ''}${ed ? `<button class="plus" data-plus="${p.id}" aria-label="Add a relative of ${esc(nm(p))}"><i>+</i></button><button class="grab" data-grab="${p.id}" tabindex="-1" aria-label="Drag to connect"><i></i></button>` : ''}</div>`,
        )
        .join('');
    look();
    $('#pct').textContent = Math.round(z * 100) + '%';
    for (const [k, a] of [
      ['undo', past.length],
      ['redo', future.length],
    ])
      $$(`[data-do=${k}]`).forEach((b) => (b.disabled = !a));
    $$('[data-do=add],[data-do=connect],[data-do=arrange],.tile').forEach((b) => (b.disabled = !ed));
    $$('[data-do=invite]').forEach((b) => (b.disabled = !isAdmin()));
    $$('[data-do=connect]').forEach((b) => b.classList.toggle('on', !!link));
    names();
    panel();
    hint();
  }
  function names() {
    const l = Object.values(S.people).filter((p) => nm(p).toLowerCase().includes(q) || kin(p.id).toLowerCase().includes(q));
    $('#list').innerHTML =
      l
        .map(
          (p) =>
            `<button class="li${p.id === sel ? ' on' : ''}" data-go="${p.id}">${face(p, 42)}<div>${esc(nm(p))}<small>${esc(kin(p.id))}</small></div>${status(p)}</button>`,
        )
        .join('') || '<p class="note" style="padding:10px 6px">No member matches this search.</p>';
  }
  const status = (p) =>
    p.joined
      ? `<span class="st ok">${ROLE[p.access]}</span>`
      : p.invite
        ? '<span class="st wait">Invited</span>'
        : '<span class="st">No login</span>';
  let quiet = 0;
  function look() {
    const s = $('#sc');
    quiet = 1;
    s.scrollLeft = (cam.x - org.x) * z - s.clientWidth / 2;
    s.scrollTop = (cam.y - org.y) * z - s.clientHeight / 2;
    requestAnimationFrame(() => (quiet = 0));
  }
  $('#sc').addEventListener('scroll', () => {
    if (quiet) return;
    const s = $('#sc');
    cam = { x: (s.scrollLeft + s.clientWidth / 2) / z + org.x, y: (s.scrollTop + s.clientHeight / 2) / z + org.y };
  });
  function zoom(n, cx, cy) {
    n = Math.min(2, Math.max(0.15, n));
    const r = $('#sc').getBoundingClientRect(),
      dx = (cx ?? r.left + r.width / 2) - r.left - r.width / 2,
      dy = (cy ?? r.top + r.height / 2) - r.top - r.height / 2;
    cam.x += dx / z - dx / n;
    cam.y += dy / z - dy / n;
    z = n;
    draw();
  }
  function fit(max = 1) {
    const a = Object.values(S.people),
      xs = a.map((p) => p.x),
      ys = a.map((p) => p.y),
      s = $('#sc'),
      l = Math.min(...xs) - CW / 2,
      r = Math.max(...xs) + CW / 2,
      t = Math.min(...ys) - CH / 2,
      b = Math.max(...ys) + CH / 2;
    z = Math.max(0.15, Math.min(max, (s.clientWidth - 32) / (r - l), (s.clientHeight - 70) / (b - t)));
    cam = { x: (l + r) / 2, y: (t + b) / 2 + 8 };
    draw();
  }
  /* keep a member visible beside or above the open panel */
  function show(id) {
    const p = P(id),
      s = $('#sc'),
      pn = $('#panel'),
      open = !pn.hidden;
    let dx = 0,
      dy = 0;
    if (open) innerWidth > 640 ? (dx = pn.offsetWidth / 2) : (dy = pn.offsetHeight / 2);
    cam = { x: p.x + dx / z, y: p.y + dy / z };
    look();
  }
  function reveal(id) {
    const r = $(`.card[data-id="${id}"]`).getBoundingClientRect(),
      v = $('#view').getBoundingClientRect(),
      pn = $('#panel');
    let R = v.right,
      B = v.bottom;
    if (!pn.hidden) innerWidth > 640 ? (R -= pn.offsetWidth) : (B -= pn.offsetHeight);
    if (r.left < v.left || r.right > R || r.top < v.top || r.bottom > B - 10) show(id);
  }
  function pickOne(id) {
    sel = id;
    editing = false;
    draw();
    reveal(id);
  }
  /* ---------- details panel ---------- */
  const url = (k, v) => {
    v = v.trim();
    if (/^https?:\/\//i.test(v)) return v;
    v = v.replace(/^@/, '');
    if (/^(www\.)?[\w-]+\.com\//i.test(v)) return 'https://' + v;
    return { fb: 'https://www.facebook.com/', ig: 'https://www.instagram.com/', li: 'https://www.linkedin.com/in/' }[k] + encodeURIComponent(v);
  };
  const F = [
    ['fb', 'Facebook'],
    ['ig', 'Instagram'],
    ['li', 'LinkedIn'],
    ['email', 'Email'],
    ['phone', 'Phone'],
    ['addr', 'Address'],
  ];
  function relText(r, id) {
    const o = P(r.a === id ? r.b : r.a),
      m = o.g === 'm';
    return [
      o,
      r.type === 'partner'
        ? m
          ? 'Husband'
          : 'Wife'
        : r.type === 'sibling'
          ? m
            ? 'Brother'
            : 'Sister'
          : r.a === id
            ? m
              ? 'Son'
              : 'Daughter'
            : m
              ? 'Father'
              : 'Mother',
    ];
  }
  function panel() {
    const el = $('#panel'),
      p = P(sel);
    el.hidden = !p;
    if (!p) return;
    const top = el.scrollTop;
    if (editing) {
      el.innerHTML = `<form id="edit" class="stackv"><div class="dh"><h2>Edit details</h2><button type="button" class="x" data-do="cancel" aria-label="Cancel">✕</button></div>${fields(p)}<p class="err" id="eerr" role="alert"></p><div class="rowh"><button class="b go">Save</button><button type="button" class="b" data-do="cancel">Cancel</button></div></form>`;
      return;
    }
    const see = canSee(p),
      rs = S.rels.filter((r) => r.a === p.id || r.b === p.id);
    el.innerHTML = `<div class="stackv"><div class="phead">${face(p)}<div><h2>${esc(nm(p))}</h2><p>${esc(kin(p.id))}</p>${status(p)}</div><button class="x" data-do="close" aria-label="Close">✕</button></div>
 ${canEdit(p.id) || canTree() ? `<div class="rowh">${canEdit(p.id) ? '<button class="b go" data-do="edit">Edit profile</button>' : ''}${canTree() ? `<button class="b" data-plus="${p.id}">Add relative</button>` : ''}${isAdmin() && !p.joined ? `<button class="b gold" data-do="invite1">${p.invite ? 'View invite' : 'Invite'}</button>` : ''}${LIVE && isAdmin() && p.joined && !p.owner ? '<button class="b" data-do="access1">Change access</button>' : ''}</div>` : ''}
 ${p.about ? `<p class="about">${esc(p.about)}</p>` : ''}
 <dl><dt>Gender</dt><dd>${p.g === 'm' ? 'Male' : 'Female'}</dd>${F.map(([k, l]) => {
   const v = p[k],
     secret = ['email', 'phone', 'addr'].includes(k);
   return (
     `<dt>${l}</dt>` +
     (secret && !see
       ? '<dd class="none">Private</dd>'
       : !v
         ? '<dd class="none">Not added</dd>'
         : secret
           ? `<dd>${esc(v)}</dd>`
           : `<dd><a href="${esc(url(k, v))}" target="_blank" rel="noopener noreferrer">${esc(v)}</a></dd>`)
   );
 }).join('')}</dl>
 <p class="note">Phone, email and address: ${PRIV[p.priv].toLowerCase()}.</p>
 <div><h3>Relationships</h3>${
   rs
     .map((r) => {
       const [o, t] = relText(r, p.id);
       return `<div class="rel"><span>${t}: <b>${esc(nm(o))}</b></span>${canTree() ? `<button class="x" data-cut="${r.id}" aria-label="Remove ${t} ${esc(nm(o))}">✕</button>` : ''}</div>`;
     })
     .join('') || '<p class="note">Not connected to anyone yet.</p>'
 }</div>
 ${canTree() ? `<div class="rowh"><button class="b" data-do="connect1">Connect to someone</button>${p.id !== S.me && p.id !== viewer ? '<button class="b red" data-do="del">Delete member</button>' : ''}</div>` : ''}</div>`;
    el.scrollTop = top;
  }
  function fields(p) {
    return `<div class="pick"><span id="eface">${face(p, 76)}</span><div class="stackv" style="gap:6px"><label class="b">${p.photo ? 'Change photo' : 'Add photo'}<input type="file" id="ephoto" accept="image/*" hidden></label></div></div><input type="hidden" id="ephotod" value="${esc(p.photo)}">
 <label class="f">Name<input id="ename" maxlength="60" value="${esc(p.name)}"></label>
 <div class="f">Gender<div class="chips">${[
   ['m', 'Male'],
   ['f', 'Female'],
 ]
   .map(([v, l]) => `<label><input type="radio" name="eg" value="${v}" ${p.g === v ? 'checked' : ''}><span>${l}</span></label>`)
   .join('')}</div></div>
 ${p.id === viewer ? '' : `<p class="f">Relationship to you<br><b style="color:var(--ink);font-size:16px">${esc(kin(p.id))}</b></p>`}
 <label class="f">About ${p.id === viewer ? 'you' : 'this person'}<textarea id="eabout" rows="4" maxlength="600" placeholder="Work, birthplace, stories the family should remember">${esc(p.about || '')}</textarea></label>
 ${F.map(([k, l]) => (['email', 'phone', 'addr'].includes(k) && !canSee(p) ? `<p class="note">${l} is private.</p>` : `<label class="f">${l}<input id="e${k}" maxlength="200" ${k === 'email' ? 'type="email"' : k === 'phone' ? 'type="tel"' : ''} value="${esc(p[k])}"></label>`)).join('')}
 ${
   canSee(p) && (!p.joined || p.id === viewer)
     ? `<label class="f">Who can see phone, email and address<select id="epriv">${Object.entries(PRIV)
         .map(([k, l]) => `<option value="${k}" ${p.priv === k ? 'selected' : ''}>${l}</option>`)
         .join('')}</select></label>`
     : ''
 }`;
  }
  function readFields(p) {
    const o = { name: $('#ename').value.trim(), g: $('[name=eg]:checked').value, about: $('#eabout').value.trim(), photo: $('#ephotod').value };
    for (const [k] of F) if ($('#e' + k)) o[k] = $('#e' + k).value.trim();
    if ($('#epriv')) o.priv = $('#epriv').value;
    return o;
  }
  /* shrink photos before saving */
  function photo(file, done) {
    if (!file) return;
    const u = URL.createObjectURL(file),
      i = new Image();
    i.onload = () => {
      const c = document.createElement('canvas'),
        n = Math.min(i.width, i.height);
      c.width = c.height = 600;
      const x = c.getContext('2d');
      x.fillStyle = '#fff';
      x.fillRect(0, 0, 600, 600);
      x.drawImage(i, (i.width - n) / 2, (i.height - n) / 2, n, n, 0, 0, 600, 600);
      URL.revokeObjectURL(u);
      if (!LIVE) return done(c.toDataURL('image/jpeg', 0.85));
      c.toBlob(
        async (b) => {
          try {
            if (!b) throw new Error('This photo could not be opened.');
            done((await call('POST', API + '/photos', b)).url);
          } catch (e) {
            done(null);
            toast(e.message);
          }
        },
        'image/jpeg',
        0.85,
      );
    };
    i.onerror = () => {
      URL.revokeObjectURL(u);
      done(null);
      toast('This photo could not be opened. Try a JPG or PNG.');
    };
    i.src = u;
  }
  /* ---------- dialogs ---------- */
  const dlg = $('#dlg'),
    openD = (h, sub) => {
      dlg.className = '';
      dlg.oninput = null;
      dlg.onchange = null;
      dlg.innerHTML = h;
      dlg.onsubmit = (e) => {
        e.preventDefault();
        sub?.();
      };
      $('#toast').hidden = true;
      if (!dlg.open) dlg.showModal();
    },
    closeD = () => dlg.open && dlg.close();
  const head = (t) => `<div class="dh"><h2>${esc(t)}</h2><button type="button" class="x" data-do="closed" aria-label="Close">✕</button></div>`;
  const RT = [
    ['parent', 'Father', 'Mother'],
    ['partner', 'Husband', 'Wife'],
    ['child', 'Son', 'Daughter'],
    ['sibling', 'Brother', 'Sister'],
    ['grand', 'Grandfather', 'Grandmother'],
    ['uncle', 'Uncle', 'Aunt'],
    ['gchild', 'Grandson', 'Granddaughter'],
  ];
  const half = (a, o) => sibs(a).filter((c) => parents(c).length === 1 && parents(c)[0] === o);
  function addDlg(anchor, g, spot) {
    if (limit() && Object.keys(S.people).length >= limit())
      return upgrade(
        'Your tree is full',
        `The ${plan.name} plan holds ${limit()} members. A bigger plan gives more room, and everything you have added stays as it is.`,
      );
    const f = { g: g || null, t: null, a: anchor };
    openD(
      `<form>${head('Add member')}
 ${
   spot && !spot.on
     ? `<label class="f">Related to<select id="aa">${Object.values(S.people)
         .map((p) => `<option value="${p.id}" ${p.id === anchor ? 'selected' : ''}>${esc(nm(p))} (${esc(kin(p.id))})</option>`)
         .join('')}<option value="">No one yet, connect later</option></select></label>`
     : `<p>Relative of <b>${esc(nm(P(anchor)))}</b></p>`
 }
 <div class="f">Male or female<div class="chips"><label><input type="radio" name="ag" value="m" ${g === 'm' ? 'checked' : ''}><span>Male</span></label><label><input type="radio" name="ag" value="f" ${g === 'f' ? 'checked' : ''}><span>Female</span></label></div></div>
 <div class="f" id="art"></div><div id="aex"></div>
 <label class="f">Name<input id="an" maxlength="60" placeholder="You can add this later"></label>
 <p class="err" id="aerr" role="alert"></p><button class="b go">Add to tree</button></form>`,
      save,
    );
    const rt = $('#art'),
      ex = $('#aex');
    const draw1 = () => {
      f.a = $('#aa') ? $('#aa').value : anchor;
      f.g = $('[name=ag]:checked')?.value;
      rt.hidden = !f.a;
      const full = f.a && parents(f.a).length > 1;
      rt.innerHTML = f.a
        ? `${esc(first(P(f.a)))}’s…<div class="chips">${RT.map(([k, m, w]) => `<label><input type="radio" name="at" value="${k}" ${f.t === k ? 'checked' : ''} ${k === 'parent' && full ? 'disabled' : ''}><span ${k === 'parent' && full ? 'style="opacity:.4"' : ''}>${f.g === 'm' ? m : f.g === 'f' ? w : m + ' / ' + w}</span></label>`).join('')}</div>${full ? `<span class="note">${esc(first(P(f.a)))} already has two parents.</span>` : ''}`
        : '';
      draw2();
    };
    const draw2 = () => {
      f.t = $('[name=at]:checked')?.value;
      const a = f.a,
        opt = (v, l) => `<option value="${v}">${esc(l)}</option>`,
        sl = (l, o) => (ex.innerHTML = `<label class="f">${esc(l)}<select id="av">${o}</select></label>`);
      ex.innerHTML = '';
      if (!a) return;
      if (f.t === 'grand' || f.t === 'uncle') {
        const ps = parents(a),
          gs = ps.map((p) => P(p).g);
        let o = ps
          .filter((p) => f.t !== 'grand' || parents(p).length < 2)
          .map((p) => opt(p, nm(P(p)) + (P(p).g === 'm' ? ' (father)' : ' (mother)')))
          .join('');
        if (ps.length < 2)
          o += ['m', 'f']
            .filter((x) => !gs.includes(x))
            .map((x) => opt('new:' + x, x === 'm' ? 'Father’s side (name can be added later)' : 'Mother’s side (name can be added later)'))
            .join('');
        sl('On which side?', o);
      }
      if (f.t === 'gchild')
        sl(
          'Child of',
          kids(a)
            .map((k) => opt(k, nm(P(k))))
            .join('') +
            opt('new:m', 'A son not in the tree yet') +
            opt('new:f', 'A daughter not in the tree yet'),
        );
      if (f.t === 'child' && partners(a).length)
        sl(
          'Other parent',
          partners(a)
            .map((k) => opt(k, nm(P(k))))
            .join('') + opt('', 'Not added'),
        );
      if (f.t === 'parent' && parents(a).length === 1) {
        const o = P(parents(a)[0]);
        const ss = half(a, o.id);
        sl(
          `Partner of ${nm(o)}?`,
          opt('y', 'Yes' + (ss.length ? ', and also the parent of ' + ss.map((c) => first(P(c))).join(', ') : '')) + opt('', 'No'),
        );
      }
      if (f.t === 'partner') {
        const k = kids(a).filter((c) => parents(c).length < 2);
        if (k.length) sl(`Also the parent of ${k.map((c) => first(P(c))).join(', ')}?`, opt('y', 'Yes') + opt('', 'No'));
      }
    };
    dlg.onchange = (e) => {
      if (e.target.name === 'at') draw2();
      else if (e.target.name === 'ag' || e.target.id === 'aa') draw1();
      $('#aerr').textContent = '';
    };
    draw1();
    function save() {
      const bad = (m) => ($('#aerr').textContent = m),
        a = f.a,
        t = f.t,
        v = $('#av')?.value;
      if (!f.g) return bad('Choose male or female.');
      if (a && !t) return bad('Choose how they are related.');
      if ($('#av') && !v && ['grand', 'uncle', 'gchild'].includes(t))
        return bad('There is no free place for this relation. Those parents already have both of their parents.');
      const before = copy(),
        id0 = S.n;
      snap();
      const id = person({ name: $('#an').value.trim(), g: f.g });
      let err = '',
        A = P(a),
        pos = [0, 0];
      const R = (...x) => (err ||= relate(...x));
      const mid = (kind) => {
        if (!v.startsWith('new:')) return v;
        const g = v[4],
          m = person({ g });
        if (kind === 'up') {
          const o = parents(a)[0];
          R('parent', m, a);
          if (o) R('partner', o, m);
          nearSpot(m, A, -RH, g === 'm' ? -84 : 84);
        } else {
          R('parent', a, m);
          nearSpot(m, A, RH, 0);
        }
        return m;
      };
      if (a) {
        if (t === 'parent') {
          const o = parents(a)[0],
            ss = o && v ? half(a, o) : [];
          R('parent', id, a);
          if (o && v) R('partner', o, id);
          ss.forEach((c) => R('parent', id, c));
          pos = [-RH, f.g === 'm' ? -84 : 84];
        }
        if (t === 'partner') {
          const ks = kids(a).filter((c) => parents(c).length < 2);
          R('partner', a, id);
          if (v) ks.forEach((c) => R('parent', id, c));
          pos = [0, CW + PG];
        }
        if (t === 'child') {
          R('parent', a, id);
          if (v) R('parent', v, id);
          pos = [RH, 0];
        }
        if (t === 'sibling') {
          R('sibling', a, id);
          pos = [0, -CW - UG];
        }
        if (t === 'grand') {
          const m = mid('up'),
            o = parents(m)[0];
          R('parent', id, m);
          if (o && P(o).g !== f.g) R('partner', o, id);
          A = P(m);
          pos = [-RH, f.g === 'm' ? -84 : 84];
        }
        if (t === 'uncle') {
          const m = mid('up');
          R('sibling', m, id);
          A = P(m);
          pos = [0, P(m).g === 'm' ? -CW - UG : CW + UG];
        }
        if (t === 'gchild') {
          const m = mid('down');
          R('parent', m, id);
          A = P(m);
          pos = [RH, 0];
        }
      }
      if (!err && limit() && Object.keys(S.people).length > limit())
        err = `This also needs the person in between, and the ${plan.name} plan holds ${limit()} members.`;
      if (err) {
        S = before;
        past.pop();
        return bad(err);
      }
      if (a && !S.manual) arrange();
      else if (spot && !spot.on) {
        P(id).x = spot.x;
        P(id).y = spot.y;
        if (!a && !S.manual) arrange();
      } else nearSpot(id, A, ...pos);
      closeD();
      const s = Object.values(S.people).map((p) => p.y);
      sel = null;
      draw();
      const r = $(`.card[data-id="${id}"]`);
      reveal(id);
      toast(`${P(id).name || 'Member'} added${a ? ' as ' + kin(id).toLowerCase() : ''}.`, true);
    }
  }
  function connectDlg(a, b) {
    link = null;
    const A = P(a),
      B = P(b),
      n = esc(first(A)),
      m = esc(first(B));
    openD(
      `<form>${head('How are they related?')}<div class="pick">${face(A, 56)}<b>${esc(nm(A))}</b></div><div class="pick">${face(B, 56)}<b>${esc(nm(B))}</b></div>
 <div class="chips" style="display:grid">${[
   ['pa', `${n} is the ${A.g === 'm' ? 'father' : 'mother'} of ${m}`],
   ['pb', `${m} is the ${B.g === 'm' ? 'father' : 'mother'} of ${n}`],
   ['partner', 'They are partners'],
   ['sibling', 'They are brother or sister'],
 ]
   .map(([v, l]) => `<label><input type="radio" name="ct" value="${v}"><span>${l}</span></label>`)
   .join('')}</div><p class="err" id="cerr" role="alert"></p><button class="b go">Save relationship</button></form>`,
      () => {
        const t = $('[name=ct]:checked')?.value;
        if (!t) return ($('#cerr').textContent = 'Choose one.');
        const before = copy();
        snap();
        const e = t === 'pa' ? relate('parent', a, b) : t === 'pb' ? relate('parent', b, a) : relate(t, a, b);
        if (e) {
          S = before;
          past.pop();
          return ($('#cerr').textContent = e);
        }
        if (!S.manual) arrange();
        closeD();
        draw();
        reveal(b);
        toast('Relationship saved.', true);
      },
    );
    dlg.onchange = () => ($('#cerr').textContent = '');
    draw();
  }
  function lineDlg(rids) {
    const rs = S.rels.filter((r) => rids.includes(r.id));
    openD(
      `<div class="in">${head('Relationship')}${rs.map((r) => `<div class="rel"><span><b>${esc(nm(P(r.a)))}</b> ${r.type === 'parent' ? `is the ${P(r.a).g === 'm' ? 'father' : 'mother'} of` : r.type === 'partner' ? 'is the partner of' : P(r.a).g === 'm' ? 'is the brother of' : 'is the sister of'} <b>${esc(nm(P(r.b)))}</b></span>${canTree() ? `<button class="b red" data-cut="${r.id}">Remove</button>` : ''}</div>`).join('')}</div>`,
    );
  }
  /* ---------- invite, join, claim ---------- */
  const treeName = () => (LIVE ? treeTitle : 'Sharma family');
  function inviteDlg(id) {
    if (LIVE && !plan.invites)
      return upgrade(
        'Invite your family',
        'Private invites come with a bigger plan. Relatives join, claim their own profile and fill in their own details.',
      );
    if (!id) {
      const l = Object.values(S.people).filter((p) => !p.joined);
      return openD(
        `<div class="in">${head('Who do you want to invite?')}${l.map((p) => `<button class="li" data-inv="${p.id}">${face(p, 42)}<div>${esc(nm(p))}<small>${esc(kin(p.id))}</small></div>${status(p)}</button>`).join('') || '<p>Everyone in the tree has joined. Add a member first.</p>'}</div>`,
      );
    }
    const p = P(id);
    if (p.invite) return LIVE ? openInvite(id) : sentDlg(id);
    let ch = p.phone || !p.email ? 'wa' : 'em';
    openD(
      `<form>${head('Invite ' + (p.name ? first(p) : 'this member'))}
 <div class="f">Send with<div class="chips">${[
   ['wa', 'WhatsApp'],
   ['em', 'Email'],
 ]
   .map(([v, l]) => `<label><input type="radio" name="ic" value="${v}" ${ch === v ? 'checked' : ''}><span>${l}</span></label>`)
   .join('')}</div></div><label class="f"><span id="il"></span><input id="it" maxlength="120"></label>
 <div class="f">Access<div class="chips">${['viewer', 'editor', 'admin'].map((v) => `<label><input type="radio" name="ia" value="${v}" ${v === 'viewer' ? 'checked' : ''}><span>${ROLE[v]}</span></label>`).join('')}</div><p class="note" id="iaw" style="margin-top:6px"></p></div>
 <div class="msg" id="im"></div><p class="err" id="ierr" role="alert"></p><button class="b go">${LIVE ? 'Create invite' : 'Send invite (demo)'}</button></form>`,
      () => {
        const v = $('#it').value.trim(),
          ok = ch === 'wa' ? /^\+?[\d\s-]{8,16}$/.test(v) : /^\S+@\S+\.\S+$/.test(v);
        if (!ok) return ($('#ierr').textContent = ch === 'wa' ? 'Enter a WhatsApp number with country code.' : 'Enter a valid email address.');
        if (LIVE) return sendInvite(id, ch, v, $('[name=ia]:checked').value);
        snap();
        const q = P(id);
        q[ch === 'wa' ? 'phone' : 'email'] = v;
        q.invite = { ch, to: v, access: $('[name=ia]:checked').value };
        draw();
        sentDlg(id);
      },
    );
    const up1 = () => {
      ch = $('[name=ic]:checked').value;
      $('#il').textContent = ch === 'wa' ? 'WhatsApp number' : 'Email address';
      const it = $('#it');
      it.type = ch === 'wa' ? 'tel' : 'email';
      it.placeholder = ch === 'wa' ? '+91 98765 43210' : 'name@example.com';
      it.value = ch === 'wa' ? p.phone : p.email;
    };
    const up2 = () =>
      ($('#iaw').textContent = {
        viewer: 'Can see the tree and edit their own profile.',
        editor: 'Can also add and change members.',
        admin: 'Can also invite people and choose access.',
      }[$('[name=ia]:checked').value]);
    $('#im').textContent = msg(p);
    dlg.onchange = (e) => {
      if (e.target.name === 'ic') up1();
      up2();
      $('#ierr').textContent = '';
    };
    up1();
    up2();
  }
  const msg = (p) =>
    `Hello${p.name ? ' ' + first(p) : ''}, ${nm(P(viewer))} has added you to the ${treeName()} tree on ${SITE}. Open this link to join and complete your profile:\n${LIVE ? '(your private link)' : 'https://vansh.example/join/' + p.id}`;
  async function sendInvite(id, ch, to, access) {
    const b = $('#dlg .go');
    b.disabled = true;
    try {
      const p = P(id),
        k = ch === 'wa' ? 'phone' : 'email';
      if (!p[k] && canSee(p)) {
        snap();
        p[k] = to;
        draw();
      }
      await settled();
      const r = await call('POST', `${API}/members/${id}/invite`, { channel: ch === 'wa' ? 'whatsapp' : 'email', to, role: access });
      await sync();
      const wa = 'https://wa.me/' + to.replace(/\D/g, '') + '?text=' + encodeURIComponent(r.message),
        em = 'mailto:' + encodeURIComponent(to) + '?subject=' + encodeURIComponent('Join our family tree') + '&body=' + encodeURIComponent(r.message);
      openD(
        `<div class="in">${head(r.emailed ? 'Invite sent' : 'Invite is ready')}<p><b>${esc(nm(P(id)))}</b> · ${ROLE[access]} · ${ch === 'wa' ? 'WhatsApp' : 'Email'} ${esc(to)}</p>${r.emailed ? '<p>The email with the link is on its way.</p>' : `<div class="msg">${esc(r.message)}</div><a class="b go" href="${esc(ch === 'wa' ? wa : em)}" target="_blank" rel="noopener">${ch === 'wa' ? 'Send on WhatsApp' : 'Open in email'}</a>`}<div class="linkbox"><input id="ilink" readonly value="${esc(r.link)}" aria-label="Invite link"><button type="button" class="b" data-do="copylink">Copy link</button></div><p class="note">The link works once, for 14 days. Share it only with this person.</p><button type="button" class="b" data-do="closed">Done</button></div>`,
      );
    } catch (e) {
      const m = $('#ierr');
      if (m) m.textContent = e.message;
      else toast(e.message);
      b.disabled = false;
    }
  }
  function openInvite(id) {
    const p = P(id),
      i = p.invite;
    openD(
      `<div class="in">${head('Invite waiting')}<p><b>${esc(nm(p))}</b> · ${ROLE[i.access]} · ${i.ch === 'wa' ? 'WhatsApp' : 'Email'} ${esc(i.to)}</p><p class="note">For safety the old link is not shown again. A new link replaces it.</p><button type="button" class="b go" data-again="${id}">Create a new link</button><button type="button" class="b red" data-uninv="${id}">Cancel invite</button></div>`,
    );
  }
  function accessDlg(id) {
    const p = P(id);
    openD(
      `<form>${head('Access for ' + first(p))}<div class="chips">${['viewer', 'editor', 'admin'].map((v) => `<label><input type="radio" name="ac" value="${v}" ${p.access === v ? 'checked' : ''}><span>${ROLE[v]}</span></label>`).join('')}</div><p class="note">Viewer: sees the tree and edits their own profile. Editor: also adds and changes members. Admin: also invites people and chooses access.</p><p class="err" id="acerr" role="alert"></p><button class="b go">Save</button><button type="button" class="b red" data-unjoin="${id}">Remove access</button></form>`,
      () =>
        remote(
          '#acerr',
          async () => {
            await call('PATCH', `${API}/members/${id}/access`, { role: $('[name=ac]:checked').value });
          },
          'Access changed.',
        ),
    );
  }
  async function remote(err, work, done) {
    try {
      await settled();
      await work();
      await sync();
      closeD();
      toast(done);
    } catch (e) {
      const m = err && $(err);
      if (m) m.textContent = e.message;
      else {
        closeD();
        toast(e.message);
      }
    }
  }
  function sentDlg(id) {
    const p = P(id),
      i = p.invite;
    openD(
      `<div class="in">${head('Invite is ready')}<p><b>${esc(nm(p))}</b> · ${ROLE[i.access]} · ${i.ch === 'wa' ? 'WhatsApp' : 'Email'} ${esc(i.to)}</p><div class="msg">${esc(msg(p))}</div><p class="note">This is a demo, so no message was sent. Use the button below to see what ${esc(p.name ? first(p) : 'they')} would see after opening the link.</p><button class="b go" data-join="${id}">Open the link as ${esc(p.name ? first(p) : 'them')}</button><button class="b red" data-uninv="${id}">Cancel invite</button></div>`,
    );
  }
  function gate(h) {
    const g = $('#gate');
    $('#toast').hidden = true;
    g.hidden = !h;
    g.innerHTML = h || '';
  }
  const sideOf = (t, s) => `<div class="side"><img src="${$('header img').src}" alt=""><h1>${esc(t)}</h1><p>${esc(s)}</p></div>`;
  function joinPage(id) {
    closeD();
    const p = P(id),
      me = P(viewer);
    gate(
      sideOf(`${treeName()} is waiting for you`, `${nm(me)} invited you to the family tree. Only invited family members can see it.`) +
        `<div class="main"><div class="stackv"><h2>Is this you?</h2><div class="pick">${face(p, 84)}<div><b style="font-size:20px">${esc(nm(p))}</b><br>${esc(nm(me))}’s ${esc(kin(id).toLowerCase())}</div></div><button class="b go" data-claim="${id}">Yes, this is my profile</button><button class="b" data-do="notme">No, this is not me</button></div></div>`,
    );
  }
  function claimPage(id) {
    const p = P(id),
      was = viewer;
    viewer = id;
    const h = fields(p);
    viewer = was;
    gate(
      sideOf('Complete your profile', 'Check what your family has added and fill in the rest. You choose who sees your phone, email and address.') +
        `<div class="main"><form class="stackv" id="claim" data-id="${id}"><h2>Your details</h2>${h}<p class="err" id="eerr" role="alert"></p><button class="b go">Join the family tree</button></form></div>`,
    );
    $('#gate').scrollTop = 0;
  }
  function meDlg() {
    const V = P(viewer),
      j = Object.values(S.people).filter((p) => p.joined);
    openD(`<div class="in">${head('Profile and view')}<div class="pick">${face(V, 60)}<div><b>${esc(nm(V))}</b><br>${ROLE[V.access]}</div></div><div class="rowh"><button class="b go" data-do="editme">Edit my profile</button><button class="b" data-do="poster">Poster</button></div><div class="rel"><span>Plan: <b>${planName()}</b></span>${!LIVE || (!plan.memberLimit && !plan.watermark && plan.allThemes) || !owner() ? '' : '<a class="b" href="/pricing">Upgrade</a>'}</div>
 ${LIVE ? '<div class="rowh"><a class="b" href="/families">My families</a><button type="button" class="b" data-do="logout">Sign out</button></div>' : `<div><h3>See the tree as</h3>${j.map((p) => `<button class="li${p.id === viewer ? ' on' : ''}" data-as="${p.id}">${face(p, 42)}<div>${esc(nm(p))}<small>${ROLE[p.access]}</small></div>${p.id === viewer ? '<span class="st ok">Now</span>' : ''}</button>`).join('')}<button class="li" data-as="out"><span class="av" style="--s:42px;--t:18px">?</span><div>Someone not invited<small>Checks that the tree is private</small></div></button></div><p class="note">Changes to the sample family are not saved.</p><button class="b" data-do="leave">Go to my own tree</button>`}</div>`);
  }
  /* ---------- link mode ---------- */
  function hint() {
    const h = $('#hint'),
      only = Object.keys(S.people).length === 1;
    let t = '';
    if (link) t = link.a ? `Now tap the person to connect with ${esc(first(P(link.a)))}` : 'Tap the first person';
    h.hidden = !t && !only && (LIVE || (viewer === S.me && false));
    h.innerHTML = t
      ? `<div>${t}<button class="b" data-do="connect">Cancel</button></div>`
      : !LIVE && viewer !== S.me
        ? `<div>Viewing as ${esc(first(P(viewer)))}<button class="b" data-as="${S.me}">Back to ${esc(first(P(S.me)))}</button></div>`
        : !LIVE
          ? '<div>Sample family<button class="b" data-do="leave">Make my own</button></div>'
          : only
            ? '<div style="padding-right:16px">Tap + to add your first family member</div>'
            : '';
  }
  /* ---------- actions ---------- */
  const DO = {
    async copylink() {
      const i = $('#ilink');
      try {
        await navigator.clipboard.writeText(i.value);
        toast('Link copied.');
      } catch {
        i.select();
        toast('Press Ctrl+C to copy the link.');
      }
    },
    access1() {
      accessDlg(sel);
    },
    site() {
      location.href = LIVE ? '/families' : '/';
    },
    plans() {
      location.href = '/pricing';
    },
    poster() {
      posterDlg();
    },
    posterget() {
      getPoster();
    },
    posterreset() {
      PO.spots[PO.lay] = {};
      paintPoster();
      keepPoster();
    },
    leave() {
      location.href = BOOT.signedIn ? '/families' : '/register';
    },
    async logout() {
      try {
        await settled();
        await call('POST', '/api/logout');
        location.href = '/';
      } catch (e) {
        toast(e.message);
      }
    },
    undo() {
      travel(past, future);
      $('#toast').hidden = true;
    },
    redo() {
      travel(future, past);
    },
    in() {
      zoom(z * 1.2);
    },
    out() {
      zoom(z / 1.2);
    },
    fit() {
      fit();
    },
    arrange() {
      snap();
      arrange(true);
      fit();
      toast('Tree arranged.', true);
    },
    add() {
      addDlg(sel || S.me);
    },
    connect() {
      link = link ? null : { a: null };
      draw();
    },
    connect1() {
      link = { a: sel };
      sel = null;
      draw();
    },
    members() {
      $('#side').classList.toggle('open');
    },
    invite() {
      inviteDlg(sel && !P(sel).joined ? sel : null);
    },
    invite1() {
      inviteDlg(sel);
    },
    me() {
      meDlg();
    },
    edit() {
      editing = true;
      panel();
      $('#panel').scrollTop = 0;
    },
    cancel() {
      editing = false;
      panel();
    },
    close() {
      sel = null;
      editing = false;
      draw();
    },
    closed() {
      closeD();
    },
    editme() {
      closeD();
      sel = viewer;
      editing = true;
      draw();
      show(viewer);
      $('#panel').scrollTop = 0;
    },
    del(b) {
      if (LIVE && P(sel).joined) return toast('This person has joined the tree. Remove their access first.');
      if (!b.dataset.sure) {
        b.dataset.sure = 1;
        b.textContent = 'Tap again to delete';
        return;
      }
      snap();
      const n = nm(P(sel));
      S.rels = S.rels.filter((r) => r.a !== sel && r.b !== sel);
      delete S.people[sel];
      sel = null;
      if (!S.manual) arrange();
      draw();
      toast(n + ' deleted.', true);
    },
    notme() {
      gate('');
      toast('Nothing was changed. The invite stays open for the right person.');
    },
  };
  let eat = 0;
  document.addEventListener(
    'click',
    (e) => {
      if (eat) {
        eat = 0;
        e.stopPropagation();
        e.preventDefault();
        return;
      }
      const b = e.target.closest('button');
      if (b) {
        const d = b.dataset;
        if (d.do) return DO[d.do](b);
        if (d.plus) return addDlg(d.plus);
        if (d.go) {
          $('#side').classList.remove('open');
          if (q) {
            q = '';
            $('#q').value = '';
          }
          sel = d.go;
          editing = false;
          draw();
          return show(d.go);
        }
        if (d.cut) {
          const r = S.rels.find((r) => r.id === d.cut);
          snap();
          S.rels = S.rels.filter((x) => x !== r);
          closeD();
          draw();
          return toast('Relationship removed.', true);
        }
        if (d.inv) return inviteDlg(d.inv);
        if (d.join) return joinPage(d.join);
        if (d.claim) return claimPage(d.claim);
        if (d.again) {
          P(d.again).invite = null;
          return inviteDlg(d.again);
        }
        if (d.unjoin) {
          if (!d.sure) {
            d.sure = 1;
            b.textContent = 'Tap again to remove access';
            return;
          }
          return remote('#acerr', () => call('DELETE', `${API}/members/${d.unjoin}/access`), 'Access removed. The member stays on the tree.');
        }
        if (d.uninv && LIVE) return remote(null, () => call('DELETE', `${API}/members/${d.uninv}/invite`), 'Invite cancelled.');
        if (d.uninv) {
          snap();
          P(d.uninv).invite = null;
          closeD();
          draw();
          return toast('Invite cancelled.', true);
        }
        if (d.as) {
          closeD();
          if (d.as === 'out')
            return gate(
              sideOf('This family tree is private', 'Only people invited by the family can see it.') +
                '<div class="main"><div class="stackv"><h2>You need an invite</h2><p>Names, photos and contact details stay hidden from anyone outside the family.</p><button class="b go" data-as="' +
                S.me +
                '">Back to my tree</button></div></div>',
            );
          gate('');
          viewer = d.as;
          sel = null;
          link = null;
          past = [];
          future = [];
          return draw();
        }
      }
      const c = e.target.closest('.card');
      if (c) return tap(c.dataset.id);
      const r = e.target.closest('[data-rel]');
      if (r) return lineDlg(r.dataset.rel.split(','));
    },
    true,
  );
  function tap(id) {
    if (link) {
      if (!link.a) {
        link.a = id;
        return draw();
      }
      if (link.a === id) return;
      return connectDlg(link.a, id);
    }
    pickOne(id);
  }
  document.addEventListener('keydown', (e) => {
    const c = e.target.closest?.('.card');
    if (c && e.target === c && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      return tap(c.dataset.id);
    }
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || dlg.open || $('#app').hidden || !$('#gate').hidden) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.shiftKey ? DO.redo() : DO.undo();
    }
    if (e.key === 'Escape') {
      link = null;
      DO.close();
    }
  });
  $('#q').oninput = (e) => {
    q = e.target.value.trim().toLowerCase();
    names();
    $$('.card').forEach((c) =>
      c.classList.toggle('dim', !!q && !nm(P(c.dataset.id)).toLowerCase().includes(q) && !kin(c.dataset.id).toLowerCase().includes(q)),
    );
  };
  document.addEventListener('change', (e) => {
    if (e.target.id !== 'ephoto') return;
    const f = e.target.closest('form'),
      b = f.querySelector('.go');
    b.disabled = true;
    photo(e.target.files[0], (d) => {
      b.disabled = false;
      if (!d || !f.isConnected) return;
      $('#ephotod').value = d;
      $('#eface').innerHTML = `<span class="av" style="--s:76px"><img src="${esc(d)}" alt=""></span>`;
    });
  });
  document.addEventListener('submit', (e) => {
    const f = e.target;
    if (f.id === 'edit') {
      e.preventDefault();
      const p = P(sel),
        o = readFields(p);
      if (!o.name) return ($('#eerr').textContent = 'Enter a name.');
      snap();
      Object.assign(P(sel), o);
      editing = false;
      draw();
      $('#panel').scrollTop = 0;
      toast('Saved.', true);
    }
    if (f.id === 'claim') {
      e.preventDefault();
      const id = f.dataset.id,
        o = readFields();
      if (!o.name) return ($('#eerr').textContent = 'Enter your name.');
      const p = P(id);
      Object.assign(p, o, LIVE ? {} : { joined: true, access: p.invite.access, invite: null });
      viewer = id;
      sel = id;
      past = [];
      future = [];
      gate('');
      draw();
      show(id);
      toast(`Welcome, ${first(p)}. This profile is now yours.`);
    }
  });
  /* ---------- pointer: move cards, drop tiles, draw links, pan, pinch ---------- */
  let d = null;
  const over = (x, y, not) => {
    const c = document
      .elementsFromPoint(x, y)
      .map((n) => n.closest?.('.card'))
      .find((c) => c && c.dataset.id !== not);
    return c?.dataset.id;
  };
  const world = (x, y) => {
    const s = $('#sc'),
      r = s.getBoundingClientRect();
    return { x: (x - r.left + s.scrollLeft) / z + org.x, y: (y - r.top + s.scrollTop) / z + org.y };
  };
  const mark = (id) => $$('.card').forEach((c) => c.classList.toggle('drop', c.dataset.id === id));
  document.addEventListener('pointerdown', (e) => {
    eat = 0;
    if (e.button || !e.isPrimary) return;
    const t = e.target.closest('.tile'),
      g = e.target.closest('.grab'),
      c = e.target.closest('.card');
    d = { x: e.clientX, y: e.clientY, id: e.pointerId };
    if (t && !t.disabled) {
      d.k = 'tile';
      d.g = t.dataset.g;
      t.setPointerCapture(e.pointerId);
    } else if (g) {
      d.k = 'link';
      d.p = g.dataset.grab;
      g.setPointerCapture(e.pointerId);
    } else if (c && !e.target.closest('.plus') && canTree() && !link) {
      d.k = 'card';
      d.p = c.dataset.id;
      d.touch = e.pointerType !== 'mouse';
      d.ready = !d.touch;
      if (d.touch) {
        const me = d;
        d.timer = setTimeout(() => {
          me.ready = true;
          c.classList.add('lift');
          navigator.vibrate?.(15);
        }, 320);
      }
    } else if (e.pointerType === 'mouse' && e.target.closest('#sc') && !c && !e.target.closest('[data-rel]') && e.offsetX >= 0) {
      const s = $('#sc'),
        r = s.getBoundingClientRect();
      if (e.clientX > r.left + s.clientWidth || e.clientY > r.top + s.clientHeight) return (d = null);
      d.k = 'pan';
      d.sl = s.scrollLeft;
      d.st = s.scrollTop;
    } else d = null;
  });
  document.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    if (!d.on) {
      if (Math.hypot(dx, dy) < 6) return;
      if (d.k === 'card' && !d.ready) {
        clearTimeout(d.timer);
        return (d = null);
      }
      d.on = true;
      if (d.k === 'card') {
        const p = P(d.p);
        d.px = p.x;
        d.py = p.y;
        d.snap = copy();
      }
    }
    if (d.k === 'pan') {
      $('#sc').scrollLeft = d.sl - dx;
      $('#sc').scrollTop = d.st - dy;
    }
    if (d.k === 'card') {
      const p = P(d.p),
        c = $(`.card[data-id="${d.p}"]`);
      p.x = d.px + dx / z;
      p.y = d.py + dy / z;
      c.classList.add('lift');
      c.style.left = p.x - org.x - CW / 2 + 'px';
      c.style.top = p.y - org.y - CH / 2 + 'px';
      $('#world>svg').innerHTML = lines();
    }
    if (d.k === 'tile') {
      const h = $('#ghost');
      if (h.hidden) {
        h.innerHTML = face({ g: d.g });
        h.hidden = false;
      }
      h.style.left = e.clientX + 'px';
      h.style.top = e.clientY + 'px';
      mark(over(e.clientX, e.clientY));
    }
    if (d.k === 'link') {
      const p = P(d.p),
        w = world(e.clientX, e.clientY);
      $('#world>svg').innerHTML = lines() + `<path class="hot" d="M${p.x - org.x} ${p.y - org.y}L${w.x - org.x} ${w.y - org.y}"/>`;
      mark(over(e.clientX, e.clientY, d.p));
    }
  });
  function end(e) {
    if (!d || e.pointerId !== d.id) return;
    clearTimeout(d.timer);
    const D = d;
    d = null;
    $('#ghost').hidden = true;
    const bad = e.type === 'pointercancel';
    if (!D.on) {
      if (D.ready && D.touch) draw();
      if (D.k === 'tile' && !bad) {
        eat = 1;
        setTimeout(() => (eat = 0), 50);
        addDlg(sel || S.me, D.g);
      }
      return;
    }
    eat = 1;
    setTimeout(() => (eat = 0), 50);
    if (D.k === 'card') {
      const p = P(D.p);
      if (bad) {
        p.x = D.px;
        p.y = D.py;
      } else {
        past.push(D.snap);
        future = [];
        S.manual = true;
      }
      draw();
    }
    if (D.k === 'tile') {
      mark();
      if (bad) return;
      const v = $('#sc').getBoundingClientRect(),
        inside = e.clientX > v.left && e.clientX < v.right && e.clientY > v.top && e.clientY < v.bottom,
        id = over(e.clientX, e.clientY);
      if (!inside) return;
      if (id) return addDlg(id, D.g, { on: 1 });
      const w = world(e.clientX, e.clientY),
        n = Object.values(S.people).reduce((a, b) => (Math.hypot(b.x - w.x, b.y - w.y) < Math.hypot(a.x - w.x, a.y - w.y) ? b : a));
      addDlg(n.id, D.g, w);
    }
    if (D.k === 'link') {
      const id = over(e.clientX, e.clientY, D.p);
      draw();
      if (id && !bad) connectDlg(D.p, id);
    }
  }
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  let pin = null;
  const gap = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY),
    sc = $('#sc');
  sc.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 2) {
        if (d) {
          clearTimeout(d.timer);
          d = null;
        }
        pin = { g: gap(e.touches), z };
      }
    },
    { passive: true },
  );
  sc.addEventListener(
    'touchmove',
    (e) => {
      if (pin && e.touches.length === 2) {
        e.preventDefault();
        const t = e.touches;
        zoom((pin.z * gap(t)) / pin.g, (t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2);
      } else if (d?.k === 'card' && d.ready) e.preventDefault();
    },
    { passive: false },
  );
  sc.addEventListener('touchend', () => (pin = null));
  sc.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.card')) e.preventDefault();
  });
  sc.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoom(z * Math.exp(-e.deltaY * 0.004), e.clientX, e.clientY);
      }
    },
    { passive: false },
  );
  /* ---------- start ---------- */
  function open1(v) {
    viewer = v;
    past = [];
    future = [];
    sel = null;
    link = null;
    gate('');
    $('#app').hidden = false;
    z = 1;
    cam = { x: P(S.me).x, y: P(S.me).y };
    draw();
  }
  function sample() {
    S = { me: null, people: {}, rels: [], manual: false };
    const N = (name, g, o) => person({ name: name + ' Sharma', g, ...o }),
      a = N('Amit', 'm', {
        access: 'admin',
        joined: true,
        phone: '+91 555 010 2030',
        email: 'amit@example.com',
        addr: '12 Garden Road, Pathankot',
        about: 'Teacher. Loves old Hindi songs and Sunday cricket.',
      });
    S.me = a;
    const r = N('Ramesh', 'm', { phone: '+91 555 010 1144' }),
      k = N('Kamla', 'f'),
      n = N('Neha', 'f', { email: 'neha@example.com', ig: 'neha.example' }),
      v = N('Vikas', 'm', { phone: '+91 555 010 7788', priv: 'editors' }),
      p = N('Priya', 'f'),
      s = N('Aarav', 'm'),
      t = N('Diya', 'f'),
      m = person({ name: 'Mohan Verma', g: 'm' }),
      u = person({ name: 'Sunita Verma', g: 'f' }),
      x = person({ name: 'Rohan Verma', g: 'm' }),
      y = N('Kabir', 'm');
    for (const l of [
      ['partner', r, k],
      ['parent', r, a],
      ['parent', k, a],
      ['parent', r, v],
      ['parent', k, v],
      ['partner', a, n],
      ['parent', a, s],
      ['parent', n, s],
      ['parent', a, t],
      ['parent', n, t],
      ['partner', m, u],
      ['parent', m, n],
      ['parent', u, n],
      ['parent', m, x],
      ['parent', u, x],
      ['partner', v, p],
      ['parent', v, y],
      ['parent', p, y],
    ])
      relate(...l);
    arrange(true);
    [
      [a, 2],
      [r, 0],
      [k, 1],
      [n, 3],
      [v, 4],
      [s, 6],
      [t, 7],
      [y, 8],
    ].forEach(([i, f]) => (P(i).photo = `/img/p${f}.jpg`));
    open1(a);
    fit();
    toast('All names and contacts here are made up.');
  }
  /* ---------- poster ---------- */
  let PO = Poster.clean({}),
    posterTimer;
  const ruler = document.createElement('canvas').getContext('2d');
  const measure = (text, size) => {
    ruler.font = '700 100px Gelasio, Georgia, serif';
    return (ruler.measureText(text).width * size) / 100;
  };
  const posterName = () => {
    const n = treeName();
    return /family$/i.test(n) && !/^the /i.test(n) ? 'The ' + n : n;
  };
  const posterLabel = (p) => {
    const k = kin(p.id, S.me);
    return ['You', 'Not connected'].includes(k) ? '' : k;
  };
  const posterData = () =>
    Poster.build({
      people: Object.values(S.people).map((p) => ({ ...p, label: posterLabel(p) })),
      rels: S.rels,
      set: PO,
      title: posterName(),
      site: SITE,
      watermark: plan.watermark,
      measure,
    });
  const locked = (t) => LIVE && Poster.THEMES[t].extra && !plan.allThemes;
  function paintPoster() {
    const made = posterData();
    $('#ps').innerHTML = Poster.toSvg(made);
    $('#psmall').hidden = made.points >= 6;
    const extra = locked(PO.theme);
    $('#plock').hidden = !extra;
    $('#pget').disabled = extra;
    $('#preset').hidden = !Object.keys(PO.spots[PO.lay]).length;
  }
  function keepPoster() {
    clearTimeout(posterTimer);
    if (LIVE && canTree()) posterTimer = setTimeout(() => call('PUT', API + '/poster', PO).catch(() => {}), 800);
  }
  async function getPoster() {
    if (!LIVE) return toast('This is a sample. Make your own tree to download its poster.');
    const b = $('#pget'),
      was = b.textContent;
    b.disabled = true;
    b.textContent = 'Making your PDF…';
    try {
      await settled();
      const labels = Object.fromEntries(Object.values(S.people).map((p) => [p.id, posterLabel(p)]));
      const res = await fetch(API + '/poster', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ set: PO, labels }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The PDF could not be made. Please try again.');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      a.download = `${treeName().replace(/[\\/:*?"<>|]/g, ' ')} poster ${PO.size}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      $('#pmsg').textContent = 'Your PDF is downloaded. Print it at 100% size.';
    } catch (e) {
      $('#pmsg').textContent = e instanceof TypeError ? LOST : e.message;
    }
    b.disabled = false;
    b.textContent = was;
  }
  function posterDlg() {
    const ch = (n, o, v) =>
      `<div class="chips">${o.map(([k, l]) => `<label><input type="radio" name="${n}" value="${k}" ${k === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
    const names = (o) => Object.entries(o).map(([k, t]) => [k, t.name]);
    openD(`<div class="in">${head('Family poster')}<div class="pos"><div class="sheet"><div id="ps"></div><div class="get"><button type="button" class="b gold" data-do="posterget" id="pget">Download PDF</button><p class="note" id="pmsg" role="status">High resolution, ready to print. Drag any person to place them by hand.</p></div></div><div class="stackv">
 <div class="f">Design${ch('pt', names(Poster.THEMES), PO.theme)}</div>
 <p class="note" id="plock" hidden>This design comes with a bigger plan.${owner() ? ' <a href="/pricing">See plans</a>' : ''}</p>
 <div class="f">Frame${ch('pf', names(Poster.FRAMES), PO.frame)}</div>
 <div class="f">Paper${ch(
   'pz',
   [
     ['A4', 'A4'],
     ['A3', 'A3'],
   ],
   PO.size,
 )}</div>
 <div class="f">Layout${ch(
   'pl',
   [
     ['l', 'Landscape'],
     ['p', 'Portrait'],
   ],
   PO.lay,
 )}</div>
 <label class="f">Who is on the poster<select id="pbranch"><option value="">Everyone</option>${Object.values(S.people)
   .filter((p) => kids(p.id).length)
   .map((p) => `<option value="${p.id}" ${PO.branch === p.id ? 'selected' : ''}>${esc(nm(p))}’s family</option>`)
   .join('')}</select></label>
 <p class="note" id="psmall" hidden>Names will print small. Choose A3, or make a poster for one branch of the family.</p>
 <div class="f">Under each photo${ch(
   'pn',
   [
     ['0', 'Name and relation'],
     ['1', 'Name only'],
   ],
   PO.names ? '1' : '0',
 )}</div>
 <label class="f">Photo size<input type="range" id="pscale" min="0.6" max="1.4" step="0.05" value="${PO.scale}"></label>
 <label class="f">Title<input id="ptitle" maxlength="60" placeholder="${esc(posterName())}" value="${esc(PO.title)}"></label>
 <label class="f">Line under the title<input id="psub" maxlength="80" placeholder="Pathankot, since 1952" value="${esc(PO.sub)}"></label>
 <button type="button" class="b" data-do="posterreset" id="preset" hidden>Undo hand placing</button>
 ${plan.watermark ? `<p class="note">This plan adds a watermark.${owner() && LIVE ? ' <a href="/pricing">Remove it</a>' : ''}</p>` : ''}
 </div></div></div>`);
    dlg.classList.add('wide');
    const change = () => {
      const v = (n) => $(`[name=${n}]:checked`).value;
      PO = Poster.clean({
        ...PO,
        theme: v('pt'),
        frame: v('pf'),
        size: v('pz'),
        lay: v('pl'),
        names: v('pn') === '1',
        scale: +$('#pscale').value,
        branch: $('#pbranch').value,
        title: $('#ptitle').value,
        sub: $('#psub').value,
      });
      paintPoster();
      keepPoster();
    };
    dlg.onchange = change;
    dlg.oninput = (e) => e.target.matches('#ptitle,#psub,#pscale') && change();
    paintPoster();
    document.fonts?.load('700 40px Gelasio').then(() => $('#ps') && paintPoster());
    const box = $('#ps');
    let grab = null;
    box.onpointerdown = (e) => {
      const g = e.target.closest('[data-spot]');
      if (!g || e.button) return;
      e.preventDefault();
      box.setPointerCapture(e.pointerId);
      const r = $('svg', box).getBoundingClientRect(),
        d = posterData(),
        at = d.at.get(g.dataset.spot);
      grab = { id: g.dataset.spot, r, x: e.clientX, y: e.clientY, sx: at[0] / d.W, sy: at[1] / d.H, frame: 0 };
    };
    box.onpointermove = (e) => {
      if (!grab) return;
      const keep = (n) => Math.min(0.96, Math.max(0.04, n));
      PO.spots[PO.lay][grab.id] = [keep(grab.sx + (e.clientX - grab.x) / grab.r.width), keep(grab.sy + (e.clientY - grab.y) / grab.r.height)];
      grab.frame ||= requestAnimationFrame(() => {
        if (grab) grab.frame = 0;
        paintPoster();
      });
    };
    box.onpointerup = box.onpointercancel = () => {
      if (!grab) return;
      grab = null;
      paintPoster();
      keepPoster();
    };
  }
  $$('.hb').forEach((b) => (b.innerHTML = IC[b.dataset.do]));
  for (const [k, l] of [
    ['connect', 'Connect'],
    ['arrange', 'Arrange'],
    ['members', 'Search'],
  ])
    $(`#mob [data-do=${k}]`).innerHTML = IC[k] + l;
  $$('.tile').forEach((b) => (b.innerHTML = face({ g: b.dataset.g }, b.closest('#mob') ? 32 : 48) + (b.dataset.g === 'm' ? 'Male' : 'Female')));
  addEventListener('resize', () => {
    if (!$('#app').hidden) draw();
  });
  if (!LIVE) sample();
  else
    call('GET', API).then(
      (d) => {
        take(d);
        $('#app').hidden = false;
        cam = { x: P(viewer).x, y: P(viewer).y };
        draw();
        if (Object.keys(S.people).length > 1) fit();
        if (BOOT.joined) {
          history.replaceState(null, '', location.pathname);
          claimPage(viewer);
        }
      },
      (e) =>
        gate(
          sideOf('Your tree could not be opened', e.message) +
            '<div class="main"><div class="stackv"><a class="b go" href="">Try again</a><a class="b" href="/families">My families</a></div></div>',
        ),
    );
})();
