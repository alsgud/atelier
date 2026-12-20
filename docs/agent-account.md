# The agents' own Windows account

Right now every agent runs as you, so any of them could read your secrets or act as you. This setup gives them a separate Windows account, `atelier-agent`, that can't do either. It runs once, takes about 5 minutes, and doesn't change how agents work today. They keep running as you until the switch is turned on later (a separate step).

**Run it** from an administrator PowerShell (right-click PowerShell, "Run as administrator"), signed in as yourself:
`atelier setup agent-account`
To see every step without changing anything, add `--dry-run` (no administrator needed). Running it again is safe. It repairs the folder rights and keeps the password.

## What it does

1. **Makes the account.** A standard user (not an administrator) with a long random password that nobody types and that never expires. It is hidden from the sign-in screen.
2. **Keeps the password where only you can read it.** It goes in `.atelier\agent-account.xml`, locked to your Windows sign-in on this PC (Windows DPAPI). Atelier uses it to start agents as that account.
3. **Makes its folders in `C:\atelier-agent`.** These sit outside your user folder because node and git refuse to work otherwise. Only you, SYSTEM and administrators get full rights. The agent account gets:
   - **can change**: `clones` (its git checkouts), `runs` (progress, evidence, and the `out` folder where it leaves requests for you), `lessons` and `home` (its scratch space and Claude settings). A rule on these keeps you able to read anything it makes.
   - **can only read**: `tools` (its copy of the Atelier commands, refreshed from your latest commit within a minute), `base` (the branches you hand it) and `view` (a read-only copy of the board).
   - **can't touch**: each run's `receipts` folder, which only you write, plus your user folder, `.atelier`, your repos and your secrets.
4. **Checks itself.** As the new account, it tries to open your dashboard secret, your Claude sign-in and its own password file, and to change your Atelier state. Every attempt must be refused. It also checks that node and git work in its folders, that a program it runs has no window and stops with everything it started, and that fetching its work runs none of its code as you. It checks it can't lock you out of its files, and that its `atelier` command leaves a request in its `out` folder. Each check prints PASS or FAIL with a plain reason. It cleans up after itself.

## How to undo it

`atelier setup agent-account --remove`, from an administrator PowerShell. It closes anything the account is running, then deletes the account and its profile folder, its sign-in-screen hiding, the password file and `C:\atelier-agent`. Branches you already fetched into your repos are not affected. If the switch has been turned on, it asks you to turn it off first. If Windows is still holding the profile folder, the account is kept, switched off. Restart the PC and run `--remove` again.
