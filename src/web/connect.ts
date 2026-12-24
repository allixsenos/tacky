// The "Connect printer" screen: what is possible from here, and why the rest is not.
import { message, type PrinterChoice, type PrinterState } from '../shared/printer.ts';
import { MODELS } from '../shared/raster.ts';
import type { Backend } from './backend.ts';
import { el } from './el.ts';
import { closePicker, openDialog } from './picker.ts';

const agent = navigator.userAgent;
// No browser on an iPhone or iPad can reach a USB printer. An iPad says it is a Mac.
const onIphone = /iPhone|iPad|iPod/.test(agent) || /Macintosh/.test(agent) && navigator.maxTouchPoints > 1;
const native = location.protocol === 'app:';
const NETWORKED = ['QL-820NWB', 'QL-810W', 'QL-720NW', 'QL-710W'];

/** For the state of the printer while the screen is open. */
export let updateConnect = (_: PrinterState) => {};

const note = (...text: (string | Element)[]) => el('p', { className: 'note' }, ...text);
const link = (href: string, text: string) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
function way(name: string, inUse: boolean, ...parts: (Element | false)[]) {
  const box = el('section', { className: 'way' }, el('h3', {}, name), ...parts);
  if (inUse) box.setAttribute('aria-current', 'true');
  return box;
}

/** `check` asks for the printer's state again and returns it, `done` says how it went. */
export async function showConnect(backend: Backend, check: () => Promise<PrinterState>, done: (text: string) => void) {
  const body = el('div', { className: 'picker-body ways' });
  const wrong = el('p', { className: 'note bad' });
  wrong.setAttribute('role', 'alert');
  const state = note();
  state.setAttribute('role', 'status');
  /** Runs one of the buttons, and closes the screen if that gave a printer. */
  const attempt = (job: () => Promise<unknown>) => async () => {
    const able = (yes: boolean) => body.querySelectorAll('button').forEach(b => { b.disabled = !yes; });
    wrong.textContent = '';
    trying = true;
    able(false);
    try {
      if (await job() !== false) {
        const now = await check();
        if (now.connected && !now.fault && body.isConnected) { closePicker(); done(`${now.model} is connected.`); }
      }
    } catch (e) { wrong.textContent = message(e); }
    able(true);
    trying = false;
  };
  let shown: string | undefined, trying = false;
  updateConnect = p => {
    // Somebody else chose another one.
    const kind = p.id?.startsWith('usb') ? 'usb' : p.id;
    if (backend.choice && body.isConnected && !trying && shown && kind && kind !== shown) backend.choice().then(draw, () => {});
    shown = kind ?? shown;
    state.textContent = p.fault ? `${p.model}: ${p.fault}` : p.connected ? `${p.model} is connected.` : backend.connect ? '' : 'No USB printer found yet.';
    state.classList.toggle('bad', !!p.fault);
  };

  if (!backend.choice) {
    body.append(way('USB', !!backend.connect, ...usbFromPage()), way('Network', false,
      note('A web page cannot reach a network printer. ', link('https://github.com/allixsenos/tacky/releases/latest', 'The Mac app'), ' and ', link('https://github.com/allixsenos/tacky#web-app-in-a-container', 'your own server'), ' can.')));
  } else {
    let choice: PrinterChoice;
    try { choice = await backend.choice(); } catch (e) { done(message(e)); return; }
    draw(choice);
  }
  openDialog('Connect printer', body);
  check();

  function usbFromPage(): Element[] {
    if (!backend.connect) return [note(
      onIphone ? 'Browsers on iPhones and iPads cannot use USB printers. Print from a computer or an Android phone, or save a PDF.'
        : isSecureContext ? 'This browser cannot use USB printers. Open Tacky in Chrome or Edge, or save a PDF.'
          : 'A page can only use USB printers over https. Open Tacky with an address that starts with https, or save a PDF.')];
    const pick = el('button', { type: 'button', className: 'primary' }, 'Choose a USB printer');
    pick.onclick = attempt(backend.connect);
    return [note('Plug the printer in, switch it on and choose it from the list of your browser.'), pick, state, wrong,
      ...(/Windows/.test(agent) ? [note('On Windows, Brother’s own driver usually keeps browsers out. If it does not connect, save a PDF.')]
        : /Linux/.test(agent) && !/Android/.test(agent) ? [note('If it does not connect, the printer driver of your system is probably using it.')]
          : /Android/.test(agent) ? [note('Your phone may need an adapter to plug in a USB cable.')] : [])];
  }

  function draw({ address, model, fixed }: PrinterChoice) {
    const usb = el('button', { type: 'button' }, 'Use a USB printer');
    const where = el('input', { value: address, placeholder: '192.168.1.50', autocomplete: 'off', spellcheck: false, required: true });
    const which = el('select', {}, ...[...NETWORKED, ...MODELS.map(m => m.name).filter(n => !NETWORKED.includes(n))].map(n => el('option', { value: n }, n)));
    which.value = model;
    const use = el('button', { className: 'primary' }, 'Use this printer');
    usb.onclick = attempt(async () => draw(await backend.choose!({ address: '', model })));
    const form = el('form', {}, el('label', { className: 'stack' }, 'Address', where), el('label', { className: 'stack' }, 'Model', which), use, wrong);
    const connect = attempt(async () => draw(await backend.choose!({ address: where.value, model: which.value })));
    form.onsubmit = e => { e.preventDefault(); connect(); };
    body.replaceChildren(
      way('USB', !address, note(native ? 'Plug the printer in and switch it on. Tacky finds it by itself.'
        : 'Plug the printer into the computer that runs Tacky and switch it on. Tacky finds it by itself. In Docker, this only works on Linux.'),
        address ? !fixed && usb : state),
      way('Network', !!address, note('For a printer on Wi-Fi or a cable. Its address is in your router, or in the menu of a printer with a screen.'),
        ...(fixed ? [] : [form]), note('A network printer does not say which roll it has, or if a label came out.'),
        native && !fixed && note('macOS may ask if Tacky can use your local network. It needs that.')),
      ...(fixed ? [note(`${address ? `This copy uses ${model} at ${address}` : 'This copy uses USB'}, because it was started with LABEL_PRINTER. To choose here, start it without.`)] : []));
  }
}
