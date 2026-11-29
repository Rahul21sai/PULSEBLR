import assets from './printed-card-assets.json';

interface NativeReader {
  detect(image: HTMLCanvasElement): Promise<Array<{ rawValue: string }>>;
}

async function nativeText(canvas: HTMLCanvasElement): Promise<string> {
  const { TextDetector } = window as Window & {
    TextDetector?: { new (): NativeReader; create?(): Promise<NativeReader> };
  };
  if (!TextDetector) return '';
  // Some experimental implementations expose the interface but never settle a detection.
  let timeout: number | undefined;
  try {
    const detect = async () => {
      const reader = TextDetector.create ? await TextDetector.create() : new TextDetector();
      return (await reader.detect(canvas)).map(block => block.rawValue).join('\n').trim();
    };
    return await Promise.race([
      detect(),
      new Promise<string>(resolve => { timeout = window.setTimeout(() => resolve(''), 2500); }),
    ]);
  } catch {
    return ''; // Some browsers expose the API without a functioning device recognizer.
  } finally {
    window.clearTimeout(timeout);
  }
}

function recognizeEnglish(photo: Blob, signal: AbortSignal, progress: (value: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) throw new Error('cancelled');
    const worker = new Worker('/' + assets.directory + '/reader.js');
    const stop = () => { worker.terminate(); signal.removeEventListener('abort', cancel); };
    const cancel = () => { stop(); reject(new Error('cancelled')); };
    signal.addEventListener('abort', cancel, { once: true });
    const fail = () => { stop(); reject(new Error('recognition failed')); };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.onmessage = ({ data }) => {
      if (data.kind === 'progress') { progress(data.progress); return; }
      if (data.kind !== 'text' || typeof data.text !== 'string') { fail(); return; }
      stop();
      resolve(data.text.trim());
    };
    worker.postMessage(photo);
  });
}

export async function readCardPhoto(file: File, signal: AbortSignal, progress: (value: number) => void): Promise<string> {
  const img = new Image();
  const url = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  try {
    img.src = url;
    await img.decode();
    if (signal.aborted) throw new Error('cancelled');
    const scale = Math.min(1, 2200 / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to prepare photo');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const native = await nativeText(canvas);
    if (signal.aborted) throw new Error('cancelled');
    if (native) return native;
    const photo = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Unable to prepare photo')), 'image/png'));
    return await recognizeEnglish(photo, signal, progress);
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 1;
  }
}
