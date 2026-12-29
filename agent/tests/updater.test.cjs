const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { checkAtStartup } = require('../updater.cjs');

function scenario(overrides = {}) {
  const calls = [];
  const updater = new EventEmitter();
  const token = { cancel: () => calls.push('cancel') };
  updater.checkForUpdates = async () => {
    calls.push('check');
    return { isUpdateAvailable: true, updateInfo: { version: '4.3.3' }, cancellationToken: token };
  };
  updater.downloadUpdate = async received => {
    assert.equal(received, token);
    calls.push('download');
    updater.emit('download-progress', { percent: 25 });
    return ['HudsonSetup-4.3.3.exe'];
  };
  updater.quitAndInstall = (silent, restart) => {
    assert.equal(silent, true); assert.equal(restart, true);
    calls.push('install');
  };
  const dialog = {
    showMessageBox: async () => { calls.push('prompt'); return { response: 0 }; },
    showErrorBox: () => calls.push('error')
  };
  const args = {
    app: { isPackaged: true }, platform: 'win32', updater, dialog,
    log: { warn() {} }, checkTimeout: 20, downloadTimeout: 20,
    makeProgress: () => ({ setProgress: n => calls.push(n), close: () => calls.push('close') }),
    ...overrides
  };
  return { calls, updater, dialog, args, run: () => checkAtStartup(args) };
}

test('development and non-Windows continue without contacting update feed', async () => {
  for (const overrides of [{ app: { isPackaged: false } }, { platform: 'linux' }]) {
    const s = scenario(overrides); assert.equal(await s.run(), false); assert.deepEqual(s.calls, []);
  }
});
test('up-to-date starts without a prompt', async () => {
  const s = scenario();
  s.updater.checkForUpdates = async () => ({ isUpdateAvailable: false, updateInfo: { version: '4.3.2' } });
  assert.equal(await s.run(), false); assert.deepEqual(s.calls, []);
});
test('missing or failed update server is nonblocking', async () => {
  const s = scenario(); s.updater.checkForUpdates = async () => { throw Error('404'); };
  assert.equal(await s.run(), false); assert.deepEqual(s.calls, []);
});
test('slow update check times out and starts current version', async () => {
  const s = scenario(); s.updater.checkForUpdates = () => new Promise(() => {});
  assert.equal(await s.run(), false); assert.deepEqual(s.calls, []);
});
test('prereleases rejected, invalid update info ignored', async () => {
  const s = scenario(); s.updater.checkForUpdates = async () => ({ isUpdateAvailable: true, updateInfo: { version: '4.3.3-beta.1' } });
  assert.equal(await s.run(), false); assert.deepEqual(s.calls, []);
  assert.equal(s.updater.allowPrerelease, false); assert.equal(s.updater.allowDowngrade, false);
});
test('decline lets Agent start, never downloads or installs', async () => {
  const s = scenario(); s.dialog.showMessageBox = async () => ({ response: 1 });
  assert.equal(await s.run(), false); assert.deepEqual(s.calls, ['check']);
});
test('accept downloads then initiates update before operational startup', async () => {
  const s = scenario();
  assert.equal(await s.run(), true);
  assert.deepEqual(s.calls, ['check', 'prompt', 'download', 25, 'close', 'install']);
  assert.equal(s.updater.autoInstallOnAppQuit, false);
  assert.equal(s.updater.autoDownload, false);
  assert.equal(s.updater.disableWebInstaller, true);
});
test('download failure keeps current app usable, no install', async () => {
  const s = scenario(); s.updater.downloadUpdate = async () => { throw Error('network'); };
  assert.equal(await s.run(), false); assert.deepEqual(s.calls, ['check', 'prompt', 'error', 'close']);
});
test('cancel stops download and never installs', async () => {
  const s = scenario(); s.updater.downloadUpdate = () => new Promise(() => {});
  s.args.makeProgress = cancel => { setImmediate(cancel); return { setProgress() {}, close: () => s.calls.push('close') }; };
  assert.equal(await s.run(), false); assert.deepEqual(s.calls, ['check', 'prompt', 'cancel', 'close']);
});
test('download deadline cancels stalled download', async () => {
  const s = scenario(); s.updater.downloadUpdate = () => new Promise(() => {});
  assert.equal(await s.run(), false); assert.deepEqual(s.calls, ['check', 'prompt', 'cancel', 'error', 'close']);
});
test('empty download result never installs', async () => {
  const s = scenario(); s.updater.downloadUpdate = async () => [];
  assert.equal(await s.run(), false); assert.deepEqual(s.calls, ['check', 'prompt', 'error', 'close']);
});
test('install startup failure opens old version', async () => {
  const s = scenario(); s.updater.quitAndInstall = () => s.updater.emit('error', new Error('install refused'));
  assert.equal(await s.run(), false);
  assert.deepEqual(s.calls, ['check', 'prompt', 'download', 25, 'close', 'error']);
});
