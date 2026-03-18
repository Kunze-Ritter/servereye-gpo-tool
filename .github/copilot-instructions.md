# Copilot Instructions

## Project Overview

This repository contains tooling for automated **ServerEye Sensorhub deployment via Active Directory Group Policy (GPO)**. There are two files that mirror each other in purpose:

- **`Setup-SERVER-EYE-GPO-FullAuto-NoLink.ps1`** — Interactive PowerShell script run directly on a domain controller or admin workstation with RSAT.
- **`servereye_gpo_setup.html`** — A multi-step HTML wizard (designed to be embedded as a UI widget, not opened as a standalone page) that generates an equivalent PowerShell script from user input. Uses CSS variables (`var(--color-*)`) from a host application's design system.

## What the Tools Do

Both tools perform the same setup sequence:
1. Create `C:\se_install` locally and set NTFS ACL for `Domänen-Computer` (Full Control).
2. Create an SMB share `se_install` on the target server (SYSTEM = Full Access, Everyone = Read).
3. Download `Deploy-ServerEye.ps1` from `https://cloud.server-eye.de/...` into the share (if not already present).
4. Create (or reuse) a named GPO.
5. Write a `ScheduledTasks.xml` (GPP Computer Preferences) directly into the GPO's SYSVOL path at `...\Machine\Preferences\ControlPanelSettings\ScheduledTasks\ScheduledTasks.xml`.
6. The scheduled task runs at boot as `S-1-5-18` (SYSTEM / LocalSystem), calls `powershell.exe` with `-ExecutionPolicy Bypass`, and invokes `Deploy-ServerEye.ps1` with the provided credentials.
7. **OU link is intentionally not created** — the operator must link the GPO manually afterwards.

## Required Inputs

| Parameter | Source |
|-----------|--------|
| `CustomerID` | OCC → Konto → Allgemein → Kundennummer |
| `ParentGuid` | GUID of the OCC Connector in customer view (UUID format) |
| `ApiKey` | OCC → Profil → API-Schlüssel |
| `ServerName` | Host where `C:\se_install` and the SMB share will be created |
| `GpoName` | AD GPO name (default: `SERVER-EYE Sensorhub Deployment`) |

## Key Conventions

- **Script idempotency**: All creation steps check for existence first (`Test-Path`, `Get-SmbShare`, `Get-GPO`). Re-running the script is safe; existing resources are reused without modification.
- **German UI language**: All user-facing text (prompts, labels, messages) is in German. Keep new output/comments consistent with this.
- **`-Silent` flag**: The deployed `Deploy-ServerEye.ps1` is always called with `-Silent` to suppress interactive prompts on client machines.
- **Execution time limit**: The GPO scheduled task has a 2-hour cap (`PT2H`).
- **HTML widget context**: `servereye_gpo_setup.html` omits `<html>`/`<head>`/`<body>` because it is embedded. All CSS uses `var(--...)` tokens from the host app — do not add hardcoded colors.
- **Script generation in HTML**: `generateScript()` in the HTML produces a self-contained PS1 script with values interpolated inline (no parameter prompts). The generated script is a slimmed-down version of the `.ps1` file — both must stay functionally equivalent when updated.
- **GUID validation**: `ParentGuid` is validated client-side with `/^[0-9a-f]{8}-[0-9a-f]{4}-...-[0-9a-f]{12}$/i` before proceeding.

## Prerequisites for Running

- PowerShell with `GroupPolicy` module (RSAT) installed on the executing machine.
- Domain-joined machine with rights to create GPOs and SMB shares.
- Network access to `cloud.server-eye.de` to download `Deploy-ServerEye.ps1`.
