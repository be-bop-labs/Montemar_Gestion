# ==============================================================================
# ProDES v4.0.0 — PostToolUse Hook: Redactor Automatico de Secretos
# ==============================================================================
# Contrato Antigravity hooks.md (v2.38+):
#   - Entrada: toolCall, result, error, cwd.
#   - Salida:  {} (sin cambios) o {"overwriteResult":"<texto redactado>"}
#   - Enmascara secretos de alto riesgo antes de que entren al contexto del modelo.

$ErrorActionPreference = "Stop"

try {
    $rawInput = [Console]::In.ReadToEnd()
    if ([string]::IsNullOrWhiteSpace($rawInput)) {
        Write-Output "{}"
        exit 0
    }

    $payload = $rawInput | ConvertFrom-Json
    $resultText = ""
    if ($payload.PSObject.Properties.Name -contains "result" -and $payload.result) {
        $resultText = [string]$payload.result
    }
    if ([string]::IsNullOrWhiteSpace($resultText)) {
        Write-Output "{}"
        exit 0
    }

    $redacted = $resultText
    $changed  = $false

    $patterns = @(
        @{ Pattern = '-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----'; Replace = '[REDACTED_PRIVATE_KEY_BY_PRODES_V4]' },
        @{ Pattern = '\bAIza[0-9A-Za-z_-]{30,50}\b'; Replace = '[REDACTED_GOOGLE_API_KEY_BY_PRODES_V4]' },
        @{ Pattern = '\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{20,}\b'; Replace = '[REDACTED_SECRET_KEY_BY_PRODES_V4]' },
        @{ Pattern = '\bgh[pousr]_[A-Za-z0-9]{20,}\b'; Replace = '[REDACTED_GITHUB_TOKEN_BY_PRODES_V4]' },
        @{ Pattern = '\bAKIA[0-9A-Z]{16}\b'; Replace = '[REDACTED_AWS_KEY_BY_PRODES_V4]' }
    )

    foreach ($p in $patterns) {
        $next = [regex]::Replace($redacted, $p.Pattern, $p.Replace)
        if ($next -ne $redacted) {
            $redacted = $next
            $changed  = $true
        }
    }

    # Contrasenas reales embebidas en URIs de bases de datos (excluyendo placeholders evidentes)
    $uriEvaluator = [System.Text.RegularExpressions.MatchEvaluator]{
        param($m)
        $pw = $m.Groups[2].Value
        if ($pw -match '^(password|pass|changeme|example|usuario|tu_password|<[^>]+>|\$\{[^}]+\})$') {
            return $m.Value
        }
        return "$($m.Groups[1].Value)[REDACTED_DB_PASS_BY_PRODES_V4]@"
    }
    $uriNext = [regex]::Replace($redacted, '((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis)://[^:\s/]+:)([^@\s/]{6,})@', $uriEvaluator)
    if ($uriNext -ne $redacted) {
        $redacted = $uriNext
        $changed  = $true
    }

    if ($changed) {
        $out = [ordered]@{ overwriteResult = $redacted }
        Write-Output ($out | ConvertTo-Json -Compress)
    } else {
        Write-Output "{}"
    }
    exit 0
} catch {
    Write-Output "{}"
    exit 0
}
