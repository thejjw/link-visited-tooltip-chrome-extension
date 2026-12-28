$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$repo = Split-Path $PSScriptRoot
$extension = Join-Path $repo 'extension'
$output = Join-Path $repo 'extension.zip'
$manifest = Get-Content (Join-Path $extension 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$required = @('manifest.json', $manifest.background.service_worker, $manifest.options_ui.page,
    'settings.js', 'policy.js', 'options.js', 'options.css', '_locales/en/messages.json', '_locales/ko/messages.json')
$required += $manifest.content_scripts.js
$required += $manifest.icons.PSObject.Properties.Value
$required += $manifest.action.default_icon.PSObject.Properties.Value
# Build from an explicit allowlist; never ship local development files.
if (Test-Path -LiteralPath $output) { Remove-Item -LiteralPath $output }
$zip = [IO.Compression.ZipFile]::Open($output, 'Create')
try {
    foreach ($name in ($required | Sort-Object -Unique)) {
        $source = Join-Path $extension $name
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $source, $name)
    }
} finally { $zip.Dispose() }
$zip = [IO.Compression.ZipFile]::OpenRead($output)
try {
    foreach ($name in $required) {
        if (!$zip.GetEntry($name).Length) { throw "Missing or empty: $name" }
    }
    Write-Output "Verified $($zip.Entries.Count) files for $($manifest.version)"
} finally { $zip.Dispose() }
