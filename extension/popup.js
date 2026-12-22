// Hallow Shield popup: this site (Strict / Normal / Off - Off is the same as Pause) and what was blocked on it, the blocking level, the cookie-banner and
// annoyance switches, the element zapper and My filters, the lists (Advanced), and "Report a broken site" (copies the details to your clipboard - Shield sends nothing anywhere).
import { siteOf, validDomain, siteModeOf, withSiteMode, LEVELS, DEFAULT_LEVEL, PAUSE_BASE, USER_BASE, STRICT_BASE, MODE_KEYS, FIX_STEPS, MODE_LABEL, groupOn, isRegional } from './shared.js';
import { regionalUI } from './regional.js';
const ext = globalThis.browser ?? chrome;
const $ = id => document.getElementById(id);

// the tab you opened the popup on (tests open popup.html?tab=<id> as a page for a given tab)
const forTab = Number(new URLSearchParams(location.search).get('tab'));
const tab = forTab ? await ext.tabs.get(forTab) : (await ext.tabs.query({ active: true, currentWindow: true }))[0];
const site = tab && siteOf(tab.url);
const s = await ext.storage.local.get({ paused: [], strict: [], noHide: [], blockOnly: [], strictNotBlock: [], level: DEFAULT_LEVEL, lists: {}, cookies: true, annoyances: false, myFilters: '', fallback: {}, fallbackNotBlock: [], userNotBlock: [] });
if (!LEVELS.includes(s.level)) s.level = DEFAULT_LEVEL;
const meta = await (await fetch(ext.runtime.getURL('rules/meta.json'))).json();
const version = ext.runtime.getManifest().version;

$('site').textContent = site || 'This page';
// this site: Strict (Complete + annoyances here only), Normal (the settings below) or Off (= Pause)
const mode = () => siteModeOf(s, site);
const MODE_NOTE = {
  strict: site => 'Strict on ' + site + ': Complete blocking plus annoyances, on this site only.',
  off: site => 'Shield is off on ' + site + ' (the same as Pause): ads and trackers are allowed here.',
  nohide: site => 'No hiding on ' + site + ': ads and trackers are blocked and page fixes run, but nothing is hidden. Normal goes back to your settings.',
  blockonly: site => 'Blocking only on ' + site + ': ads and trackers are blocked, nothing runs in its pages. Normal goes back to your settings.',
  normal: () => '',
};
function showMode() {
  for (const b of document.querySelectorAll('#mode button')) { const on = b.dataset.mode === mode(); b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
  $('note').textContent = site && validDomain(site) ? MODE_NOTE[mode()](site) : 'Hallow Shield works on web pages (http and https).';
}
if (!site || !validDomain(site)) for (const b of document.querySelectorAll('#mode button')) b.disabled = true;
for (const b of document.querySelectorAll('#mode button')) b.onclick = async () => {
  if (b.dataset.mode === mode()) return;
  // a site that's on because of a parent domain's setting (sub.example.com under example.com) gets its own entry
  const next = withSiteMode(s, site, b.dataset.mode);
  if (b.dataset.mode === 'normal') for (const k of Object.values(MODE_KEYS)) next[k] = next[k].filter(d => !(site === d || site.endsWith('.' + d)));
  Object.assign(s, next);
  await ext.storage.local.set(next);
  showMode();
  if (tab) ext.tabs.reload(tab.id);
};
showMode();

// blocking level
const LEVEL_TEXT = {
  basic: 'Blocks ad and tracker requests only. Nothing runs in the pages you visit.',
  optimal: 'Also hides ad boxes and runs the lists\' small page fixes (YouTube ads included) on sites Shield may access.',
  complete: 'Optimal, plus strict blocking of pop-up and pop-under ad sites. May break a few sites.',
};
let access = true;
try { access = await ext.permissions.contains({ origins: ['<all_urls>'] }); } catch { }
function showLevel() {
  for (const b of document.querySelectorAll('.seg button[data-level]')) { const on = b.dataset.level === s.level; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
  $('levelText').textContent = LEVEL_TEXT[s.level] + (s.level !== 'basic' && !access ? ' Shield can\'t access sites yet:' : '');
  $('grant').hidden = s.level === 'basic' || access;
}
for (const b of document.querySelectorAll('.seg button[data-level]')) b.onclick = async () => { s.level = b.dataset.level; await ext.storage.local.set({ level: s.level }); showLevel(); showGroups(); };
$('grant').onclick = async () => { try { access = await ext.permissions.request({ origins: ['<all_urls>'] }); } catch { } showLevel(); };
showLevel();

// cookie banners (on by default) and other annoyances (off by default): each switch turns a group of lists on or off
const GROUPS = ['cookies', 'annoyances'];
const groupIsOn = g => groupOn(s, g);   // (1.9: a regional list's group is on only once that list is switched on)
function showGroups() {
  for (const g of GROUPS) for (const box of document.querySelectorAll(`input[data-group="${g}"]`)) box.checked = groupIsOn(g);
  for (const lab of document.querySelectorAll('#lists label[data-in]')) lab.classList.toggle('off', !groupIsOn(lab.dataset.in));
  $('hideNote').textContent = s.level === 'basic' && (s.cookies !== false || s.annoyances) ? 'At Basic only their blocking rules apply: choose Optimal to hide banners and click "Reject" too.' : '';
}
async function setGroup(g, on) { s[g] = on; await ext.storage.local.set({ [g]: on }); showGroups(); }
$('cookies').dataset.group = 'cookies'; $('annoyances').dataset.group = 'annoyances';
$('cookies').onchange = () => setGroup('cookies', $('cookies').checked);
$('annoyances').onchange = () => setGroup('annoyances', $('annoyances').checked);

// the element zapper: injected into this tab only when you click (activeTab + scripting)
async function pick(mode) {
  if (!tab || !site) { $('pickNote').textContent = 'The zapper works on web pages (http and https).'; return; }
  try {
    await ext.scripting.executeScript({ target: { tabId: tab.id }, func: m => { globalThis.__hallowShieldPickMode = m; }, args: [mode] });
    await ext.scripting.executeScript({ target: { tabId: tab.id }, files: ['picker-core.js', 'picker.js'] });
    $('pickNote').textContent = mode === 'zap' ? 'Click what you want gone from this page.' : 'Point at it on the page, then click. Esc cancels.';
    if (!forTab) window.close();
  } catch { $('pickNote').textContent = 'Shield can\'t run on this page (browser pages and extension stores are off limits).'; }
}
$('pick').onclick = () => pick('hide');
$('zap').onclick = () => pick('zap');
$('myfilters').onclick = () => { ext.runtime.openOptionsPage(); if (!forTab) window.close(); };
$('stats').onclick = () => { ext.tabs.create({ url: ext.runtime.getURL('options.html#stats') }); if (!forTab) window.close(); };

// Advanced: the lists, by group (a group's box is the same switch as above)
const fmt = n => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n);
const GROUP_TITLE = { main: 'Ads, privacy and security', cookies: 'Cookie banners: hide + reject (on by default)', annoyances: 'Annoyances (off by default)' };
let lastGroup = '';
for (const [id, l] of Object.entries(meta.lists)) {
  if (isRegional(id)) continue;   // 1.9: below, in their own group
  const g = l.group || 'main';
  if (g !== lastGroup) {
    lastGroup = g;
    const h = document.createElement(g === 'main' ? 'div' : 'label'); h.className = 'group';
    if (g !== 'main') {
      const gb = document.createElement('input'); gb.type = 'checkbox'; gb.dataset.group = g;
      gb.onchange = () => setGroup(g, gb.checked);
      h.append(gb);
    }
    h.append(document.createTextNode(GROUP_TITLE[g] || g));
    $('lists').append(h);
  }
  const lab = document.createElement('label');
  if (g !== 'main') lab.dataset.in = g;
  const box = document.createElement('input'); box.type = 'checkbox'; box.checked = s.lists[id] !== false; box.dataset.list = id;
  box.onchange = async () => { s.lists = { ...s.lists, [id]: box.checked }; await ext.storage.local.set({ lists: s.lists }); };
  const name = document.createElement('span'); name.textContent = l.name;
  const n = document.createElement('span'); n.className = 'n'; n.textContent = fmt(meta.rulesets[id]?.rules || 0) + ' rules';
  n.title = `${l.network} network filters, ${l.cosmetic} cosmetic, ${l.scriptlets} scriptlets - version ${l.version}`;
  lab.append(box, name, n); $('lists').append(lab);
}
// 1.9: regional lists - off by default, each one only if it fits in the browser's guaranteed rules (regional.js)
if (Object.keys(meta.lists).some(isRegional)) {
  const h = document.createElement('div'); h.className = 'group'; h.textContent = 'Regional lists (off by default)';
  const box = document.createElement('div'); box.id = 'regional';
  const note = document.createElement('p'); note.id = 'regionalRoom'; note.className = 'muted small';
  $('lists').append(h, box, note);
  await regionalUI({ box, note, meta, storage: ext.storage.local, onChange: lists => { s.lists = lists; } });
}
showGroups();
const fb = Object.entries(s.fallback || {});
$('room').textContent = fb.length ? 'Not enough room in the browser\'s shared rule pool for ' + fb.map(([id, f]) => `${meta.lists[id]?.name || id} (${f.loaded} of ${f.of} rules loaded as dynamic rules)`).join(', ') + '.'
  : `Lists built ${meta.built.slice(0, 10)}. They update with new Shield versions.`;

// what the browser blocked on this tab (allowed because you opened this popup on it)
let blocked = null;
try {
  const m = await ext.declarativeNetRequest.getMatchedRules({ tabId: tab.id });
  const notBlock = new Set(s.fallbackNotBlock), userNotBlock = new Set(s.userNotBlock), strictNotBlock = new Set(s.strictNotBlock);
  blocked = m.rulesMatchedInfo.filter(({ rule: r }) => {
    if (r.rulesetId === '_dynamic') return r.ruleId < PAUSE_BASE ? !notBlock.has(r.ruleId) : r.ruleId >= STRICT_BASE ? !strictNotBlock.has(r.ruleId) : r.ruleId >= USER_BASE && !userNotBlock.has(r.ruleId);
    const rs = meta.rulesets[r.rulesetId];   // in each ruleset: exceptions first, then header/parameter rules, then blocks
    return rs && r.ruleId > rs.allow + rs.modify;
  }).length;
  $('count').textContent = String(blocked);
  $('countText').textContent = blocked === 1 ? 'ad or tracker blocked on this page' : 'ads and trackers blocked on this page';
} catch { $('count').textContent = '-'; }

// 1.6: the Hallow family bridge - the counts go out when the popup opens (only if sharing is on)
ext.runtime.sendMessage({ t: 'family-send' }).catch(() => { });

// 1.5: cookie banners Shield answered on this site (last 30 days, from the stats kept on this PC)
if (site && validDomain(site)) {
  ext.runtime.sendMessage({ t: 'site-clicks', site }).then(r => {
    const n = r && r.n || 0;
    if (n > 0) { $('clicksHere').textContent = n === 1 ? '1 cookie banner answered here' : n + ' cookie banners answered here'; $('clicksHere').hidden = false; }
  }).catch(() => { });
}

// 1.5: "Try fixing this site" - steps the site through Normal, no hiding, blocking only and Off, reloading the tab each
// time and asking "Is it working now?"; the mildest step that works stays as the site's own setting. All local: the
// step is kept in storage while you look at the page (the popup closes when you click the page).
const FIX_TEXT = {
  normal: 'Step 1 of 4 - Normal: Shield with your settings. The page was reloaded.',
  nohide: 'Step 2 of 4 - No hiding: ads and trackers are still blocked and page fixes run, but nothing is hidden. The page was reloaded.',
  blockonly: 'Step 3 of 4 - Blocking only: no hiding and no page fixes. The page was reloaded.',
  off: 'Step 4 of 4 - Off: Shield is off on this site. The page was reloaded.',
};
let flow = (await ext.storage.local.get({ fixFlow: null })).fixFlow;
if (flow && flow.site !== site) flow = null;
async function fixApply(m) {
  const r = await ext.runtime.sendMessage({ t: 'site-mode', site, mode: m, tabId: tab.id });
  Object.assign(s, await ext.storage.local.get(Object.fromEntries(Object.values(MODE_KEYS).map(k => [k, []]))));
  showMode();
  return r && r.ok;
}
async function saveFlow(f) { flow = f; if (f) await ext.storage.local.set({ fixFlow: f }); else await ext.storage.local.remove('fixFlow'); showFix(); }
function showFix() {
  $('fixPanel').hidden = !flow;
  if (flow) $('fixStep').textContent = FIX_TEXT[FIX_STEPS[flow.step]];
  $('fix').hidden = !!flow || !site || !validDomain(site) || !window.shieldReport;
}
$('fix').onclick = async () => {
  $('fixNote').textContent = '';
  await saveFlow({ site, tabId: tab.id, orig: mode(), step: 0 });
  await fixApply(FIX_STEPS[0]);
};
$('fixYes').onclick = async () => {
  const m = FIX_STEPS[flow.step];
  await saveFlow(null);
  $('fixNote').textContent = m === 'normal' ? 'Good - ' + site + ' stays on Normal.' : 'Saved: ' + site + ' now uses ' + MODE_LABEL[m] + '. Change it any time with "This site" above, or under Sites on the options page.';
};
$('fixNo').onclick = async () => {
  if (flow.step < FIX_STEPS.length - 1) { await saveFlow({ ...flow, step: flow.step + 1 }); await fixApply(FIX_STEPS[flow.step]); return; }
  const orig = flow.orig;
  await saveFlow(null);
  await fixApply(orig);
  $('fixNote').textContent = 'Still broken with Shield off, so Shield isn\'t what breaks it. Your setting for ' + site + ' was put back.';
};
$('fixCancel').onclick = async () => {
  const orig = flow.orig;
  await saveFlow(null);
  await fixApply(orig);
  $('fixNote').textContent = 'Stopped. Your setting for ' + site + ' was put back.';
};
showFix();

// Report a broken site: the details go to your clipboard, you paste them wherever you report the problem
$('report').onclick = async () => {
  let page = '-';
  try { const u = new URL(tab.url); page = u.origin + u.pathname; } catch { }
  const on = Object.keys(meta.lists).filter(id => s.lists[id] !== false && groupIsOn(meta.lists[id].group));
  const text = [
    'Hallow Shield broken-site report',
    `Page: ${page}`,
    `Shield: ${version} (lists built ${meta.built.slice(0, 10)})`,
    `Browser: ${navigator.userAgent}`,
    `Blocking: ${s.level}; this site: ${mode()}${access ? '' : ' (no site access)'}`,
    `Handle cookie banners: ${s.cookies !== false ? 'on' : 'off'}; hide annoyances: ${s.annoyances ? 'on' : 'off'}; my filters: ${s.myFilters.split('\n').filter(l => l.trim() && !l.trim().startsWith('!')).length}`,
    `Lists: ${on.map(id => `${meta.lists[id].name} ${meta.lists[id].version}`).join('; ')}`,
    `Blocked on this page: ${blocked ?? '-'}`,
    fb.length ? `Dynamic fallback: ${fb.map(([id, f]) => `${id} ${f.loaded}/${f.of}`).join(', ')}` : '',
    'What is broken: ',
  ].filter(Boolean).join('\n');
  window.shieldReport = text;
  try { await navigator.clipboard.writeText(text); $('reportNote').textContent = 'Copied. Paste it into your report (for example a uBlock Origin or EasyList issue) - Shield sent nothing.'; }
  catch { $('reportNote').textContent = 'Couldn\'t copy to the clipboard.'; }
  showFix();
};
