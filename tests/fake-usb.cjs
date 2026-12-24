// Stands in for a QL-570 with a 62 × 29 mm roll and keeps what it is sent.
const status = (kind, phase = 0) => {
  const p = new Uint8Array(32);
  p.set([0x80, 0x20]); p[10] = 62; p[17] = 29; p[18] = kind; p[19] = phase;
  return p;
};
const replies = [];
let wake = () => {}, open = false, picked = false;
const sent = window.sent = [];
const port = {
  interfaceNumber: 0,
  alternate: { interfaceClass: 7, endpoints: [{ direction: 'in', endpointNumber: 1 }, { direction: 'out', endpointNumber: 2 }] },
};
const device = {
  vendorId: 0x04f9, productId: 0x2028, serialNumber: 'fake', configuration: { interfaces: [port] },
  async open() { if (window.usbFault) throw new Error('Access denied'); if (open) throw new Error('Already open'); open = true; },
  async close() { open = false; },
  async claimInterface() {}, async releaseInterface() {},
  async transferOut(_, data) {
    sent.push(...data);
    if (sent.slice(-3).join() === '27,105,83') replies.push(status(0));
    else if (data.length < 16384 && data.at(-1) === 0x1a) replies.push(status(1), status(6, 0));
    wake();
  },
  async transferIn() {
    while (!replies.length) await new Promise(r => { wake = r; });
    return { data: new DataView(replies.shift().buffer) };
  },
};
Object.defineProperty(navigator, 'usb', {
  value: location.search === '?no-usb' ? undefined : {
    getDevices: async () => picked ? [device] : [],
    requestDevice: async () => { picked = true; return device; },
  },
});
