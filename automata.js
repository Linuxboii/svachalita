/* Svachalita: pure automaton logic (no DOM). Loaded as a classic script in the
 * browser (exposes window.Automata) and usable from Node via require(). */
(function (root) {
  'use strict';

  const EPS_WORDS = new Set(['eps', 'epsilon', 'ε', 'ϵ', 'λ']);
  const SEP = '\u0001';

  function emptyModel() {
    return { states: [], start: null, accept: new Set(), trans: [], pos: new Map(), notes: new Map() };
  }

  /* ---------- DSL ---------- */

  function parseDSL(text) {
    const states = [];
    const seen = new Set();
    const trans = [];
    const tset = new Set();
    const accept = new Set();
    const errors = [];
    let start = null;
    const add = (n) => { if (!seen.has(n)) { seen.add(n); states.push(n); } };

    text.split(/\r?\n/).forEach((raw, i) => {
      const line = raw.replace(/(^|\s)#.*$/, '').trim();
      if (!line) return;
      const t = line.split(/\s+/);
      const ln = i + 1;
      const kw = t[0].toLowerCase();
      if (kw === 'start') {
        if (t.length !== 2) errors.push(`Line ${ln}: write "start <state>".`);
        else if (start && start !== t[1]) errors.push(`Line ${ln}: the start state is already ${start}.`);
        else { start = t[1]; add(t[1]); }
        return;
      }
      if (kw === 'accept') {
        if (t.length < 2) errors.push(`Line ${ln}: list at least one accepting state after "accept".`);
        t.slice(1).forEach((n) => accept.add(n));
        return;
      }
      if (kw === 'states') { t.slice(1).forEach(add); return; }
      if (t.length === 4 && t[2] === '->') {
        const [from, syms, , to] = t;
        add(from); add(to);
        for (const s of syms.split(',')) {
          if (!s) continue;
          const sym = EPS_WORDS.has(s) ? '' : s;
          if ([...sym].length > 1) { errors.push(`Line ${ln}: symbol "${s}" must be a single character, or eps.`); continue; }
          const k = from + SEP + sym + SEP + to;
          if (!tset.has(k)) { tset.add(k); trans.push({ from, to, sym }); }
        }
        return;
      }
      errors.push(`Line ${ln}: expected "<from> <symbols> -> <to>", for example "q0 a,b -> q1".`);
    });
    accept.forEach(add);
    if (!start && states.length) start = states[0];
    return { states, start, accept, trans, errors };
  }

  function groupEdges(m) {
    const idx = new Map(m.states.map((s, i) => [s, i]));
    const sorted = [...m.trans].sort((a, b) =>
      idx.get(a.from) - idx.get(b.from) || idx.get(a.to) - idx.get(b.to) || a.sym.localeCompare(b.sym));
    const g = new Map();
    for (const t of sorted) {
      const k = t.from + SEP + t.to;
      if (!g.has(k)) g.set(k, { from: t.from, to: t.to, syms: [] });
      g.get(k).syms.push(t.sym);
    }
    return [...g.values()];
  }

  function serialize(m) {
    const L = [];
    if (m.start) L.push(`start ${m.start}`);
    if (m.accept.size) L.push(`accept ${m.states.filter((s) => m.accept.has(s)).join(' ')}`);
    const used = new Set([m.start, ...m.accept]);
    m.trans.forEach((t) => { used.add(t.from); used.add(t.to); });
    const iso = m.states.filter((s) => !used.has(s));
    if (iso.length) L.push(`states ${iso.join(' ')}`);
    for (const e of groupEdges(m)) {
      L.push(`${e.from} ${e.syms.map((s) => (s === '' ? 'eps' : s)).join(',')} -> ${e.to}`);
    }
    return L.join('\n');
  }

  /* ---------- analysis ---------- */

  const alphabet = (m) => [...new Set(m.trans.map((t) => t.sym).filter((s) => s !== ''))].sort();
  const hasEps = (m) => m.trans.some((t) => t.sym === '');

  function isDeterministic(m) {
    const s = new Set();
    for (const t of m.trans) {
      if (t.sym === '') return false;
      const k = t.from + SEP + t.sym;
      if (s.has(k)) return false;
      s.add(k);
    }
    return true;
  }

  function isComplete(m) {
    const a = alphabet(m);
    const s = new Set(m.trans.map((t) => t.from + SEP + t.sym));
    return m.states.every((q) => a.every((c) => s.has(q + SEP + c)));
  }

  function classify(m) {
    if (hasEps(m)) return 'ε-NFA';
    return isDeterministic(m) ? 'DFA' : 'NFA';
  }

  function closure(m, set) {
    const out = new Set(set);
    const st = [...set];
    while (st.length) {
      const q = st.pop();
      for (const t of m.trans) {
        if (t.from === q && t.sym === '' && !out.has(t.to)) { out.add(t.to); st.push(t.to); }
      }
    }
    return out;
  }

  function move(m, set, c) {
    const out = new Set();
    for (const t of m.trans) if (set.has(t.from) && t.sym === c) out.add(t.to);
    return out;
  }

  const edgeKey = (t) => t.from + SEP + t.to;

  /* Returns every configuration while reading the input, plus which edges fired. */
  function simulate(m, input) {
    const chars = [...input];
    const epsWithin = (set) => new Set(m.trans.filter((t) => t.sym === '' && set.has(t.from) && set.has(t.to)).map(edgeKey));
    let cur = closure(m, new Set(m.start ? [m.start] : []));
    const steps = [{ set: cur, taken: epsWithin(cur), c: null }];
    for (const c of chars) {
      const taken = new Set(m.trans.filter((t) => cur.has(t.from) && t.sym === c).map(edgeKey));
      const next = closure(m, move(m, cur, c));
      epsWithin(next).forEach((k) => taken.add(k));
      cur = next;
      steps.push({ set: cur, taken, c });
    }
    const accepted = [...cur].some((s) => m.accept.has(s));
    return { chars, steps, accepted };
  }

  const accepts = (m, input) => simulate(m, input).accepted;

  /* ---------- transformations ---------- */

  function subsetConstruct(m) {
    if (!m.start) throw new Error('Set a start state first.');
    const A = alphabet(m);
    const order = new Map(m.states.map((s, i) => [s, i]));
    const key = (set) => [...set].sort((a, b) => order.get(a) - order.get(b)).join(',');
    const out = emptyModel();
    const names = new Map();
    const queue = [];
    let n = 0;
    const get = (set) => {
      const k = key(set);
      if (!names.has(k)) {
        const nm = set.size ? `D${n++}` : '∅';
        names.set(k, nm);
        out.states.push(nm);
        out.notes.set(nm, set.size ? `{${k}}` : '{} dead state');
        if ([...set].some((s) => m.accept.has(s))) out.accept.add(nm);
        queue.push(set);
      }
      return names.get(k);
    };
    out.start = get(closure(m, new Set([m.start])));
    while (queue.length) {
      const S = queue.shift();
      const from = names.get(key(S));
      for (const c of A) out.trans.push({ from, to: get(closure(m, move(m, S, c))), sym: c });
    }
    return out;
  }

  function minimize(m) {
    if (!m.start) throw new Error('Set a start state first.');
    if (!isDeterministic(m)) throw new Error('Minimization needs a DFA. Run NFA to DFA first.');
    const A = alphabet(m);
    const reach = new Set([m.start]);
    const st = [m.start];
    while (st.length) {
      const q = st.pop();
      for (const t of m.trans) if (t.from === q && !reach.has(t.to)) { reach.add(t.to); st.push(t.to); }
    }
    const states = m.states.filter((s) => reach.has(s));
    const delta = new Map();
    for (const t of m.trans) if (reach.has(t.from)) delta.set(t.from + SEP + t.sym, t.to);
    const DEAD = '\u0000dead';
    let addedDead = false;
    for (const q of states) for (const c of A) if (!delta.has(q + SEP + c)) { delta.set(q + SEP + c, DEAD); addedDead = true; }
    if (addedDead) { states.push(DEAD); for (const c of A) delta.set(DEAD + SEP + c, DEAD); }

    let block = new Map(states.map((s) => [s, m.accept.has(s) ? 1 : 0]));
    let count = new Set(block.values()).size;
    let rounds = 0;
    for (;;) {
      rounds++;
      const sig = new Map();
      const nb = new Map();
      for (const s of states) {
        const k = block.get(s) + '|' + A.map((c) => block.get(delta.get(s + SEP + c))).join(',');
        if (!sig.has(k)) sig.set(k, sig.size);
        nb.set(s, sig.get(k));
      }
      block = nb;
      if (sig.size === count) break;
      count = sig.size;
    }

    const order = [];
    const seenB = new Set();
    const push = (s) => { const b = block.get(s); if (!seenB.has(b)) { seenB.add(b); order.push(b); } };
    push(m.start);
    states.forEach(push);
    const bname = new Map(order.map((b, i) => [b, 'M' + i]));
    const out = emptyModel();
    out.states = order.map((b) => bname.get(b));
    out.start = bname.get(block.get(m.start));
    for (const b of order) {
      const members = states.filter((s) => block.get(s) === b);
      const nm = bname.get(b);
      out.notes.set(nm, '{' + members.map((s) => (s === DEAD ? 'dead' : s)).join(',') + '}');
      if (members.some((s) => m.accept.has(s))) out.accept.add(nm);
      for (const c of A) out.trans.push({ from: nm, to: bname.get(block.get(delta.get(members[0] + SEP + c))), sym: c });
    }
    return { out, unreachable: m.states.length - reach.size, addedDead, rounds };
  }

  function regexToNFA(src) {
    const s = [...src.replace(/\s+/g, '')];
    if (!s.length) throw new Error('Enter a regular expression, for example (a|b)*abb.');
    let i = 0;
    let n = 0;
    const trans = [];
    const node = () => 'n' + n++;
    const eps = (from, to) => trans.push({ from, to, sym: '' });

    function expr() {
      let f = term();
      while (s[i] === '|') {
        i++;
        const g = term();
        const a = node();
        const b = node();
        eps(a, f.s); eps(a, g.s); eps(f.e, b); eps(g.e, b);
        f = { s: a, e: b };
      }
      return f;
    }
    function term() {
      let f = null;
      while (i < s.length && s[i] !== '|' && s[i] !== ')') {
        const g = factor();
        if (!f) f = g;
        else { eps(f.e, g.s); f = { s: f.s, e: g.e }; }
      }
      if (!f) { const a = node(); const b = node(); eps(a, b); f = { s: a, e: b }; }
      return f;
    }
    function factor() {
      let f = atom();
      while (i < s.length && '*+?'.includes(s[i])) {
        const op = s[i++];
        const a = node();
        const b = node();
        eps(a, f.s); eps(f.e, b);
        if (op !== '+') eps(a, b);
        if (op !== '?') eps(f.e, f.s);
        f = { s: a, e: b };
      }
      return f;
    }
    function atom() {
      const c = s[i];
      if (c === '(') {
        i++;
        const f = expr();
        if (s[i] !== ')') throw new Error(`Missing ")" to close the group opened before position ${i + 1}.`);
        i++;
        return f;
      }
      if ('*+?|)'.includes(c)) throw new Error(`Unexpected "${c}" at position ${i + 1}.`);
      let sym = c;
      i++;
      if (c === '\\') {
        if (i >= s.length) throw new Error('The expression ends with a lone backslash.');
        sym = s[i++];
      } else if (c === 'ε') sym = '';
      if (sym === ',' || sym === '#') throw new Error(`"${sym}" cannot be used as a symbol.`);
      const a = node();
      const b = node();
      trans.push({ from: a, to: b, sym });
      return { s: a, e: b };
    }

    const f = expr();
    if (i < s.length) throw new Error(`Unexpected "${s[i]}" at position ${i + 1}.`);

    // Relabel in breadth-first order from the start so the diagram reads left to right.
    const rename = new Map();
    const q = [f.s];
    rename.set(f.s, 'q0');
    while (q.length) {
      const x = q.shift();
      for (const t of trans) if (t.from === x && !rename.has(t.to)) { rename.set(t.to, 'q' + rename.size); q.push(t.to); }
    }
    const out = emptyModel();
    out.states = [...rename.values()];
    out.start = 'q0';
    out.accept.add(rename.get(f.e));
    out.trans = trans.filter((t) => rename.has(t.from)).map((t) => ({ from: rename.get(t.from), to: rename.get(t.to), sym: t.sym }));
    return out;
  }

  /* Breadth-first layered layout. Only positions missing states when onlyMissing. */
  function autoLayout(m, onlyMissing) {
    const depth = new Map();
    const disc = new Map();
    if (m.start && m.states.includes(m.start)) {
      depth.set(m.start, 0); disc.set(m.start, 0);
      const q = [m.start];
      while (q.length) {
        const s = q.shift();
        for (const t of m.trans) {
          if (t.from === s && !depth.has(t.to)) { depth.set(t.to, depth.get(s) + 1); disc.set(t.to, disc.size); q.push(t.to); }
        }
      }
    }
    const maxD = Math.max(-1, ...depth.values());
    m.states.forEach((s) => { if (!depth.has(s)) { depth.set(s, maxD + 1); disc.set(s, disc.size); } });
    const cols = new Map();
    for (const s of m.states) {
      const d = depth.get(s);
      if (!cols.has(d)) cols.set(d, []);
      cols.get(d).push(s);
    }
    for (const [d, list] of cols) {
      list.sort((a, b) => disc.get(a) - disc.get(b));
      list.forEach((s, k) => {
        if (onlyMissing && m.pos.has(s)) return;
        m.pos.set(s, { x: d * 150, y: (k - (list.length - 1) / 2) * 110 + (d % 2 ? 30 : 0) });
      });
    }
  }

  const api = {
    EPS_WORDS, emptyModel, parseDSL, serialize, groupEdges, alphabet, hasEps, isDeterministic, isComplete,
    classify, closure, move, simulate, accepts, subsetConstruct, minimize, regexToNFA, autoLayout, edgeKey,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Automata = api;
})(typeof window !== 'undefined' ? window : globalThis);
