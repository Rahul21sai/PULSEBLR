/* global importScripts, Tesseract */
// A worker per photo gives the page a cancellation handle during cold start as well as recognition.
// Terminating it also stops the nested recognition worker. Only library/model assets are fetched.
importScripts('./tesseract.min.js');
self.onmessage = async ({ data: photo }) => {
  try {
    const base = new URL('.', self.location.href).href;
    const worker = await Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
      workerPath: base + 'worker.min.js',
      corePath: base,
      langPath: base,
      cachePath: 'pulseblr-card-en-v1',
      workerBlobURL: false,
      logger({ status, progress }) {
        if (status === 'recognizing text') self.postMessage({ kind: 'progress', progress });
      },
      errorHandler() { self.postMessage({ kind: 'error' }); },
    });
    const result = await worker.recognize(photo);
    self.postMessage({ kind: 'text', text: result.data.text });
  } catch {
    self.postMessage({ kind: 'error' });
  }
};
