<#
  Kirim pembaruan: build APK, pasang ke HP yang tersambung, push, lalu terbitkan rilis GitHub
  (aplikasi di HP lain menampilkan popup update). Sebelum menjalankan: naikkan versi,
  tulis catatannya di frontend\src\riwayat.txt, commit.
  Contoh: python "$HOME\.claude\antre.py" powershell -ExecutionPolicy Bypass -File rilis.ps1
#>
param([switch]$TanpaPasang) # terbitkan saja, mis. untuk menguji popup update di HP
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$Repo = "rynnn10/apkdeteksitbs" # harus sama dengan REPO di Updater.kt
function Assert-Ok($Langkah) { if ($LASTEXITCODE -ne 0) { throw "$Langkah gagal" } }

$v = [regex]::Match((Get-Content app\build.gradle.kts -Raw), 'versionName = "([^"]+)"').Groups[1].Value
$catatan = (((Get-Content frontend\src\riwayat.txt -Raw -Encoding UTF8) -split "(?m)^## ")[1]).Trim()
if (-not $catatan.StartsWith("$v ")) { throw "riwayat.txt belum punya catatan untuk v$v" }

$ErrorActionPreference = "Continue" # npm/gradle/adb/git menulis info ke stderr; cek kode keluar
if (git status --porcelain --untracked-files=no -- frontend/src app/src/main/java app/build.gradle.kts backend) {
    throw "Masih ada perubahan kode belum di-commit."
}

Push-Location frontend; npm run build; Assert-Ok "build tampilan"; Pop-Location
Remove-Item app\src\main\assets\* -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item frontend\dist\* app\src\main\assets\ -Recurse -Force
# mesin ONNX (13 MB) hanya ikut kalau modelnya ada
if (-not (Test-Path app\src\main\assets\model_onnx_yolo\best.onnx)) {
    Remove-Item app\src\main\assets\ort, app\src\main\assets\assets\*.wasm -Recurse -Force -ErrorAction SilentlyContinue
}
.\gradlew.bat assembleDebug --console=plain; Assert-Ok "gradle"
$apk = "app\build\outputs\apk\debug\app-debug.apk"

# satu HP bisa muncul dua kali (IP dan mDNS): pasang sekali per nomor seri
adb start-server; Start-Sleep 5 # HP Wi-Fi baru muncul beberapa detik setelah adb menyala
$sudah = @{}
foreach ($hp in @(adb devices | Select-String "\sdevice$" | ForEach-Object { ($_ -split "\s+")[0] } | Where-Object { $_ -notlike "emulator-*" -and -not $TanpaPasang })) {
    $seri = "$(adb -s $hp shell getprop ro.serialno)".Trim()
    if ($sudah[$seri]) { continue }
    adb -s $hp install -r $apk; Assert-Ok "pasang ke $hp"
    $sudah[$seri] = $true
}

if (-not $sudah.Count) { Write-Host "PERINGATAN: tidak ada HP tersambung, tidak dipasang." -ForegroundColor Yellow }

git push origin HEAD; Assert-Ok "git push"
if (@(gh release list --repo $Repo -L 100 --json tagName -q ".[].tagName") -contains "v$v") {
    Write-Host "v$v sudah pernah dirilis." -ForegroundColor Yellow
    return
}
New-Item -ItemType Directory -Force build\rilis | Out-Null
Copy-Item $apk "build\rilis\TBSDeteksi-v$v.apk" -Force
Copy-Item $apk build\rilis\TBSDeteksi.apk -Force   # nama tetap: dipakai aplikasi untuk update
Copy-Item frontend\src\riwayat.txt build\rilis\riwayat.txt -Force
[IO.File]::WriteAllText("$PSScriptRoot\build\rilis\catatan.txt", ($catatan -replace "^.*\r?\n", ""))
gh release create "v$v" "build\rilis\TBSDeteksi-v$v.apk" build\rilis\TBSDeteksi.apk build\rilis\riwayat.txt `
    --repo $Repo --title "TBS Deteksi $v" --notes-file build\rilis\catatan.txt --target (git rev-parse HEAD) --latest
Assert-Ok "terbitkan rilis"

# baru dianggap terbit kalau alamat "latest" yang dibaca aplikasi sudah menunjuk versi ini
foreach ($i in 1..30) {
    if ("$(curl.exe -sI https://github.com/$Repo/releases/latest | Select-String "^location:")".Trim().EndsWith("/v$v")) {
        Write-Host "TERBIT: v$v" -ForegroundColor Green; exit 0
    }
    Start-Sleep 10
}
throw "v$v belum muncul sebagai versi terbaru"
