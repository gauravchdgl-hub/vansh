/* The family poster. The preview in the browser and the PDF on the server are drawn from the same list of shapes. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.Poster = make();
})(typeof self === 'undefined' ? this : self, () => {
  const THEMES = {
    oak: { name: 'Oak tree', art: 'day', line: '#f0c75e', under: '#16301f', ink: '#1c3829', mark: ['#ffffff', 0.42] },
    classic: { name: 'Classic', art: null, line: '#ad8937', under: null, ink: '#1c3829', mark: ['#6b4123', 0.17] },
    royal: { name: 'Royal green', art: 'royal', line: '#ecc974', under: '#081710', ink: '#ecc974', mark: ['#ffffff', 0.26], extra: true },
    autumn: { name: 'Autumn', art: 'autumn', line: '#ffe09a', under: '#3a1c0c', ink: '#4a2814', mark: ['#ffffff', 0.42], extra: true },
  };
  const FRAMES = {
    brass: { name: 'Brass', light: '#f3dc9c', mid: '#c39a43', dark: '#7d5d20', edge: '#5b4215' },
    walnut: { name: 'Walnut', light: '#a06d42', mid: '#6b4123', dark: '#3b2111', edge: '#241208' },
    none: { name: 'No frame' },
  };
  const NODE = { top: 56, bottom: 104, half: 72 };
  const DEFAULTS = {
    size: 'A4',
    lay: 'l',
    theme: 'oak',
    frame: 'brass',
    names: false,
    scale: 1,
    branch: '',
    title: '',
    sub: '',
    spots: { l: {}, p: {} },
  };

  const pick = (value, options, fallback) => (Object.hasOwn(options, value) ? value : fallback);
  const line = (value, max) =>
    String(value ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .trim()
      .slice(0, max);

  /** Accepts settings from anywhere and returns only valid ones. */
  function clean(input) {
    const from = input && typeof input === 'object' ? input : {};
    const spots = { l: {}, p: {} };
    for (const lay of ['l', 'p']) {
      for (const [id, spot] of Object.entries(from.spots?.[lay] || {}).slice(0, 300)) {
        if (/^p[a-z0-9]{1,23}$/.test(id) && Array.isArray(spot) && spot.length === 2 && spot.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) {
          spots[lay][id] = spot.map((n) => Math.round(n * 1e4) / 1e4);
        }
      }
    }
    return {
      size: from.size === 'A3' ? 'A3' : 'A4',
      lay: from.lay === 'p' ? 'p' : 'l',
      theme: pick(from.theme, THEMES, 'oak'),
      frame: pick(from.frame, FRAMES, 'brass'),
      names: Boolean(from.names),
      scale: Math.min(1.4, Math.max(0.6, Number(from.scale) || 1)),
      branch: /^p[a-z0-9]{1,23}$/.test(from.branch) ? from.branch : '',
      title: line(from.title, 60),
      sub: line(from.sub, 80),
      spots,
    };
  }

  const pageOf = (lay) => (lay === 'p' ? { W: 1000, H: 1414 } : { W: 1414, H: 1000 });

  function regionOf(set) {
    const { W, H } = pageOf(set.lay);
    if (!THEMES[set.theme].art) return { x0: W * 0.07, x1: W * 0.93, y0: H * (set.lay === 'p' ? 0.135 : 0.175), y1: H * 0.93 };
    return { x0: W * 0.085, x1: W * 0.915, y0: H * 0.075, y1: H * (set.lay === 'p' ? 0.7 : 0.715) };
  }

  /** Everyone, or one person with partners, children, grandchildren and so on. */
  function family(people, rels, branch) {
    if (!branch || !people.some((p) => p.id === branch)) return { people, rels };
    const chosen = new Set([branch]);
    const queue = [branch];
    while (queue.length) {
      const id = queue.shift();
      for (const r of rels) {
        if (r.type === 'parent' && r.a === id && !chosen.has(r.b)) {
          chosen.add(r.b);
          queue.push(r.b);
        }
      }
    }
    for (const id of [...chosen]) for (const r of rels) if (r.type === 'partner' && (r.a === id || r.b === id)) chosen.add(r.a).add(r.b);
    return { people: people.filter((p) => chosen.has(p.id)), rels: rels.filter((r) => chosen.has(r.a) && chosen.has(r.b)) };
  }

  /** Finds a place for every person: from the tree, stretched over the page, or where the family has moved them. */
  function arrange(people, set) {
    const { W, H } = pageOf(set.lay);
    const box = regionOf(set);
    const xs = people.map((p) => p.x);
    const ys = people.map((p) => p.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const w = Math.max(...xs) - minX;
    const h = Math.max(...ys) - minY;
    const nodeH = NODE.top + NODE.bottom;
    const fit = Math.min((box.x1 - box.x0) / (w + NODE.half * 2), (box.y1 - box.y0) / (h * 0.88 + nodeH), 1.35);
    const stretch = (space, size, end, most) => (size ? Math.min(most, (space - end * fit) / (size * fit)) : 1);
    const sx = fit * Math.max(1, stretch(box.x1 - box.x0, w, NODE.half * 2, 1.5));
    const sy = fit * Math.max(0.88, stretch(box.y1 - box.y0, h, nodeH, 1.6));
    const k = fit * set.scale;
    const left = (box.x0 + box.x1 - w * sx) / 2;
    const top = (box.y0 + box.y1 - h * sy - nodeH * fit) / 2 + NODE.top * fit;
    const at = new Map();
    for (const p of people) {
      const spot = set.spots[set.lay][p.id];
      at.set(p.id, spot ? [spot[0] * W, spot[1] * H] : [left + (p.x - minX) * sx, top + (p.y - minY) * sy]);
    }
    return { at, k };
  }

  /** A line through the points, with round corners. */
  function route(points, r) {
    const pts = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 0.5);
    if (pts.length < 2) return '';
    const n = (v) => v.toFixed(2);
    let d = `M${n(pts[0][0])} ${n(pts[0][1])}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
      const la = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const q = Math.min(r, la / 2, lc / 2);
      d += `L${n(b[0] + ((a[0] - b[0]) / la) * q)} ${n(b[1] + ((a[1] - b[1]) / la) * q)}`;
      d += `Q${n(b[0])} ${n(b[1])} ${n(b[0] + ((c[0] - b[0]) / lc) * q)} ${n(b[1] + ((c[1] - b[1]) / lc) * q)}`;
    }
    const e = pts.at(-1);
    return `${d}L${n(e[0])} ${n(e[1])}`;
  }

  function connectors(people, rels, at, k) {
    const out = [];
    const r = 14 * k;
    const level = (a, b) => Math.abs(a[1] - b[1]) < 6 * k;
    const partner = new Set();
    for (const rel of rels) {
      if (rel.type === 'parent') continue;
      const [a, b] = [at.get(rel.a), at.get(rel.b)].sort((m, n) => m[0] - n[0]);
      if (rel.type === 'sibling') {
        const y = Math.min(a[1], b[1]) - (NODE.top + 16) * k;
        out.push({ d: route([a, [a[0], y], [b[0], y], b], r), dash: true });
        continue;
      }
      partner.add([rel.a, rel.b].sort().join());
      const between = people.some((p) => {
        const c = at.get(p.id);
        return c !== a && c !== b && Math.abs(c[1] - a[1]) < 70 * k && c[0] > a[0] && c[0] < b[0];
      });
      if (level(a, b) && !between) out.push({ d: route([a, b], r) });
      else if (level(a, b)) {
        const y = a[1] + (NODE.bottom + 12) * k;
        out.push({
          d: route(
            [
              [a[0] + 30 * k, a[1]],
              [a[0] + 30 * k, y],
              [b[0] - 30 * k, y],
              [b[0] - 30 * k, b[1]],
            ],
            r,
          ),
        });
      } else {
        const x = (a[0] + b[0]) / 2;
        out.push({ d: route([a, [x, a[1]], [x, b[1]], b], r) });
      }
    }
    const byChild = new Map();
    for (const rel of rels) if (rel.type === 'parent') byChild.set(rel.b, [...(byChild.get(rel.b) || []), rel.a]);
    const lanes = new Map();
    for (const [child, parents] of byChild) {
      const key = [...parents].sort().join();
      if (!lanes.has(key)) lanes.set(key, lanes.size % 3);
      const c = at.get(child);
      const top = c[1] - NODE.top * k;
      const bus = top - (12 + lanes.get(key) * 9) * k;
      const ps = parents.map((id) => at.get(id));
      if (ps.length === 2 && partner.has(key) && level(ps[0], ps[1])) {
        const x = (ps[0][0] + ps[1][0]) / 2;
        out.push({
          d: route(
            [
              [x, ps[0][1]],
              [x, bus],
              [c[0], bus],
              [c[0], top],
            ],
            r,
          ),
        });
      } else
        for (const p of ps)
          out.push({
            d: route(
              [
                [p[0], p[1] + 90 * k],
                [p[0], bus],
                [c[0], bus],
                [c[0], top],
              ],
              r,
            ),
          });
    }
    return out.filter((o) => o.d);
  }

  const shade = (x0, y0, x1, y1, ...stops) => ({ from: [x0, y0], to: [x1, y1], stops });
  const rect = (x, y, w, h, r) =>
    `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`;

  function frameShapes(set, W, H) {
    const f = FRAMES[set.frame];
    const theme = THEMES[set.theme];
    if (!f.mid) return [{ t: 'path', d: rect(22, 22, W - 44, H - 44, 4), stroke: theme.line, w: 2 }];
    const F = 34;
    const stops = [
      [0, f.edge],
      [0.08, f.mid],
      [0.3, f.light],
      [0.5, f.mid],
      [0.78, f.dark],
      [0.9, f.light],
      [1, f.edge],
    ];
    const out = [
      { t: 'path', d: `M0 0H${W}L${W - F} ${F}H${F}Z`, fill: shade(0, 0, 0, F, ...stops) },
      { t: 'path', d: `M0 0V${H}L${F} ${H - F}V${F}Z`, fill: shade(0, 0, F, 0, ...stops) },
      { t: 'path', d: `M0 ${H}H${W}L${W - F} ${H - F}H${F}Z`, fill: shade(0, H, 0, H - F, ...stops) },
      { t: 'path', d: `M${W} 0V${H}L${W - F} ${H - F}V${F}Z`, fill: shade(W, 0, W - F, 0, ...stops) },
      { t: 'path', d: `M0 0L${F} ${F}M${W} 0L${W - F} ${F}M0 ${H}L${F} ${H - F}M${W} ${H}L${W - F} ${H - F}`, stroke: f.edge, w: 1.2, op: 0.7 },
      { t: 'path', d: rect(F + 9, F + 9, W - F * 2 - 18, H - F * 2 - 18, 3), stroke: theme.line, w: 2 },
    ];
    for (const [x, y] of [
      [F / 2, F / 2],
      [W - F / 2, F / 2],
      [F / 2, H - F / 2],
      [W - F / 2, H - F / 2],
    ]) {
      out.push({ t: 'circle', x, y, r: 9, fill: f.dark, stroke: f.light, w: 1.6 }, { t: 'circle', x: x - 1.5, y: y - 1.5, r: 3.6, fill: f.light });
    }
    return out;
  }

  function sprig(x, y, fx, fy) {
    const p = (a, b) => `${(x + a * fx).toFixed(1)} ${(y + b * fy).toFixed(1)}`;
    const out = [{ t: 'path', d: `M${p(0, 0)}C${p(40, 8)} ${p(76, 32)} ${p(104, 74)}`, stroke: '#6b4123', w: 3 }];
    for (const [a, b, deg] of [
      [16, 3, 65],
      [32, 10, -25],
      [50, 21, 72],
      [66, 34, -18],
      [84, 52, 78],
      [102, 70, 38],
    ]) {
      const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
      const q = (u, v) => p(a + u * c - v * s, b + u * s + v * c);
      out.push({ t: 'path', d: `M${q(0, 0)}C${q(8, -14)} ${q(30, -14)} ${q(40, 0)}C${q(30, 13)} ${q(8, 13)} ${q(0, 0)}Z`, fill: '#4d7043' });
    }
    return out;
  }

  /** Makes a text fit by using a smaller size, then two lines. */
  function fitText(text, size, max, least, measure) {
    const width = measure(text, size);
    if (width <= max) return { rows: [text], size };
    const smaller = (size * max) / width;
    if (smaller >= least) return { rows: [text], size: smaller };
    const words = text.split(/\s+/);
    let rows = [text];
    let best = width;
    for (let i = 1; i < words.length; i++) {
      const pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
      const wide = Math.max(...pair.map((row) => measure(row, size)));
      if (wide < best) [best, rows] = [wide, pair];
    }
    return { rows, size: Math.min(size, (size * max) / best) };
  }

  /**
   * people: [{ id, name, g, photo, x, y, label }], rels: [{ type, a, b }]
   * photo is an address in the browser and a file on the server. measure(text, size) gives the width of a text.
   */
  function build({ people: all, rels: links, set, title, site, watermark, measure }) {
    const { people, rels } = family(all, links, set.branch);
    const { W, H } = pageOf(set.lay);
    const theme = THEMES[set.theme];
    const { at, k } = arrange(people, set);
    const F = FRAMES[set.frame].mid ? 34 : 0;
    const out = [];
    if (theme.art) out.push({ t: 'art', name: `${theme.art}-${set.lay}`, x: F, y: F, w: W - F * 2, h: H - F * 2 });
    else {
      out.push({ t: 'path', d: `M0 0H${W}V${H}H0Z`, fill: '#fffdf4' });
      const e = F + 26;
      out.push(...sprig(e, e, 1, 1), ...sprig(W - e, e, -1, 1), ...sprig(e, H - e, 1, -1), ...sprig(W - e, H - e, -1, -1));
    }
    out.push(...frameShapes(set, W, H));

    const lines = connectors(people, rels, at, k);
    if (theme.under) for (const l of lines) out.push({ t: 'path', d: l.d, stroke: theme.under, w: 8 * k, op: 0.55, dash: l.dash && [12 * k, 8 * k] });
    for (const l of lines) out.push({ t: 'path', d: l.d, stroke: theme.line, w: 3.4 * k, dash: l.dash && [12 * k, 8 * k] });

    for (const p of people) {
      const [x, y] = at.get(p.id);
      const man = p.g !== 'f';
      const shapes = [];
      const c = (r, more, dy = 0) => shapes.push({ t: 'circle', x, y: y + dy * k, r: r * k, ...more });
      c(54, { fill: '#000000', op: 0.22 }, 4);
      c(52, { fill: '#fffaf0' });
      if (p.photo) shapes.push({ t: 'photo', src: p.photo, x, y, r: 47 * k });
      else {
        c(47, { fill: man ? '#dfe9df' : '#f7e8c8' });
        shapes.push({ t: 'text', x, y: y + 15 * k, size: 42 * k, text: [...(p.name || '?')][0].toUpperCase(), fill: man ? '#1c3829' : '#6b4123' });
      }
      c(49.5, { stroke: shade(x - 40 * k, y - 40 * k, x + 40 * k, y + 40 * k, [0, '#f6e2a4'], [0.5, '#c39a43'], [1, '#8a6726']), w: 5 * k });

      const label = set.names ? '' : p.label || '';
      const main = p.name || label || 'Name not added';
      const name = fitText(main, 16.5 * k, 126 * k, 12.5 * k, measure);
      const second = p.name ? label : '';
      const rowH = name.size * 1.14;
      const plateH = Math.max(28 * k, rowH * name.rows.length + (second ? 15 * k : 0) + 11 * k);
      const widest = Math.max(...name.rows.map((row) => measure(row, name.size)), second ? measure(second, 12.5 * k) : 0);
      const plateW = Math.min(144 * k, Math.max(84 * k, widest + 22 * k));
      const py = y + 57 * k;
      const plate = (dx, dy) => rect(x - plateW / 2 + dx, py + dy, plateW, plateH, 7 * k);
      shapes.push({ t: 'path', d: plate(0, 3 * k), fill: '#000000', op: 0.25 });
      shapes.push({
        t: 'path',
        d: plate(0, 0),
        fill: man ? shade(x, py, x, py + plateH, [0, '#1f5a40'], [1, '#123524']) : shade(x, py, x, py + plateH, [0, '#6d7d38'], [1, '#48561f']),
        stroke: '#e3c274',
        w: 1.6 * k,
      });
      name.rows.forEach((row, i) => shapes.push({ t: 'text', x, y: py + 5 * k + rowH * (i + 0.82), size: name.size, text: row, fill: '#ffffff' }));
      if (second) {
        const small = fitText(second, 12.5 * k, 130 * k, 5 * k, measure);
        shapes.push({ t: 'text', x, y: py + 5 * k + rowH * name.rows.length + 11.5 * k, size: small.size, text: second, fill: '#f3dc9c' });
      }
      out.push({ t: 'group', id: p.id, shapes });
    }

    const heading = set.title || title;
    const sub = set.sub;
    if (theme.art) {
      const big = fitText(heading, 40, W * 0.62, 12, measure);
      const wide = Math.max(measure(heading, big.size), sub ? measure(sub, 17) : 0);
      const w = Math.min(W * 0.72, wide + 90);
      const h = sub ? 88 : 66;
      const y = H - F - 26 - h;
      const x = (W - w) / 2;
      const n = 12;
      const tablet = (i) => {
        const [a, b, c, d] = [x + i, y + i, x + w - i, y + h - i];
        return `M${a + n} ${b}H${c - n}Q${c - n} ${b + n} ${c} ${b + n}V${d - n}Q${c - n} ${d - n} ${c - n} ${d}H${a + n}Q${a + n} ${d - n} ${a} ${d - n}V${b + n}Q${a + n} ${b + n} ${a + n} ${b}Z`;
      };
      out.push({ t: 'path', d: tablet(-1).replace(/^M/, 'M'), fill: '#000000', op: 0.18 });
      out.push({ t: 'path', d: tablet(0), fill: shade(W / 2, y, W / 2, y + h, [0, '#1f4a35'], [1, '#10291c']), stroke: '#c39a43', w: 3 });
      out.push({ t: 'path', d: tablet(7), stroke: '#ecc974', w: 1.2 });
      out.push({ t: 'text', x: W / 2, y: y + (sub ? 46 : 46), size: big.size, text: heading, fill: '#f3dc9c' });
      if (sub) out.push({ t: 'text', x: W / 2, y: y + 70, size: Math.min(17, (17 * W * 0.62) / measure(sub, 17)), text: sub, fill: '#f1ead8' });
    } else {
      const big = fitText(heading, 52, W * 0.66, 14, measure);
      out.push({ t: 'text', x: W / 2, y: 118, size: big.size, text: heading, fill: theme.ink });
      if (sub) out.push({ t: 'text', x: W / 2, y: 148, size: Math.min(20, (20 * W * 0.66) / measure(sub, 20)), text: sub, fill: '#6b4123' });
    }
    if (watermark) {
      const [fill, op] = theme.mark;
      for (const dy of [-0.2, 0.16]) out.push({ t: 'text', x: W / 2, y: H * (0.5 + dy), size: 120, text: `${site} Free`, fill, op, turn: -22 });
    }
    return { W, H, shapes: out, at, k, points: 16.5 * k * (set.size === 'A3' ? 1190.55 : 841.89) * (1 / Math.max(W, H)) };
  }

  const esc = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  /** Draws the list of shapes as SVG for the preview. */
  function toSvg({ W, H, shapes }) {
    const defs = [];
    const paint = (value) => {
      if (!value) return 'none';
      if (typeof value === 'string') return value;
      const id = `pg${defs.length}`;
      defs.push(
        `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${value.from[0]}" y1="${value.from[1]}" x2="${value.to[0]}" y2="${value.to[1]}">${value.stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`,
      );
      return `url(#${id})`;
    };
    const look = (s) =>
      `fill="${paint(s.fill)}"${s.stroke ? ` stroke="${paint(s.stroke)}" stroke-width="${s.w}" stroke-linecap="round" stroke-linejoin="round"` : ''}${s.op ? ` opacity="${s.op}"` : ''}${s.dash ? ` stroke-dasharray="${s.dash.join(' ')}"` : ''}`;
    const draw = (s) => {
      if (s.t === 'group') return `<g data-spot="${esc(s.id)}">${s.shapes.map(draw).join('')}</g>`;
      if (s.t === 'path') return `<path d="${s.d}" ${look(s)}/>`;
      if (s.t === 'circle') return `<circle cx="${s.x}" cy="${s.y}" r="${s.r}" ${look(s)}/>`;
      if (s.t === 'art')
        return `<image href="/img/poster/${s.name}.jpg?v=2" x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" preserveAspectRatio="xMidYMid slice"/>`;
      if (s.t === 'photo') {
        const id = `pc${defs.length}`;
        defs.push(`<clipPath id="${id}"><circle cx="${s.x}" cy="${s.y}" r="${s.r}"/></clipPath>`);
        return `<image href="${esc(s.src)}" x="${s.x - s.r}" y="${s.y - s.r}" width="${s.r * 2}" height="${s.r * 2}" clip-path="url(#${id})" preserveAspectRatio="xMidYMid slice"/>`;
      }
      return `<text x="${s.x}" y="${s.y}" font-size="${s.size}" ${look(s)}${s.turn ? ` transform="rotate(${s.turn} ${s.x} ${s.y})"` : ''}>${esc(s.text)}</text>`;
    };
    const body = shapes.map(draw).join('');
    return `<svg viewBox="0 0 ${W} ${H}" style="--r:${W / H}" font-family="Gelasio,Georgia,'Noto Sans Devanagari',serif" font-weight="700" text-anchor="middle" role="img" aria-label="Poster of the family tree"><defs>${defs.join('')}</defs>${body}</svg>`;
  }

  return { THEMES, FRAMES, DEFAULTS, clean, family, build, toSvg, pageOf };
});
