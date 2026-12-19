# Adds the two charter lines the owner approved in A-35 (20 Dec 2026) to atelier/CHARTER.md.
# Why: only the owner edits the charter, so the owner runs this from the Inbox instead of pasting by hand.
# Safe to run twice: it does nothing if the lines are already there.
$ErrorActionPreference = 'Stop'
$f = Join-Path (Split-Path -Parent $PSScriptRoot) 'CHARTER.md'
$t = [IO.File]::ReadAllText($f)
if ($t.Contains('Security first: no agent on my PC can act as me')) { Write-Output 'charter already has the lines'; exit 0 }
$add = "`n`nAlso, added 20 Dec 2026:`n1. Security first: no agent on my PC can act as me. Only I can approve, answer, reopen or change a setting, my sign-in stays private, and what I approve is exactly what I saw.`n2. Then a read-only connector, started with atelier mcp, so Tuesday can tell me each project's status, what is waiting on me, what changed, and how a task is doing. It never performs or requests a decision of mine; for any decision it gives me the dashboard link."
$old = '- No change to how Atelier itself works (scheduling, runners, budgets, the auditor). The dashboard''s own server may only change to serve the screens.'
if (-not $t.Contains($old)) { throw 'The Out of bounds line has changed; edit the charter by hand instead.' }
$new = '- No change to how Atelier itself works (scheduling, runners, budgets, the auditor), except the security fixes and the read-only connector above. The dashboard''s own server may only change to serve the screens.'
$t = $t.Replace($old, $new)
$t = $t -replace '(It matters because managing the team has to cost me less time than doing the work myself\.)', ('$1' + $add.Replace('$', '$$'))
$tmp = "$f.tmp"
[IO.File]::WriteAllText($tmp, $t, (New-Object Text.UTF8Encoding $false))
Move-Item -Force $tmp $f
Write-Output 'charter updated'
