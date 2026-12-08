# Arranca la web de Bobmoulds en http://localhost:8787 usando el Python de Blender
# Si ya había un servidor de Bobmoulds en ese puerto (una versión anterior), lo para antes.
# Uso: powershell -ExecutionPolicy Bypass -File .\iniciar_web.ps1
$aqui = $PSScriptRoot
$puerto = 8787
$dir = "$env:USERPROFILE\Downloads\MoldboxerBlender\Moldboxer Blender"
$py = Get-ChildItem $dir -Filter python.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $py) { Write-Host "No encuentro el Python de Blender en $dir" -ForegroundColor Red; exit 1 }

$viejos = Get-NetTCPConnection -LocalPort $puerto -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique
foreach ($id in $viejos) {
  $p = Get-Process -Id $id -ErrorAction SilentlyContinue
  if ($p -and $p.ProcessName -like "python*") {
    Write-Host "Parando el servidor anterior (proceso $id)..." -ForegroundColor Yellow
    Stop-Process -Id $id -Force
  }
}
Start-Sleep -Milliseconds 500

Start-Job -ScriptBlock { Start-Sleep -Seconds 2; Start-Process "http://localhost:8787/cerebro" } | Out-Null
& $py.FullName (Join-Path $aqui "server.py")
