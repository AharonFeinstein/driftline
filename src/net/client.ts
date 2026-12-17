// The page's connection to the co-op game server (server/main.ts): a secure WebSocket, which also sets up a
// WebRTC data channel to the server for the fast lane (unordered, no resends: UDP-like). Everything works over the
// WebSocket alone; the data channel only makes commands and snapshots quicker, and survives lost packets without
// holding anything up. No third-party services: the server has a public address, so no STUN/TURN is needed.
import type { Link, Msg } from './protocol';

/**
 * Where the game server is. The page on GitHub Pages is https, so it must be wss:// (a TLS certificate for the
 * server's reserved IP, renewed on the server). Dev builds use a local server (`npm run server`); `?server=URL`
 * overrides either (tests).
 */
const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
export const SERVER = params.get('server') ?? (import.meta.env.DEV ? `ws://${location.hostname}:8787` : 'wss://146.190.176.144');

/** `fastId`: the data channel's id (negotiated, both sides open it by number). `dead`: ms of silence = gone. */
const LINK = { fastId: 1, dead: 8000, busy: 12000, maxFast: 16000, connect: 10000 };

/** Connect to the game server. Rejects with a readable message. */
export function connect(url = SERVER): Promise<Link> {
  return new Promise((res, rej) => {
    let ws: WebSocket;
    try { ws = new WebSocket(url); } catch { rej(new Error('Couldn\'t reach the game server.')); return; }
    const subs: ((m: Msg) => void)[] = [], closers: (() => void)[] = [], early: Msg[] = [];
    let closed = false, opened = false, heard = Date.now();
    let pc: RTCPeerConnection | undefined, fast: RTCDataChannel | undefined;
    const fin = () => {
      if (closed) return;
      closed = true;
      clearInterval(watch);
      try { ws.close(); } catch { /* gone */ }
      try { pc?.close(); } catch { /* gone */ }
      if (!opened) rej(new Error('Couldn\'t reach the game server. Check the connection and try again.'));
      else closers.forEach((f) => f());
    };
    const watch = setInterval(() => { if (opened && Date.now() - heard > LINK.dead) fin(); }, 1000);
    const timer = setTimeout(() => { if (!opened) fin(); }, LINK.connect);
    const got = (data: string) => {
      heard = Date.now();
      const m = JSON.parse(data) as Msg | { t: 'sdp'; sdp: string; type: RTCSdpType } | { t: 'ice'; c: string; mid: string };
      if (m.t === 'sdp') { pc?.setRemoteDescription({ type: m.type, sdp: m.sdp }).catch(() => {}); return; }
      if (m.t === 'ice') { if (m.c) pc?.addIceCandidate({ candidate: m.c, sdpMid: m.mid }).catch(() => {}); return; }
      if (!subs.length) early.push(m);
      else subs.forEach((f) => f(m));
    };
    const raw = (s: string) => { if (!closed && ws.readyState === WebSocket.OPEN) ws.send(s); };
    ws.onmessage = (e) => got(String(e.data));
    ws.onclose = fin;
    ws.onerror = fin;
    ws.onopen = () => {
      opened = true;
      clearTimeout(timer);
      openFast();
      res(link);
    };
    // the fast lane: offer a data channel; the server answers over the WebSocket. If it never opens (a network
    // that blocks UDP), everything just keeps going over the WebSocket.
    const openFast = () => {
      if (typeof RTCPeerConnection === 'undefined') return;
      try {
        pc = new RTCPeerConnection({ iceServers: [] });
        fast = pc.createDataChannel('fast', { negotiated: true, id: LINK.fastId, ordered: false, maxRetransmits: 0 });
        fast.onmessage = (e) => got(String(e.data));
        pc.onicecandidate = (e) => { if (e.candidate) raw(JSON.stringify({ t: 'ice', c: e.candidate.candidate, mid: e.candidate.sdpMid ?? '0' })); };
        pc.createOffer().then((o) => pc!.setLocalDescription(o)).then(() => {
          const d = pc!.localDescription!;
          raw(JSON.stringify({ t: 'sdp', type: d.type, sdp: d.sdp }));
        }).catch(() => {});
      } catch { pc = undefined; fast = undefined; }
    };
    const link: Link = {
      send: (m) => raw(JSON.stringify(m)),
      sendFast: (m) => {
        const s = JSON.stringify(m);
        if (fast?.readyState === 'open' && s.length <= LINK.maxFast) { try { fast.send(s); } catch { /* dropped: fine on this lane */ } }
        else raw(s);
      },
      onMsg: (fn) => {
        subs.push(fn);
        if (subs.length === 1 && early.length) queueMicrotask(() => early.splice(0).forEach((m) => subs.forEach((f) => f(m))));
      },
      onClose: (fn) => { closers.push(fn); },
      close: fin,
      busy: () => ws.bufferedAmount + (fast?.bufferedAmount ?? 0) > LINK.busy,
      // 'fast': the data channel is up; 'fallback': WebSocket only (slower when packets get lost)
      route: () => (fast?.readyState === 'open' ? 'fast' : Date.now() - openedAt > 6000 ? 'fallback' : undefined),
    };
    const openedAt = Date.now();
  });
}
