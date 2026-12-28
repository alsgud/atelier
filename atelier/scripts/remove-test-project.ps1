# Takes the made-up project "greengate" off the project list. A test left it in the real Atelier home on 28 Dec 2026.
# It MOVES, never deletes: projects\greengate.json and the folder projects\greengate go to
# removed\greengate-<time stamp>\ inside the home, under the same names, so the owner can put them back.
# The home is $env:ATELIER_HOME if set, else .atelier in the user profile. Tests always set ATELIER_HOME.
# It refuses, moving nothing, when the project is still real: repos.json names it, a card in board\ has
# "project: greengate", or projects\greengate holds anything but map\areas.json, map\names.json, map\opened
# and map\state.json. Safe to run twice: when neither is left, it says so and exits 0.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File remove-test-project.ps1 [-DryRun]
param([switch]$DryRun)

$ErrorActionPreference = 'Stop'
$project = 'greengate'
$allowed = @('map/areas.json', 'map/names.json', 'map/opened', 'map/state.json')

$home_ = if ($env:ATELIER_HOME) { $env:ATELIER_HOME } else { Join-Path $env:USERPROFILE '.atelier' }
$file = Join-Path $home_ "projects\$project.json"
$folder = Join-Path $home_ "projects\$project"

function Refuse([string]$why) {
  Write-Output "Not removed: $why Nothing was moved. Look at it yourself, then run this again."
  exit 1
}

# 1) Still named in the repo list?
$repos = Join-Path $home_ 'repos.json'
if (Test-Path -LiteralPath $repos -PathType Leaf) {
  $text = [System.IO.File]::ReadAllText($repos)
  if ($text -match ('"' + [regex]::Escape($project) + '"')) {
    Refuse "$project is still in repos.json, so it is a real project."
  }
}

# 2) Any card on the board for it?
$board = Join-Path $home_ 'board'
if (Test-Path -LiteralPath $board -PathType Container) {
  foreach ($card in Get-ChildItem -LiteralPath $board -Filter '*.md' -File) {
    foreach ($line in [System.IO.File]::ReadAllLines($card.FullName)) {
      if ($line -match ('^project:\s*"?' + [regex]::Escape($project) + '"?\s*$')) {
        Refuse "a card on the board ($($card.Name)) belongs to $project, so it is a real project."
      }
    }
  }
}

# 3) Anything in the folder besides the four made-up map files?
$folderExists = Test-Path -LiteralPath $folder -PathType Container
if ($folderExists) {
  $base = (Resolve-Path -LiteralPath $folder).Path.TrimEnd('\')
  foreach ($item in Get-ChildItem -LiteralPath $folder -Recurse -Force) {
    $rel = $item.FullName.Substring($base.Length + 1).Replace('\', '/')
    if ($item.PSIsContainer) {
      if ($rel -ne 'map' -and -not ($allowed | Where-Object { $_.StartsWith("$rel/") })) {
        Refuse "projects\$project has a folder ($rel) that is not part of the made-up project."
      }
    } elseif (-not ($allowed -contains $rel)) {
      Refuse "projects\$project has a file ($rel) that is not part of the made-up project."
    }
  }
}

$fileExists = Test-Path -LiteralPath $file -PathType Leaf
if (-not $fileExists -and -not $folderExists) {
  Write-Output "$project is already gone from $home_. Nothing to do."
  exit 0
}

# Same time stamp for both parts, so they travel together; a second move in the same second gets a suffix.
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$dest = Join-Path $home_ "removed\$project-$stamp"
for ($n = 2; Test-Path -LiteralPath $dest; $n++) { $dest = Join-Path $home_ "removed\$project-$stamp-$n" }

$moves = @()
if ($fileExists) { $moves += ,@($file, (Join-Path $dest "$project.json")) }
if ($folderExists) { $moves += ,@($folder, (Join-Path $dest $project)) }

if ($DryRun) {
  Write-Output "Dry run: nothing will be moved."
  foreach ($m in $moves) { Write-Output "Would move $($m[0]) to $($m[1])" }
  exit 0
}

New-Item -ItemType Directory -Force -Path $dest | Out-Null
foreach ($m in $moves) {
  # A file another program holds open is retried briefly, then reported, not forced.
  $done = $false
  for ($try = 1; $try -le 5 -and -not $done; $try++) {
    try { Move-Item -LiteralPath $m[0] -Destination $m[1]; $done = $true }
    catch { if ($try -eq 5) { throw }; Start-Sleep -Milliseconds 300 }
  }
  Write-Output "Moved $($m[0]) to $($m[1])"
}
Write-Output "$project is off the project list. The parts are in $dest, to put back if needed."
exit 0
