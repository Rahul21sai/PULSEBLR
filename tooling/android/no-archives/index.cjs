'use strict';

// PulseBLR provisions its JDK and SDK before generation. Bubblewrap loads both
// extractors even for "update". Refuse any attempt to bootstrap a toolchain.
function disabled() {
  return new Error('Bubblewrap archive extraction is disabled. Provision the Android SDK and JDK first.');
}

// Bubblewrap 1.25 calls promisify(extractZip) at import time.
module.exports = function extractZip(_archive, _options, callback) {
  if (typeof callback !== 'function') throw disabled();
  callback(disabled());
};

module.exports.x = async function extractTar() {
  throw disabled();
};
