# Publica la web de Bobmoulds como DEMO PRIVADA para los emails de invitados.txt
# Usa un Quick Tunnel de Cloudflare. Cada invitado recibe un enlace personal (demo_enlaces.txt);
# sin enlace válido la web solo muestra "demo por invitación". Quitar un email de invitados.txt revoca su enlace.
# Uso: doble clic en INICIAR_DEMO.cmd
$aqui = $PSScriptRoot
$puerto = 8787

# 1) cloudflared: el del sistema, o el oficial de Cloudflare descargado en esta carpeta
$cfExe = Join-Path $aqui "cloudflared.exe"
$cfCmd = Get-Command cloudflared -ErrorAction SilentlyContinue
if ($cfCmd) { $cfExe = $cfCmd.Source }
elseif (-not (Test-Path $cfExe)) {
  Write-Host "Descargando cloudflared oficial de Cloudflare (GitHub)..." -ForegroundColor Yellow
  $ProgressPreference = "SilentlyContinue"
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  try { Invoke-WebRequest "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $cfExe -UseBasicParsing }
  catch { Write-Host "No se pudo descargar cloudflared: $_" -ForegroundColor Red; exit 1 }
  $sig = Get-AuthenticodeSignature $cfExe
  Write-Host ("Firma: " + $sig.Status + " - " + $sig.SignerCertificate.Subject) -ForegroundColor DarkGray
  if ($sig.Status -ne "Valid" -or $sig.SignerCertificate.Subject -notmatch "Cloudflare") { Write-Host "La firma no es de Cloudflare. Borro el archivo y paro." -ForegroundColor Red; Remove-Item $cfExe; exit 1 }
}
Write-Host (& $cfExe --version) -ForegroundColor DarkGray
Write-Host "Si la versión es anterior a 2026.9.3, actualiza con: winget upgrade Cloudflare.cloudflared" -ForegroundColor DarkGray

# 2) invitados
$lista = Join-Path $aqui "invitados.txt"
$invitados = @()
if (Test-Path $lista) { $invitados = Get-Content $lista -Encoding UTF8 | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith("#") } }
if (-not $invitados) { Write-Host "Añade al menos un email en invitados.txt (uno por línea) y vuelve a abrir la demo." -ForegroundColor Red; notepad $lista; exit 1 }
Write-Host "Invitados: $($invitados -join ', ')" -ForegroundColor Cyan

# 3) servidor web (si no está ya arrancado)
# siempre se (re)arranca, para que corra la versión actual con el modo demo
Write-Host "Arrancando el servidor web..." -ForegroundColor Cyan
Start-Process -FilePath "cmd.exe" -ArgumentList "/c `"$aqui\INICIAR_WEB.cmd`""
Start-Sleep -Seconds 8

# 4) túnel (cierra antes cualquier túnel anterior de la demo)
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
$argumentos = @("tunnel", "--url", "http://localhost:$puerto")
Write-Host "Abriendo el túnel... (deja esta ventana abierta mientras dure la demo; Ctrl+C para cerrarla)" -ForegroundColor Cyan
& $cfExe @argumentos 2>&1 | ForEach-Object {
  $l = "$_"
  if ($l -match "https://[a-z0-9-]+\.trycloudflare\.com") {
    $base = $matches[0]
    $invJson = Join-Path $aqui "invitaciones.json"
    for ($i = 0; $i -lt 20 -and -not (Test-Path $invJson); $i++) { Start-Sleep -Seconds 1 }
    $inv = Get-Content $invJson -Raw -Encoding UTF8 | ConvertFrom-Json
    $lineas = @()
    foreach ($p in $inv.PSObject.Properties) { $lineas += "$($p.Value)  ->  $base/i/$($p.Name)" }
    Set-Content (Join-Path $aqui "demo_url.txt") "$base/cerebro" -Encoding UTF8
    Set-Content (Join-Path $aqui "demo_enlaces.txt") $lineas -Encoding UTF8
    try { Set-Clipboard ($lineas -join "`r`n") } catch {}
    Write-Host ""
    Write-Host "=============================================================" -ForegroundColor Green
    Write-Host " ENLACES PERSONALES (copiados al portapapeles y en demo_enlaces.txt):" -ForegroundColor Green
    foreach ($x in $lineas) { Write-Host " $x" -ForegroundColor Green }
    Write-Host " Sin su enlace, nadie puede usar la demo." -ForegroundColor Green
    Write-Host "=============================================================" -ForegroundColor Green
    Write-Host ""
  } elseif ($l -match "ERR|error|failed") { Write-Host $l -ForegroundColor Yellow }
}
