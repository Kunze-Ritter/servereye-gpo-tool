#Requires -RunAsAdministrator

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

# ── Credentials come from the Electron main process via environment variables.
# They are NEVER written to this script file on disk.
$ServerName = $env:SE_SERVER_NAME
$SharePath  = $env:SE_SHARE_PATH
$CustomerID = $env:SE_CUSTOMER_ID
$ParentGuid = $env:SE_PARENT_GUID
$ApiKey     = $env:SE_API_KEY
$GpoName    = $env:SE_GPO_NAME

# Server-side validation (belt-and-suspenders; renderer already validated)
if (-not ($ParentGuid -match '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) {
    throw "Ungültiges GUID-Format: $ParentGuid"
}

Import-Module GroupPolicy -ErrorAction Stop

# ── 1. Lokaler Ordner ────────────────────────────────────────────────────────
Write-Host '[STEP] Erstelle Ordner C:\se_install ...'
$installPath = 'C:\se_install'
if (!(Test-Path $installPath)) {
    New-Item -Path $installPath -ItemType Directory -Force | Out-Null
    Write-Host '[DONE] Ordner angelegt.'
} else {
    Write-Host '[DONE] Ordner existiert bereits.'
}

# ── 2. NTFS-Berechtigungen ───────────────────────────────────────────────────
Write-Host '[STEP] Setze NTFS-Berechtigungen (Domänen-Computer: Vollzugriff) ...'
$acl  = Get-Acl $installPath
$rule = New-Object System.Security.AccessControl.FileSystemAccessRule(
    'Domänen-Computer', 'FullControl',
    'ContainerInherit,ObjectInherit', 'None', 'Allow')
$acl.SetAccessRule($rule)
Set-Acl $installPath $acl
Write-Host '[DONE] Berechtigungen gesetzt.'

# ── 3. SMB-Freigabe ──────────────────────────────────────────────────────────
Write-Host "[STEP] Prüfe/erstelle SMB-Freigabe 'se_install' ..."
if (-not (Get-SmbShare -Name 'se_install' -ErrorAction SilentlyContinue)) {
    New-SmbShare -Name 'se_install' -Path $installPath `
        -FullAccess 'NT AUTHORITY\SYSTEM' `
        -ReadAccess 'Everyone' | Out-Null
    Write-Host '[DONE] SMB-Freigabe erstellt.'
} else {
    Write-Host '[DONE] SMB-Freigabe existiert bereits.'
}

# ── 4. Deploy-Skript herunterladen ───────────────────────────────────────────
Write-Host '[STEP] Lade Deploy-ServerEye.ps1 herunter ...'
$deployDest = Join-Path $installPath 'Deploy-ServerEye.ps1'
if (!(Test-Path $deployDest)) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest `
        -Uri 'https://cloud.server-eye.de/s/mHpaXx7rJzJdKtn/download?path=/se-installer-cli&files=Deploy-ServerEye.ps1' `
        -OutFile $deployDest `
        -UseBasicParsing
    Write-Host '[DONE] Skript heruntergeladen.'
} else {
    Write-Host '[DONE] Skript bereits vorhanden.'
}

# ── 5. GPO erstellen/wiederverwenden ─────────────────────────────────────────
Write-Host "[STEP] Erstelle/prüfe GPO '$GpoName' ..."
$gpo = Get-GPO -Name $GpoName -ErrorAction SilentlyContinue
if (-not $gpo) {
    $gpo = New-GPO -Name $GpoName
    Write-Host "[DONE] GPO erstellt (ID: $($gpo.Id))."
} else {
    Write-Host "[DONE] GPO '$GpoName' gefunden (ID: $($gpo.Id))."
}

# ── 6. Scheduled Task als GPP-XML ────────────────────────────────────────────
Write-Host '[STEP] Schreibe geplante Aufgabe (GPP) in GPO ...'

$taskArgs = "-NoProfile -NoLogo -NonInteractive -ExecutionPolicy Bypass -Command " +
    "`"\\$ServerName\se_install\Deploy-ServerEye.ps1" +
    " -Deploy Sensorhub" +
    " -CustomerID '$CustomerID'" +
    " -ParentGuid '$ParentGuid'" +
    " -ApiKey '$ApiKey'" +
    " -Silent`""

# XML-encode the argument string so special chars don't break the task XML
$taskArgsXml = [System.Security.SecurityElement]::Escape($taskArgs)

$taskXml = @"
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Author>ServerEye GPO Setup</Author></RegistrationInfo>
  <Triggers><BootTrigger><Enabled>true</Enabled></BootTrigger></Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>S-1-5-18</UserId>
      <RunLevel>HighestAvailable</RunLevel>
      <LogonType>ServiceAccount</LogonType>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <ExecutionTimeLimit>PT2H</ExecutionTimeLimit>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe</Command>
      <Arguments>$taskArgsXml</Arguments>
      <WorkingDirectory>C:\</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"@

$gpoGuid   = $gpo.Id
$sysvolDir = "\\$env:USERDNSDOMAIN\SYSVOL\$env:USERDNSDOMAIN\Policies\{$gpoGuid}\Machine\Preferences\ControlPanelSettings\ScheduledTasks"
if (!(Test-Path $sysvolDir)) {
    New-Item -Path $sysvolDir -ItemType Directory -Force | Out-Null
}
$taskXml | Out-File -FilePath (Join-Path $sysvolDir 'ScheduledTasks.xml') -Encoding UTF8 -Force

Write-Host '[DONE] Geplante Aufgabe in GPO geschrieben.'
Write-Host ''
Write-Host "[FERTIG] GPO '$GpoName' wurde erfolgreich eingerichtet."
Write-Host '[FERTIG] Bitte die GPO jetzt manuell mit der Ziel-OU verknüpfen.'
