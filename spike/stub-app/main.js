// Spike stub app: one text container, logs "[event] <name>" per input, streams mic to /stt on hold.
import {
  waitForEvenAppBridge, CreateStartUpPageContainer, TextContainerProperty,
  TextContainerUpgrade, AudioInputSource,
} from '@evenrealities/even_hub_sdk';

const BACKEND_WS = (import.meta.env.VITE_BACKEND_WS || 'ws://127.0.0.1:18787') + '/stt?token=' + encodeURIComponent(import.meta.env.VITE_GLR_TOKEN || '');
const NAMES = { 0: 'click', 1: 'up', 2: 'down', 3: 'double_click', 9: 'long_press', 10: 'long_press_release' };
let ws = null;
let queue = [];

function openStt() {
  queue = [];
  ws = new WebSocket(BACKEND_WS);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => { for (const f of queue) ws.send(f); queue = []; };
  ws.onmessage = (m) => console.log('[stub] stt ' + String(m.data).slice(0, 200));
}
function sendFrame(buf) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(buf); else queue.push(buf);
}

const bridge = await waitForEvenAppBridge();
const card = new TextContainerProperty({
  xPosition: 0, yPosition: 0, width: 576, height: 288, borderWidth: 0, borderColor: 5,
  paddingLength: 8, containerID: 1, containerName: 'card', content: 'Stub card', isEventCapture: 1,
});
const rc = await bridge.createStartUpPageContainer(
  new CreateStartUpPageContainer({ containerTotalNum: 1, textObject: [card] }));
const show = (text) => bridge.textContainerUpgrade(
  new TextContainerUpgrade({ containerID: 1, containerName: 'card', content: text }));

bridge.onEvenHubEvent(async (ev) => {
  if (ev.audioEvent) {
    const pcm = ev.audioEvent.audioPcm;
    if (typeof pcm === 'string') sendFrame(Uint8Array.from(atob(pcm), (c) => c.charCodeAt(0)));
    else if (pcm) sendFrame(Uint8Array.from(pcm));
    return;
  }
  const e = ev.sysEvent || ev.textEvent || ev.listEvent;
  if (!e) return;
  const name = NAMES[e.eventType === undefined ? 0 : e.eventType] || 'unknown';
  console.log('[event] ' + name);
  if (name === 'long_press') {
    openStt();
    await bridge.audioControl(true, AudioInputSource.Glasses);
    show('Listening');
  } else if (name === 'long_press_release') {
    await bridge.audioControl(false);
    if (ws) ws.send('end');
    show('Stub: ' + name);
  } else {
    show('Stub: ' + name);
  }
});

if (rc === 0) console.log('[glancereply] ready');
else console.log('[stub] startup failed rc=' + rc);
