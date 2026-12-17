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
const LINK = { ping: 1000, dead: 8000, chunk: 15000 };

/** Wrap a data connection as a Link: JSON strings, split into chunks below the data channel's message limit. */
function linkOf(conn: DataConnection, peer?: PeerT): Link {
  const subs: ((m: Msg) => void)[] = [], closers: (() => void)[] = [];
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
  const timer = setInterval(() => {
    if (Date.now() - heard > LINK.dead) fin();
    else raw('p');
  }, LINK.ping);
  conn.on('data', (d) => {
    heard = Date.now();
    const s = String(d);
    // 'p' ping, 'm<json>' whole message, 'c<json part>' / 'e<last part>' chunks
    if (s[0] === 'c') { parts.push(s.slice(1)); return; }
    let json: string;
    if (s[0] === 'e') { parts.push(s.slice(1)); json = parts.join(''); parts = []; }
    else if (s[0] === 'm') json = s.slice(1);
    else return;
    const m = JSON.parse(json) as Msg;
    subs.forEach((f) => f(m));
  });
  conn.on('close', fin);
  conn.on('error', fin);
  return {
    send: (m) => {
      const s = JSON.stringify(m);
      if (s.length <= LINK.chunk) { raw('m' + s); return; }
      for (let i = 0; i < s.length; i += LINK.chunk) raw((i + LINK.chunk >= s.length ? 'e' : 'c') + s.slice(i, i + LINK.chunk));
    },
    onMsg: (fn) => { subs.push(fn); },
    onClose: (fn) => { closers.push(fn); },
    close: fin,
  };
}

const OPTS = { debug: 0 as const };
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
      peer.on('connection', (conn) => conn.on('open', () => onGuest(linkOf(conn))));
      // lost the broker (not the game): reconnect so a later guest can still find us
      peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
      return { code, close: () => peer.destroy() };
    } catch (e) {
      const type = (e as { type?: string }).type ?? 'unknown';
      if (type !== 'unavailable-id' || tries >= 3) throw new Error(friendly(type));
    }
  }
}

/** Connect to a host by code. Rejects with a readable message. */
export async function joinHost(code: string): Promise<Link> {
  return new Promise<Link>((res, rej) => {
    const peer = new Peer(OPTS);
    let done = false;
    const fail = (why: string) => { if (done) return; done = true; peer.destroy(); rej(new Error(why)); };
    const timer = setTimeout(() => fail('No answer from the host. Check the code, and that you are both online.'), 20000);
    peer.on('error', (e) => { clearTimeout(timer); fail(friendly(e.type)); });
    peer.on('open', () => {
      const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'raw' });
      conn.on('open', () => { if (done) return; done = true; clearTimeout(timer); res(linkOf(conn, peer)); });
    });
  });
}
