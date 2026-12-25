# ==============================================================================
# ProDES v4.0.0 — SessionStart Hook: Inyector Ligero de Contexto
# ==============================================================================
# Lee .prodes.json y las ultimas lineas de docs/seguimiento/PROGRESS.md (si existen)
# para orientar una sesion nueva en <= 6 lineas sin gastar turnos leyendo docs/.

$ErrorActionPreference = "Stop"

try {
    $rawInput = [Console]::In.ReadToEnd()
    $workDir = ""
    if (-not [string]::IsNullOrWhiteSpace($rawInput)) {
        $payload = $rawInput | ConvertFrom-Json
        if ($payload.cwd -and (Test-Path -LiteralPath $payload.cwd)) {
            $workDir = [string]$payload.cwd
        } elseif ($payload.workspacePaths -and $payload.workspacePaths.Count -gt 0 -and (Test-Path -LiteralPath $payload.workspacePaths[0])) {
            $workDir = [string]$payload.workspacePaths[0]
        }
    }
    if ([string]::IsNullOrWhiteSpace($workDir)) {
        Write-Output "{}"
        exit 0
    }

    $prodesPath = Join-Path $workDir ".prodes.json"
    if (-not (Test-Path -LiteralPath $prodesPath)) {
        Write-Output "{}"
        exit 0
    }

    $meta = ([System.IO.File]::ReadAllText($prodesPath, [System.Text.Encoding]::UTF8)) | ConvertFrom-Json
    $lines = @()
    $subArq = if ($meta.subArquetipo) { " ($($meta.subArquetipo))" } else { "" }
    $fase   = if ($meta.faseActual) { $meta.faseActual } else { "F0" }
    $iaFlag = if ($meta.usaAgentesIA -eq $true) { " | OWASP Agentic ASI01-10 ACTIVO" } else { "" }

    $lines += "[ProDES v4 Contexto] Proyecto: $($meta.nombreProyecto) (id: $($meta.projectId)) | Org: $($meta.organizacion) ($($meta.tipo)) | Escala: $($meta.escala)"
    $lines += "Arquetipo: $($meta.arquetipo)$subArq | Seguridad: $($meta.perfilDatos) (ASVS 5.0 $($meta.asvsLevel))$iaFlag | ClienteExt: $($meta.clienteExterno) | Fase: $fase"

    $featPath = Join-Path $workDir "docs\seguimiento\feature_status.json"
    if (Test-Path -LiteralPath $featPath) {
        try {
            $featJson = ([System.IO.File]::ReadAllText($featPath, [System.Text.Encoding]::UTF8)) | ConvertFrom-Json
            if ($featJson.features) {
                $total = @($featJson.features).Count
                $done  = @($featJson.features | Where-Object { $_.passes -eq $true }).Count
                $next  = $featJson.features | Where-Object { $_.passes -ne $true } | Select-Object -First 1
                $nextTxt = if ($next) { " | Siguiente: $($next.id) - $($next.descripcion)" } else { " | Todos los criterios en verde" }
                $lines += "Avance feature_status.json: $done/$total criterios verificados$nextTxt"
            }
        } catch { }
    }

    $progPath = Join-Path $workDir "docs\seguimiento\PROGRESS.md"
    if (Test-Path -LiteralPath $progPath) {
        try {
            $progLines = ([System.IO.File]::ReadAllText($progPath, [System.Text.Encoding]::UTF8)) -split "`r?`n" | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
            $lastHeading = $progLines | Where-Object { $_ -match '^##\s+' } | Select-Object -Last 1
            if ($lastHeading) {
                $lines += "Ultima sesion PROGRESS.md: $lastHeading"
            }
        } catch { }
    }

    $msg = ($lines -join "`n")
    $out = [ordered]@{
        injectSteps = @(
            [ordered]@{
                systemMessage = [ordered]@{
                    systemMessage = $msg
                    metadata = [ordered]@{ source = "prodes-v4-session-context" }
                }
            }
        )
    }
    Write-Output ($out | ConvertTo-Json -Depth 6 -Compress)
    exit 0
} catch {
    Write-Output "{}"
    exit 0
}
