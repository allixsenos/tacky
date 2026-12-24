// Stands in for a QL-570 with a 62 × 29 mm roll and keeps what it is sent.
const status = (kind, phase = 0) => {
  const p = new Uint8Array(32);
  p.set([0x80, 0x20]); p[9] = window.usbCover ? 0x10 : 0; p[10] = 62; p[17] = 29; p[18] = kind; p[19] = phase;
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
    return { status: 'ok', bytesWritten: data.length };
  },
  async transferIn() {
    while (!replies.length) await new Promise(r => { wake = r; });
    return { data: new DataView(replies.shift().buffer) };
  },
};
const twin = { ...device, serialNumber: null }, twins = [{ ...twin, open: async () => { throw new Error('The wrong one'); } }, twin];
const other = { ...device, productId: 0x2042, serialNumber: 'other' }; // a QL-700 that was connected some other time
window.makeTwins = () => { window.usbTwins = twins; }; // two QL-570s without a serial number
Object.defineProperty(navigator, 'usb', {
  value: location.search === '?no-usb' ? undefined : {
    getDevices: async () => window.usbTwins ?? [window.usbOther && other, picked && !window.usbGone && device].filter(Boolean),
    requestDevice: async () => { if (window.usbCancel) throw new DOMException('No device selected.', 'NotFoundError'); if (window.usbTwins) return twin; picked = true; return device; },
  },
});
