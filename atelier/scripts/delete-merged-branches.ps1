# Deletes the finished design/task branches the owner's 20 Dec scan found, and the worktrees that hold them.
# Why: the lead's session may only read git, so the owner runs this from the Inbox (A-34 asked for it).
# Safe to run twice: a branch or worktree that's already gone is skipped. It never forces: a worktree with
# uncommitted changes is left in place and reported, and a branch git calls unmerged is kept unless listed
# in $copied (98vq: its only file, the research report, was copied to main in 05656a4).
param([switch]$DryRun)
$ErrorActionPreference = 'Continue'
Set-Location (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
$names = '37h3','57cv','6umt','hn3n','hspr','pjv7','t652','ysk4','98vq','xhen'
# Landed as content copies, not commits: 98vq's report (05656a4), xhen's dashboard files via a46b -> a7nb (4cac338).
$copied = @('98vq','xhen')
$wt = @{}
$cur = $null
foreach ($l in (git worktree list --porcelain)) {
  if ($l -like 'worktree *') { $cur = $l.Substring(9) }
  elseif ($l -like 'branch refs/heads/*') { $wt[$l.Substring(18)] = $cur }
}
foreach ($n in $names) {
  $b = "atelier/$n"
  git show-ref --verify --quiet "refs/heads/$b"
  if ($LASTEXITCODE -ne 0) { Write-Output "$b already gone"; continue }
  if ($wt.ContainsKey($b)) {
    $p = $wt[$b]
    $dirty = git -C $p status --porcelain 2>$null
    if ($dirty) { Write-Output "$b kept: its worktree $p has uncommitted changes"; continue }
    if ($DryRun) { Write-Output "would remove worktree $p" } else { git worktree remove $p; if ($LASTEXITCODE -ne 0) { Write-Output "$b kept: could not remove worktree $p"; continue } }
  }
  $flag = if ($copied -contains $n) { '-D' } else { '-d' }
  if ($DryRun) { Write-Output "would delete $b ($flag)" } else { git branch $flag $b; if ($LASTEXITCODE -ne 0) { Write-Output "$b kept: git refused to delete it" } }
}
Write-Output 'done'
