/* Svachalita: UI layer. Depends on automata.js (window.Automata). */
(function () {
  'use strict';
  const A = window.Automata;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const R = 26;

  const EXAMPLES = [
    { id: 'endsab', label: 'DFA: strings that end in ab', input: 'abaab', text:
`# strings over {a,b} that end in "ab"
start q0
accept q2
q0 a -> q1
q0 b -> q0
q1 a -> q1
q1 b -> q2
q2 a -> q1
q2 b -> q0` },
    { id: 'div3', label: 'DFA: binary numbers divisible by 3', input: '1001', text:
`# remainder of the number read so far, mod 3
start r0
accept r0
r0 0 -> r0
r0 1 -> r1
r1 0 -> r2
r1 1 -> r0
r2 0 -> r1
r2 1 -> r2` },
    { id: 'third', label: 'NFA: third symbol from the end is 1', input: '0100', text:
`# guess when the third-from-last symbol arrives
start p
accept s
p 0,1 -> p
p 1 -> q
q 0,1 -> r
r 0,1 -> s` },
    { id: 'eps', label: 'ε-NFA: some a, then some b', input: 'aabb', text:
`start x
accept y
x a -> x
x eps -> y
y b -> y` },
    { id: 'redundant', label: 'DFA with equivalent states', input: '0110', text:
`# A~B and C~D~E are equivalent; try Minimize
start A
accept C D E
A 0 -> B
A 1 -> C
B 0 -> A
B 1 -> D
C 0 -> E
C 1 -> F
D 0 -> E
D 1 -> F
E 0 -> E
E 1 -> F
F 0,1 -> F` },
  ];

  let M = A.emptyModel();
  const history = [];
  let tool = 'move';
  let pendingFrom = null;
  let drag = null;
  let frozenBox = null;
  let sim = null;
  let playTimer = null;
  let textEditing = false;
  let edgeList = [];

  /* ---------- history ---------- */
  const snapshot = () => JSON.stringify({
    states: M.states, start: M.start, accept: [...M.accept], trans: M.trans, pos: [...M.pos], notes: [...M.notes],
  });
  function restore(s) {
    const o = JSON.parse(s);
    M = { states: o.states, start: o.start, accept: new Set(o.accept), trans: o.trans, pos: new Map(o.pos), notes: new Map(o.notes) };
  }
  function pushHistory() {
    history.push(snapshot());
    if (history.length > 120) history.shift();
    $('#undo').disabled = false;
  }
  function change(fn) { pushHistory(); fn(); afterChange(); }
  function afterChange() {
    textEditing = false;
    $('#dsl').value = A.serialize(M);
    showErrors([]);
    resetSim();
    refresh();
  }
  function refresh() { render(); renderTable(); renderMeta(); }

  /* ---------- diagram ---------- */
  function svgPoint(e) {
    const svg = $('#diagram');
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }

  function render() {
    const svg = $('#diagram');
    if (M.states.some((s) => !M.pos.has(s))) A.autoLayout(M, true);
    if (!M.states.length) {
      svg.setAttribute('viewBox', '0 0 600 340');
      svg.innerHTML = `<text x="300" y="170" class="empty-msg" text-anchor="middle">Pick the State tool and click here, or type a definition.</text>`;
      edgeList = [];
      return;
    }
    let box = frozenBox;
    if (!box) {
      const ps = M.states.map((s) => M.pos.get(s));
      const minX = Math.min(...ps.map((p) => p.x)) - 90;
      const maxX = Math.max(...ps.map((p) => p.x)) + 70;
      const minY = Math.min(...ps.map((p) => p.y)) - 90;
      const maxY = Math.max(...ps.map((p) => p.y)) + 60;
      const w = Math.max(maxX - minX, 420);
      const h = Math.max(maxY - minY, 260);
      box = { x: minX - (w - (maxX - minX)) / 2, y: minY - (h - (maxY - minY)) / 2, w, h };
    }
    svg.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`);

    const step = sim ? sim.steps[sim.i] : null;
    const active = step ? step.set : new Set();
    const taken = step ? step.taken : new Set();
    const finished = sim && sim.i === sim.steps.length - 1 && sim.i > 0;

    const parts = [];
    parts.push(`<defs>
      <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="ah"/></marker>
      <marker id="arr-hot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="ah hot"/></marker>
    </defs>`);

    edgeList = A.groupEdges(M);
    const pairSet = new Set(edgeList.map((e) => e.from + '\u0001' + e.to));
    edgeList.forEach((e, idx) => {
      const label = esc(e.syms.map((s) => (s === '' ? 'ε' : s)).join(', '));
      const hot = taken.has(e.from + '\u0001' + e.to);
      const cls = `edge${hot ? ' hot' : ''}`;
      const marker = hot ? 'url(#arr-hot)' : 'url(#arr)';
      const a = M.pos.get(e.from);
      if (e.from === e.to) {
        const a1 = (-115 * Math.PI) / 180, a2 = (-65 * Math.PI) / 180;
        const sx = a.x + R * Math.cos(a1), sy = a.y + R * Math.sin(a1);
        const ex = a.x + R * Math.cos(a2), ey = a.y + R * Math.sin(a2);
        const d = `M${sx},${sy} C${a.x - 38},${a.y - R - 52} ${a.x + 38},${a.y - R - 52} ${ex},${ey}`;
        parts.push(`<g class="${cls}" data-edge="${idx}"><path class="hit" d="${d}"/><path class="line" d="${d}" marker-end="${marker}"/><text x="${a.x}" y="${a.y - R - 44}" text-anchor="middle" class="elabel">${label}</text></g>`);
        return;
      }
      const b = M.pos.get(e.to);
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      let off = 0;
      if (pairSet.has(e.to + '\u0001' + e.from)) off = 26;
      else {
        const blocked = M.states.some((s) => {
          if (s === e.from || s === e.to) return false;
          const p = M.pos.get(s);
          const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len)));
          return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) < R + 10;
        });
        if (blocked) off = 52;
      }
      const cx = (a.x + b.x) / 2 + nx * off, cy = (a.y + b.y) / 2 + ny * off;
      const u1 = Math.hypot(cx - a.x, cy - a.y) || 1, u2 = Math.hypot(cx - b.x, cy - b.y) || 1;
      const sx = a.x + ((cx - a.x) / u1) * R, sy = a.y + ((cy - a.y) / u1) * R;
      const ex = b.x + ((cx - b.x) / u2) * (R + 1), ey = b.y + ((cy - b.y) / u2) * (R + 1);
      const d = `M${sx},${sy} Q${cx},${cy} ${ex},${ey}`;
      const lx = 0.25 * sx + 0.5 * cx + 0.25 * ex + nx * 11;
      const ly = 0.25 * sy + 0.5 * cy + 0.25 * ey + ny * 11 + 4;
      parts.push(`<g class="${cls}" data-edge="${idx}"><path class="hit" d="${d}"/><path class="line" d="${d}" marker-end="${marker}"/><text x="${lx}" y="${ly}" text-anchor="middle" class="elabel">${label}</text></g>`);
    });

    if (M.start && M.pos.has(M.start)) {
      const p = M.pos.get(M.start);
      parts.push(`<path class="start-arrow" d="M${p.x - R - 42},${p.y} L${p.x - R - 1},${p.y}" marker-end="url(#arr)"/>`);
    }

    for (const s of M.states) {
      const p = M.pos.get(s);
      const isAcc = M.accept.has(s);
      const cls = ['state'];
      if (active.has(s)) cls.push('active');
      if (finished && active.has(s)) cls.push(isAcc ? 'win' : 'lose');
      if (pendingFrom === s) cls.push('pending');
      const fs = Math.min(15, Math.max(9, 58 / Math.max(2, [...s].length)));
      const note = M.notes.get(s);
      const desc = `${s}${M.start === s ? ', start' : ''}${isAcc ? ', accepting' : ''}${note ? ', ' + note : ''}`;
      parts.push(`<g class="${cls.join(' ')}" data-name="${esc(s)}" tabindex="0" role="button" aria-label="State ${esc(desc)}">
        <title>${esc(note ? `${s} = ${note}` : s)}</title>
        <circle class="disc" cx="${p.x}" cy="${p.y}" r="${R}"/>
        ${isAcc ? `<circle class="ring" cx="${p.x}" cy="${p.y}" r="${R - 5}"/>` : ''}
        <text x="${p.x}" y="${p.y + fs * 0.35}" text-anchor="middle" style="font-size:${fs}px">${esc(s)}</text>
      </g>`);
    }
    svg.innerHTML = parts.join('');
  }

  function renderMeta() {
    const el = $('#meta');
    if (!M.states.length) { el.textContent = 'Empty automaton.'; return; }
    const kind = A.classify(M);
    const sigma = A.alphabet(M);
    let extra = '';
    if (kind === 'DFA') extra = A.isComplete(M) ? ', complete' : ', partial (a missing move rejects)';
    el.textContent = `${kind}${extra}. ${M.states.length} state${M.states.length === 1 ? '' : 's'}, alphabet {${sigma.join(', ')}}.`;
    $('#kind').textContent = kind;
  }

  function renderTable() {
    const sigma = A.alphabet(M);
    const cols = A.hasEps(M) ? [...sigma, ''] : sigma;
    const t = $('#ttable');
    if (!M.states.length) { t.innerHTML = ''; $('#notes').innerHTML = ''; return; }
    let h = '<thead><tr><th scope="col">δ</th>' + cols.map((c) => `<th scope="col">${c === '' ? 'ε' : esc(c)}</th>`).join('') + '</tr></thead><tbody>';
    for (const s of M.states) {
      const mark = (M.start === s ? '→' : '') + (M.accept.has(s) ? '*' : '');
      h += `<tr><th scope="row"><span class="mark">${mark}</span>${esc(s)}</th>`;
      for (const c of cols) {
        const to = M.trans.filter((x) => x.from === s && x.sym === c).map((x) => x.to);
        h += `<td>${to.length ? esc(to.length > 1 || A.classify(M) !== 'DFA' ? `{${to.join(',')}}` : to[0]) : '<span class="none">–</span>'}</td>`;
      }
      h += '</tr>';
    }
    t.innerHTML = h + '</tbody>';
    const notes = M.states.filter((s) => M.notes.has(s));
    $('#notes').innerHTML = notes.length
      ? '<h3>What each state stands for</h3><dl>' + notes.map((s) => `<div><dt>${esc(s)}</dt><dd>${esc(M.notes.get(s))}</dd></div>`).join('') + '</dl>'
      : '';
  }

  /* ---------- tools ---------- */
  function setTool(t) {
    tool = t;
    pendingFrom = null;
    document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
    $('#diagram').dataset.tool = t;
    const hints = {
      move: 'Drag states to arrange them. With a state focused, arrow keys nudge it.',
      state: 'Click empty space to add a state.',
      edge: 'Click the source state, then the target state.',
      accept: 'Click a state to toggle whether it accepts.',
      start: 'Click a state to make it the start state.',
      delete: 'Click a state or a transition to remove it.',
    };
    $('#hint').textContent = hints[t];
    render();
  }

  function nextName() {
    for (let i = 0; ; i++) if (!M.states.includes('q' + i)) return 'q' + i;
  }

  function actOnState(name) {
    switch (tool) {
      case 'edge':
        if (!pendingFrom) { pendingFrom = name; $('#hint').textContent = `Now pick the target state for a transition from ${name}.`; render(); }
        else { const from = pendingFrom; pendingFrom = null; askSymbols(from, name); }
        break;
      case 'accept':
        change(() => { if (M.accept.has(name)) M.accept.delete(name); else M.accept.add(name); });
        break;
      case 'start':
        change(() => { M.start = name; });
        break;
      case 'delete':
        change(() => {
          M.states = M.states.filter((s) => s !== name);
          M.trans = M.trans.filter((t) => t.from !== name && t.to !== name);
          M.accept.delete(name); M.pos.delete(name); M.notes.delete(name);
          if (M.start === name) M.start = M.states[0] || null;
        });
        break;
      default: break;
    }
  }

  function askSymbols(from, to) {
    const dlg = $('#symDialog');
    $('#symTitle').textContent = `Transition ${from} to ${to}`;
    $('#symInput').value = '';
    $('#symError').textContent = '';
    dlg.returnValue = '';
    dlg.showModal();
    dlg.onclose = () => {
      setTool('edge');
      if (dlg.returnValue !== 'ok') return;
      const syms = $('#symInput').value.split(',').map((s) => s.trim()).filter(Boolean)
        .map((s) => (A.EPS_WORDS.has(s) ? '' : s));
      const bad = syms.find((s) => [...s].length > 1 || s === '#');
      if (!syms.length || bad !== undefined) return;
      change(() => {
        for (const sym of syms) {
          if (!M.trans.some((t) => t.from === from && t.to === to && t.sym === sym)) M.trans.push({ from, to, sym });
        }
      });
    };
  }

  /* ---------- simulation ---------- */
  function ensureSim() {
    if (!sim) { sim = A.simulate(M, $('#input').value); sim.i = 0; }
  }
  function resetSim() { stopPlay(); sim = null; renderSim(); }
  function stepTo(i) {
    ensureSim();
    sim.i = Math.max(0, Math.min(sim.steps.length - 1, i));
    renderSim(); render();
  }
  function stopPlay() { if (playTimer) { clearInterval(playTimer); playTimer = null; $('#play').textContent = 'Play'; } }
  function togglePlay() {
    if (playTimer) { stopPlay(); return; }
    ensureSim();
    if (sim.i >= sim.steps.length - 1) sim.i = 0;
    $('#play').textContent = 'Pause';
    playTimer = setInterval(() => {
      if (sim.i >= sim.steps.length - 1) { stopPlay(); return; }
      stepTo(sim.i + 1);
    }, 650);
    renderSim(); render();
  }

  function renderSim() {
    const chars = [...$('#input').value];
    const tape = $('#tape');
    const i = sim ? sim.i : 0;
    tape.innerHTML = chars.length
      ? chars.map((c, k) => `<span class="cell${k < i ? ' read' : ''}${k === i ? ' next' : ''}">${esc(c)}</span>`).join('')
      : '<span class="cell blank">ε</span>';
    const v = $('#verdict');
    v.className = 'verdict';
    if (!sim) { v.textContent = M.start ? 'Press Step or Play to read the string one symbol at a time.' : 'Set a start state to run strings.'; return; }
    const step = sim.steps[sim.i];
    const set = [...step.set];
    const setTxt = set.length ? `{${set.join(', ')}}` : 'no states';
    if (sim.i === sim.steps.length - 1) {
      const ok = set.some((s) => M.accept.has(s));
      v.classList.add(ok ? 'yes' : 'no');
      v.textContent = `${ok ? 'Accepted' : 'Rejected'}. Finished in ${setTxt}${ok ? '' : set.length ? ', none accepting' : ''}.`;
    } else {
      v.textContent = `Read ${sim.i} of ${chars.length}. Active: ${setTxt}.${set.length ? '' : ' The string can no longer be accepted.'}`;
    }
  }

  /* ---------- transformations ---------- */
  function replaceModel(out, msg) {
    pushHistory();
    M = out;
    A.autoLayout(M, false);
    afterChange();
    $('#opMsg').textContent = msg;
  }

  function opError(err) { $('#opMsg').textContent = err.message; }

  /* ---------- editor ---------- */
  function showErrors(errs) {
    const el = $('#errors');
    el.innerHTML = errs.map((e) => `<li>${esc(e)}</li>`).join('');
    el.hidden = !errs.length;
  }

  let parseTimer = null;
  function onDslInput() {
    clearTimeout(parseTimer);
    parseTimer = setTimeout(() => {
      const r = A.parseDSL($('#dsl').value);
      showErrors(r.errors);
      if (r.errors.length) return;
      if (!textEditing) { pushHistory(); textEditing = true; }
      const pos = M.pos, notes = M.notes;
      M = { states: r.states, start: r.start, accept: r.accept, trans: r.trans, pos: new Map(), notes: new Map() };
      for (const s of M.states) {
        if (pos.has(s)) M.pos.set(s, pos.get(s));
        if (notes.has(s)) M.notes.set(s, notes.get(s));
      }
      resetSim();
      refresh();
    }, 220);
  }

  function loadExample(id) {
    const ex = EXAMPLES.find((e) => e.id === id);
    if (!ex) return;
    const r = A.parseDSL(ex.text);
    pushHistory();
    M = { states: r.states, start: r.start, accept: r.accept, trans: r.trans, pos: new Map(), notes: new Map() };
    A.autoLayout(M, false);
    $('#dsl').value = ex.text;
    $('#input').value = ex.input;
    textEditing = false;
    showErrors([]);
    resetSim();
    refresh();
    $('#opMsg').textContent = '';
  }

  /* ---------- theme ---------- */
  function initTheme() {
    const btn = $('#theme');
    let saved = null;
    try { saved = localStorage.getItem('svachalita-theme'); } catch (e) { /* storage unavailable */ }
    if (saved) document.documentElement.dataset.theme = saved;
    const label = () => {
      const dark = document.documentElement.dataset.theme
        ? document.documentElement.dataset.theme === 'dark'
        : matchMedia('(prefers-color-scheme: dark)').matches;
      btn.textContent = dark ? 'Light' : 'Dark';
      btn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
      return dark;
    };
    label();
    btn.addEventListener('click', () => {
      const next = label() ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem('svachalita-theme', next); } catch (e) { /* ignore */ }
      label();
    });
  }

  /* ---------- wiring ---------- */
  function init() {
    initTheme();
    const sel = $('#example');
    sel.innerHTML = EXAMPLES.map((e) => `<option value="${e.id}">${esc(e.label)}</option>`).join('');
    sel.addEventListener('change', () => loadExample(sel.value));
    $('#dsl').addEventListener('input', onDslInput);

    document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
    $('#layout').addEventListener('click', () => { pushHistory(); A.autoLayout(M, false); render(); });
    $('#undo').addEventListener('click', () => {
      if (!history.length) return;
      restore(history.pop());
      $('#undo').disabled = !history.length;
      textEditing = false;
      $('#dsl').value = A.serialize(M);
      showErrors([]);
      resetSim();
      refresh();
    });

    const svg = $('#diagram');
    svg.addEventListener('pointerdown', (e) => {
      const g = e.target.closest('.state');
      const edge = e.target.closest('.edge');
      if (g) {
        const name = g.dataset.name;
        if (tool === 'move') {
          const r = svg.getAttribute('viewBox').split(' ').map(Number);
          frozenBox = { x: r[0], y: r[1], w: r[2], h: r[3] };
          drag = { name, start: svgPoint(e), orig: { ...M.pos.get(name) }, moved: false };
          svg.setPointerCapture(e.pointerId);
        } else actOnState(name);
        e.preventDefault();
        return;
      }
      if (edge && tool === 'delete') {
        const ed = edgeList[Number(edge.dataset.edge)];
        change(() => { M.trans = M.trans.filter((x) => !(x.from === ed.from && x.to === ed.to)); });
        return;
      }
      if (tool === 'state') {
        const p = svgPoint(e);
        change(() => {
          const nm = nextName();
          M.states.push(nm);
          M.pos.set(nm, { x: Math.round(p.x), y: Math.round(p.y) });
          if (!M.start) M.start = nm;
        });
      }
      if (tool === 'edge' && pendingFrom) { pendingFrom = null; setTool('edge'); }
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = svgPoint(e);
      const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      if (!drag.moved) { pushHistory(); drag.moved = true; }
      M.pos.set(drag.name, { x: Math.round(drag.orig.x + dx), y: Math.round(drag.orig.y + dy) });
      render();
    });
    const endDrag = () => { if (drag) { drag = null; frozenBox = null; render(); } };
    svg.addEventListener('pointerup', endDrag);
    svg.addEventListener('pointercancel', endDrag);
    svg.addEventListener('keydown', (e) => {
      const g = e.target.closest && e.target.closest('.state');
      if (!g) return;
      const name = g.dataset.name;
      const arrows = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] };
      if (tool === 'move' && arrows[e.key]) {
        e.preventDefault();
        const p = M.pos.get(name);
        M.pos.set(name, { x: p.x + arrows[e.key][0], y: p.y + arrows[e.key][1] });
        render();
        const again = svg.querySelector(`.state[data-name="${CSS.escape(name)}"]`);
        if (again) again.focus();
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        actOnState(name);
        const again = svg.querySelector(`.state[data-name="${CSS.escape(name)}"]`);
        if (again) again.focus();
      }
    });

    $('#input').addEventListener('input', resetSim);
    $('#step').addEventListener('click', () => { stopPlay(); ensureSim(); stepTo(sim.i + 1); });
    $('#back').addEventListener('click', () => { stopPlay(); ensureSim(); stepTo(sim.i - 1); });
    $('#rewind').addEventListener('click', () => { stopPlay(); stepTo(0); });
    $('#runall').addEventListener('click', () => { stopPlay(); ensureSim(); stepTo(sim.steps.length - 1); });
    $('#play').addEventListener('click', togglePlay);

    $('#toDfa').addEventListener('click', () => {
      try {
        const before = M.states.length;
        const out = A.subsetConstruct(M);
        replaceModel(out, `Subset construction built ${out.states.length} DFA state${out.states.length === 1 ? '' : 's'} from ${before} NFA states.`);
      } catch (err) { opError(err); }
    });
    $('#minimize').addEventListener('click', () => {
      try {
        const before = M.states.length;
        const r = A.minimize(M);
        let msg = `Minimized from ${before} to ${r.out.states.length} states in ${r.rounds} refinement round${r.rounds === 1 ? '' : 's'}.`;
        if (r.unreachable) msg += ` Dropped ${r.unreachable} unreachable.`;
        if (r.addedDead) msg += ' Missing moves were sent to a dead state first.';
        replaceModel(r.out, msg);
      } catch (err) { opError(err); }
    });
    $('#regexForm').addEventListener('submit', (e) => {
      e.preventDefault();
      try {
        const out = A.regexToNFA($('#regex').value);
        replaceModel(out, `Thompson construction gave an ε-NFA with ${out.states.length} states and ${out.trans.length} transitions.`);
      } catch (err) { opError(err); }
    });

    setTool('move');
    loadExample('endsab');
    history.length = 0;
    $('#undo').disabled = true;
  }

  init();
})();
