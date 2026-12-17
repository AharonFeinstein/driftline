// Join by scanning the host's QR code with the camera, where the browser can read QR codes itself
// (BarcodeDetector: Chrome on Android). Elsewhere (iPhone) the phone's own camera app opens the join link.

interface Detector { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> }
type DetectorCtor = new (o: { formats: string[] }) => Detector;
const Ctor = (): DetectorCtor | undefined => (globalThis as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;

export const canScan = (): boolean => !!Ctor() && !!navigator.mediaDevices?.getUserMedia;

/** Show the back camera in `video` until a QR code is read: resolves with its text. `stop()` ends it early. */
export function scanQR(video: HTMLVideoElement): { result: Promise<string>; stop: () => void } {
  let stream: MediaStream | undefined, live = true, timer = 0;
  const stop = () => {
    live = false;
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  const result = (async () => {
    const det = new (Ctor()!)({ formats: ['qr_code'] });
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (!live) { stop(); throw new Error('stopped'); }
    video.srcObject = stream;
    video.setAttribute('playsinline', '');
    await video.play();
    return new Promise<string>((res, rej) => {
      const look = async () => {
        if (!live) { rej(new Error('stopped')); return; }
        try {
          const found = await det.detect(video);
          if (found.length) { stop(); res(found[0].rawValue); return; }
        } catch { /* frame not ready */ }
        timer = window.setTimeout(look, 200);
      };
      look();
    });
  })();
  result.catch(() => stop());
  return { result, stop };
}
