'use strict';

const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path   = require('path');
const fs     = require('fs');
const os     = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

// ── Security: prevent renderer from navigating or opening new windows ────────
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-navigate', (e) => e.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

// ── Window ───────────────────────────────────────────────────────────────────
function createWindow() {
  const win = new BrowserWindow({
    width: 820,
    height: 720,
    minWidth: 640,
    minHeight: 580,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
    title: 'ServerEye GPO Tool',
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  if (app.isPackaged) win.setMenu(null);
}

app.whenReady().then(async () => {
  if (process.argv.includes('--elevated')) {
    createWindow();
    return;
  }

  // Full path to PowerShell — avoids PATH lookup issues in portable apps
  const psExe = path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'
  );

  const isAdmin = await new Promise(resolve => {
    const ps = spawn(psExe, ['-NoProfile', '-NonInteractive', '-Command',
      '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]' +
      '::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)']);
    let out = '';
    ps.stdout.on('data', d => { out += d.toString(); });
    ps.on('close', () => resolve(out.trim().toLowerCase() === 'true'));
    ps.on('error', () => resolve(true)); // can't check → assume admin, open window
  });

  if (!isAdmin) {
    // VBScript ShellExecute is the most reliable way to request UAC elevation on Windows
    const exePath = process.execPath.replace(/"/g, '""');
    const vbs =
      'Set sh = CreateObject("Shell.Application")\r\n' +
      `sh.ShellExecute "${exePath}", "--elevated", "", "runas", 1\r\n`;
    const vbsFile = path.join(os.tmpdir(),
      `se-uac-${crypto.randomBytes(4).toString('hex')}.vbs`);

    try {
      fs.writeFileSync(vbsFile, vbs, 'utf8');
      const ws = spawn(
        path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe'),
        [vbsFile],
        { detached: true, stdio: 'ignore' }
      );
      ws.unref();
      ws.on('error', () => createWindow()); // wscript failed → just open window
      setTimeout(() => { try { fs.unlinkSync(vbsFile); } catch {} }, 8000);
      app.quit();
    } catch {
      createWindow(); // any write/spawn failure → open window with status bar warning
    }
    return;
  }

  createWindow();
});
app.on('window-all-closed', () => app.quit());

// ── IPC: admin check ─────────────────────────────────────────────────────────
ipcMain.handle('check-admin', () => checkIsAdmin());

function checkIsAdmin() {
  return runPS(
    '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)'
  ).then(out => out.trim().toLowerCase() === 'true').catch(() => false);
}

// ── IPC: prerequisites check ─────────────────────────────────────────────────
ipcMain.handle('check-prerequisites', () =>
  runPS('try { Import-Module GroupPolicy -ErrorAction Stop; "OK" } catch { "MISSING: " + $_.Exception.Message }')
    .then(out => ({ ok: out.trim() === 'OK', message: out.trim() }))
    .catch(e  => ({ ok: false, message: e.message }))
);

// ── IPC: run setup ────────────────────────────────────────────────────────────
ipcMain.on('run-setup', async (event, params) => {
  const safeReply = (ch, data) => { if (!event.sender.isDestroyed()) event.reply(ch, data); };

  // Warn if not admin — GPO operations will likely fail without it
  const isAdmin = await checkIsAdmin();
  if (!isAdmin) {
    safeReply('setup-line', { type: 'error',
      text: '[FEHLER] Die Anwendung laeuft nicht als Administrator. ' +
            'Bitte per Rechtsklick > "Als Administrator ausfuehren" starten.' });
    safeReply('setup-done', { success: false });
    return;
  }

  const required = ['serverName', 'sharePath', 'customerID', 'parentGuid', 'apiKey', 'gpoName'];
  for (const f of required) {
    if (!params[f] || typeof params[f] !== 'string' || !params[f].trim()) {
      safeReply('setup-line', { type: 'error', text: `Pflichtfeld fehlt: ${f}` });
      safeReply('setup-done', { success: false });
      return;
    }
  }
  const guidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!guidRe.test(params.parentGuid)) {
    safeReply('setup-line', { type: 'error', text: 'Ungültiges GUID-Format für ParentGuid.' });
    safeReply('setup-done', { success: false });
    return;
  }

  const win = BrowserWindow.fromWebContents(event.sender);
  runSetupJob(params,
    (d) => safeReply('setup-line', d),
    (d) => safeReply('setup-done', d),
    win
  );
});

// ── Helper: run a single PowerShell command and capture stdout ───────────────
function runPS(cmd) {
  return new Promise((resolve, reject) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd]);
    let out = '';
    ps.stdout.on('data', d => { out += d.toString(); });
    ps.on('close', code => (code === 0 ? resolve(out) : reject(new Error(`exit ${code}`))));
    ps.on('error', reject);
  });
}

// ── Core: run one PowerShell setup job; callbacks receive { type, text } ─────
function runSetupJob(params, onLine, onDone, win) {
  return new Promise(resolve => {
    const scriptTemplate = fs.readFileSync(path.join(__dirname, 'setup.ps1'), 'utf8');
    const tmpFile = path.join(os.tmpdir(), `se-${crypto.randomBytes(8).toString('hex')}.ps1`);
    try {
      fs.writeFileSync(tmpFile, scriptTemplate, { encoding: 'utf8', mode: 0o600 });
    } catch (err) {
      onLine({ type: 'error', text: `Temp-Datei Fehler: ${err.message}` });
      onDone({ success: false });
      return resolve(false);
    }

    const env = {
      ...process.env,
      SE_SERVER_NAME: params.serverName.trim(),
      SE_SHARE_PATH:  params.sharePath.trim(),
      SE_CUSTOMER_ID: params.customerID.trim(),
      SE_PARENT_GUID: params.parentGuid.trim(),
      SE_API_KEY:     params.apiKey.trim(),
      SE_GPO_NAME:    params.gpoName.trim(),
    };

    const ps = spawn('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmpFile],
      { env }
    );

    const cleanup = () => {
      try { fs.unlinkSync(tmpFile); } catch {}
      for (const k of Object.keys(env)) { if (k.startsWith('SE_')) env[k] = ''; }
    };

    win?.once('closed', () => ps.kill());

    ps.stdout.on('data', (data) => {
      data.toString().split(/\r?\n/).filter(l => l.trim()).forEach(line => {
        let type = 'info';
        if (line.startsWith('[STEP]'))   type = 'step';
        if (line.startsWith('[DONE]'))   type = 'success';
        if (line.startsWith('[FERTIG]')) type = 'done';
        onLine({ type, text: line });
      });
    });
    ps.stderr.on('data', (data) => {
      data.toString().split(/\r?\n/).filter(l => l.trim()).forEach(line => {
        onLine({ type: 'error', text: line });
      });
    });
    ps.on('close', (code) => {
      cleanup();
      onDone({ success: code === 0, exitCode: code });
      resolve(code === 0);
    });
    ps.on('error', (err) => {
      cleanup();
      onLine({ type: 'error', text: `Prozessfehler: ${err.message}` });
      onDone({ success: false });
      resolve(false);
    });
  });
}
