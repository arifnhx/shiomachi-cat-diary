param(
    [Parameter(Mandatory = $true)][string]$ClipsDir,
    [Parameter(Mandatory = $true)][string]$OutPath,
    [string]$BgmPath = "",
    [double]$BgmVolume = 0.10,
    [string]$SubtitlesPath = ""
)

$clips = Get-ChildItem -Path $ClipsDir -Filter "*.mp4" | Sort-Object Name
if ($clips.Count -eq 0) {
    throw "No .mp4 clips found in $ClipsDir"
}

$outDir = Split-Path -Parent $OutPath
if ($outDir -and -not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
}

$inputArgs = @()
$concatInputs = ""
$totalDur = 0.0

for ($i = 0; $i -lt $clips.Count; $i++) {
    $inputArgs += @("-i", $clips[$i].FullName)
    $concatInputs += "[$i`:v][$i`:a]"
    $durStr = ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 $clips[$i].FullName
    $totalDur += [double]$durStr
}

$fadeOutStart = [math]::Max(0.0, $totalDur - 1.2)
$vOutLabel = "[vconcat]"
$vFilterTail = ""

if ($SubtitlesPath -and (Test-Path $SubtitlesPath)) {
    $escapedSub = ($SubtitlesPath -replace '\\', '/' -replace ':', '\:')
    $vFilterTail = ";[vconcat]subtitles='$escapedSub':force_style='FontName=Arial,FontSize=22,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=1.5,Shadow=0.8,MarginV=28'[vfinal]"
    $vOutLabel = "[vfinal]"
}

if ($BgmPath -and (Test-Path $BgmPath)) {
    $bgmIdx = $clips.Count
    $inputArgs += @("-i", $BgmPath)
    $filter = "${concatInputs}concat=n=$($clips.Count):v=1:a=1[vconcat][adlg]${vFilterTail};[$bgmIdx`:a]aresample=48000,volume=$BgmVolume[abgm];[adlg][abgm]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,afade=t=in:st=0:d=0.3,afade=t=out:st=$fadeOutStart`:d=1.2,alimiter=limit=0.95[aout]"
} else {
    $filter = "${concatInputs}concat=n=$($clips.Count):v=1:a=1[vconcat][adlg]${vFilterTail};[adlg]aresample=48000,afade=t=in:st=0:d=0.3,afade=t=out:st=$fadeOutStart`:d=1.2,alimiter=limit=0.95[aout]"
}

& ffmpeg -y @inputArgs `
    -filter_complex $filter `
    -map $vOutLabel -map "[aout]" `
    -c:v libx264 -crf 18 -preset medium -pix_fmt yuv420p `
    -c:a aac -b:a 192k -ar 48000 `
    -movflags +faststart `
    $OutPath

Write-Host "Assembled $($clips.Count) clips (~$([math]::Round($totalDur, 2))s) -> $OutPath"
