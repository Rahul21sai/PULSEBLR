'use strict';

// All four image inputs in android-verify.ts are PNG. Recognize the signature
// and 13-byte IHDR header only. Jimp's PNG decoder checks the actual contents.
const header = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

exports.fromBuffer = async function fromBuffer(bytes) {
  if (Buffer.isBuffer(bytes) && bytes.length >= 33 && bytes.subarray(0, header.length).equals(header)) {
    return { ext: 'png', mime: 'image/png' };
  }
  // Jimp falls back to the filename when detection returns undefined. Give it
  // an unsupported MIME type so it refuses the input through its error callback.
  return { mime: 'application/octet-stream' };
};
