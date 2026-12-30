# Impor rekaman suara dari folder audio/ (nama file asli rekaman) ke resources/audio/
# dengan nama kata yang dipakai aplikasi. File asli tidak diubah.
#
# Setiap file: hening di awal & akhir dipotong, volume disamakan (rata-rata -18 dB, puncak
# maksimal -1 dB), disimpan Opus mono 48 kHz. Jalankan ulang setiap kali rekaman diganti:
#   powershell -ExecutionPolicy Bypass -File scripts\import-audio.ps1
# Butuh ffmpeg di PATH.

# 'Continue': ffmpeg menulis log ke stderr; kegagalannya dicek lewat $LASTEXITCODE.
$ErrorActionPreference = 'Continue'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$src = Join-Path $root 'audio'
$out = Join-Path $root 'resources\audio'

# nama file sumber (tanpa ekstensi) → nama kata di aplikasi
$map = [ordered]@{
  'bell'            = 'bel'
  'nomor antrian'   = 'nomor-antrean'
  'silahkan-menuju' = 'silakan-menuju'
  'silahkan ke'     = 'silakan-ke'
  # Tujuan panggilan per layanan (services.audio_key): Setor → kasir, Kredit → divisi kredit,
  # CS (pengaduan / rekening koran) → cs
  'kasir'           = 'kasir'
  'divisi-kredit'   = 'customer-service', 'divisi-kredit'
  'cs'              = 'cs'
  'teller'          = 'teller'
  'meja'            = 'meja'
  'loket'           = 'loket'
  'counter'         = 'counter'
  'belas'           = 'belas'
  'puluh'           = 'puluh'
  'ratus'           = 'ratus'
  'seratus'         = 'seratus'
  'ribu'            = 'ribu'
  'seribu'          = 'seribu'
  'nol'             = 'nol'
}
$digits = 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan'
for ($i = 1; $i -le 9; $i++) { $map["$i"] = $digits[$i - 1] }
$map['10'] = 'sepuluh'
$map['11'] = 'sebelas'
for ($i = 12; $i -le 99; $i++) { $map["$i"] = "$i" }   # rekaman bilangan utuh (opsional)
foreach ($c in 'abcdefghijklmnopqrstuvwxyz'.ToCharArray()) { $map["$c"] = "$c" }

function Find-Source([string]$name) {
  foreach ($ext in '.wav', '.mp3', '.ogg', '.m4a') {
    $f = Join-Path $src ($name + $ext)
    if (Test-Path -LiteralPath $f) { return $f }
  }
  return $null
}

function Measure-Volume([string]$file, [string]$filter) {
  $log = & ffmpeg -hide_banner -nostats -i $file -af "$filter,volumedetect" -f null - 2>&1 | Out-String
  $mean = [double]([regex]::Match($log, 'mean_volume: (-?[\d.]+) dB').Groups[1].Value)
  $max = [double]([regex]::Match($log, 'max_volume: (-?[\d.]+) dB').Groups[1].Value)
  return @{ Mean = $mean; Max = $max }
}

# Ganti seluruh isi resources/audio agar tidak tercampur suara lain.
New-Item -ItemType Directory -Force $out | Out-Null
Get-ChildItem $out -File | Remove-Item

$trim = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02,' +
        'areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.04,areverse'
$done = @()
foreach ($name in $map.Keys) {
  $file = Find-Source $name
  if (-not $file) { continue }
  $filter = if ($name -eq 'bell') { 'aformat=channel_layouts=mono' } else { "aformat=channel_layouts=mono,$trim" }
  $vol = Measure-Volume $file $filter
  $target = if ($name -eq 'bell') { -20 } else { -18 }
  $gain = [Math]::Min($target - $vol.Mean, -1 - $vol.Max)
  foreach ($key in @($map[$name])) {
    & ffmpeg -hide_banner -loglevel error -y -i $file -af "$filter,volume=$($gain.ToString('0.0', [Globalization.CultureInfo]::InvariantCulture))dB" `
      -ar 48000 -c:a libopus -b:a 64k (Join-Path $out "$key.ogg")
    if ($LASTEXITCODE -ne 0) { throw "ffmpeg gagal: $file" }
    $done += $key
  }
}

$unused = Get-ChildItem $src -File | Where-Object { -not $map.Contains($_.BaseName) } | ForEach-Object Name
Write-Host "Diimpor $($done.Count) file ke $out"
if ($unused) { Write-Host "Tidak dipakai (duplikat / tidak dikenal): $($unused -join ', ')" }
