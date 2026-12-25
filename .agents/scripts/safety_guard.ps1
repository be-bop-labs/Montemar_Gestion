# ==============================================================================
# ProDES v4.0.0 — Safety Guard (Hook PreToolUse fail-closed multi-herramienta)
# ==============================================================================
# Contrato Antigravity hooks.md (v2.38+):
#   - En hooks de usuario/workspace, un error o exit != 0 es fail-open.
#   - Por eso este script SIEMPRE captura excepciones y sale con `exit 0`
#     emitiendo JSON valido: {"decision":"allow"|"ask"|"force_ask"|"deny","reason":"..."}
#   - Cubre: run_command, read_file, write_file, edit_file, call_mcp_tool, mcp_*

$ErrorActionPreference = "Stop"

function Emit-Decision {
    param(
        [Parameter(Mandatory = $true)][string]$Decision,
        [string]$Reason = ""
    )
    $obj = [ordered]@{ decision = $Decision }
    if ($Reason) {
        $obj["reason"] = $Reason
    }
    Write-Output ($obj | ConvertTo-Json -Compress)
    exit 0
}

function Get-PropValue {
    param($Obj, [string[]]$Names)
    if (-not $Obj) { return $null }
    foreach ($n in $Names) {
        if ($Obj.PSObject.Properties.Name -contains $n) {
            return $Obj.$n
        }
    }
    return $null
}

function Test-OnlySafeDeleteTargets {
    param([string]$CommandText)
    if ($CommandText -match '[;&|]') { return $false }

    $allowedNames = @(
        'dist', 'build', 'out', '.next', 'node_modules',
        '__pycache__', '.pytest_cache', '.ruff_cache', '.mypy_cache',
        'coverage', '.turbo', 'target'
    )

    $cleaned = $CommandText -replace '(?i)^\s*(Remove-Item|ri|rm|rmdir|del|erase)\b', ''
    $cleaned = $cleaned -replace '(?i)\s+(-Recurse|-Force|-ErrorAction\s+\w+|-[rRf]+)\b', ' '
    $cleaned = $cleaned -replace '(?i)-Path\b|-LiteralPath\b', ' '

    $tokens = [regex]::Matches($cleaned, '"([^"]+)"|''([^'']+)''|([^\s,]+)') | ForEach-Object {
        if ($_.Groups[1].Success) { $_.Groups[1].Value }
        elseif ($_.Groups[2].Success) { $_.Groups[2].Value }
        else { $_.Groups[3].Value }
    }

    if (-not $tokens -or $tokens.Count -eq 0) { return $false }

    foreach ($t in $tokens) {
        $norm = $t.Trim().Replace('\', '/').TrimEnd('/')
        if ([string]::IsNullOrWhiteSpace($norm) -or $norm -match '\.\.|[\*\?\$]|^[a-zA-Z]:$|^/$') {
            return $false
        }
        $leaf = ($norm -split '/')[-1]
        if ($norm -match '^([a-zA-Z]:/|/)' -or ($allowedNames -notcontains $leaf)) {
            return $false
        }
    }
    return $true
}

function Test-PackageInstallNewPkg {
    param([string]$CommandText)
    $segments = $CommandText -split '(?:;|&&|\|\|)'
    foreach ($seg in $segments) {
        $s = $seg.Trim()
        if ($s -match '(?i)\b(pnpm|yarn|bun|uv|cargo)\s+add\b') {
            return $true
        }
        if ($s -match '(?i)^\s*npm\s+(install|i|add)\b(.*)$') {
            $rest = $Matches[2].Trim()
            if ($Matches[1].ToLowerInvariant() -eq 'add') { return $true }
            if (-not [string]::IsNullOrWhiteSpace($rest)) {
                $toks = [regex]::Matches($rest, '"([^"]+)"|''([^'']+)''|(\S+)') | ForEach-Object { $_.Value }
                $nonFlag = $toks | Where-Object { $_ -notmatch '^-' }
                if ($nonFlag -and $nonFlag.Count -gt 0) { return $true }
            }
        }
        if ($s -match '(?i)\b(pip3?|python3?\s+-m\s+pip)\s+install\b(.*)$') {
            $rest = $Matches[2].Trim()
            if ($rest -match '(?i)(^|\s)(-U|--upgrade)(\s|$)') { return $true }
            $withoutKnownLocal = $rest -replace '(?i)(-r|--requirement)\s+("[^"]+"|''[^'']+''|\S+)', ''
            $withoutKnownLocal = $withoutKnownLocal -replace '(?i)(-e|--editable)\s+(\.|\./|"[^"]+"|''[^'']+'')', ''
            $toks = [regex]::Matches($withoutKnownLocal, '"([^"]+)"|''([^'']+)''|(\S+)') | ForEach-Object { $_.Value }
            $nonFlag = $toks | Where-Object { $_ -notmatch '^-' }
            if ($nonFlag -and $nonFlag.Count -gt 0) { return $true }
        }
    }
    return $false
}

function Test-SensitivePath {
    param([string]$PathText)
    if ([string]::IsNullOrWhiteSpace($PathText)) { return $false }
    $norm = $PathText.Trim().Replace('\', '/')
    # Permitir explicitamente plantillas de ejemplo
    if ($norm -match '(?i)\.env\.(example|template|sample)$') { return $false }
    if ($norm -match '(?i)(^|/)\.env(\.[a-z0-9_-]+)?$') { return $true }
    if ($norm -match '(?i)(serviceAccount|firebase-adminsdk|credentials\.json|secrets\.ya?ml)|\.(pem|key|p12|pfx)$') { return $true }
    return $false
}

function Test-SensitiveFileAccessCmd {
    param([string]$CommandText)
    $sanitized = $CommandText -replace '(?i)\.env\.(example|template|sample)\b', ''
    if ($sanitized -match '(?i)^\s*git\s+(ls-files|status|check-ignore|diff\s+--name-only)\b') {
        return $false
    }
    if ($sanitized -match '(?i)(^|[\s"''\\/=])\.env(\.[a-z0-9_-]+)?($|[\s"''\\/;,&|])') { return $true }
    if ($sanitized -match '(?i)\b(serviceAccount|firebase-adminsdk|credentials\.json)\b|\.(pem|key|p12|pfx)\b') { return $true }
    return $false
}

try {
    $rawInput = [Console]::In.ReadToEnd()
    if ([string]::IsNullOrWhiteSpace($rawInput)) {
        Emit-Decision -Decision "ask" -Reason "[ProDES v4 Safety Guard] Payload vacio recibido (fail-closed). Confirma manualmente."
    }

    $payload = $rawInput | ConvertFrom-Json
    if (-not $payload.toolCall) {
        Emit-Decision -Decision "ask" -Reason "[ProDES v4 Safety Guard] Falta objeto toolCall (fail-closed). Confirma manualmente."
    }

    $toolName = [string](Get-PropValue -Obj $payload.toolCall -Names @("name", "Name"))
    $argsObj  = Get-PropValue -Obj $payload.toolCall -Names @("args", "Args")
    $workDir  = if ($payload.cwd) { [string]$payload.cwd } else { "" }

    # --------------------------------------------------------------------------
    # 1. Proteccion para read_file / write_file / edit_file
    # --------------------------------------------------------------------------
    if ($toolName -in @("read_file", "write_file", "edit_file")) {
        $targetPath = [string](Get-PropValue -Obj $argsObj -Names @("Path", "path"))
        $normPath   = $targetPath.Replace('\', '/')

        # Bloqueo duro (deny) al editar configuracion ejecutable o hooks de Git (OWASP ASI05)
        if ($toolName -in @("write_file", "edit_file") -and $normPath -match '(?i)(^|/)\.git/(config|hooks/)') {
            Emit-Decision -Decision "deny" -Reason "[ProDES v4 Safety Guard] Bloqueado: prohibido modificar .git/config o .git/hooks desde el agente (OWASP ASI05)."
        }

        # Evitar que un agente de un repo tecnico lea la Boveda Privada de Socios sin estar en _Protocolo_Desarrollo
        if ($normPath -match '(?i)02_Boveda_Privada_Socios' -and ($workDir -notmatch '(?i)_Protocolo_Desarrollo')) {
            Emit-Decision -Decision "force_ask" -Reason "[ProDES v4 Aislamiento Comercial] El agente intenta acceder a 02_Boveda_Privada_Socios desde un repo tecnico. Confirma si estas ejecutando Fase 1.5 (Cotizacion)."
        }

        # Acceso a archivos sensibles reales (.env, llaves privadas, serviceAccount)
        if (Test-SensitivePath -PathText $normPath) {
            Emit-Decision -Decision "force_ask" -Reason "[ProDES v4 Secretos] Acceso ($toolName) a archivo sensible ('$targetPath'). Confirma para evitar exponer credenciales."
        }

        # Anti-trampa en pruebas: alertar si edit_file/write_file desactiva pruebas o debilita feature_status.json
        if ($toolName -in @("write_file", "edit_file")) {
            $replacement = [string](Get-PropValue -Obj $argsObj -Names @("Replacement", "replacement", "Content", "content"))
            if ($normPath -match '(?i)(^|/)(tests?|__tests__)/|\.(test|spec)\.(ts|tsx|js|jsx|py)$|test_[^/]+\.py$') {
                if ($replacement -match '(?i)\b(it\.skip|test\.skip|describe\.skip|xit\(|xtest\(|@pytest\.mark\.skip|@unittest\.skip)\b') {
                    Emit-Decision -Decision "force_ask" -Reason "[ProDES v4 Anti-Trampa] Se detecto omision de pruebas (.skip / pytest.mark.skip) en '$targetPath'. Prohibido debilitar pruebas para hacerlas pasar."
                }
            }
        }

        Emit-Decision -Decision "allow"
    }

    # --------------------------------------------------------------------------
    # 2. Proteccion para herramientas MCP (OWASP ASI02 / ASI03)
    # --------------------------------------------------------------------------
    if ($toolName -eq "call_mcp_tool" -or $toolName -match '^mcp_') {
        $mcpTool   = [string](Get-PropValue -Obj $argsObj -Names @("ToolName", "toolName"))
        $mcpServer = [string](Get-PropValue -Obj $argsObj -Names @("ServerName", "serverName"))
        if ([string]::IsNullOrWhiteSpace($mcpTool)) { $mcpTool = $toolName }
        $argsJson  = ""
        if ($argsObj) {
            try { $argsJson = ($argsObj | ConvertTo-Json -Depth 5 -Compress) } catch { $argsJson = "" }
        }

        $isReadOnlyTool = ($mcpTool -match '(?i)^(get|list|read|search|check|retrieve|query|inspect|lookup|firecrawl_search|firecrawl_scrape|firecrawl_feedback|firecrawl_search_feedback)')
        if (-not $isReadOnlyTool) {
            if ($mcpTool -match '(?i)(delete|drop|destroy|truncate|deploy|publish|purge|revoke|reset|cleanup)' -or $argsJson -match '(?i)\b(production|prod_db|drop\s+table|truncate\s+table)\b') {
                Emit-Decision -Decision "force_ask" -Reason "[ProDES v4 MCP Guard - ASI02] Operacion MCP potencialmente destructiva o sobre produccion ('$mcpServer/$mcpTool'). Requiere confirmacion humana explicita."
            }
        }
        Emit-Decision -Decision "allow"
    }

    # --------------------------------------------------------------------------
    # 3. Proteccion para run_command
    # --------------------------------------------------------------------------
    if ($toolName -ne "run_command") {
        Emit-Decision -Decision "allow"
    }

    $cmd = [string](Get-PropValue -Obj $argsObj -Names @("CommandLine", "commandLine"))
    if ([string]::IsNullOrWhiteSpace($cmd)) {
        Emit-Decision -Decision "ask" -Reason "[ProDES v4 Safety Guard] No se pudo extraer CommandLine (fail-closed). Confirma manualmente."
    }

    $rules = @(
        @{
            Decision = "force_ask"
            Pattern  = '(?i)\bfirebase\s+deploy\b'
            Reason   = 'Despliegue de Firebase detectado. Confirma proyecto destino (Staging/Prod) y pruebas en verde.'
        },
        @{
            Decision = "force_ask"
            Pattern  = '(?i)\b(wrangler|cf)\s+(pages\s+deploy|deploy|publish|r2\s+bucket\s+delete|d1\s+(delete|migrations\s+apply\s+[^\r\n]*--remote)|workers\s+delete)\b'
            Reason   = 'Despliegue o accion remota en Cloudflare (Workers/Pages/R2/D1) detectada. Requiere confirmacion humana explicita.'
        },
        @{
            Decision = "force_ask"
            Pattern  = '(?i)\bgcloud\s+(run\s+deploy|app\s+deploy|functions\s+deploy|projects\s+delete|services\s+disable|sql\s+instances\s+delete)\b|\bneonctl\s+(projects|branches)\s+delete\b|\bvercel\b[^\r\n]*--prod\b|\bterraform\s+(apply|destroy)\b'
            Reason   = 'Despliegue o cambio destructivo de infraestructura cloud (GCP/Neon/Vercel/Terraform) detectado.'
        },
        @{
            Decision = "force_ask"
            Pattern  = '(?i)\bgit\s+push\b[^\r\n]*(--force|-f\b|--force-with-lease\b)'
            Reason   = 'git push forzado detectado. Puede sobrescribir historial remoto.'
        },
        @{
            Decision = "force_ask"
            Pattern  = '(?i)\bgit\s+push\b[^\r\n]*(\b(origin|upstream)\s+(HEAD:)?(main|master)\b|:(main|master)\b)'
            Reason   = 'Push directo a rama protegida (main/master) detectado. Usa Pull Request desde feature/* o confirma explicitamente.'
        },
        @{
            Decision = "force_ask"
            Pattern  = '(?i)\bgit\s+reset\s+--hard\b|\bgit\s+clean\s+-[a-z]*f|\bgit\s+branch\s+-D\b'
            Reason   = 'Operacion destructiva de Git (reset --hard / clean -f / branch -D) detectada.'
        },
        @{
            Decision = "deny"
            Pattern  = '(?i)\bgit\s+config\b[^\r\n]*(core\.fsmonitor|diff\.external|textconv|gpg\.program|gpg\.[^\s]+\.program|core\.pager|filter\.|alias\.)|(?i)(>|Set-Content|Add-Content|Out-File|tee)[^\r\n]*\.git[/\\](config|hooks)'
            Reason   = 'Bloqueado: modificacion ejecutable de .git/config o hooks detectada (OWASP ASI05).'
        },
        @{
            Decision = "force_ask"
            Pattern  = '(?i)\bDROP\s+(TABLE|DATABASE|SCHEMA)\b|\bTRUNCATE\s+TABLE\b|\bprisma\s+(migrate\s+reset|db\s+push\s+[^\r\n]*--force-reset)\b|\balembic\s+downgrade\b|\bfirebase\s+firestore:delete\b'
            Reason   = 'Operacion destructiva o reversion de base de datos detectada. Verifica entorno y respaldo PITR antes de continuar.'
        },
        @{
            Decision = "force_ask"
            Pattern  = '(?i)\b(curl|wget)\b[^\r\n]*\|\s*(sudo\s+)?(sh|bash|zsh)\b|\b(iwr|Invoke-WebRequest|irm|Invoke-RestMethod)\b[^\r\n]*\|\s*(iex|Invoke-Expression)\b'
            Reason   = 'Ejecucion remota directa de script descargado (pipe-to-shell/iex) detectada. Descarga, revisa y verifica primero.'
        }
    )

    foreach ($rule in $rules) {
        if ($cmd -match $rule.Pattern) {
            Emit-Decision -Decision $rule.Decision -Reason "[ProDES v4 Safety Guard] $($rule.Reason)"
        }
    }

    if (Test-PackageInstallNewPkg -CommandText $cmd) {
        Emit-Decision -Decision "force_ask" -Reason "[ProDES v4 Anti-Slopsquatting] Instalacion de paquete nuevo o actualizacion detectada. Verifica existencia oficial en npm/PyPI/crates.io antes de aprobar."
    }

    if (Test-SensitiveFileAccessCmd -CommandText $cmd) {
        Emit-Decision -Decision "force_ask" -Reason "[ProDES v4 Secretos] El comando referencia un archivo sensible (.env real, llave privada o serviceAccount). Confirma que no se exponga contenido secreto en el chat."
    }

    if ($cmd -match '(?i)\bgit\s+push\b') {
        $gitWorkDir = if ($workDir -and (Test-Path -LiteralPath $workDir)) { $workDir } else { (Get-Location).Path }
        $gitBin = Get-Command git -ErrorAction SilentlyContinue
        if ($gitBin) {
            $currentBranch = (& git -C $gitWorkDir rev-parse --abbrev-ref HEAD 2>$null)
            if ($currentBranch -in @('main', 'master')) {
                Emit-Decision -Decision "force_ask" -Reason "[ProDES v4 Safety Guard] Estas en la rama '$currentBranch' e intentas ejecutar 'git push'. Usa una rama feature/* o confirma explicitamente."
            }
        }
    }

    if ($cmd -match '(?i)(\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r|\b(Remove-Item|ri|rmdir)\b[^\r\n]*-Recurse)') {
        if (-not (Test-OnlySafeDeleteTargets -CommandText $cmd)) {
            Emit-Decision -Decision "force_ask" -Reason "[ProDES v4 Safety Guard] Borrado recursivo fuera de directorios seguros de compilacion/cache. Confirma antes de ejecutar."
        }
    }

    Emit-Decision -Decision "allow"
} catch {
    Emit-Decision -Decision "ask" -Reason "[ProDES v4 Safety Guard] Error interno analizando herramienta (fail-closed): $($_.Exception.Message). Confirma manualmente."
}
