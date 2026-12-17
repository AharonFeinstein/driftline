// The browser link: a WebRTC data channel between two players, introduced by PeerJS's free public broker
// (it only matches the two up; game traffic goes peer to peer). The host registers as `driftline-coop-<CODE>`,
// the guest connects to that. (Bundled, not loaded on demand: the single-file build has no separate chunks.)
import { type DataConnection, Peer, type Peer as PeerT } from 'peerjs';
import type { Link, Msg } from './protocol';

const PREFIX = 'driftline-coop-';
/** No 0/O, 1/I/L: easy to read out and type. */
export const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LEN = 5;
export const newCode = (): string => Array.from({ length: CODE_LEN }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
/** What a player typed (or a scanned link) as a code, or undefined. */
export function cleanCode(s: string): string | undefined {
  const m = /[?&]join=([^&#]+)/.exec(s);
  const c = (m ? decodeURIComponent(m[1]) : s).toUpperCase().replace(/[^0-9A-Z]/g, '');
  return c.length === CODE_LEN && [...c].every((ch) => CODE_CHARS.includes(ch)) ? c : undefined;
}

/** Link timing: a ping each `ping` ms keeps a quiet link alive; nothing heard for `dead` ms means it's gone. */
/**
 * `busy`: bytes still waiting to go out (browser + PeerJS buffers) above which the link counts as busy.
 * `fastId`: the lossy lane's data channel id (both sides open it by number, no extra signalling).
 */
const LINK = { ping: 1000, dead: 8000, chunk: 15000, busy: 12000, fastId: 100 };

/**
 * Wrap a data connection as a Link: JSON strings, split into chunks below the data channel's message limit.
 * Made as soon as the connection exists, so nothing the other side sends first is lost: messages wait in
 * `early` until someone listens (the guest's hello can arrive before the host sees its side open).
 */
function linkOf(conn: DataConnection, peer?: PeerT): Link {
  const subs: ((m: Msg) => void)[] = [], closers: (() => void)[] = [], early: Msg[] = [];
  let closed = false, heard = Date.now(), parts: string[] = [];
  const fin = () => {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    try { conn.close(); } catch { /* already gone */ }
    peer?.destroy(); // the guest's own peer; the host keeps its code open for a rejoin
    closers.forEach((f) => f());
  };
  const raw = (s: string) => { if (!closed && conn.open) try { conn.send(s); } catch { fin(); } };
  let route: string | undefined, fast: RTCDataChannel | undefined;
  const pc = () => (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
  const timer = setInterval(() => {
    if (Date.now() - heard > LINK.dead) fin();
    else raw('p');
    if (!route) findRoute();
  }, LINK.ping);
  // which path the connection took: through the relay, or straight between the devices
  const findRoute = () => {
    pc()?.getStats().then((st) => {
      const all = [...st.values()] as Record<string, unknown>[];
      const pair = all.find((r) => r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded');
      if (!pair) return;
      const ends = all.filter((r) => r.id === pair.localCandidateId || r.id === pair.remoteCandidateId);
      route = ends.some((r) => r.candidateType === 'relay') ? 'relay' : 'direct';
    }).catch(() => {});
  };
  // the lossy lane: a second data channel on the same connection, unordered with no resends
  const openFast = () => {
    const p = pc();
    if (fast || !p) return;
    try {
      fast = p.createDataChannel('fast', { negotiated: true, id: LINK.fastId, ordered: false, maxRetransmits: 0 });
      fast.onmessage = (e) => { heard = Date.now(); got(String(e.data)); };
    } catch { fast = undefined; }
  };
  if (conn.open) openFast(); else conn.on('open', openFast);
  const got = (s: string) => {
    // 'p' ping, 'm<json>' whole message, 'c<json part>' / 'e<last part>' chunks
    if (s[0] === 'c') { parts.push(s.slice(1)); return; }
    let json: string;
    if (s[0] === 'e') { parts.push(s.slice(1)); json = parts.join(''); parts = []; }
    else if (s[0] === 'm') json = s.slice(1);
    else return;
    const m = JSON.parse(json) as Msg;
    if (!subs.length) early.push(m);
    else subs.forEach((f) => f(m));
  };
  conn.on('data', (d) => { heard = Date.now(); got(String(d)); });
  conn.on('close', fin);
  conn.on('error', fin);
  const send = (m: Msg) => {
    const s = JSON.stringify(m);
    if (s.length <= LINK.chunk) { raw('m' + s); return; }
    for (let i = 0; i < s.length; i += LINK.chunk) raw((i + LINK.chunk >= s.length ? 'e' : 'c') + s.slice(i, i + LINK.chunk));
  };
  return {
    send,
    // small enough for the lossy lane: it goes there; otherwise (or before that lane opens) the reliable one
    sendFast: (m) => {
      const s = 'm' + JSON.stringify(m);
      if (fast?.readyState === 'open' && s.length <= LINK.chunk) { try { fast.send(s); } catch { /* dropped: fine on this lane */ } }
      else send(m);
    },
    route: () => route,
    onMsg: (fn) => {
      subs.push(fn);
      if (subs.length === 1 && early.length) queueMicrotask(() => early.splice(0).forEach((m) => subs.forEach((f) => f(m))));
    },
    onClose: (fn) => { closers.push(fn); },
    close: fin,
    busy: () => {
      const c = conn as unknown as { dataChannel?: RTCDataChannel; bufferSize?: number };
      return (c.dataChannel?.bufferedAmount ?? 0) + (c.bufferSize ?? 0) + (fast?.bufferedAmount ?? 0) > LINK.busy;
    },
  };
}

/**
 * Where to find each other. STUN servers tell each device its public address (enough on most networks). When a
 * direct link can't be made (mobile data, Wi-Fi that keeps devices apart), the TURN relay passes the traffic on:
 * Metered's Open Relay, owner's free account (20 GB a month). Its login comes in at build time (`__RELAY__`,
 * vite.config.ts: repo secrets DRIFTLINE_RELAY_USER/PASS in CI, .env.local here), so it's not in the repo.
 * `?relay` in the page URL forces everything through the relay (for testing that path).
 */
const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun.relay.metered.ca:80'] },
  ...(__RELAY__ ? [{
    urls: ['turn:global.relay.metered.ca:80', 'turn:global.relay.metered.ca:80?transport=tcp', 'turn:global.relay.metered.ca:443', 'turns:global.relay.metered.ca:443?transport=tcp'],
    username: __RELAY__.user, credential: __RELAY__.pass,
  }] : []),
];
const forceRelay = typeof location !== 'undefined' && new URLSearchParams(location.search).has('relay');
const OPTS = { debug: 0 as const, config: { iceServers: ICE_SERVERS, ...(forceRelay ? { iceTransportPolicy: 'relay' as const } : {}) } };
const friendly = (type: string): string =>
  type === 'peer-unavailable' ? 'No game with that code. Check it with the host.'
  : type === 'unavailable-id' ? 'That code is taken.'
  : type === 'browser-incompatible' ? 'This browser can\'t do peer-to-peer games.'
  : type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed' ? 'Can\'t reach the matchmaking server. Check the connection and try again.'
  : `Connection failed (${type}).`;

export interface Hosting { code: string; close(): void }

/** Open a game for a guest to join: `onGuest` gets each guest's link once it's open. Retries taken codes. */
export async function openHost(onGuest: (link: Link) => void): Promise<Hosting> {
  for (let tries = 0; ; tries++) {
    const code = newCode();
    try {
      const peer = await new Promise<PeerT>((res, rej) => {
        const p = new Peer(PREFIX + code, OPTS);
        p.on('open', () => res(p));
        p.on('error', (e) => { p.destroy(); rej(e); });
      });
      peer.on('connection', (conn) => {
        const link = linkOf(conn); // listening from the start; handed over once the channel is open
        conn.on('open', () => onGuest(link));
      });
      // lost the broker (not the game): reconnect so a later guest can still find us
      peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
      return { code, close: () => peer.destroy() };
    } catch (e) {
      const type = (e as { type?: string }).type ?? 'unknown';
      if (type !== 'unavailable-id' || tries >= 3) throw new Error(friendly(type));
    }
  }
}

/**
 * Connect to a host by code. Rejects with a readable message. `stage` reports progress for the Join card, so a
 * player can tell where it stopped: reaching the matchmaking server, finding the host, opening the channel.
 */
export async function joinHost(code: string, stage: (what: string) => void = () => {}): Promise<Link> {
  return new Promise<Link>((res, rej) => {
    stage('Reaching the matchmaking server…');
    const peer = new Peer(OPTS);
    let done = false, conn: DataConnection | undefined;
    const fail = (why: string) => { if (done) return; done = true; clearTimeout(timer); clearInterval(watch); peer.destroy(); rej(new Error(why)); };
    const timer = setTimeout(() => fail(conn
      ? 'Found the host but couldn\'t open a direct connection. Try both devices on the same Wi-Fi.'
      : 'Couldn\'t reach the matchmaking server. Check the connection and try again.'), 25000);
    // a direct link that can't be made (some mobile networks block it) fails here rather than hanging
    const watch = setInterval(() => {
      const ice = (conn as unknown as { peerConnection?: RTCPeerConnection } | undefined)?.peerConnection?.iceConnectionState;
      if (ice === 'failed') fail('Couldn\'t open a direct connection between your devices (the network blocks it). Try both on the same Wi-Fi.');
    }, 500);
    peer.on('error', (e) => fail(friendly(e.type)));
    peer.on('open', () => {
      stage('Finding the host…');
      conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'raw' });
      const link = linkOf(conn, peer);
      conn.on('open', () => {
        if (done) return;
        done = true; clearTimeout(timer); clearInterval(watch);
        res(link);
      });
    });
  });
}
