// A minimal WebSocket server side (RFC 6455): text messages, ping/pong, close. Enough for the game's signalling
// and fallback lane, without another package. Runs on the https server's 'upgrade' event.
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
/** Largest message accepted from a player (commands and signalling are small). */
const MAX_IN = 256 * 1024;

export interface WsConn {
  send(text: string): void;
  onText(fn: (text: string) => void): void;
  onClose(fn: () => void): void;
  close(): void;
  /** bytes waiting to go out */
  buffered(): number;
}

/** Accept an upgrade request; undefined (socket closed) if it isn't a valid WebSocket handshake. */
export function accept(req: IncomingMessage, socket: Socket): WsConn | undefined {
  const key = req.headers['sec-websocket-key'];
  if (typeof key !== 'string' || (req.headers.upgrade ?? '').toLowerCase() !== 'websocket') { socket.destroy(); return undefined; }
  const acceptKey = createHash('sha1').update(key + GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey}\r\n\r\n`);
  socket.setNoDelay(true);

  const texts: ((t: string) => void)[] = [], closers: (() => void)[] = [];
  let buf = Buffer.alloc(0), parts: Buffer[] = [], closed = false;
  const frame = (op: number, data: Buffer) => {
    if (closed) return;
    const n = data.length;
    const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : (() => {
      const h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); return h;
    })();
    socket.write(Buffer.concat([head, data]));
  };
  const end = () => {
    if (closed) return;
    closed = true;
    socket.destroy();
    closers.forEach((f) => f());
  };
  socket.on('data', (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0, op = buf[0] & 0x0f, masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f, at = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); at = 10; }
      if (len > MAX_IN || !masked) { end(); return; } // clients must mask; nothing huge
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4), data = Buffer.from(buf.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(at + 4 + len);
      if (op === 8) { frame(8, Buffer.alloc(0)); end(); return; }
      if (op === 9) { frame(10, data); continue; }
      if (op === 10) continue;
      if (op === 1 || op === 2 || op === 0) {
        parts.push(data);
        if (parts.reduce((a, p) => a + p.length, 0) > MAX_IN) { end(); return; }
        if (fin) { const text = Buffer.concat(parts).toString('utf8'); parts = []; texts.forEach((f) => f(text)); }
      }
    }
  });
  socket.on('close', end);
  socket.on('error', end);
  return {
    send: (t) => frame(1, Buffer.from(t, 'utf8')),
    onText: (fn) => { texts.push(fn); },
    onClose: (fn) => { closers.push(fn); },
    close: () => { frame(8, Buffer.alloc(0)); end(); },
    buffered: () => socket.writableLength,
  };
}
