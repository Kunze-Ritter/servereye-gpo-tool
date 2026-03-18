<#
    Setup-SERVER-EYE-GPO-FullAuto-NoLink.ps1
    - Interaktive Abfrage der ServerEye-Daten
    - Einrichtung C:\se_install + SMB-Share
    - Download Deploy-ServerEye.ps1
    - Anlegen einer GPO mit geplanter Aufgabe (Computer)
    - OU-Verknüpfung MUSS anschließend manuell erfolgen
    Voraussetzung: RSAT / GroupPolicy-Modul auf dem ausführenden System
#>

Import-Module GroupPolicy -ErrorAction Stop

Write-Host "========================================================="
Write-Host " Vollautomatisches Setup für ServerEye GPO (ohne OU-Link)"
Write-Host "========================================================="
Write-Host ""

# Eingaben abfragen
$ServerName = Read-Host "Gib den Servernamen ein, auf dem die Freigabe 'se_install' liegen soll (z.B. SRV-FILES)"
if ([string]::IsNullOrWhiteSpace($ServerName)) { Write-Host "Abgebrochen: Kein Servername."; exit 1 }

$SharePathDefault = "\\$ServerName\se_install"
$SharePath = Read-Host "UNC-Pfad zur Freigabe (Enter für Standard: $SharePathDefault)"
if ([string]::IsNullOrWhiteSpace($SharePath)) { $SharePath = $SharePathDefault }

$CustomerID = Read-Host "ServerEye Kundennummer (CustomerID) aus dem OCC"
$ParentGuid = Read-Host "GUID des OCC-Connectors (ParentGuid)"
$ApiKey     = Read-Host "ServerEye API-Key"

$GpoNameDefault = "SERVER-EYE Sensorhub Deployment"
$GpoName = Read-Host "Name der GPO (Enter für Standard: $GpoNameDefault)"
if ([string]::IsNullOrWhiteSpace($GpoName)) { $GpoName = $GpoNameDefault }

if ([string]::IsNullOrWhiteSpace($CustomerID) -or
    [string]::IsNullOrWhiteSpace($ParentGuid) -or
    [string]::IsNullOrWhiteSpace($ApiKey)) {
    Write-Host "Abgebrochen: Pflichtangaben fehlen (CustomerID/ParentGuid/ApiKey)."
    exit 1
}

Write-Host ""
Write-Host "Zusammenfassung:"
Write-Host "  ServerName : $ServerName"
Write-Host "  SharePath  : $SharePath"
Write-Host "  CustomerID : $CustomerID"
Write-Host "  ParentGuid : $ParentGuid"
Write-Host "  ApiKey     : $ApiKey"
Write-Host "  GPO Name   : $GpoName"
Write-Host ""

$confirm = Read-Host "Stimmen die Angaben? (J/N)"
if ($confirm -notin @("J","j","Y","y","Ja","ja")) { Write-Host "Abgebrochen."; exit 1 }

########################
# Dateisystem & Share
########################

$installPath = "C:\se_install"

Write-Host ""
Write-Host "Erstelle/prüfe lokalen Ordner $installPath ..."
if (!(Test-Path $installPath)) {
    New-Item -Path $installPath -ItemType Directory -Force | Out-Null
    Write-Host "Ordner $installPath wurde angelegt."
} else {
    Write-Host "Ordner $installPath existiert bereits."
}

Write-Host "Setze NTFS-Berechtigungen für 'Domänen-Computer' (Vollzugriff) ..."
$acl = Get-Acl $installPath
$accessRule = New-Object System.Security.AccessControl.FileSystemAccessRule(
    "Domänen-Computer","FullControl","ContainerInherit,ObjectInherit","None","Allow"
)
$acl.SetAccessRule($accessRule)
Set-Acl $installPath $acl

Write-Host "Prüfe/erstelle SMB-Freigabe 'se_install' ..."
if (-not (Get-SmbShare -Name "se_install" -ErrorAction SilentlyContinue)) {
    New-SmbShare -Name "se_install" -Path $installPath -FullAccess "NT AUTHORITY\SYSTEM" -ReadAccess "Everyone" | Out-Null
    Write-Host "SMB-Freigabe 'se_install' wurde erstellt."
} else {
    Write-Host "SMB-Freigabe 'se_install' existiert bereits."
}

Write-Host "Prüfe/ lade Deploy-ServerEye.ps1 ..."
$scriptPath = Join-Path $installPath "Deploy-ServerEye.ps1"
if (!(Test-Path $scriptPath)) {
    Invoke-WebRequest -Uri "https://cloud.server-eye.de/s/mHpaXx7rJzJdKtn/download?path=/se-installer-cli&files=Deploy-ServerEye.ps1" -OutFile $scriptPath
    Write-Host "Deploy-ServerEye.ps1 wurde heruntergeladen."
} else {
    Write-Host "Deploy-ServerEye.ps1 ist bereits vorhanden."
}

########################
# GPO & geplante Aufgabe
########################

Write-Host ""
Write-Host "Erzeuge/prüfe GPO '$GpoName' ..."
$gpo = Get-GPO -Name $GpoName -ErrorAction SilentlyContinue
if (-not $gpo) {
    $gpo = New-GPO -Name $GpoName
    Write-Host "GPO '$GpoName' wurde erstellt."
} else {
    Write-Host "GPO '$GpoName' existiert bereits und wird verwendet."
}

# Argument-Zeile für die geplante Aufgabe
$gpoArguments = "-NoProfile -NoLogo -NonInteractive -ExecutionPolicy Bypass -Command " +
                "`"\\$($ServerName)\se_install\Deploy-ServerEye.ps1 -Deploy Sensorhub -CustomerID '$CustomerID' -ParentGuid '$ParentGuid' -ApiKey '$ApiKey' -Silent`""

Write-Host "Erzeuge geplante Aufgabe (Computerkonfiguration) in der GPO ..."

$taskXmlPath = "$env:TEMP\ServerEyeTask.xml"

$taskXml = @"
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Author>ServerEye Setup Script</Author>
  </RegistrationInfo>
  <Triggers>
    <BootTrigger>
      <Enabled>true</Enabled>
    </BootTrigger>
  </Triggers>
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
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT2H</ExecutionTimeLimit>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe</Command>
      <Arguments>$gpoArguments</Arguments>
      <WorkingDirectory>C:\</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"@

$taskXml | Out-File -FilePath $taskXmlPath -Encoding UTF8 -Force

# Scheduled Task als GPP-XML in die GPO kopieren
$gpoGuid = $gpo.Id
$sysvolPath = "\\$($env:USERDNSDOMAIN)\SYSVOL\$($env:USERDNSDOMAIN)\Policies\{$gpoGuid}\Machine\Preferences\ControlPanelSettings"
$scheduledTasksPath = Join-Path $sysvolPath "ScheduledTasks"

if (!(Test-Path $scheduledTasksPath)) {
    New-Item -Path $scheduledTasksPath -ItemType Directory -Force | Out-Null
}

Copy-Item $taskXmlPath (Join-Path $scheduledTasksPath "ScheduledTasks.xml") -Force

Write-Host ""
Write-Host "========================================================="
Write-Host " ServerEye GPO eingerichtet (ohne OU-Verknüpfung)"
Write-Host "========================================================="
Write-Host "GPO-Name : $GpoName"
Write-Host ""
Write-Host "WICHTIG:"
Write-Host "Verknüpfe diese GPO jetzt manuell in der Gruppenrichtlinienverwaltung"
Write-Host "mit der OU, deren Computer den ServerEye Sensorhub erhalten sollen."
Write-Host ""
Write-Host "Danach führen die Clients beim nächsten Start automatisch das Deploy-Skript aus."
Write-Host ""
Write-Host "Zur Kontrolle kannst du die GPO öffnen und unter"
Write-Host "Computerkonfiguration -> Einstellungen -> Systemsteuerungseinstellungen -> Geplante Aufgaben"
Write-Host "die erstellte Aufgabe einsehen."
