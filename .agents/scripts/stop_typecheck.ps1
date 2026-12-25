# ==============================================================================
# ProDES v4.0.0 — Stop Hook: Typecheck & Lint Rapido (Monorepo + Anti-Bucle)
# ==============================================================================
# Contrato Antigravity hooks.md (Stop):
#   - Solo actua si:
#       1) terminationReason == "NO_TOOL_CALL"
#       2) continuationActive == false (anti-bucle)
#       3) fullyIdle != false (no interrumpe tareas en segundo plano)
#       4) Hay archivos .ts/.tsx/.py modificados en git
#   - Soporta raiz, frontend/, web/, backend/, api/, apps/frontend/, apps/backend/.

$ErrorActionPreference = "Stop"

function Emit-StopDecision {
    param(
        [Parameter(Mandatory = $true)][string]$Decision,
        [string]$Reason = ""
    )
    $obj = [ordered]@{ decision = $Decision }
    if ($Reason) { $obj["reason"] = $Reason }
    Write-Output ($obj | ConvertTo-Json -Compress)
    exit 0
}

function Format-CompactErrors {
    param([string]$RawOutput, [int]$MaxLines = 20)
    $lines = ($RawOutput -split "`r?`n") | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
    if ($lines.Count -gt $MaxLines) {
        $lines = $lines[0..($MaxLines - 1)] + @("... (salida recortada; ejecuta el checker localmente para ver todo)")
    }
    return ($lines -join "`n")
}

try {
    $rawInput = [Console]::In.ReadToEnd()
    if ([string]::IsNullOrWhiteSpace($rawInput)) {
        Emit-StopDecision -Decision "allow_stop"
    }

    $payload = $rawInput | ConvertFrom-Json

    if ($payload.continuationActive -eq $true) {
        Emit-StopDecision -Decision "allow_stop"
    }
    if (($payload.PSObject.Properties.Name -contains "fullyIdle") -and ($payload.fullyIdle -eq $false)) {
        Emit-StopDecision -Decision "allow_stop"
    }
    if ($payload.terminationReason -and ([string]$payload.terminationReason -ne "NO_TOOL_CALL")) {
        Emit-StopDecision -Decision "allow_stop"
    }

    $workDir = ""
    if ($payload.cwd -and (Test-Path -LiteralPath $payload.cwd)) {
        $workDir = [string]$payload.cwd
    } elseif ($payload.workspacePaths -and $payload.workspacePaths.Count -gt 0 -and (Test-Path -LiteralPath $payload.workspacePaths[0])) {
        $workDir = [string]$payload.workspacePaths[0]
    }
    if ([string]::IsNullOrWhiteSpace($workDir)) {
        Emit-StopDecision -Decision "allow_stop"
    }

    $hasTsChanges = $true
    $hasPyChanges = $true
    $gitBin = Get-Command git -ErrorAction SilentlyContinue
    if ($gitBin -and (Test-Path -LiteralPath (Join-Path $workDir ".git"))) {
        $gitOut = (& git -C $workDir status --porcelain 2>$null) -join "`n"
        if ([string]::IsNullOrWhiteSpace($gitOut)) {
            Emit-StopDecision -Decision "allow_stop"
        }
        $hasTsChanges = ($gitOut -match '\.(ts|tsx|mts|cts)\b')
        $hasPyChanges = ($gitOut -match '\.py\b')
        if (-not $hasTsChanges -and -not $hasPyChanges) {
            Emit-StopDecision -Decision "allow_stop"
        }
    }

    # 1. TypeScript check rapido (soporta monorepo apps/frontend y apps/web)
    if ($hasTsChanges) {
        foreach ($rel in @(".", "frontend", "web", "apps\frontend", "apps\web")) {
            $dir = if ($rel -eq ".") { $workDir } else { Join-Path $workDir $rel }
            $tsconfig = Join-Path $dir "tsconfig.json"
            $tscCmd = Join-Path $dir "node_modules\.bin\tsc.cmd"
            if ((Test-Path -LiteralPath $tsconfig) -and (Test-Path -LiteralPath $tscCmd)) {
                $out = (& $tscCmd --project $tsconfig --noEmit --pretty false 2>&1) -join "`n"
                if ($LASTEXITCODE -ne 0) {
                    $shortErr = Format-CompactErrors -RawOutput $out -MaxLines 20
                    Emit-StopDecision -Decision "continue" -Reason "[ProDES v4 Stop Hook] Errores de TypeScript en '$rel'. Corrigelos sin debilitar tipos ni borrar pruebas y re-verifica:`n$shortErr"
                }
            }
        }
    }

    # 2. Python Ruff / Mypy check rapido (soporta backend/, api/, apps/backend/, apps/api/)
    if ($hasPyChanges) {
        $mypyBin = Get-Command mypy -ErrorAction SilentlyContinue
        $ruffBin = Get-Command ruff -ErrorAction SilentlyContinue
        foreach ($rel in @(".", "backend", "api", "apps\backend", "apps\api")) {
            $dir = if ($rel -eq ".") { $workDir } else { Join-Path $workDir $rel }
            if (-not (Test-Path -LiteralPath $dir)) { continue }

            $mypyIni   = Join-Path $dir "mypy.ini"
            $pyproject = Join-Path $dir "pyproject.toml"
            $pyText    = if (Test-Path -LiteralPath $pyproject) { [System.IO.File]::ReadAllText($pyproject, [System.Text.Encoding]::UTF8) } else { "" }

            if ($ruffBin -and ($pyText -match '\[tool\.ruff\]' -or (Test-Path -LiteralPath (Join-Path $dir "ruff.toml")))) {
                Push-Location -LiteralPath $dir
                try {
                    $out = (& $ruffBin.Source check . --no-fix 2>&1) -join "`n"
                    if ($LASTEXITCODE -ne 0) {
                        $shortErr = Format-CompactErrors -RawOutput $out -MaxLines 20
                        Emit-StopDecision -Decision "continue" -Reason "[ProDES v4 Stop Hook] Errores de Ruff en '$rel'. Corrigelos sin desactivar reglas:`n$shortErr"
                    }
                } finally { Pop-Location }
            }

            if ($mypyBin -and ((Test-Path -LiteralPath $mypyIni) -or ($pyText -match '\[tool\.mypy\]'))) {
                Push-Location -LiteralPath $dir
                try {
                    $out = (& $mypyBin.Source . --no-error-summary 2>&1) -join "`n"
                    if ($LASTEXITCODE -ne 0) {
                        $shortErr = Format-CompactErrors -RawOutput $out -MaxLines 20
                        Emit-StopDecision -Decision "continue" -Reason "[ProDES v4 Stop Hook] Errores de Mypy en '$rel'. Corrigelos sin debilitar tipos:`n$shortErr"
                    }
                } finally { Pop-Location }
            }
        }
    }

    Emit-StopDecision -Decision "allow_stop"
} catch {
    Emit-StopDecision -Decision "allow_stop"
}
