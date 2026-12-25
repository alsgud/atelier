# Installs Addy Osmani's agent-skills plugin (https://github.com/addyosmani/agent-skills, MIT) in the owner's own
# Claude Code, for their user. Atelier's agents and leads don't load it: every Atelier session starts with it turned
# off (lib/guard.mjs OWNER_PLUGINS_OFF).
#
#   powershell -ExecutionPolicy Bypass -File atelier\scripts\install-agent-skills.ps1            the real install
#   ... -DryRun                    the same steps in a throwaway config folder, deleted afterwards
#   ... -DryRun -ConfigDir <dir>   the same, in that folder, which is kept
#
# Safe to run twice. Asks nothing and changes no git settings. The plugin's publisher pins no version, so this
# installs whatever GitHub holds today: it says which, and removes it again if anything in it would run by itself.
# ASCII only: Windows PowerShell reads a script without a byte-order mark in the local code page.
param([switch]$DryRun, [string]$ConfigDir = '')

$Plugin = 'agent-skills@addy-agent-skills'
$Market = 'addy-agent-skills'
$Url = 'https://github.com/addyosmani/agent-skills.git'
$Reviewed = '702dac3bb2282d8c88c003acb15070e21331cd08'
$ErrorActionPreference = 'Continue'

$real = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $env:USERPROFILE '.claude' }
$temp = $false
$saved = @{}
foreach ($n in 'CLAUDE_CONFIG_DIR', 'GIT_TERMINAL_PROMPT', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0', 'GIT_CONFIG_KEY_1', 'GIT_CONFIG_VALUE_1') {
    $saved[$n] = [Environment]::GetEnvironmentVariable($n, 'Process')
}

function Stop-Install([string]$why) { throw $why }

# Runs claude and returns what it printed; a failure stops the script with that text.
function Invoke-Claude {
    $out = & claude @args 2>&1 | ForEach-Object { "$_" }
    if ($LASTEXITCODE -ne 0) { Stop-Install ("'claude $($args -join ' ')' failed: " + (($out -join ' ').Trim())) }
    return ($out -join "`n")
}

function Get-Installed {
    $list = Invoke-Claude plugin list --json | ConvertFrom-Json
    return @($list | Where-Object { $_.id -eq $Plugin -and $_.scope -eq 'user' })[0]
}

# Everything Claude Code would run by itself from a plugin folder.
function Get-SelfRunning([string]$dir) {
    $found = @()
    foreach ($rel in 'hooks\hooks.json', '.mcp.json', '.lsp.json', 'monitors', 'settings.json', 'output-styles', 'bin') {
        if (Test-Path (Join-Path $dir $rel)) { $found += $rel }
    }
    $manifest = Get-Content -Raw -Encoding UTF8 (Join-Path $dir '.claude-plugin\plugin.json') | ConvertFrom-Json
    foreach ($field in 'hooks', 'mcpServers', 'lspServers', 'monitors', 'outputStyles', 'settings') {
        if ($manifest.PSObject.Properties.Name -contains $field) { $found += "plugin.json: $field" }
    }
    return $found
}

$code = 1
try {
    if (-not (Get-Command claude -ErrorAction SilentlyContinue)) { Stop-Install 'Claude Code (the claude command) is not on PATH. Install it, then run this again.' }
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Stop-Install 'git is not on PATH. Install Git for Windows, then run this again.' }

    if ($DryRun) {
        if (-not $ConfigDir) {
            $ConfigDir = Join-Path ([IO.Path]::GetTempPath()) ("agent-skills-dryrun-" + [guid]::NewGuid().ToString('N'))
            $temp = $true
        }
        $ConfigDir = [IO.Path]::GetFullPath($ConfigDir)
        if ($ConfigDir.TrimEnd('\') -ieq [IO.Path]::GetFullPath($real).TrimEnd('\')) { Stop-Install 'A dry run cannot use your real Claude Code folder. Give -ConfigDir another one.' }
        New-Item -ItemType Directory -Force $ConfigDir | Out-Null
        $env:CLAUDE_CONFIG_DIR = $ConfigDir
        Write-Output "DRY RUN: using the throwaway folder $ConfigDir. Your Claude Code is not touched."
    } elseif ($ConfigDir) {
        Stop-Install '-ConfigDir only goes with -DryRun.'
    }

    # The plugin is listed as a GitHub repo, which git may fetch over SSH (needing a key). For this process only,
    # send GitHub's SSH addresses over HTTPS instead: nothing is written to any git settings file.
    $env:GIT_TERMINAL_PROMPT = '0'
    $env:GIT_CONFIG_COUNT = '2'
    $env:GIT_CONFIG_KEY_0 = 'url.https://github.com/.insteadOf'
    $env:GIT_CONFIG_VALUE_0 = 'git@github.com:'
    $env:GIT_CONFIG_KEY_1 = 'url.https://github.com/.insteadOf'
    $env:GIT_CONFIG_VALUE_1 = 'ssh://git@github.com/'

    $markets = Invoke-Claude plugin marketplace list --json | ConvertFrom-Json
    if (@($markets | Where-Object { $_.name -eq $Market }).Count) {
        Write-Output "Marketplace $Market is already added."
    } else {
        Invoke-Claude plugin marketplace add $Url | Out-Null
        Write-Output "Added the marketplace from $Url"
    }

    $have = Get-Installed
    if ($have) {
        Write-Output 'The plugin is already installed.'
    } else {
        Invoke-Claude plugin install $Plugin --scope user | Out-Null
        $have = Get-Installed
        if (-not $have) { Stop-Install 'Claude Code said it installed the plugin, but does not list it.' }
    }
    if (-not $have.enabled) { Invoke-Claude plugin enable $Plugin --scope user | Out-Null }

    $runs = @(Get-SelfRunning $have.installPath)
    if ($runs.Count) {
        Invoke-Claude plugin uninstall $Plugin --scope user | Out-Null
        Stop-Install ("This version would run things by itself ($($runs -join ', ')), which the reviewed one did not. It has been uninstalled; ask Atelier to review it.")
    }

    $skills = @(Get-ChildItem -Directory (Join-Path $have.installPath 'skills') -ErrorAction SilentlyContinue).Count
    Write-Output ''
    Write-Output "Installed: $Plugin, version $($have.version), $skills skills."
    Write-Output "Folder:    $($have.installPath)"
    $sha = @($have.gitCommitSha, $have.version) | Where-Object { $_ -match '^[0-9a-f]{40}$' } | Select-Object -First 1
    if (-not $sha) {
        $record = Join-Path $env:CLAUDE_CONFIG_DIR 'plugins\installed_plugins.json'
        if (-not $env:CLAUDE_CONFIG_DIR) { $record = Join-Path $real 'plugins\installed_plugins.json' }
        if (Test-Path $record) { $sha = @((Get-Content -Raw -Encoding UTF8 $record | ConvertFrom-Json).plugins.$Plugin)[0].gitCommitSha }
    }
    if ($sha -eq $Reviewed) { Write-Output 'It is the same commit Atelier reviewed.' }
    else { Write-Output "Commit $sha; Atelier reviewed $Reviewed. Nothing in this one runs by itself." }
    Write-Output 'Checked: no hooks, MCP servers or other parts that run by themselves.'
    Write-Output ''
    Write-Output 'How to use it: start a new Claude Code session. Skills are picked up when they fit, or type /agent-skills: to see'
    Write-Output 'its commands (spec, plan, build, test, review, ship and others). Atelier agents and leads do not load it.'
    Write-Output "To remove it:  claude plugin uninstall $Plugin ; claude plugin marketplace remove $Market"
    Write-Output ''
    Write-Output 'RESULT: OK'
    $code = 0
} catch {
    Write-Output "RESULT: FAILED - $($_.Exception.Message)"
} finally {
    foreach ($n in $saved.Keys) { [Environment]::SetEnvironmentVariable($n, $saved[$n], 'Process') }
    if ($temp -and (Test-Path $ConfigDir)) { Remove-Item -Recurse -Force $ConfigDir -ErrorAction SilentlyContinue }
}
exit $code
