# Lanza un pedido de molde con Blender + Moldboxer
# Uso:
#   powershell -ExecutionPolicy Bypass -File .\run_job.ps1 -Imagen "C:\ruta\logo.png" -Ancho 30 -Relieve 3 -Filas 2 -Columnas 3 -Unidades 1 -Zona ES
# Zonas: ES, EU1, EU2, AM, AS-OC, AF
param(
  [Parameter(Mandatory = $true)][string]$Imagen,
  [double]$Ancho = 30,
  [double]$Relieve = 3,
  [int]$Filas = 1,
  [int]$Columnas = 1,
  [double]$Separacion = 8,
  [int]$Unidades = 1,
  [string]$Zona = "ES"
)
$aqui = $PSScriptRoot
Write-Host "[1/4] Buscando Blender..." -ForegroundColor Cyan
$dir = "$env:USERPROFILE\Downloads\MoldboxerBlender\Moldboxer Blender"
$bl = Get-ChildItem $dir -Filter blender.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $bl) { Write-Host "No encuentro blender.exe en $dir" -ForegroundColor Red; exit 1 }
if (-not (Test-Path $Imagen)) { Write-Host "No existe la imagen: $Imagen" -ForegroundColor Red; exit 1 }
Write-Host "      $($bl.FullName)"

Write-Host "[2/4] Preparando pedido..." -ForegroundColor Cyan
$id = Get-Date -Format "yyyyMMdd_HHmmss"
$salida = Join-Path $aqui "pedidos\$id"
New-Item -ItemType Directory -Force $salida | Out-Null
$img = Join-Path $salida ("logo" + [IO.Path]::GetExtension($Imagen))
Copy-Item $Imagen $img
$job = [ordered]@{
  id = $id; imagen = $img
  ancho_mm = $Ancho; relieve_mm = $Relieve
  filas = $Filas; columnas = $Columnas; separacion_mm = $Separacion
  unidades = $Unidades; zona = $Zona
  salida = $salida; precios = (Join-Path $aqui "precios.json")
}
$jobPath = Join-Path $salida "job.json"
$job | ConvertTo-Json | Set-Content $jobPath -Encoding UTF8
Write-Host "      $salida"

Write-Host "[3/4] Ejecutando Blender + Moldboxer (no toques la ventana)..." -ForegroundColor Cyan
$py = Join-Path $aqui "mbx_job.py"
$proc = Start-Process -FilePath $bl.FullName -ArgumentList @("--python", "`"$py`"", "--", "`"$jobPath`"") -PassThru
$log = Join-Path $salida "log.txt"
$leidas = 0
while (-not $proc.HasExited) {
  Start-Sleep -Seconds 1
  if (Test-Path $log) {
    $lineas = @(Get-Content $log -Encoding UTF8)
    if ($lineas.Count -gt $leidas) {
      $lineas[$leidas..($lineas.Count - 1)] | ForEach-Object { Write-Host "      $_" }
      $leidas = $lineas.Count
    }
  }
}

Write-Host "[4/4] Resultado" -ForegroundColor Cyan
$res = Join-Path $salida "pedido.json"
if (Test-Path $res) {
  $p = Get-Content $res -Raw -Encoding UTF8 | ConvertFrom-Json
  Write-Host "Estado: $($p.estado)" -ForegroundColor Green
  if ($p.presupuesto) {
    $b = $p.presupuesto; $d = $b.desglose
    Write-Host ("Silicona {0} g/molde | Caja {1} g filamento, {2} h de impresion" -f $d.silicona_g_por_molde, $d.filamento_caja_g, $d.horas_impresion)
    Write-Host ("Diseno {0} EUR + {1} molde(s) x {2} EUR + envio {3} + comision {4}" -f $b.precio_diseno_eur, $b.unidades, $b.precio_molde_eur, $b.envio_eur, $b.comision_pago_eur)
    Write-Host ("TOTAL {0} EUR" -f $b.total_eur) -ForegroundColor Yellow
    if ($b.avisos) { $b.avisos | ForEach-Object { Write-Host "AVISO: $_" -ForegroundColor Red } }
  }
  if ($p.error) { Write-Host "Error: $($p.error)" -ForegroundColor Red }
} else {
  Write-Host "Blender se cerro sin generar pedido.json. Revisa $log" -ForegroundColor Red
}
Write-Host "Carpeta del pedido: $salida" -ForegroundColor Green
