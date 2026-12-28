$entry = Join-Path $PSScriptRoot 'dist/cli.js'
if (-not (Test-Path -LiteralPath $entry -PathType Leaf)) {
  [Console]::Error.WriteLine('MultiPlay is not built. See README.md for setup.')
  exit 2
}
& node.exe $entry @args
exit $LASTEXITCODE
