# ServerEye GPO Tool

Portable Windows-Anwendung zur automatisierten Einrichtung von **Server-Eye Sensorhub-Deployments via GPO** (Group Policy Object).

Das Tool führt schrittweise durch die Konfiguration und startet im Hintergrund ein PowerShell-Skript, das alle nötigen GPO-Objekte anlegt – ohne manuelle Kommandozeilen-Eingaben.

---

## Features

- 🧙 **Geführter Wizard** – 5-Schritt-Oberfläche, kein technisches Vorwissen nötig
- 🔐 **Automatische UAC-Elevation** – fordert Admin-Rechte beim Start an
- 📋 **Live-Ausgabe** – zeigt den PowerShell-Fortschritt in Echtzeit
- 📦 **Portabel** – keine Installation, einfach ausführen
- ✍️ **GUID-Eingabemaske** – automatische Formatierung für Parent-GUID
- 🔏 **Selbst-signiert** – Signatur einbettbar für GPO-Deployment ohne Smartscreen-Warnung

---

## Voraussetzungen

| Anforderung | Details |
|---|---|
| Betriebssystem | Windows 10 / Windows Server 2016 oder neuer |
| Berechtigungen | Lokaler Administrator |
| PowerShell | Version 5.1 oder neuer |
| Domäne | Active Directory mit GPO-Verwaltungsrechten |
| Server-Eye | Gültiger API-Key und Customer-ID erforderlich |

---

## Verwendung

1. `ServerEye-GPO-Tool.exe` aus dem [Releases-Bereich](../../releases) herunterladen
2. **Als Administrator** ausführen (wird automatisch angefordert)
3. Den Wizard-Schritten folgen:

| Schritt | Inhalt |
|---|---|
| 1 – Systemcheck | Prüft Admin-Rechte und PowerShell-Version |
| 2 – Verbindung | Server-Name und Share-Pfad |
| 3 – Server-Eye | Customer-ID, Parent-GUID, API-Key, GPO-Name |
| 4 – Vorschau | Zusammenfassung vor der Ausführung |
| 5 – Ausführung | Live-Log des PowerShell-Skripts |

---

## Selbst-Signierung (für Domain-Deployment)

Um Smartscreen-Warnungen im Unternehmen zu unterdrücken, kann die EXE mit einem selbst-signierten Zertifikat versehen und über GPO auf alle Domain-PCs verteilt werden:

```powershell
# Nach jedem Build ausführen:
powershell -ExecutionPolicy Bypass -File scripts\sign.ps1
```

Anschließend `dist\ServerEye-GPO-Tool.cer` per GPO verteilen:

```
Computerkonfiguration
  └─ Sicherheitseinstellungen
       └─ Public-Key-Richtlinien
            ├─ Vertrauenswürdige Herausgeber       ← .cer importieren
            └─ Vertrauenswürdige Stammzertifizierungsstellen  ← .cer importieren
```

---

## Projektstruktur

```
servereye-gpo-tool/
├── app/                        # Electron-Anwendung (Quellcode)
│   ├── src/
│   │   ├── main.js             # Electron-Hauptprozess, IPC, UAC-Elevation
│   │   ├── preload.js          # Kontextbrücke Renderer ↔ Main
│   │   ├── setup.ps1           # PowerShell-Skript (GPO-Einrichtung)
│   │   └── renderer/
│   │       ├── index.html      # Wizard-UI
│   │       ├── styles.css      # Styling (GitHub Primer Design)
│   │       └── renderer.js     # Frontend-Logik, Schritt-Navigation
│   └── package.json
├── dist/                       # Build-Ausgabe (wird nicht committed)
├── scripts/
│   └── sign.ps1                # Selbst-Signierung der EXE
├── Setup-SERVER-EYE-GPO-FullAuto-NoLink.ps1  # Original-Referenzskript
└── servereye_gpo_setup.html    # Original-UI-Vorlage
```

---

## Build

```powershell
cd app
npm install
npm run build
# Ausgabe: dist\ServerEye-GPO-Tool.exe
```

> **Hinweis:** Node.js (>= 18) und npm sind erforderlich.

---

## Sicherheitshinweise

- Credentials (API-Key, Customer-ID) werden **nur als Umgebungsvariablen** an den PowerShell-Prozess übergeben – nie als Kommandozeilenargumente
- Die Anwendung nutzt Electron's **`contextIsolation`** und **`sandbox`**
- Temporäre PS1-Dateien werden nach Ausführung automatisch gelöscht
- Die EXE enthält **keine** hartkodierten Zugangsdaten

---

## Lizenz

Internes Werkzeug – alle Rechte vorbehalten.
