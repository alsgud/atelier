# The secure dashboard address: why it stopped opening (21 Dec 2026)

## In short

**The dashboard and its secure address are working when tested from the PC. I changed nothing.** The error you saw, `ERR_TUNNEL_CONNECTION_FAILED`, is what a browser shows when it sends a page through a **proxy** (a VPN or go-between) and the proxy cannot reach it. A proxy out on the internet cannot reach your private Tailscale address. `127.0.0.1:4747` still opens because browsers normally never send that address through a proxy.

This cause is **likely, not proven**: the PC's own Windows settings showed no proxy in use, so it would have to be inside the browser, and I did not look inside your browser. I also could not test from your phone.

## What to do (your side)

On the PC, stop at the first step that works:

1. Open https://desktop-3ibmd8i.tail5bd6c8.ts.net:4443/#/inbox in a private (incognito) window. Extensions are normally off there. If it opens, a VPN or proxy extension is the likely cause.
2. Open your browser's extensions page and turn off any VPN, proxy, ad-block or "web protection" extension, especially one added or updated around 20-21 Dec. If you want to keep it, add `*.ts.net` to its bypass (exclude) list.
3. Try a different browser. If you were using a browser built into another app, use your normal one.

On the phone:

1. Open the Tailscale app and check it says Connected.
2. Settings > General > VPN & Device Management: Tailscale should be the VPN that is on. Turn off any other VPN, proxy or content filter.
3. Settings > Wi-Fi > (i) next to your network > Configure Proxy: should be Off.
4. Try the address in Safari.

If it still fails, the useful things to send back are: which browser app on each device, and whether the private window worked.

## What I checked

Run on the PC at about 02:37 local time, 21 Dec. All read-only.

| Check | Result |
|---|---|
| `tailscale status` | `BackendState: Running`, no health warnings, version 1.104.5 |
| `tailscale serve status --json` | 4443 → `http://127.0.0.1:4747` and 4444 → `http://127.0.0.1:4748` both present |
| `curl -skv https://desktop-3ibmd8i.tail5bd6c8.ts.net:4443/` | connects to 100.68.40.15, **HTTP 200** |
| `curl -skv https://desktop-3ibmd8i.tail5bd6c8.ts.net:4444/` | connects, HTTP 404 (same as port 4748 directly, so expected for `/`) |
| Same two without `-k` | certificate accepted (`ssl_verify_result=0`) |
| `curl http://127.0.0.1:4747/` and `:4748/` | 200 and 404 |
| Name lookup (system, and 1.1.1.1) | both give 100.68.40.15 |
| `netsh winhttp show proxy` | "Direct access (no proxy server)" |
| Windows user proxy (`HKCU` Internet Settings) | `ProxyEnable=0`, `ProxyServer` empty, `AutoConfigURL` empty |
| Windows "detect settings automatically" | on (connection flags = 9), but the name `wpad` does not resolve, and .NET's system proxy lookup gives a direct connection for the 4443 address |
| Proxy environment variables | none |
| VPN or proxy software (services, processes, network adapters) | none found by name; only the Ethernet and Tailscale adapters are up |
| Atelier's own code (`lib`, `bin`, `dashboard`, `atelier/scripts`) | no proxy setting found |
| Tailscale program file | dated 2 Nov, so no sign of a recent Tailscale update |

`tailscale status` also shows two iPhones: `iphone183` was connected directly over your home network, and `iphone-12` was offline (last seen about 13 hours earlier). If your phone is `iphone-12`, Tailscale was not connected on it around the time of testing.

## What I changed

Nothing. Both routes were already there, so no `tailscale serve` command was run that changes anything. No proxy setting, port or route was touched.

## Not checked

- Browser extensions, browser policies and browser start-up switches. A command that read them was stopped by the Atelier guard, which blocks commands it reads as opening a window, and I did not work around it.
- Anything on the phone.
- What the routes or proxy settings were when the failure happened; this shows their state at the time of testing.
