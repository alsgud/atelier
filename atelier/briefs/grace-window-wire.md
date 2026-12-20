# Face ID grace window: the /api/action additions (C-23)

Lead ruling 2026-12-20 on request bvgu (from vh24). The contracts file is frozen behind an approved gate, so this
ruling lives here and in the header comment of `lib/owner-signatures.mjs`, which vh24 owns. The signed-action wire
format itself is in that header comment (t9jq).

- **Grace window.** After a risky action verified with a passkey, that device session alone has a window
  (`ownerGraceMinutes`, default 240 since the owner's 20 Dec "maybe hours"; was 15). A risky action without `faceId` is covered **only when the request says
  `useGrace: true`**; without it, the reply is `403 needs-face-id` with `signWith`, as before. The page's unsigned
  probe at the tap is never covered. The page sends `useGrace: true` only for the decision it sends after the Undo
  hold, and skips the Face ID prompt at the tap while `graceUntil` is in the future. A covered action still checks
  the item's version and writes a "covered by" record.
- **`graceUntil`.** Every `/api/action` reply and `/api/overview` carry it: an ISO time, or `null`.
- **`owner-grace {minutes}`.** A new risky action, 0 to 720 (0 means always ask; was 0 to 60). It is never covered by a window. Out
  of range gives `400`, code `bad-value`, before any Face ID.
- **Known limit until C-21.** `ownerGraceMinutes` is in config.json, which agents can still write until they run
  under their own account. A window still opens only after a real Face ID. Inside a window, anything holding that
  device's session cookie can approve without Face ID. C-21 closes the config write.
