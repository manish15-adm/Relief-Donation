import { useEffect, useRef, useState } from 'react';

type Source = HTMLVideoElement | HTMLImageElement;
type Detector = { detect(source: HTMLCanvasElement): Promise<{rawValue: string}[]> };
type DetectorCtor = new (options: {formats: string[]}) => Detector;

const donationCode = (value: string) => {
  const text = value.trim();
  return /^RM1:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text)
    ? 'RM1:' + text.slice(4).toLowerCase() : null;
};
function nativeDetector(): Detector | null {
  try {
    const ctor = (globalThis as unknown as {BarcodeDetector?: DetectorCtor}).BarcodeDetector;
    return ctor ? new ctor({formats: ['qr_code']}) : null;
  } catch { return null; }
}
let decoderPromise: Promise<typeof import('jsqr').default> | undefined;
function loadDecoder() {
  if (!decoderPromise) {
    decoderPromise = import('jsqr').then(m => m.default).catch(() => {
      decoderPromise = undefined;
      throw new Error('Unable to load the QR reader. Refresh the page or enter the code manually.');
    });
  }
  return decoderPromise;
}
async function decode(source: Source, canvas: HTMLCanvasElement, detector: Detector | null, maxSize: number) {
  const width = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const height = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (!width || !height) return null;
  const ratio = Math.min(1, maxSize / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) throw new Error('This browser cannot read the camera image.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  if (detector) {
    try {
      const found = await detector.detect(canvas);
      const match = found.map(x => donationCode(x.rawValue)).find(Boolean);
      if (match) return match;
    } catch { /* Native detector is optional. Continue with the software reader. */ }
  }
  const jsQR = await loadDecoder();
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const result = jsQR(pixels.data, pixels.width, pixels.height, {inversionAttempts: 'attemptBoth'});
  return result ? donationCode(result.data) : null;
}
function cameraError(e: unknown) {
  const name = e instanceof Error ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Camera permission was blocked. Allow Camera in your browser site permissions, or scan a saved QR photo.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return 'No available camera was found. Scan a saved QR photo or enter the code.';
  if (name === 'NotReadableError' || name === 'AbortError')
    return 'The camera is busy or could not open. Close other camera apps and retry, or scan a photo.';
  return e instanceof Error && e.message ? e.message : 'Unable to open the camera. Scan a saved QR photo or enter the code.';
}
export default function QrCodeEntry({value, change}: {value: string; change: (s: string) => void}) {
  const [scanning, setScanning] = useState(false);
  const [ready, setReady] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const changeRef = useRef(change);
  changeRef.current = change;
  const mounted = useRef(true);
  const photoRun = useRef(0);
  const cameraAvailable = Boolean(window.isSecureContext && typeof navigator.mediaDevices?.getUserMedia === 'function');
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; photoRun.current++; };
  }, []);

  useEffect(() => {
    if (!scanning) return;
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer = 0;
    const canvas = document.createElement('canvas');
    const detector = nativeDetector();
    const close = () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach(track => track.stop());
      if (video.current) video.current.srcObject = null;
    };
    const fail = (e: unknown) => {
      if (!stopped) { setError(cameraError(e)); setScanning(false); setReady(false); }
    };
    const start = async () => {
      try {
        if (!cameraAvailable) throw new Error('Camera access needs a supported browser and an HTTPS page.');
        stream = await navigator.mediaDevices.getUserMedia({
          video: {facingMode: {ideal: 'environment'}, width: {ideal: 1280}, height: {ideal: 720}},
          audio: false,
        });
        if (stopped) { stream.getTracks().forEach(track => track.stop()); return; }
        const player = video.current;
        if (!player) { close(); return; }
        player.srcObject = stream;
        await player.play();
        if (stopped) return;
        setReady(true);
        const tick = async () => {
          if (stopped) return;
          try {
            if (player.readyState >= 2) {
              const result = await decode(player, canvas, detector, 1024);
              if (result && !stopped) {
                changeRef.current(result);
                setNotice('Donation QR scanned. Review and confirm the handover below.');
                setScanning(false);
                setReady(false);
                return;
              }
            }
          } catch (e) { fail(e); return; }
          if (!stopped) timer = window.setTimeout(tick, 300);
        };
        void tick();
      } catch (e) { fail(e); }
    };
    void start();
    return close;
  }, [scanning, cameraAvailable]);

  const scanPhoto = async (file: File) => {
    setScanning(false); setReady(false); setError(''); setNotice(''); setPhotoBusy(true);
    const run = ++photoRun.current;
    let url: string | undefined;
    try {
      if (!file.type.startsWith('image/') || file.size > 20_000_000)
        throw new Error('Select a QR image smaller than 20 MB.');
      url = URL.createObjectURL(file);
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = document.createElement('canvas');
      const detector = nativeDetector();
      // Try a normal-size preview and, if needed, a higher resolution for small codes.
      const result = await decode(img, canvas, detector, 1280)
        || await decode(img, canvas, detector, 2200);
      if (!result) throw new Error('No ReliefMatch donation QR found. Try a clearer image with the full QR visible.');
      if (mounted.current && run === photoRun.current) {
        changeRef.current(result);
        setNotice('Donation QR scanned from image. Review and confirm the handover below.');
      }
    } catch (e) {
      if (mounted.current && run === photoRun.current) setError(e instanceof Error ? e.message : 'Unable to read the QR image.');
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (mounted.current && run === photoRun.current) setPhotoBusy(false);
    }
  };
  return <div className="track-code-entry">
    <label>Donation QR code<input value={value} onChange={e => {setNotice(''); change(e.target.value)}} maxLength={80} placeholder="RM1:…" autoComplete="off" /></label>
    <div className="qr-entry-actions row gap">
      {cameraAvailable && <button className="primary" type="button" disabled={photoBusy} onClick={() => {
        setError('');setNotice('');setReady(false);setScanning(x => !x);
      }}>{scanning ? 'Stop camera' : 'Scan QR using camera'}</button>}
      <button type="button" disabled={photoBusy} onClick={() => fileInput.current?.click()}>{photoBusy ? 'Reading QR image…' : 'Scan QR from photo'}</button>
      <input ref={fileInput} type="file" accept="image/*" className="qr-file-input" aria-label="Choose donation QR image" tabIndex={-1}
        onChange={e => {const f = e.target.files?.[0]; e.target.value = ''; if (f) void scanPhoto(f)}} />
    </div>
    {scanning && <div className="qr-scanner">
      <div className="qr-camera-wrap"><video ref={video} muted playsInline autoPlay className="track-video" aria-label="Donation QR camera preview"/><div className="qr-camera-frame" aria-hidden="true"/></div>
      <p role="status" className="muted small">{ready ? 'Hold the complete donation QR inside the frame.' : 'Opening camera… Allow camera access if asked.'}</p>
    </div>}
    {!cameraAvailable && <p className="muted small">Direct camera access requires a supported browser and an HTTPS page. You can scan a saved QR photo or enter the code.</p>}
    {notice && <p className="success" role="status">{notice}</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}
