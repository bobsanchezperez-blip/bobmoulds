# Envía un correo de prueba con la configuración de correo.json
$dir = "$env:USERPROFILE\Downloads\MoldboxerBlender\Moldboxer Blender"
$py = Get-ChildItem $dir -Filter python.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $py) { Write-Host "No encuentro el Python de Blender en $dir" -ForegroundColor Red; exit 1 }
& $py.FullName (Join-Path $PSScriptRoot "correo.py")
