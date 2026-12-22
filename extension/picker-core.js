// Hallow Shield element picker: the CSS selector for a picked element. A plain script (no imports) so it can be
// injected into a page next to picker.js, and loaded by the unit tests with a small fake DOM.
// The selector is the shortest one that still names only that element, built like this:
//   #id (if the id looks hand-written) > tag.class.class (classes that look hand-written) > the same with its parents
//   ("parent > child"), :nth-of-type() where siblings look alike. Only ASCII, so it can be saved as a filter.
(() => {
  const ASCII_NAME = /^-?[A-Za-z_][A-Za-z0-9_-]*$/;
  // ids and classes made by build tools change on every deploy ("css-1x2y3z", "sc-a12bc", "jsx-123456"): left out
  const looksGenerated = s => /\d{4,}/.test(s) || /^(css|sc|jsx|emotion|styled|svelte)-/i.test(s) || /[a-f0-9]{8,}/i.test(s) || (/[0-9]/.test(s) && /[A-Z]/.test(s) && /[a-z]/.test(s) && s.length > 6);
  const goodName = s => !!s && s.length <= 60 && ASCII_NAME.test(s) && !looksGenerated(s);
  const esc = s => s;   // goodName only lets through names that need no escaping

  function classesOf(el) {
    const c = typeof el.className === 'string' ? el.className : (el.getAttribute && el.getAttribute('class')) || '';
    return c.split(/\s+/).filter(goodName);
  }
  function compound(el, { classes = 2 } = {}) {
    const tag = el.tagName.toLowerCase();
    const cls = classesOf(el).slice(0, classes);
    return tag + cls.map(c => '.' + esc(c)).join('');
  }
  function nthOfType(el) {
    const p = el.parentElement; if (!p) return '';
    const same = Array.prototype.filter.call(p.children, c => c.tagName === el.tagName);
    return same.length > 1 ? `:nth-of-type(${same.indexOf(el) + 1})` : '';
  }
  const STOP = new Set(['HTML', 'BODY']);

  // count(selector) -> how many elements it matches in the page (document.querySelectorAll(sel).length)
  function selectorFor(el, count) {
    if (!el || !el.tagName || STOP.has(el.tagName)) return null;
    const unique = sel => { try { return count(sel) === 1; } catch { return false; } };
    if (goodName(el.id) && unique('#' + esc(el.id))) return '#' + esc(el.id);
    let self = compound(el);
    if (self.includes('.') && unique(self)) return self;
    // walk up: "parent > ... > el", each step as specific as it needs to be
    let path = self, node = el;
    for (let depth = 0; depth < 8; depth++) {
      // first try telling the element apart from its siblings
      const nth = nthOfType(node);
      const withNth = path.replace(/^[^ >]+/, m => m + nth);
      if (nth && unique(withNth)) return withNth;
      const parent = node.parentElement;
      if (!parent || STOP.has(parent.tagName)) {
        const top = (parent && parent.tagName === 'BODY' ? 'body > ' : '') + withNth;
        return unique(top) ? top : withNth;
      }
      if (nth) path = withNth;
      const pid = goodName(parent.id) && unique('#' + esc(parent.id)) ? '#' + esc(parent.id) : null;
      path = (pid || compound(parent)) + ' > ' + path;
      if (unique(path)) return path;
      if (pid) return path;   // an id parent and still not unique: nothing more specific to add above it
      node = parent;
    }
    return path;
  }

  // ---- 1.9: refining a pick before it is hidden ----
  // The selector as something you can edit: the element's path up to <body> (one step per element, the element first),
  // how many of those steps the selector uses ("depth": fewer parents = more matches), and which parts of each step it
  // uses (tag, id, each class, :nth-of-type). Every edit keeps the picked element matched: parts are only dropped from
  // the element's own path, or parents of its own path added.
  const MAX_STEPS = 12;   // selectorFor goes up at most 8 parents (+ body)
  function nthIndex(el) {
    const p = el.parentElement; if (!p) return 0;
    const same = Array.prototype.filter.call(p.children, c => c.tagName === el.tagName);
    return same.length > 1 ? same.indexOf(el) + 1 : 0;
  }
  const stepOf = el => ({ tag: el.tagName.toLowerCase(), id: goodName(el.id) ? el.id : '', classes: classesOf(el).slice(0, 8), nth: nthIndex(el) });
  function chainOf(el) {
    const out = [];
    for (let n = el; n && n.tagName && n.tagName !== 'HTML' && out.length < MAX_STEPS; n = n.parentElement) { out.push(stepOf(n)); if (n.tagName === 'BODY') break; }
    return out;
  }
  // what a step adds when it joins the selector: its id if it has a usable one, else its tag and first two classes
  const defaultUse = st => st.id ? { tag: false, id: true, cls: st.classes.map(() => false), nth: false } : { tag: true, id: false, cls: st.classes.map((_, i) => i < 2), nth: false };
  const COMPOUND = /^([a-z][a-z0-9-]*)?(?:#(-?[A-Za-z_][\w-]*))?((?:\.-?[A-Za-z_][\w-]*)*)(?::nth-of-type\((\d+)\))?$/i;
  // the model for an element and the selector the picker made for it (selectorFor); a selector it can't read gives
  // the element's own step with its defaults
  function refineModel(el, sel) {
    const chain = chainOf(el);
    const parts = String(sel || '').split(/\s*>\s*/).filter(Boolean).reverse();
    const use = [];
    let ok = parts.length > 0 && parts.length <= chain.length;
    for (let i = 0; ok && i < parts.length; i++) {
      const m = parts[i].match(COMPOUND), st = chain[i];
      if (!m || (m[1] && m[1].toLowerCase() !== st.tag) || (m[2] && m[2] !== st.id)) { ok = false; break; }
      const cls = (m[3] || '').split('.').filter(Boolean);
      if (cls.some(c => !st.classes.includes(c)) || (m[4] && Number(m[4]) !== st.nth)) { ok = false; break; }
      use.push({ tag: !!m[1], id: !!m[2], cls: st.classes.map(c => cls.includes(c)), nth: !!m[4] });
    }
    if (!ok) return { chain, use: chain.map(defaultUse), depth: chain.length ? 1 : 0 };
    for (let i = parts.length; i < chain.length; i++) use.push(defaultUse(chain[i]));
    return { chain, use, depth: parts.length };
  }
  function compoundOf(st, u) {
    let s = (u.tag ? st.tag : '') + (u.id && st.id ? '#' + esc(st.id) : '') + st.classes.filter((_, i) => u.cls[i]).map(c => '.' + esc(c)).join('');
    if (u.nth && st.nth) s = (s || st.tag) + `:nth-of-type(${st.nth})`;
    return s || st.tag;   // nothing left: the tag
  }
  const buildSelector = m => m.chain.slice(0, m.depth).map((st, i) => compoundOf(st, m.use[i])).reverse().join(' > ');
  // a step with nothing left to name it by gets its tag back (so the tag switch shows what is really used)
  const named = (st, u) => { if (!u.tag && !(u.id && st.id) && !u.cls.some(Boolean)) u.tag = true; return u; };
  const copy = m => ({ chain: m.chain, depth: m.depth, use: m.use.map(u => ({ ...u, cls: [...u.cls] })) });
  // fewer parents (matches more) / more parents (matches fewer)
  const shorter = m => ({ ...copy(m), depth: Math.max(1, m.depth - 1) });
  const longer = m => ({ ...copy(m), depth: Math.min(m.chain.length, m.depth + 1) });
  // one part of one step on or off: key 'tag' | 'id' | 'nth' | a class's index
  function toggle(m, step, key) {
    const n = copy(m), u = n.use[step], st = n.chain[step];
    if (!u || step >= n.depth) return n;
    if (typeof key === 'number') { if (key >= 0 && key < u.cls.length) u.cls[key] = !u.cls[key]; }
    else if (key === 'tag') u.tag = !u.tag;
    else if (key === 'id' && st.id) u.id = !u.id;
    else if (key === 'nth' && st.nth) u.nth = !u.nth;
    named(st, u);
    return n;
  }
  // every class of every step the selector uses off (ids and :nth-of-type stay as they are)
  const dropClasses = m => { const n = copy(m); for (let i = 0; i < n.depth; i++) { n.use[i].cls = n.use[i].cls.map(() => false); named(n.chain[i], n.use[i]); } return n; };
  // the parts the panel shows as switches, outermost step first: [{ step, parts: [{ key, text, on }] }]
  function tokensOf(m) {
    const out = [];
    for (let i = m.depth - 1; i >= 0; i--) {
      const st = m.chain[i], u = m.use[i], parts = [{ key: 'tag', text: st.tag, on: u.tag }];
      if (st.id) parts.push({ key: 'id', text: '#' + st.id, on: u.id });
      st.classes.forEach((c, k) => parts.push({ key: k, text: '.' + c, on: u.cls[k] }));
      if (st.nth) parts.push({ key: 'nth', text: `:nth-of-type(${st.nth})`, on: u.nth });
      out.push({ step: i, parts });
    }
    return out;
  }
  // what the panel says about the matches (n: how many elements the selector matches)
  const matchText = (n, where = '') => n === 1 ? 'Matches this element only' + where
    : `Matches ${n} elements${where} - all ${n} are highlighted and will be hidden`;

  const api = { selectorFor, goodName, looksGenerated, compound, refineModel, buildSelector, shorter, longer, toggle, dropClasses, tokensOf, matchText, chainOf };
  if (typeof globalThis !== 'undefined') globalThis.HallowShieldSelector = api;
})();
