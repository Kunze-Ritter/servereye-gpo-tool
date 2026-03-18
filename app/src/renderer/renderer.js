'use strict';

const api = window.electronAPI;

// ── State ─────────────────────────────────────────────────────────────────────
let pwVisible = false;
let unsubLine = null;
let unsubDone = null;

// ── Init ──────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  bindButtons();
  bindInputListeners();
  await runSystemChecks();
});

// ── System checks ─────────────────────────────────────────────────────────────
async function runSystemChecks() {
  const [isAdmin, prereq] = await Promise.all([
    api.checkAdmin(),
    api.checkPrerequisites(),
  ]);

  if (!isAdmin) {
    showStatusBar('warning',
      '⚠ Nicht als Administrator gestartet. Die Einrichtung benötigt erhöhte Rechte. ' +
      'Starte die Anwendung erneut als Administrator.');
  } else if (!prereq.ok) {
    showStatusBar('error',
      `✗ GroupPolicy-Modul nicht gefunden. Bitte RSAT installieren. (${prereq.message})`);
  }
}

function showStatusBar(type, msg) {
  const bar = document.getElementById('status-bar');
  bar.className = `status-bar ${type}`;
  document.getElementById('status-bar-msg').textContent = msg;
}

// ── Button bindings ───────────────────────────────────────────────────────────
function bindButtons() {
  // Step 1
  document.getElementById('btn-step1-next').addEventListener('click', () => gotoStep(2));

  // Step 2
  document.getElementById('btn-step2-back').addEventListener('click', () => gotoStep(1));
  document.getElementById('btn-step2-next').addEventListener('click', () => gotoStep(3));
  document.getElementById('pw-toggle-btn').addEventListener('click', togglePassword);

  // Step 3
  document.getElementById('btn-step3-back').addEventListener('click', () => gotoStep(2));
  document.getElementById('btn-step3-next').addEventListener('click', () => gotoStep(4));

  // Step 4
  document.getElementById('btn-step4-back').addEventListener('click', () => {
    showTab('summary');
    gotoStep(3);
  });
  document.getElementById('btn-step4-run').addEventListener('click', startExecution);
  document.getElementById('tab-btn-summary').addEventListener('click', () => showTab('summary'));
  document.getElementById('tab-btn-preview').addEventListener('click', () => {
    buildScriptPreview();
    showTab('preview');
  });
  document.getElementById('copy-script-btn').addEventListener('click', copyScript);
  document.getElementById('btn-preview-back').addEventListener('click', () => showTab('summary'));

  // Step 5
  document.getElementById('btn-close').addEventListener('click',   () => window.close());
  document.getElementById('btn-restart').addEventListener('click', restartApp);
}

// ── Input auto-fill & listeners ───────────────────────────────────────────────
function bindInputListeners() {
  const serverNameEl = document.getElementById('serverName');
  const sharePathEl  = document.getElementById('sharePath');

  serverNameEl.addEventListener('input', () => {
    clearError('serverName');
    if (!sharePathEl.dataset.manual) {
      sharePathEl.value = serverNameEl.value.trim()
        ? `\\\\${serverNameEl.value.trim()}\\se_install`
        : '';
    }
  });

  sharePathEl.addEventListener('input', () => {
    sharePathEl.dataset.manual = sharePathEl.value ? '1' : '';
  });

  ['customerID', 'apiKey'].forEach(id => {
    document.getElementById(id).addEventListener('input', () => clearError(id));
  });

  bindGuidMask();
}

// ── GUID input mask: auto-inserts dashes, allows only hex chars ───────────────
function bindGuidMask() {
  const el = document.getElementById('parentGuid');

  // Block non-hex keystrokes (allow control keys)
  el.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey) return;
    if (['Backspace','Delete','Tab','Escape','Enter','ArrowLeft','ArrowRight',
         'ArrowUp','ArrowDown','Home','End'].includes(e.key)) return;
    if (!/^[0-9a-fA-F]$/.test(e.key)) e.preventDefault();
  });

  el.addEventListener('input', () => {
    const selStart = el.selectionStart;
    const raw      = el.value;

    // Count hex chars before the cursor in the raw (pre-format) value
    const hexBefore = raw.slice(0, selStart).replace(/[^0-9a-fA-F]/g, '').length;

    // Rebuild formatted value from pure hex, max 32 chars
    const hex = raw.replace(/[^0-9a-fA-F]/g, '').slice(0, 32);
    const seg = [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16),
                 hex.slice(16,20), hex.slice(20,32)];
    const formatted = seg.filter(s => s.length > 0).join('-');
    el.value = formatted;

    // Restore cursor: walk formatted string, count hex chars until hexBefore
    let hexCount = 0, newPos = formatted.length;
    for (let i = 0; i < formatted.length; i++) {
      if (/[0-9a-fA-F]/.test(formatted[i])) hexCount++;
      if (hexCount === hexBefore) { newPos = i + 1; break; }
    }
    el.setSelectionRange(newPos, newPos);
    clearError('parentGuid');
  });

  el.addEventListener('paste', (e) => {
    e.preventDefault();
    const pasted = (e.clipboardData || window.clipboardData).getData('text');
    const hex = pasted.replace(/[^0-9a-fA-F]/g, '').slice(0, 32);
    const seg = [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16),
                 hex.slice(16,20), hex.slice(20,32)];
    el.value = seg.filter(s => s.length > 0).join('-');
    el.setSelectionRange(el.value.length, el.value.length);
    clearError('parentGuid');
  });
}

// ── Step navigation ───────────────────────────────────────────────────────────
function gotoStep(n) {
  if (!validateStep(n)) return;
  if (n === 4) buildSummary();
  updateStepBar(n);

  for (let i = 1; i <= 4; i++) {
    document.getElementById(`step${i}`).style.display = (i === n) ? 'block' : 'none';
  }
}

function validateStep(targetStep) {
  if (targetStep <= 1) return true;

  // Validate step 1 before going to step 2+
  if (targetStep >= 2) {
    const sn = document.getElementById('serverName').value.trim();
    if (!sn) { setError('serverName', 'Bitte einen Servernamen eingeben.'); return false; }
    clearError('serverName');
    const sp = document.getElementById('sharePath');
    if (!sp.value.trim()) sp.value = `\\\\${sn}\\se_install`;
  }

  if (targetStep >= 3) {
    let ok = true;
    if (!document.getElementById('customerID').value.trim()) {
      setError('customerID', 'Dieses Feld ist erforderlich.'); ok = false;
    } else clearError('customerID');

    const pgVal = document.getElementById('parentGuid').value.trim();
    if (!pgVal) {
      setError('parentGuid', 'Dieses Feld ist erforderlich.'); ok = false;
    } else {
      const guidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!guidRe.test(pgVal)) {
        setError('parentGuid', 'Kein gültiges GUID-Format (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx).');
        ok = false;
      } else clearError('parentGuid');
    }

    if (!document.getElementById('apiKey').value.trim()) {
      setError('apiKey', 'Dieses Feld ist erforderlich.'); ok = false;
    } else clearError('apiKey');

    if (!ok) return false;
  }

  return true;
}

function updateStepBar(current) {
  for (let i = 1; i <= 4; i++) {
    const num   = document.getElementById(`sn${i}`);
    const label = document.getElementById(`sl${i}`);
    if (i < current) {
      num.className = 'se-step-num done'; num.textContent = '✓';
      label.className = 'se-step-label';
    } else if (i === current) {
      num.className = 'se-step-num active'; num.textContent = String(i);
      label.className = 'se-step-label active';
    } else {
      num.className = 'se-step-num'; num.textContent = String(i);
      label.className = 'se-step-label';
    }
  }
}

// ── Summary ───────────────────────────────────────────────────────────────────
function getValues() {
  const sn = document.getElementById('serverName').value.trim();
  return {
    serverName: sn,
    sharePath:  document.getElementById('sharePath').value.trim() || `\\\\${sn}\\se_install`,
    customerID: document.getElementById('customerID').value.trim(),
    parentGuid: document.getElementById('parentGuid').value.trim(),
    apiKey:     document.getElementById('apiKey').value.trim(),
    gpoName:    document.getElementById('gpoName').value.trim() || 'SERVER-EYE Sensorhub Deployment',
  };
}

function buildSummary() {
  const v      = getValues();
  const masked = v.apiKey.length > 8
    ? v.apiKey.substring(0, 4) + '••••' + v.apiKey.slice(-4)
    : '••••••••';

  const rows = [
    ['Servername',  v.serverName],
    ['Share-Pfad',  v.sharePath],
    ['CustomerID',  v.customerID],
    ['ParentGuid',  v.parentGuid],
    ['API-Key',     masked],
    ['GPO-Name',    v.gpoName],
  ];

  document.getElementById('summary-rows').innerHTML = rows
    .map(([k, val]) =>
      `<div class="summary-row">
         <span class="summary-key">${esc(k)}</span>
         <span class="summary-val">${esc(val)}</span>
       </div>`)
    .join('');
}

function buildScriptPreview() {
  const v = getValues();
  const preview =
`# ServerEye GPO Setup — Vorschau des ausgeführten Skripts
# Hinweis: Zugangsdaten werden über Umgebungsvariablen übergeben,
# nicht als Kommandozeilenargumente oder im Skript-Code gespeichert.

$ServerName = "${v.serverName}"
$SharePath  = "${v.sharePath}"
$CustomerID = "${v.customerID}"
$ParentGuid = "${v.parentGuid}"
$ApiKey     = "••••••••"         # wird sicher übergeben
$GpoName    = "${v.gpoName}"

# Das vollständige Skript befindet sich in:
#   [App-Verzeichnis]\\resources\\app\\src\\setup.ps1`;

  document.getElementById('script-preview').textContent = preview;
}

// ── Tab switching (step 4) ────────────────────────────────────────────────────
function showTab(name) {
  const isSummary = name === 'summary';
  document.getElementById('tab-summary').style.display  = isSummary ? 'block' : 'none';
  document.getElementById('tab-preview').style.display  = isSummary ? 'none' : 'block';
  document.getElementById('tab-btn-summary').className  = isSummary ? 'tab active' : 'tab';
  document.getElementById('tab-btn-preview').className  = isSummary ? 'tab' : 'tab active';
}

// ── Execution ─────────────────────────────────────────────────────────────────
function startExecution() {
  const params = getValues();

  // Transition to execution view
  document.getElementById('steps-bar').style.display = 'none';
  for (let i = 1; i <= 4; i++) {
    document.getElementById(`step${i}`).style.display = 'none';
  }
  document.getElementById('step5').style.display = 'block';

  const logEl     = document.getElementById('exec-log');
  const resultEl  = document.getElementById('exec-result');
  const doneEl    = document.getElementById('exec-done-btns');
  const spinnerEl = document.getElementById('exec-spinner');
  const titleEl   = document.getElementById('exec-title');
  const subEl     = document.getElementById('exec-sub');

  logEl.textContent = '';

  // Subscribe to progress events
  unsubLine = api.onSetupLine((data) => {
    const span = document.createElement('span');
    span.className = `log-line ${data.type}`;
    span.textContent = data.text + '\n';
    logEl.appendChild(span);
    logEl.scrollTop = logEl.scrollHeight;
  });

  unsubDone = api.onSetupDone((data) => {
    // Clean up subscriptions
    if (unsubLine) { unsubLine(); unsubLine = null; }
    if (unsubDone) { unsubDone(); unsubDone = null; }

    spinnerEl.classList.add('hidden');

    if (data.success) {
      titleEl.textContent = '✓ Einrichtung abgeschlossen';
      subEl.textContent = '';
      resultEl.className = 'success-box';
      resultEl.innerHTML =
        '<strong>GPO erfolgreich eingerichtet!</strong><br>' +
        'Bitte verknüpfe die GPO jetzt manuell in der Gruppenrichtlinienverwaltung ' +
        'mit der Ziel-OU, deren Computer den ServerEye Sensorhub erhalten sollen.';
    } else {
      titleEl.textContent = '✗ Fehler bei der Einrichtung';
      subEl.textContent = '';
      resultEl.className = 'error-box';
      resultEl.innerHTML =
        `<strong>Die Einrichtung ist fehlgeschlagen</strong> (Exit-Code: ${data.exitCode ?? '–'}).<br>` +
        'Prüfe die Ausgabe oben auf Fehlermeldungen.';
    }

    resultEl.style.display = 'block';
    doneEl.style.display    = 'flex';
  });

  // Fire
  api.runSetup(params);
}

// ── Restart ───────────────────────────────────────────────────────────────────
function restartApp() {
  // Clean up any stale subscriptions
  if (unsubLine) { unsubLine(); unsubLine = null; }
  if (unsubDone) { unsubDone(); unsubDone = null; }

  // Reset to step 1
  document.getElementById('steps-bar').style.display = 'flex';
  document.getElementById('step5').style.display = 'none';
  document.getElementById('exec-spinner').classList.remove('hidden');
  document.getElementById('exec-done-btns').style.display = 'none';
  document.getElementById('exec-result').style.display    = 'none';
  document.getElementById('exec-log').textContent = '';

  updateStepBar(1);
  for (let i = 1; i <= 4; i++) {
    document.getElementById(`step${i}`).style.display = (i === 1) ? 'block' : 'none';
  }

  // Reset form fields
  ['serverName','sharePath','customerID','parentGuid','apiKey'].forEach(id => {
    document.getElementById(id).value = '';
  });
  document.getElementById('gpoName').value = 'SERVER-EYE Sensorhub Deployment';
  document.getElementById('sharePath').removeAttribute('data-manual');
}

// ── Password toggle ───────────────────────────────────────────────────────────
function togglePassword() {
  pwVisible = !pwVisible;
  const field = document.getElementById('apiKey');
  const btn   = document.getElementById('pw-toggle-btn');
  field.type  = pwVisible ? 'text' : 'password';
  btn.textContent = pwVisible ? 'Verbergen' : 'Anzeigen';
}

// ── Script copy ───────────────────────────────────────────────────────────────
function copyScript() {
  const text = document.getElementById('script-preview').textContent;
  navigator.clipboard.writeText(text).then(() => {
    const btn = document.getElementById('copy-script-btn');
    btn.textContent = '✓ Kopiert';
    setTimeout(() => { btn.textContent = 'Kopieren'; }, 2000);
  });
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function setError(id, msg)  {
  document.getElementById(`err-${id}`).textContent = msg;
  document.getElementById(id).classList.add('invalid');
}
function clearError(id) {
  document.getElementById(`err-${id}`).textContent = '';
  document.getElementById(id).classList.remove('invalid');
}

/** Minimal HTML escape for untrusted text in innerHTML */
function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

