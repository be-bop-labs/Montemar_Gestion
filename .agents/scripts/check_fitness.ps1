<#
.SYNOPSIS
    ProDES v4.0.0 — Sensor Determinista de Integridad Arquitectonica (Fitness Functions, 0 tokens).

.DESCRIPTION
    Valida invariantes estructurales y de seguridad OWASP ASVS 5.0 en un proyecto ProDES:
      1) Validez de .prodes.json y docs/seguimiento/feature_status.json.
      2) Proteccion .gitignore anti-PII y anti-comercial + cero secretos/PII rastreados en Git.
      3) Ausencia de patrones prohibidos (cdn.tailwindcss.com, xlsx@0.18.5, uvicorn --reload en prod).
      4) HSTS max-age >= 31536000 (1 ano, OWASP ASVS 5.0 V3.4.1) si existen archivos de cabeceras web.
    Emite instrucciones de autocorreccion legibles para agentes IA.
#>

[CmdletBinding()]
param(
    [string]$ProjectRoot = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($ProjectRoot)) {
    $ProjectRoot = (Resolve-Path (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) "..\..")).Path
} else {
    $ProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
}

$errors = New-Object System.Collections.Generic.List[string]
$warnings = New-Object System.Collections.Generic.List[string]

function Read-Utf8Safe {
    param([string]$Path)
    return [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8)
}

# 1. Validar .prodes.json
$prodesPath = Join-Path $ProjectRoot ".prodes.json"
$meta = $null
if (-not (Test-Path -LiteralPath $prodesPath)) {
    $errors.Add("[SCHEMA] Falta '.prodes.json' en la raiz. Corre nuevo-proyecto.ps1 o crea el manifiesto siguiendo schemas/prodes.schema.json.")
} else {
    try {
        $meta = (Read-Utf8Safe -Path $prodesPath) | ConvertFrom-Json
        foreach ($req in @("protocol", "version", "projectId", "organizacion", "escala", "arquetipo", "asvsLevel")) {
            if (-not ($meta.PSObject.Properties.Name -contains $req) -or [string]::IsNullOrWhiteSpace([string]$meta.$req)) {
                $errors.Add("[SCHEMA] Campo obligatorio '$req' ausente o vacio en .prodes.json.")
            }
        }
    } catch {
        $errors.Add("[SCHEMA] '.prodes.json' no es JSON valido: $($_.Exception.Message)")
    }
}

# 2. Validar docs/seguimiento/feature_status.json en escala Completo
if ($meta -and $meta.escala -eq "Completo") {
    $featPath = Join-Path $ProjectRoot "docs\seguimiento\feature_status.json"
    if (-not (Test-Path -LiteralPath $featPath)) {
        $warnings.Add("[SEGUIMIENTO] Falta 'docs/seguimiento/feature_status.json' (recomendado en escala Completo para memoria entre sesiones y be-bopOS).")
    } else {
        try {
            $fj = (Read-Utf8Safe -Path $featPath) | ConvertFrom-Json
            if (-not ($fj.PSObject.Properties.Name -contains "features")) {
                $errors.Add("[SEGUIMIENTO] 'docs/seguimiento/feature_status.json' no contiene el arreglo 'features'.")
            }
        } catch {
            $errors.Add("[SEGUIMIENTO] 'docs/seguimiento/feature_status.json' tiene JSON invalido: $($_.Exception.Message)")
        }
    }
}

# 3. Validar .gitignore anti-PII y anti-comercial
$giPath = Join-Path $ProjectRoot ".gitignore"
if (-not (Test-Path -LiteralPath $giPath)) {
    $errors.Add("[PRIVACIDAD] Falta '.gitignore'. Copia la plantilla ProDES v4 para bloquear .env*, PII y cotizaciones.")
} else {
    $giText = Read-Utf8Safe -Path $giPath
    foreach ($mustPattern in @('\.env', '03_Datos_y_Plantillas', '05_Cotizacion_y_Comercial', '\.prodes-local\.json')) {
        if ($giText -notmatch $mustPattern) {
            $errors.Add("[PRIVACIDAD] '.gitignore' no bloquea '$mustPattern'. Agrega la regla ProDES v4 antes de hacer commit.")
        }
    }
}

# 4. Verificar que Git no rastree secretos, datos reales ni cotizaciones
$gitBin = Get-Command git -ErrorAction SilentlyContinue
if ($gitBin -and (Test-Path -LiteralPath (Join-Path $ProjectRoot ".git"))) {
    $tracked = @(& git -C $ProjectRoot ls-files 2>$null)
    foreach ($f in $tracked) {
        if ($f -match '(?i)(^|/)\.env(\.[^/]+)?$' -and $f -notmatch '(?i)\.env\.(example|template|sample)$') {
            $errors.Add("[GIT-SECRETO] Archivo sensible rastreado en Git: '$f'. Retiralo con 'git rm --cached' y rota la credencial.")
        }
        if ($f -match '(?i)\.(pem|key|p12|pfx)$|serviceAccount.*\.json$|firebase-adminsdk.*\.json$') {
            $errors.Add("[GIT-SECRETO] Llave privada rastreada en Git: '$f'.")
        }
        if ($f -match '(?i)^Referencias/03_Datos_y_Plantillas/' -and $f -notmatch '(?i)(\.gitkeep|README\.md|_anon_sample\.)') {
            $errors.Add("[HABEAS-DATA] Dato real de cliente rastreado en Git: '$f'. Solo se permiten muestras *_anon_sample.*.")
        }
        if ($f -match '(?i)^Referencias/05_Cotizacion_y_Comercial/' -and $f -notmatch '(?i)(\.gitkeep|README\.md)$') {
            $errors.Add("[COMERCIAL] Archivo de cotizacion/tarifa rastreado en Git: '$f'. Las cotizaciones deben permanecer fuera de Git.")
        }
    }
}

# 5. Escanear patrones prohibidos en codigo fuente y configuracion
$codeFiles = Get-ChildItem -LiteralPath $ProjectRoot -Recurse -File -ErrorAction SilentlyContinue | Where-Object {
    $_.FullName -notmatch '\\(\.git|node_modules|\.venv|venv|dist|build|out|\.next|target|\.agents)\\' -and
    $_.Extension -in @('.html', '.htm', '.js', '.jsx', '.ts', '.tsx', '.json', '.jsonc', '.toml', '.bat', '.cmd', '.ps1', '.sh', '.py', '.yml', '.yaml', '') -and
    $_.Length -lt 524288
}

foreach ($cf in $codeFiles) {
    $relPath = $cf.FullName.Substring($ProjectRoot.Length).TrimStart('\')
    if ($relPath -match '^(docs|Referencias)\\') { continue }
    $txt = ""
    try { $txt = Read-Utf8Safe -Path $cf.FullName } catch { continue }

    if ($txt -match 'cdn\.tailwindcss\.com') {
        $errors.Add("[PROHIBIDO] 'cdn.tailwindcss.com' detectado en '$relPath'. Compila Tailwind localmente.")
    }
    if ($txt -match 'xlsx@0\.18\.5') {
        $errors.Add("[SEGURIDAD] Dependencia vulnerable 'xlsx@0.18.5' detectada en '$relPath'. Reemplazala por 'exceljs' con sanitizacion Formula Injection.")
    }
    if (($cf.Name -match '(?i)^(Dockerfile|Iniciar|start|run)' -or $cf.Extension -in @('.bat', '.cmd')) -and $txt -match 'uvicorn[^\r\n]*--reload') {
        $errors.Add("[PRODUCCION] 'uvicorn --reload' detectado en '$relPath'. Prohibido en Docker/produccion/On-Premise.")
    }

    # Verificar HSTS >= 1 ano (31536000) si el archivo configura Strict-Transport-Security (ASVS 5.0 V3.4.1)
    if ($cf.Name -in @('firebase.json', '_headers', 'wrangler.jsonc', 'wrangler.toml', 'Caddyfile') -and $txt -match '(?i)Strict-Transport-Security[^\r\n]*max-age=(\d+)') {
        $maxAge = [int64]$Matches[1]
        if ($maxAge -lt 31536000) {
            $errors.Add("[ASVS-5.0-V3.4.1] HSTS en '$relPath' tiene max-age=$maxAge (< 31536000 / 1 ano). Ajustalo a max-age=31536000 (y includeSubDomains en L2).")
        }
    }
}

Write-Output "=== ProDES v4 Fitness Check ($ProjectRoot) ==="
if ($warnings.Count -gt 0) {
    foreach ($w in $warnings) { Write-Output "WARN: $w" }
}
if ($errors.Count -gt 0) {
    foreach ($e in $errors) { Write-Output "FAIL: $e" }
    Write-Output "Resultado: $($errors.Count) incumplimiento(s) estructural(es)."
    exit 1
}

Write-Output "OK: Todos los invariantes ProDES v4 pasaron en verde."
exit 0
