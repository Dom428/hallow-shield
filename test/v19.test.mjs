// Hallow Shield 1.9 unit tests: the regional lists (ruleset ids, off by default, their own cosmetic groups, the
// manifest, the licences), the room left in the browser's 30,000 guaranteed rules (ruleRoom / canEnableRegional /
// fittingLists), a sample build in a scratch copy (a regional list's network rules, hiding filters and page fixes stay
// in its own files; its $popup and $badfilter filters don't reach the other lists; the build caps it to the room left),
// and the zapper's preview / refine logic (picker-core.js) on a small fake DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LISTS, REGIONAL, RULESET_IDS, GROUPS, DEFAULT_ON, COSMETIC_GROUPS, cosmeticGroup, isRegional } from '../tools/lists.mjs';
import { wantedRulesets, groupOn, ruleRoom, canEnableRegional, fittingLists, roomText, GUARANTEED_RULES, regionalIds } from '../extension/shared.js';
import { categoryOf } from '../extension/stats.js';

const read = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mf = JSON.parse(read('../extension/manifest.json'));

// ---- the regional lists ----
test('1.9: the version is 1.9 everywhere (manifest, package.json, the bridge)', () => {
  assert.equal(mf.version, '1.9');
  assert.equal(JSON.parse(read('../package.json')).version, '1.9.0');
  assert.match(read('../bridge/Bridge.cs'), /Version = "1\.9"/);
  assert.match(read('../package.json'), /test\/v19\.test\.mjs/);
});
test('regional lists: six of them, ids "regional-..", after every other list, off by default', () => {
  assert.deepEqual(REGIONAL.map(l => l.id), ['regional-de', 'regional-fr', 'regional-it', 'regional-es', 'regional-nl', 'regional-pl']);
  const ids = LISTS.map(l => l.id), first = ids.findIndex(isRegional);
  assert.ok(first > 0 && ids.slice(first).every(isRegional), 'regional lists come last (they get room last)');
  for (const l of REGIONAL) {
    assert.ok(l.regional && isRegional(l.id) && l.name && l.lang && l.license && l.home, l.id);
    assert.equal(cosmeticGroup(l), l.id, 'its own cosmetic group');
    assert.ok(COSMETIC_GROUPS.includes(l.id));
    assert.deepEqual(GROUPS[l.id], { name: l.name, on: false, regional: true });
    assert.ok(!DEFAULT_ON.includes(l.id), 'off by default');
    assert.ok(l.urls.length === 1 && /^https:\/\/(easylist\.to|easylist-downloads\.adblockplus\.org)\//.test(l.urls[0]), 'official download: ' + l.urls[0]);
    assert.ok(!l.trusted, 'regional lists may not run trusted scriptlets');
  }
  assert.ok(!isRegional('easylist') && !isRegional(undefined) && isRegional('regional-xx'));
});
test('regional lists: in the manifest (off at install, in the build order) and in LISTS-LICENSE.txt', () => {
  const rr = mf.declarative_net_request.rule_resources;
  assert.deepEqual(rr.map(r => r.id), RULESET_IDS);
  for (const l of REGIONAL) {
    const r = rr.find(x => x.id === l.id);
    assert.ok(r && r.enabled === false && r.path === `rules/${l.id}.json`, l.id);
  }
  assert.equal(rr[rr.length - 1].id, 'popups');
  const lic = read('../extension/LISTS-LICENSE.txt');
  for (const l of REGIONAL) assert.ok(lic.includes(l.name), 'licence entry for ' + l.name);
  assert.match(lic, /Liste FR[\s\S]*Creative Commons Attribution-ShareAlike 3\.0/);
});
test('regional lists: on only when switched on (groupOn, wantedRulesets); stats count them as ads', () => {
  const ids = LISTS.map(l => l.id), groupOf = Object.fromEntries(LISTS.map(l => [l.id, l.cosmetic || null]));
  const def = wantedRulesets({ level: 'optimal', lists: {} }, ids, groupOf);
  assert.ok(!def.some(isRegional), 'none by default');
  const de = wantedRulesets({ level: 'optimal', lists: { 'regional-de': true, 'regional-fr': false } }, ids, groupOf);
  assert.deepEqual(de.filter(isRegional), ['regional-de']);
  assert.ok(!groupOn({}, 'regional-de') && groupOn({ lists: { 'regional-de': true } }, 'regional-de') && !groupOn({ lists: { 'regional-de': false } }, 'regional-de'));
  assert.ok(groupOn({}, 'cookies') && !groupOn({}, 'annoyances'), 'the other groups as before');
  const meta = { rulesets: { 'regional-de': { rules: 10, allow: 2, modify: 0 } } };
  assert.equal(categoryOf({ rulesetId: 'regional-de', ruleId: 5 }, meta), 'ads');
  assert.equal(categoryOf({ rulesetId: 'regional-de', ruleId: 1 }, meta), null, 'an exception is not a block');
});

// ---- the room left ----
// a meta.json like the real one: the other lists ~23.8k rules with every list on
const fakeMeta = () => ({
  lists: { easylist: { name: 'EasyList' }, 'regional-de': { name: 'EasyList Germany' }, 'regional-fr': { name: 'Liste FR' }, 'regional-pl': { name: 'EasyList Polish' } },
  rulesets: { 'ublock-filters': { rules: 9000 }, easylist: { rules: 9500 }, easyprivacy: { rules: 4000 }, 'fanboy-annoyances': { rules: 1000 }, popups: { rules: 300 },
    'regional-de': { rules: 4000 }, 'regional-fr': { rules: 3000 }, 'regional-pl': { rules: 1500 } },
});
test('room: 30,000 guaranteed minus every other ruleset (counted as on) minus the regional lists switched on', () => {
  const m = fakeMeta();
  assert.equal(GUARANTEED_RULES, 30000);
  assert.deepEqual(regionalIds(m), ['regional-de', 'regional-fr', 'regional-pl']);
  const r0 = ruleRoom(m, { lists: {} });
  assert.deepEqual(r0, { guaranteed: 30000, reserved: 23800, regional: 0, on: [], left: 6200 });
  const r1 = ruleRoom(m, { lists: { 'regional-de': true, easylist: false } });
  assert.equal(r1.reserved, 23800, 'a core list switched off still keeps its share');
  assert.equal(r1.regional, 4000); assert.equal(r1.left, 2200); assert.deepEqual(r1.on, ['regional-de']);
  assert.match(roomText(r1), /^2,200 of the browser's 30,000 guaranteed rules left for regional lists \(the other lists take 23,800, the regional lists you switched on 4,000\)\.$/);
  assert.match(roomText(r0), /^6,200 of .* \(the other lists take 23,800\)\.$/);
});
test('room: a regional list that would not fit is refused with a clear message; one that fits is allowed', () => {
  const m = fakeMeta();
  assert.deepEqual(canEnableRegional(m, { lists: {} }, 'regional-de'), { ok: true, need: 4000, left: 2200, message: '' });
  const s = { lists: { 'regional-de': true } };
  const no = canEnableRegional(m, s, 'regional-fr');
  assert.equal(no.ok, false); assert.equal(no.need, 3000); assert.equal(no.left, 2200);
  assert.equal(no.message, "Liste FR needs 3,000 rules, but only 2,200 of the browser's 30,000 guaranteed rules are left. Switch another regional list off first.");
  assert.equal(canEnableRegional(m, s, 'regional-pl').ok, true, '1,500 still fits');
  assert.equal(canEnableRegional(m, s, 'regional-de').ok, true, 'already on');
  assert.equal(canEnableRegional(m, { lists: { 'regional-de': true, 'regional-pl': true } }, 'regional-fr').ok, false);
  // the exact edge: fills the room completely
  const edge = fakeMeta(); edge.rulesets['regional-fr'].rules = 2200;
  assert.equal(canEnableRegional(edge, s, 'regional-fr').ok, true);
  edge.rulesets['regional-fr'].rules = 2201;
  assert.equal(canEnableRegional(edge, s, 'regional-fr').ok, false);
  assert.equal(canEnableRegional(m, {}, 'easylist').ok, true, 'not a regional list: nothing to check');
});
test('room: the background switches off the regional lists that no longer fit (the first ones win), nothing else', () => {
  const m = fakeMeta();
  assert.deepEqual(fittingLists(m, { lists: { 'regional-de': true, 'regional-fr': true, 'regional-pl': true, easyprivacy: false } }),
    { 'regional-de': true, 'regional-fr': false, 'regional-pl': true, easyprivacy: false });
  assert.deepEqual(fittingLists(m, { lists: {} }), {});
  assert.deepEqual(fittingLists(m, {}), {});
  const bg = read('../extension/background.js');
  assert.match(bg, /s\.lists = fittingLists\(await meta\(\), s\)/, 'settings() applies it');
});
test('the popup and the options page use the same switches and say how much room is left', () => {
  const ui = read('../extension/regional.js'), popup = read('../extension/popup.js'), opts = read('../extension/options.js'), html = read('../extension/options.html');
  assert.match(ui, /canEnableRegional\(meta, s, id\)/); assert.match(ui, /b\.checked = false; show\(c\.message, true\)/, 'refused: the box goes back off with the message');
  assert.match(ui, /roomText\(r\)/);
  assert.match(popup, /regionalUI\(/); assert.match(popup, /Regional lists \(off by default\)/);
  assert.match(opts, /regionalUI\(/); assert.match(html, /data-tab="lists"/); assert.match(html, /id="regionalRoom"/);
  assert.match(popup, /groupIsOn = g => groupOn\(s, g\)/, 'the report lists a regional list only when it is on');
});

// ---- a sample build in a scratch copy of the project (the real extension/rules is left alone) ----
let built = null;
function sampleBuild() {
  if (built) return built;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shield-v19-'));
  fs.cpSync(path.join(ROOT, 'tools'), path.join(dir, 'tools'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'extension'), path.join(dir, 'extension'), { recursive: true, filter: f => !/[\\/]extension[\\/](rules|_metadata)([\\/]|$)/.test(f) });
  fs.mkdirSync(path.join(dir, 'test'));
  for (const f of fs.readdirSync(path.join(ROOT, 'test'))) if (/^sample-.*\.txt$/.test(f)) fs.copyFileSync(path.join(ROOT, 'test', f), path.join(dir, 'test', f));
  fs.writeFileSync(path.join(dir, 'package.json'), read('../package.json'));
  const log = execFileSync(process.execPath, [path.join(dir, 'tools', 'build.mjs'), '--sample'], { cwd: dir, encoding: 'utf8' });
  const R = f => path.join(dir, 'extension', 'rules', f);
  built = { dir, log, R, json: f => JSON.parse(fs.readFileSync(R(f), 'utf8')), text: f => fs.readFileSync(R(f), 'utf8'), meta: JSON.parse(fs.readFileSync(R('meta.json'), 'utf8')) };
  return built;
}
test('build: a regional list is its own ruleset, capped to the room the other lists leave', () => {
  const b = sampleBuild(), m = b.meta;
  const others = Object.entries(m.rulesets).filter(([id]) => !isRegional(id)).reduce((n, [, r]) => n + r.rules, 0);
  assert.equal(m.regionalRoom, 30000 - others);
  assert.match(b.log, new RegExp(`room for regional lists: ${m.regionalRoom} rules`));
  for (const l of REGIONAL) { assert.ok(fs.existsSync(b.R(l.id + '.json')), l.id); assert.equal(m.lists[l.id].regional, true); assert.equal(m.lists[l.id].cap, m.regionalRoom); assert.equal(m.lists[l.id].defaultOn, false); }
  const de = b.json('regional-de.json');
  assert.ok(de.some(r => r.condition.requestDomains?.includes('werbung.example') || /werbung\.example/.test(r.condition.urlFilter || '')), 'its block rule');
  assert.ok(de.some(r => r.action.type === 'allow'), 'its exception');
  assert.ok(m.enabledAtInstall === m.defaultOn, 'nothing regional enabled at install');
  assert.equal(m.groups['regional-de'].on, false); assert.deepEqual(m.groups['regional-de'].lists, ['regional-de']);
});
test('build: a regional list\'s pop-up and $badfilter filters stay inside it', () => {
  const b = sampleBuild();
  assert.ok(!JSON.stringify(b.json('popups.json')).includes('popup-de.example'), 'not in the shared pop-up list (Complete, on for everyone)');
  assert.ok(JSON.stringify(b.json('easylist.json')).includes('ads.example'), "the regional list's $badfilter doesn't cancel EasyList's filter");
});
test('build: a regional list\'s hiding filters and page fixes are only in its own group\'s files', () => {
  const b = sampleBuild();
  assert.ok(JSON.stringify(b.json('regional-de/generic-keys.json')).includes('.werbebanner'), 'generic hiding: in rules/regional-de/');
  assert.ok(!JSON.stringify(b.json('generic-keys.json')).includes('werbebanner') && !b.text('generic.css').includes('werbebanner'), 'not in the main group');
  const shards = fs.readdirSync(b.R('regional-de/cosmetic')).map(f => b.text('regional-de/cosmetic/' + f)).join('');
  assert.ok(shards.includes('zeitung.test') && shards.includes('.anzeige'), 'site hiding: in rules/regional-de/cosmetic/');
  const main = fs.readdirSync(b.R('cosmetic')).map(f => b.text('cosmetic/' + f)).join('');
  assert.ok(!main.includes('zeitung.test'), 'not in the main group');
  const sl = b.json('scriptlets.json');
  const own = sl.filter(x => x.group === 'regional-de');
  assert.ok(own.length >= 1 && own.every(x => x.id.startsWith('regional-de-')), 'page fixes: its own bundles (registered only while it is on)');
  assert.ok(!sl.filter(x => x.group === 'main').some(x => (x.sites || 0) && fs.readFileSync(path.join(b.dir, 'extension', x.file), 'utf8').includes('zeitung')), 'not in the main bundles');
  const cm = b.json('cosmetic-meta.json');
  assert.ok(cm.groups.includes('regional-de'));
});
test('background: a regional group\'s CSS, hiding and page fixes follow groupOn (on only with its list on)', () => {
  const bg = read('../extension/background.js');
  assert.match(bg, /const activeGroups = \(s, m\) => \['main', \.\.\.Object\.entries\(m\.groups \|\| \{\}\)\.filter\(\(\[g, v\]\) => groupOn\(s, g\)/);
  const m = { groups: { cookies: { lists: ['ublock-cookies'] }, 'regional-de': { lists: ['regional-de'] } } };
  const active = (s, mm) => ['main', ...Object.entries(mm.groups || {}).filter(([g, v]) => groupOn(s, g) && v.lists.some(id => s.lists?.[id] !== false)).map(([g]) => g)];
  assert.deepEqual(active({ lists: {} }, m), ['main', 'cookies']);
  assert.deepEqual(active({ lists: { 'regional-de': true } }, m), ['main', 'cookies', 'regional-de']);
});
test.after(() => { if (built) fs.rmSync(built.dir, { recursive: true, force: true }); });

// ---- the zapper: preview and refine (picker-core.js) on a fake DOM ----
class El {
  constructor(tag, { id = '', cls = '' } = {}, kids = []) {
    this.tagName = tag.toUpperCase(); this.id = id; this.className = cls; this.children = []; this.parentElement = null;
    for (const k of kids) this.append(k);
  }
  append(k) { k.parentElement = this; this.children.push(k); return this; }
  getAttribute(n) { return n === 'class' ? this.className : n === 'id' ? this.id : null; }
  get all() { return [this, ...this.children.flatMap(c => c.all)]; }
}
const COMPOUND = /^([a-z0-9]+)?(?:#([\w-]+))?((?:\.[\w-]+)*)(?::nth-of-type\((\d+)\))?$/;
function matchCompound(el, c) {
  const m = c.match(COMPOUND); if (!m) throw new Error('fake DOM cannot parse ' + c);
  const [, tag, id, cls, nth] = m;
  if (tag && el.tagName.toLowerCase() !== tag) return false;
  if (id && el.id !== id) return false;
  const have = el.className.split(/\s+/);
  if (cls && cls.split('.').filter(Boolean).some(x => !have.includes(x))) return false;
  if (nth) { const same = el.parentElement ? el.parentElement.children.filter(x => x.tagName === el.tagName) : [el]; if (same.indexOf(el) + 1 !== Number(nth)) return false; }
  return true;
}
function matches(el, sel) {
  const parts = sel.split(/\s*>\s*/);
  let node = el;
  for (let i = parts.length - 1; i >= 0; i--) {
    if (!node || !matchCompound(node, parts[i])) return false;
    if (i > 0) node = node.parentElement;
  }
  return true;
}
const countIn = root => sel => root.all.filter(e => matches(e, sel)).length;
// picker-core.js runs in its own context: its arrays are compared as plain data
const plain = x => JSON.parse(JSON.stringify(x));
function loadPicker() { const ctx = vm.createContext({}); vm.runInContext(read('../extension/picker-core.js'), ctx); return ctx.HallowShieldSelector; }
// a page with two ad slots in a sidebar, one in the feed, and a look-alike card that isn't an ad
function adPage() {
  const ads = [new El('div', { cls: 'card ad-slot' }), new El('div', { cls: 'card ad-slot' })];
  const feedAd = new El('div', { cls: 'card ad-slot' }), news = new El('div', { cls: 'card news' });
  const html = new El('html', {}, [new El('body', {}, [
    new El('aside', { id: 'sidebar', cls: 'col' }, ads),
    new El('section', { cls: 'feed col' }, [new El('article', {}, [new El('div', { cls: 'byline' }), feedAd]), new El('article', {}, [news])]),
  ])]);
  return { html, ads, feedAd, news };
}
test('zapper: the model rebuilds exactly the selector the picker made, for every kind of selector', () => {
  const S = loadPicker();
  const { html, ads, feedAd, news } = adPage(), count = countIn(html);
  for (const el of [...ads, feedAd, news, html.children[0].children[0], html.children[0].children[1]]) {
    const sel = S.selectorFor(el, count), m = S.refineModel(el, sel);
    assert.equal(S.buildSelector(m), sel, 'round trip: ' + sel);
    assert.ok(matches(el, S.buildSelector(m)));
  }
  assert.equal(S.selectorFor(ads[1], count), '#sidebar > div.card.ad-slot:nth-of-type(2)');
  // a selector it can't read: the element's own step with its defaults
  const m = S.refineModel(feedAd, 'span.nope');
  assert.equal(m.depth, 1); assert.equal(S.buildSelector(m), 'div.card.ad-slot');
});
test('zapper: the preview count, and narrowing / widening keeps the picked element matched', () => {
  const S = loadPicker();
  const { html, ads, feedAd } = adPage(), count = countIn(html);
  let m = S.refineModel(ads[1], S.selectorFor(ads[1], count));
  assert.equal(count(S.buildSelector(m)), 1);
  assert.equal(S.matchText(1), 'Matches this element only');
  // the position off: both sidebar ads
  const tokens = S.tokensOf(m);
  assert.deepEqual(plain(tokens.map(t => t.parts.map(p => (p.on ? '+' : '-') + p.text).join(' '))), ['-aside +#sidebar -.col', '+div +.card +.ad-slot +:nth-of-type(2)']);
  m = S.toggle(m, 0, 'nth');
  assert.equal(S.buildSelector(m), '#sidebar > div.card.ad-slot'); assert.equal(count(S.buildSelector(m)), 2);
  assert.equal(S.matchText(2), 'Matches 2 elements - all 2 are highlighted and will be hidden');
  assert.equal(S.matchText(3, ' (in a frame)'), 'Matches 3 elements (in a frame) - all 3 are highlighted and will be hidden');
  // fewer parents: every ad slot on the page (and still not the news card)
  m = S.shorter(m);
  assert.equal(S.buildSelector(m), 'div.card.ad-slot'); assert.equal(count(S.buildSelector(m)), 3);
  assert.equal(S.buildSelector(S.shorter(m)), 'div.card.ad-slot', 'never fewer than the element itself');
  // drop the .ad-slot class: every card, the news one too
  const withoutAd = S.toggle(m, 0, 1);
  assert.equal(S.buildSelector(withoutAd), 'div.card'); assert.equal(count('div.card'), 4);
  // drop classes: tags only
  const tagsOnly = S.dropClasses(m);
  assert.equal(S.buildSelector(tagsOnly), 'div'); assert.ok(matches(ads[1], 'div'));
  // more parents again: back to the sidebar, with the parent's default (its id)
  const back = S.longer(m);
  assert.equal(S.buildSelector(back), '#sidebar > div.card.ad-slot'); assert.equal(count(S.buildSelector(back)), 2);
  // one more than the original: body
  const top = S.longer(back);
  assert.equal(S.buildSelector(top), 'body > #sidebar > div.card.ad-slot');
  assert.equal(S.buildSelector(S.longer(top)), S.buildSelector(top), 'never above <body>');
  // every edit, every element: the picked element stays matched
  for (const el of [...ads, feedAd]) {
    let mm = S.refineModel(el, S.selectorFor(el, count));
    for (const op of [x => S.shorter(x), x => S.longer(x), x => S.longer(x), x => S.dropClasses(x), x => S.toggle(x, 0, 'tag'), x => S.toggle(x, 0, 0), x => S.toggle(x, x.depth - 1, 'id')]) {
      mm = op(mm); const sel = S.buildSelector(mm);
      assert.ok(sel && matches(el, sel), sel);
    }
  }
});
test('zapper: switching parts on and off; a step with nothing left is its tag; ids and positions only where they exist', () => {
  const S = loadPicker();
  const { html, ads } = adPage(), count = countIn(html);
  let m = S.refineModel(ads[1], S.selectorFor(ads[1], count));
  m = S.toggle(m, 1, 'id');                               // the parent's id off: nothing left, so its tag comes back
  assert.equal(S.buildSelector(m), 'aside > div.card.ad-slot:nth-of-type(2)');
  assert.deepEqual(plain(S.tokensOf(m)[0].parts.map(p => p.on)), [true, false, false], 'the tag switch shows it is used');
  m = S.toggle(m, 1, 0);                                   // the parent's .col on
  assert.equal(S.buildSelector(m), 'aside.col > div.card.ad-slot:nth-of-type(2)');
  m = S.toggle(S.toggle(S.toggle(m, 0, 'tag'), 0, 0), 0, 1); // the element: tag and both classes off -> its tag and position
  assert.equal(S.buildSelector(m), 'aside.col > div:nth-of-type(2)');
  assert.equal(count(S.buildSelector(m)), 1);
  m = S.toggle(m, 0, 'nth');
  assert.equal(S.buildSelector(m), 'aside.col > div', 'nothing left: the tag');
  const before = S.buildSelector(m);
  assert.equal(S.buildSelector(S.toggle(m, 0, 'id')), before, 'no id on that element: nothing changes');
  assert.equal(S.buildSelector(S.toggle(m, 5, 'tag')), before, 'a step the selector does not use: nothing changes');
  assert.equal(S.buildSelector(S.toggle(m, 0, 9)), before, 'no such class: nothing changes');
  // the model is never changed in place
  const m0 = S.refineModel(ads[1], S.selectorFor(ads[1], count)), s0 = S.buildSelector(m0);
  S.toggle(m0, 0, 0); S.dropClasses(m0); S.shorter(m0); S.longer(m0);
  assert.equal(S.buildSelector(m0), s0);
  // generated names never show up as parts
  const gen = new El('div', { cls: 'css-9f8e7d6c promo' });
  new El('html', {}, [new El('body', {}, [gen])]);
  assert.deepEqual(plain(S.chainOf(gen)[0].classes), ['promo']);
});
test('zapper UI: every match highlighted with the count, Space holds, Left / Right fewer / more parents, zap once removes what was shown', () => {
  const p = read('../extension/picker.js');
  assert.match(p, /querySelectorAll\(selector\)/); assert.match(p, /className = 'mark'/); assert.match(p, /S\.matchText\(found\.length, where\)/);
  assert.match(p, /k === ' '/); assert.match(p, /if \(held\) return;/);
  assert.match(p, /k === 'ArrowLeft'.*S\.shorter/); assert.match(p, /k === 'ArrowRight'.*S\.longer/);
  assert.match(p, /S\.dropClasses\(model\)/); assert.match(p, /S\.toggle\(model, t\.step, p\.key\)/);
  assert.match(p, /for \(const e of all\.length \? all : \[el\]\) e\.remove\(\)/);
  assert.match(p, /attachShadow\(\{ mode: 'closed' \}\)/, 'still a closed shadow root');
});
test('docs: README and ROADMAP describe 1.9', () => {
  const readme = read('../README.md'), roadmap = read('../ROADMAP.md');
  assert.match(readme, /new in 1\.9/i); assert.match(readme, /Regional lists/); assert.match(readme, /Liste FR/);
  assert.match(roadmap, /\| \*\*1\.9\*\* \|/);
});
