// Hallow Shield 1.9: the regional lists' switches (popup > Advanced > Regional lists, and the options page > Lists).
// Off by default. A list is only switched on if it fits in what is left of the browser's 30,000 guaranteed rules
// (shared.js: ruleRoom / canEnableRegional); otherwise the box goes back off and the note says why.
import { ruleRoom, canEnableRegional, roomText, isRegional } from './shared.js';

const fmt = n => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n);

// box: where the switches go; note: the room line; meta: rules/meta.json; storage: the extension's storage.local
export async function regionalUI({ box, note, meta, storage, onChange = () => { } }) {
  const ids = Object.keys(meta.lists || {}).filter(isRegional);
  let s = await storage.get({ lists: {} });
  const doc = box.ownerDocument;
  const show = (msg = '', bad = false) => {
    const r = ruleRoom(meta, s);
    note.textContent = (msg ? msg + ' ' : '') + roomText(r);
    note.classList.toggle('bad', bad);
    for (const b of box.querySelectorAll('input[data-list]')) {
      b.checked = s.lists[b.dataset.list] === true;
      const c = canEnableRegional(meta, s, b.dataset.list);
      b.closest('label').classList.toggle('nofit', !c.ok);
      b.closest('label').title = c.ok ? '' : c.message;
    }
  };
  box.replaceChildren(...ids.map(id => {
    const l = meta.lists[id];
    const lab = doc.createElement('label'); lab.dataset.regional = id;
    const b = doc.createElement('input'); b.type = 'checkbox'; b.dataset.list = id;
    b.onchange = async () => {
      s = await storage.get({ lists: {} });
      if (b.checked) {
        const c = canEnableRegional(meta, s, id);
        if (!c.ok) { b.checked = false; show(c.message, true); return; }
      }
      s.lists = { ...s.lists, [id]: b.checked };
      await storage.set({ lists: s.lists });
      show(b.checked ? `${l.name} is on.` : `${l.name} is off.`);
      onChange(s.lists);
    };
    const name = doc.createElement('span'); name.textContent = l.lang ? `${l.name} (${l.lang})` : l.name;
    const n = doc.createElement('span'); n.className = 'n'; n.textContent = fmt(meta.rulesets[id]?.rules || 0) + ' rules';
    n.title = `${l.network} network filters, ${l.cosmetic} cosmetic, ${l.scriptlets} scriptlets - version ${l.version}` + (l.dropped ? ` - ${l.dropped} left out (no room)` : '');
    lab.append(b, name, n);
    return lab;
  }));
  show();
  return { refresh: async () => { s = await storage.get({ lists: {} }); show(); } };
}
