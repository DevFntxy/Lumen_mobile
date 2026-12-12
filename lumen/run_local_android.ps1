param(
  [string]$DeviceSerial
)

$ErrorActionPreference = 'Stop'
$appDirectory = $PSScriptRoot
$repositoryDirectory = Split-Path -Parent $appDirectory
$apiDirectory = Join-Path $repositoryDirectory 'lumen-api-test'

$adbCommand = Get-Command adb.exe -ErrorAction SilentlyContinue
$adbPath = if ($adbCommand) { $adbCommand.Source } else { $null }
if (-not $adbPath) {
  $sdkRoots = @($env:ANDROID_SDK_ROOT, $env:ANDROID_HOME)
  if ($env:LOCALAPPDATA) {
    $sdkRoots += Join-Path $env:LOCALAPPDATA 'Android\Sdk'
  }
  foreach ($sdkRoot in $sdkRoots) {
    if (-not [string]::IsNullOrWhiteSpace($sdkRoot)) {
      $candidate = Join-Path $sdkRoot 'platform-tools\adb.exe'
      if (Test-Path $candidate) {
        $adbPath = $candidate
        break
      }
    }
  }
}
if (-not $adbPath) {
  throw 'No encontré adb.exe. Instala Android Platform Tools o configura ANDROID_SDK_ROOT.'
}

$flutterCommand = Get-Command flutter -ErrorAction SilentlyContinue
if (-not $flutterCommand) {
  throw 'No encontré Flutter en PATH. Agrega flutter\bin a PATH e inténtalo de nuevo.'
}

function Get-ConnectedAndroidDevices {
  $output = & $script:adbPath devices
  if ($LASTEXITCODE -ne 0) {
    throw 'No se pudo consultar ADB. Revisa Android Platform Tools.'
  }
  $devices = @(
    $output | Select-Object -Skip 1 | ForEach-Object {
      if ($_ -match '^(\S+)\s+device(?:\s|$)') {
        $Matches[1]
      }
    }
  )
  return $devices
}

function Test-LocalApi {
  try {
    $response = Invoke-WebRequest `
      -Uri 'http://127.0.0.1:8000/health' `
      -TimeoutSec 3 `
      -UseBasicParsing
    $script:lastApiError = $null
    return $response.StatusCode -eq 200 -and $response.Content -match '"status"\s*:\s*"ok"'
  } catch {
    $script:lastApiError = $_.Exception.Message
    return $false
  }
}

function Start-LocalApi([switch]$Build) {
  Push-Location $script:apiDirectory
  try {
    if ($Build) {
      & docker compose up --build -d --wait
    } else {
      & docker compose up -d --wait
    }
    if ($LASTEXITCODE -ne 0) {
      throw 'Docker Compose no pudo iniciar el backend. Revisa lumen-api-test\.env y Docker Desktop.'
    }
  } finally {
    Pop-Location
  }
}

$devices = @(Get-ConnectedAndroidDevices)
if ($DeviceSerial) {
  if ($devices -notcontains $DeviceSerial) {
    throw "El dispositivo '$DeviceSerial' no está conectado o no autorizó la depuración USB."
  }
} elseif ($devices.Count -eq 1) {
  $DeviceSerial = $devices[0]
} elseif ($devices.Count -eq 0) {
  throw 'No hay un Android autorizado en ADB. Conecta el celular por USB y acepta la autorización de depuración.'
} else {
  throw "Hay varios dispositivos conectados ($($devices -join ', ')). Indica uno con -DeviceSerial."
}

if (-not (Test-LocalApi)) {
  Write-Warning "El API no responde ($script:lastApiError). Intentando iniciarlo con Docker Compose..."
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'Docker no está disponible y el API local no responde.'
  }
  Start-LocalApi -Build
  $deadline = (Get-Date).AddSeconds(90)
  while (-not (Test-LocalApi) -and (Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 2
  }
  if (-not (Test-LocalApi)) {
    throw "El API no quedó saludable en 90 segundos: $script:lastApiError"
  }
}

Write-Host "API local saludable: http://127.0.0.1:8000"
Write-Host "Compilando LUMEN para Android ($DeviceSerial)..."
Push-Location $appDirectory
try {
  & $flutterCommand.Source build apk --debug `
    --dart-define=LUMEN_API_BASE_URL=http://127.0.0.1:8000
  if ($LASTEXITCODE -ne 0) {
    throw 'Falló la compilación Flutter.'
  }
} finally {
  Pop-Location
}

$apkPath = Join-Path $appDirectory 'build\app\outputs\flutter-apk\app-debug.apk'
if (-not (Test-Path $apkPath)) {
  throw "No se encontró el APK generado: $apkPath"
}

& $adbPath -s $DeviceSerial install -r $apkPath
if ($LASTEXITCODE -ne 0) {
  throw 'No se pudo instalar LUMEN. Desbloquea el teléfono y revisa el permiso de instalación por USB.'
}

& $adbPath -s $DeviceSerial reverse tcp:8000 tcp:8000
if ($LASTEXITCODE -ne 0) {
  throw 'No se pudo crear el túnel USB al API en el puerto 8000.'
}

& $adbPath -s $DeviceSerial shell am start -n com.example.lumen/.MainActivity
if ($LASTEXITCODE -ne 0) {
  throw 'La app se instaló, pero Android no pudo abrir LUMEN.'
}

Write-Host 'LUMEN está abierta. Mantén esta ventana activa: recuperará el túnel si el USB se reconecta.'
Write-Host 'Presiona Ctrl+C para detener la supervisión.'
$deviceWasConnected = $true
$nextApiCheck = (Get-Date).AddSeconds(5)
$nextApiRecovery = Get-Date

try {
  while ($true) {
    $devices = @(Get-ConnectedAndroidDevices)
    if ($devices -contains $DeviceSerial) {
      & $adbPath -s $DeviceSerial reverse tcp:8000 tcp:8000 | Out-Null
      if ($LASTEXITCODE -ne 0) {
        throw 'ADB vio el teléfono pero no pudo restaurar el túnel USB.'
      }
      if (-not $deviceWasConnected) {
        Write-Host "Teléfono reconectado; túnel API restaurado en $DeviceSerial."
      }
      $deviceWasConnected = $true
    } else {
      if ($deviceWasConnected) {
        Write-Warning 'Se perdió la conexión USB. Esperando que el teléfono vuelva a ADB...'
      }
      $deviceWasConnected = $false
    }

    if ((Get-Date) -ge $nextApiCheck) {
      $nextApiCheck = (Get-Date).AddSeconds(5)
      if (-not (Test-LocalApi) -and (Get-Date) -ge $nextApiRecovery) {
        Write-Warning "El API dejó de responder ($script:lastApiError). Reiniciando servicios..."
        Start-LocalApi
        $nextApiRecovery = (Get-Date).AddSeconds(15)
      }
    }
    Start-Sleep -Seconds 2
  }
} finally {
  Write-Host 'Supervisión detenida. La app y los servicios no se desinstalaron.'
}
