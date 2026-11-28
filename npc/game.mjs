import { parseCard } from './core.mjs';
import { mount, readCardFile } from './panel.mjs';
const $ = (id) => document.getElementById(id),
  asset = (n) => new URL(n, import.meta.url);
const picker = $('shader');
const catalog = await (await fetch(asset('./models.json'))).json();
const first = 'lfm-1.2b';
const models = [
  catalog.find((m) => m.web && m.id === first),
  ...catalog
    .filter((m) => m.web && m.id !== first)
    .map((m) => ({ ...m, label: `${m.name} · experimental` })),
];
let c = parseCard(await (await fetch(asset('./blacksmith.json'))).text()),
  runtime,
  handler,
  appliedShader,
  seq = 0;
const waiting = new Map();
window.GrailNPC = Object.freeze({
  attach(fn, modes, current, views) {
    handler = fn;
    $('forge').disabled = false;
    const blackHole = $('black-hole');
    if (blackHole) blackHole.disabled = !views || !JSON.parse(views).includes('black-hole');
    // Wait for Godot to return from its attach callback before issuing a command.
    if (location.hash === '#black-hole') setTimeout(followSceneLink, 0);
    if (!picker) return false;
    if (!modes) {
      picker.replaceChildren(new Option('Unavailable in this build'));
      return false;
    }
    picker.replaceChildren(...Object.entries(JSON.parse(modes)).map(([id, title]) => new Option(title, id)));
    picker.value = appliedShader = current;
    picker.disabled = false;
    return true;
  },
  publish(raw) {
    const s = JSON.parse(raw);
    waiting.get(s.rid)?.(s);
  },
});
function op(x) {
  return new Promise((resolve, reject) => {
    if (!handler) {
      reject(Error('Game not attached'));
      return;
    }
    const rid = ++seq,
      t = setTimeout(() => {
        waiting.delete(rid);
        reject(Error('Game did not acknowledge'));
      }, 2000);
    waiting.set(rid, (s) => {
      clearTimeout(t);
      waiting.delete(rid);
      resolve(s);
    });
    try {
      handler(JSON.stringify({ ...x, rid }));
    } catch (e) {
      clearTimeout(t);
      waiting.delete(rid);
      reject(e);
    }
  });
}
const chat = mount({
  models,
  card: () => c,
  setProfile: (speech) => { c = { ...c, speech }; },
  op,
  load: async (m, status) => {
    runtime ??= await import('./browser.mjs');
    await runtime.load(m, status);
  },
  ask: (m, r) => runtime.ask(m, r),
});
async function grant(next) {
  const s = await op({ op: 'card', role: next.role, tools: next.tools });
  if (!s.ok) throw Error('Game refused this card');
}
async function view(name) {
  chat.invalidate();
  if (name === 'forge') await grant(c);
  const s = await op({ op: 'view', name });
  if (!s.ok) throw Error('View refused');
  const forge = s.view === 'forge';
  $('drawer').hidden = !forge;
  for (const tab of document.querySelectorAll('nav[aria-label="Scenes"] button')) {
    tab.setAttribute('aria-pressed', String(tab.id === s.view));
  }
  if (picker) picker.closest('label').hidden = s.view === 'black-hole';
  if (s.view === 'black-hole' || location.hash === '#black-hole') {
    const url = new URL(location.href);
    url.hash = s.view === 'black-hole' ? 'black-hole' : '';
    history.replaceState(null, '', url);
  }
  $('who').textContent = c.name;
  $('witness').textContent = s.beacon ? 'The camp beacon is lit.' : 'The camp beacon is dark.';
  chat.item(s);
}
function showError(e) {
  ($('shader-error') || $('note')).textContent = e.message;
}
function followSceneLink() {
  const tab = $('black-hole');
  if (!handler || !tab || tab.disabled) return;
  if (location.hash === '#black-hole') view('black-hole').catch(showError);
  else if (!location.hash && tab.getAttribute('aria-pressed') === 'true') view('board').catch(showError);
}
window.addEventListener('hashchange', followSceneLink);
picker?.addEventListener('change', async ({ target }) => {
  target.disabled = true;
  $('shader-error').textContent = '';
  try {
    const state = await op({ op: 'shader', name: target.value });
    if (!state.ok) throw Error('Game refused this shader');
    appliedShader = state.shader;
  } catch (err) {
    $('shader-error').textContent = err.message;
  } finally {
    target.value = appliedShader;
    target.disabled = false;
  }
});
$('board').onclick = () => {
  if (handler) view('board').catch(showError);
};
$('forge').onclick = () => view('forge').catch(showError);
$('black-hole')?.addEventListener('click', () => view('black-hole').catch(showError));
$('import').onchange = async (e) => {
  try {
    const next = parseCard(await readCardFile(e.target.files[0]));
    if (next.role !== 'blacksmith') throw Error('This scene requires a blacksmith card');
    await grant(next);
    c = next;
    chat.reset();
    $('who').textContent = c.name;
    $('note').textContent = `Using ${c.name}`;
  } catch (err) {
    showError(err);
  }
};
const game = $('game');
// Attach the bridge before navigating the iframe. The static build supplies a versioned URL.
game.src = game.dataset.src || './game/index.html';
