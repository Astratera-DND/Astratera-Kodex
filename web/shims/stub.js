/** Node modules the browser build never really uses (a local http server, zlib for zip export, the OS). */
module.exports = {
  createServer: () => ({ listen() {}, close(cb) { if (cb) cb(); }, address: () => ({ port: 0 }), on() {} }),
  tmpdir: () => "/tmp", homedir: () => "/", platform: () => "browser", hostname: () => "web",
  deflateRawSync() { throw new Error("Zip export is not available online"); }, deflateSync() { throw new Error("not available online"); },
  request() { throw new Error("not available online"); },
};
