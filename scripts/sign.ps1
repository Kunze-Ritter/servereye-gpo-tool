$ErrorActionPreference = 'Stop'

$exePath  = Join-Path $PSScriptRoot '..\dist\ServerEye-GPO-Tool.exe'
$certPath = Join-Path $PSScriptRoot '..\dist\ServerEye-GPO-Tool.cer'
$subject  = 'CN=ServerEye GPO Tool, O=Server-Eye, C=DE'

# ── Find or create code-signing cert ─────────────────────────────────────────
$cert = Get-ChildItem 'Cert:\CurrentUser\My' |
        Where-Object { $_.Subject -eq $subject -and $_.NotAfter -gt (Get-Date) } |
        Select-Object -First 1

if (-not $cert) {
    Write-Host '[SIGN] Erstelle selbstsignierten Code-Signing-Zertifikat ...'
    $cert = New-SelfSignedCertificate `
        -Subject           $subject `
        -CertStoreLocation 'Cert:\CurrentUser\My' `
        -KeyUsage          DigitalSignature `
        -Type              CodeSigningCert `
        -NotAfter          (Get-Date).AddYears(10) `
        -HashAlgorithm     SHA256
    Write-Host "[SIGN] Zertifikat erstellt: $($cert.Thumbprint)"
} else {
    Write-Host "[SIGN] Vorhandenes Zertifikat gefunden: $($cert.Thumbprint)"
}

# ── Sign the exe ──────────────────────────────────────────────────────────────
if (-not (Test-Path $exePath)) {
    Write-Error "EXE nicht gefunden: $exePath - fuehre zuerst 'npm run build' aus."
}

Write-Host "[SIGN] Signiere: $exePath"
$result = Set-AuthenticodeSignature -FilePath $exePath -Certificate $cert -TimestampServer 'http://timestamp.digicert.com'

# UnknownError = signature applied but root not yet trusted on this machine -- that is OK.
# HashMismatch = file was tampered, that is a real error.
if ($result.Status -eq 'HashMismatch') {
    Write-Error "Signierung fehlgeschlagen (Hash-Mismatch): $($result.StatusMessage)"
}

Write-Host "[SIGN] Signatur eingebettet (Status: $($result.Status))."

# ── Export public cert (.cer) for GPO deployment ──────────────────────────────
Write-Host "[SIGN] Exportiere Zertifikat: $certPath"
$certBytes = $cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert)
[System.IO.File]::WriteAllBytes($certPath, $certBytes)

Write-Host ''
Write-Host '=== Selbstsignierung abgeschlossen ==='
Write-Host "EXE : $exePath"
Write-Host "CERT: $certPath"
Write-Host ''
Write-Host 'Domain-Deployment (einmalig pro Domain):'
Write-Host '  1. ServerEye-GPO-Tool.cer via GPO auf alle Domain-PCs ausrollen:'
Write-Host '     Computerkonfiguration > Sicherheitseinstellungen > Public-Key-Richtlinien'
Write-Host '     > Vertrauenswuerdige Herausgeber  (CERT importieren)'
Write-Host '     > Vertrauenswuerdige Stammzertifizierungsstellen  (CERT importieren)'
Write-Host '  2. Danach wird die EXE auf allen Domain-PCs ohne Warnung ausgefuehrt.'
Write-Host ''
Write-Host 'Hinweis: Fuer PCs ausserhalb der Domain oder per Internet verteilt'
Write-Host '         ist ein kommerzielles EV-Zertifikat erforderlich.'