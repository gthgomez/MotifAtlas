# Per-user install. Run the reviewed script with the hash from the package
# report. No administrator access, service or scheduled startup is needed.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Archive,
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ExpectedSha256,
    [string]$Destination = (Join-Path $env:LOCALAPPDATA 'Programs\Motif Atlas'),
    [switch]$NoShortcut
)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT' -or -not [Environment]::Is64BitOperatingSystem) {
    throw 'Choose a Windows x64 computer.'
}
$source = (Get-Item -LiteralPath $Archive -ErrorAction Stop).FullName
$target = [IO.Path]::GetFullPath($Destination)
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'Motif Atlas.lnk'
if (Test-Path -LiteralPath $target) { throw "Choose an unused destination. Preserved $target" }
if (-not $NoShortcut -and (Test-Path -LiteralPath $link)) { throw "Start menu shortcut already exists. Preserved $link" }
if ((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -ne $ExpectedSha256) {
    throw 'The ZIP checksum does not match the package report. Nothing was installed.'
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::ExtractToDirectory($source, $target)
$runtime = Join-Path $target 'runtime\node.exe'
$launcher = Join-Path $target 'Motif Atlas.cmd'
$icon = Join-Path $target 'mark.ico'
$nodePin = 'ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c'
if ((Get-FileHash -LiteralPath $runtime -Algorithm SHA256).Hash -ne $nodePin) {
    throw 'Unexpected Windows runtime. Check the package without running it.'
}
& $launcher --check
if ($LASTEXITCODE -ne 0) { throw "The extracted application failed verification. Inspect $target" }
if (-not $NoShortcut) {
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($link)
    $shortcut.TargetPath = $launcher
    $shortcut.WorkingDirectory = $target
    $shortcut.Description = 'Motif Atlas | Local game audio studio'
    $shortcut.IconLocation = "$icon,0"
    $shortcut.Save()
    if ($shell.CreateShortcut($link).TargetPath -ne $launcher) {throw 'Unexpected shortcut target.'}
    Write-Output "Start menu shortcut $link"
}
Write-Output "Installed $target"
