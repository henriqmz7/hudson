const CHECK_TIMEOUT = 8000;
const DOWNLOAD_TIMEOUT = 15 * 60 * 1000;

function deadline(promise, ms, onTimeout = () => {}) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        onTimeout();
        reject(new Error('Tempo limite da atualização'));
      }, ms);
    })
  ]).finally(() => clearTimeout(timer));
}

function downloadWindow(BrowserWindow, onCancel) {
  const win = new BrowserWindow({
    width: 440, height: 180, resizable: false, maximizable: false,
    title: 'Atualizando Hudson Agent', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  const html = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><body style="font:16px Segoe UI,sans-serif;padding:18px"><strong>Baixando a atualização do Hudson…</strong><p>Você pode fechar esta janela para continuar na versão atual.</p><progress style="width:100%" max="100"></progress></body>';
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {});
  win.setProgressBar(2);
  let closing = false;
  win.on('close', () => { if (!closing) onCancel(); });
  return {
    setProgress(percent) {
      if (win.isDestroyed() || !Number.isFinite(percent)) return;
      const value = Math.max(0, Math.min(100, percent));
      win.setProgressBar(value / 100);
      // Only a clamped numeric progress value reaches the local document.
      win.webContents.executeJavaScript('document.querySelector("progress").value=' + value).catch(() => {});
    },
    close() {
      closing = true;
      if (!win.isDestroyed()) { win.setProgressBar(-1); win.destroy(); }
    }
  };
}

// Runs only before index.cjs starts the operational browser/queues.
async function checkAtStartup({
  app, dialog, BrowserWindow, updater,
  platform = process.platform, log = console,
  checkTimeout = CHECK_TIMEOUT, downloadTimeout = DOWNLOAD_TIMEOUT,
  makeProgress = cancel => downloadWindow(BrowserWindow, cancel)
}) {
  if (!app.isPackaged || platform !== 'win32') return false;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.disableWebInstaller = true;
  const logError = error => log.warn('Hudson: atualização indisponível:', error.message);
  updater.on('error', logError);
  let result;
  try {
    result = await deadline(updater.checkForUpdates(), checkTimeout);
  } catch (error) {
    logError(error);
    return false;
  }
  if (!result?.isUpdateAvailable || !result.updateInfo?.version) return false;
  const version = result.updateInfo.version;
  // Do not display arbitrary release notes or URLs from a remote manifest.
  if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
  const answer = await dialog.showMessageBox({
    type: 'info', title: 'Hudson Agent', message: 'Atualização ' + version + ' disponível.',
    detail: 'A atualização será baixada antes de abrir o Hudson. Você pode continuar na versão atual se precisar trabalhar agora.',
    buttons: ['Atualizar agora', 'Continuar sem atualizar'], defaultId: 0, cancelId: 1, noLink: true
  });
  if (answer.response !== 0) return false;

  let progress;
  let cancelDownload;
  let userCancelled = false;
  const cancelled = new Promise((_, reject) => {
    cancelDownload = () => {
      userCancelled = true;
      result.cancellationToken?.cancel();
      reject(new Error('Atualização cancelada'));
    };
  });
  const showProgress = event => progress?.setProgress(event.percent);
  try {
    progress = makeProgress(cancelDownload);
    updater.on('download-progress', showProgress);
    const downloaded = await deadline(
      Promise.race([updater.downloadUpdate(result.cancellationToken), cancelled]),
      downloadTimeout, () => result.cancellationToken?.cancel()
    );
    if (!Array.isArray(downloaded) || downloaded.length === 0) throw new Error('Instalador não encontrado');
  } catch (error) {
    logError(error);
    if (!userCancelled) {
      dialog.showErrorBox('Hudson Agent', 'Não foi possível baixar a atualização. O Hudson abrirá na versão atual.');
    }
    return false;
  } finally {
    updater.removeListener('download-progress', showProgress);
    progress?.close();
  }
  let installFailed = false;
  const onInstallError = () => { installFailed = true; };
  updater.once('error', onInstallError);
  try {
    updater.quitAndInstall(true, true);
    if (installFailed) dialog.showErrorBox('Hudson Agent', 'Não foi possível instalar a atualização. O Hudson abrirá na versão atual.');
    return !installFailed;
  } catch (error) {
    logError(error);
    dialog.showErrorBox('Hudson Agent', 'Não foi possível instalar a atualização. O Hudson abrirá na versão atual.');
    return false;
  } finally {
    updater.removeListener('error', onInstallError);
  }
}

module.exports = { checkAtStartup };
