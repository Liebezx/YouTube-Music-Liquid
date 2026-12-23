#Requires -Version 7.2
# Package the Windows release without publishing or exporting the signing key.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Executable,
    [Parameter(Mandatory)][string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$version = (Get-Content -Raw -LiteralPath "$root\src-tauri\tauri.conf.json" | ConvertFrom-Json).version
$binary = Get-Item -LiteralPath $Executable
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $binary.VersionInfo.ProductVersion -ne $version) {
    throw 'Executable version differs from project version.'
}
$target = Join-Path $OutputDirectory "YouTube-Music-Liquid-v$version-Windows-x64.zip"
if (Test-Path -LiteralPath $target) { throw "Already exists: $target" }
$work = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $work | Out-Null
try {
    $copy = Join-Path $work "YouTube Music Liquid v$version.exe"
    Copy-Item -LiteralPath $binary.FullName -Destination $copy
    Copy-Item -LiteralPath "$root\LICENSE","$root\THIRD_PARTY_NOTICES.md","$root\README.md" -Destination $work
    $hash = (Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash.ToLowerInvariant()
    $payload = [Text.Encoding]::UTF8.GetBytes("YouTube Music Liquid Windows x64`n$version`n$hash")
    $key = [Security.Cryptography.CngKey]::Open('Liebezx.YouTubeMusicLiquid.Updates.v1')
    $rsa = [Security.Cryptography.RSACng]::new($key)
    try {
        $expected = (Get-Content -LiteralPath "$root\src-tauri\src\release-public-key.txt" -Raw).Trim()
        if ([Convert]::ToBase64String($rsa.ExportRSAPublicKey()) -cne $expected) { throw 'Unexpected signing key' }
        $sig = $rsa.SignData($payload, [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
        "$version`n$([Convert]::ToBase64String($sig))" | Set-Content -LiteralPath "$work\liquid.sig" -Encoding ascii
    } finally {
        $rsa.Dispose()
        $key.Dispose()
    }
    [IO.Compression.ZipFile]::CreateFromDirectory($work, $target)
    Get-FileHash -LiteralPath $target
} finally {
    foreach ($file in @("YouTube Music Liquid v$version.exe",'LICENSE','README.md','THIRD_PARTY_NOTICES.md','liquid.sig')) {
        $path = Join-Path $work $file
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
    }
    [IO.Directory]::Delete($work)
}

