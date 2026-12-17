// The Driftline co-op game server: runs every co-op game (src/net/room.ts, the same game code as the page) at
// 60 Hz. Players connect with a WebSocket (wss on 443 with the IP's certificate, or plain ws locally), and get a
// WebRTC data channel to here for the fast lane (node-datachannel; UDP ports RTC_PORTS). GET /health: status.
//
// Env: PORT (default 8787), TLS_CERT / TLS_KEY (PEM files; set = https/wss; SIGHUP re-reads them after a
// renewal, without dropping games), RTC_PORTS (e.g. 40000-40199).
import { readFileSync } from 'node:fs';
import { createServer as createHttp, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createHttps } from 'node:https';
import type { Socket } from 'node:net';
import nodeDataChannel from 'node-datachannel';
import { type Link, type Msg } from '../src/net/protocol';
import { Lobby } from '../src/net/room';
import { STEP } from '../src/sim/step';
import { accept, type WsConn } from './ws';

const env = process.env;
const PORT = Number(env.PORT ?? 8787);
const [RTC_FROM, RTC_TO] = (env.RTC_PORTS ?? '40000-40199').split('-').map(Number);
const LINK = { fastId: 1, dead: 15000, busy: 12000, maxFast: 16000 };

const lobby = new Lobby(__NET_VERSION__, () => (Date.now() % 2147483646) + 1, Math.random);
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

/** A player's Link: their WebSocket, plus the data channel once it opens. */
function linkOf(ws: WsConn): Link {
  const subs: ((m: Msg) => void)[] = [], closers: (() => void)[] = [];
  let closed = false, heard = Date.now();
  let pc: nodeDataChannel.PeerConnection | undefined, fast: nodeDataChannel.DataChannel | undefined;
  const fin = () => {
    if (closed) return;
    closed = true;
    clearInterval(watch);
    try { fast?.close(); } catch { /* gone */ }
    try { pc?.close(); } catch { /* gone */ }
    ws.close();
    closers.forEach((f) => f());
  };
  const watch = setInterval(() => { if (Date.now() - heard > LINK.dead) fin(); }, 2000);
  const got = (text: string) => {
    heard = Date.now();
    let m: Msg | { t: 'sdp'; sdp: string; type: string } | { t: 'ice'; c: string; mid: string };
    try { m = JSON.parse(text); } catch { return; }
    if (m.t === 'sdp' && m.type === 'offer' && !pc) { openFast(m.sdp); return; }
    if (m.t === 'ice') { try { if (pc && m.c) pc.addRemoteCandidate(m.c, m.mid); } catch { /* bad candidate */ } return; }
    if (m.t === 'sdp') return;
    subs.forEach((f) => f(m as Msg));
  };
  const openFast = (offer: string) => {
    try {
      pc = new nodeDataChannel.PeerConnection('p', { iceServers: [], portRangeBegin: RTC_FROM, portRangeEnd: RTC_TO });
      pc.onLocalDescription((sdp, type) => ws.send(JSON.stringify({ t: 'sdp', sdp, type })));
      pc.onLocalCandidate((c, mid) => ws.send(JSON.stringify({ t: 'ice', c, mid })));
      pc.setRemoteDescription(offer, 'offer');
      fast = pc.createDataChannel('fast', { negotiated: true, id: LINK.fastId, unordered: true, maxRetransmits: 0 });
      fast.onMessage((d) => got(String(d)));
    } catch (e) { log('fast lane failed', (e as Error).message); pc = undefined; fast = undefined; }
  };
  ws.onText(got);
  ws.onClose(fin);
  const fastOpen = () => { try { return !!fast?.isOpen(); } catch { return false; } };
  return {
    send: (m) => ws.send(JSON.stringify(m)),
    sendFast: (m) => {
      const s = JSON.stringify(m);
      if (fastOpen() && s.length <= LINK.maxFast) { try { fast!.sendMessage(s); } catch { /* dropped: fine on this lane */ } }
      else ws.send(s);
    },
    onMsg: (fn) => { subs.push(fn); },
    onClose: (fn) => { closers.push(fn); },
    close: fin,
    busy: () => ws.buffered() + (fastOpen() ? fast!.bufferedAmount() : 0) > LINK.busy,
    route: () => (fastOpen() ? 'fast' : 'ws'),
  };
}

const started = Date.now();
function http(req: IncomingMessage, res: ServerResponse): void {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ ok: true, net: __NET_VERSION__, up: Math.round((Date.now() - started) / 1000), ...lobby.stats() }));
    return;
  }
  res.writeHead(404);
  res.end();
}

const tls = env.TLS_CERT && env.TLS_KEY ? () => ({ cert: readFileSync(env.TLS_CERT!), key: readFileSync(env.TLS_KEY!) }) : undefined;
const server = tls ? createHttps(tls(), http) : createHttp(http);
if (tls) {
  // the certificate renews every few days (certbot deploy hook sends HUP): new connections get the new one
  process.on('SIGHUP', () => {
    try { (server as ReturnType<typeof createHttps>).setSecureContext(tls()); log('certificate reloaded'); } catch (e) { log('certificate reload failed', (e as Error).message); }
  });
}
server.on('upgrade', (req: IncomingMessage, socket: Socket) => {
  const ws = accept(req, socket);
  if (ws) lobby.accept(linkOf(ws));
});
server.listen(PORT, () => log(`driftline server (net ${__NET_VERSION__}) on ${tls ? 'wss' : 'ws'}://:${PORT}, rtc udp ${RTC_FROM}-${RTC_TO}`));

// 60 Hz for every game; catches up after a stall (a few steps at most), never spirals
const stepMs = STEP * 1000;
let next = performance.now();
function loop(): void {
  const now = performance.now();
  for (let n = 0; now >= next && n < 5; n++) { lobby.step(); next += stepMs; }
  if (now - next > 250) next = now;
  setTimeout(loop, Math.max(0, next - performance.now()));
}
loop();

// a log line now and then, when anyone is playing
let lastStats = '';
setInterval(() => {
  const s = JSON.stringify(lobby.stats());
  if (s !== lastStats) { log('stats', s); lastStats = s; }
}, 60000);

process.on('SIGTERM', () => { log('stopping'); process.exit(0); });
