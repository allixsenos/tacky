// Usage counts, with Umami. PRIVACY.md lists all that is counted: change them together.
// Most versions load Umami's own script. The one for the Mac App Store may not run
// code from the internet and must ask first, so it sends the same by itself.
import { el } from './el.ts';
import { closePicker, openDialog } from './picker.ts';

declare const STORE: string; // set by build.mjs, only for the Mac App Store: the website's ID at Umami

type Umami = { track(name: string, data: object): void };
const script = document.querySelector('script[data-website-id]'); // build.mjs adds it
const umami = new Promise<Umami | undefined>(ready => {
  const now = () => (window as { umami?: Umami }).umami;
  if (now() || !script) ready(now()); else script.addEventListener('load', () => ready(now()));
  script?.addEventListener('error', () => ready(undefined));
});
export function track(name: string, data: object) {
  if (STORE) send(name, data); else umami.then(u => u?.track(name, data));
}

// --- the Mac App Store ------------------------------------------------------------

export const mustAsk = !!STORE;
let answer: string | null = null; // the one given now, also when it cannot be stored
export const shares = () => { try { return answer ?? localStorage.getItem('count'); } catch { return answer; } };
export function share(yes: boolean) {
  answer = yes ? 'yes' : 'no';
  // Removed first: if the new answer cannot be stored, it asks again instead of using an old yes.
  try { localStorage.removeItem('count'); localStorage.setItem('count', answer); } catch {}
}

/** The same as the script would send. Without a name it is a visit. */
function send(name?: string, data?: object) {
  if (shares() !== 'yes') return;
  fetch('https://cloud.umami.is/api/send', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'event', payload: {
      website: STORE, hostname: location.hostname, url: location.href, title: document.title, referrer: '',
      screen: `${screen.width}x${screen.height}`, language: navigator.language, name, data,
    } }),
  }).catch(() => {});
}

/** Asks once, and then counts the visit if that is fine. */
export async function startCounting() {
  if (!STORE) return;
  const dialog = document.querySelector<HTMLDialogElement>('#picker')!;
  // Do not push away what somebody was quick enough to open.
  if (!shares() && dialog.open) await new Promise(r => dialog.addEventListener('close', r, { once: true }));
  if (!shares()) await new Promise<void>(done => {
    const say = (yes: boolean) => () => { share(yes); closePicker(); };
    const question = el('div', { className: 'picker-body reading ask' },
      el('p', {}, 'May Tacky count how it is used? It helps to know which printers and versions people have.'),
      el('p', {}, 'It counts things like the model of your printer, how many labels you print, your country and city, and the versions of Tacky and macOS. Never what is on your labels, or who you are. The full list is under Privacy, at the bottom of the sidebar.'),
      el('div', { className: 'line' },
        el('button', { type: 'button', onclick: say(false) }, 'No thanks'), el('button', { type: 'button', onclick: say(true) }, 'Share')));
    openDialog('Usage counts', question);
    // Closing it is an answer too: nobody should be asked again and again.
    // Unless another screen took its place: then it asks at the next start.
    dialog.addEventListener('close', () => { if (!shares() && question.isConnected) share(false); done(); }, { once: true });
  });
  send();
}
