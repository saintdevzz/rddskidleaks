# Skidleaks Pastes

Anonymous pastebin — no login needed. Part of the Skidleaks server
(`server.js`, zero dependencies, Node >= 18).

## Routes

| Route | What it does |
| --- | --- |
| `GET /pastes` | New-paste form |
| `POST /api/pastes` | Create a paste (JSON or form-encoded) |
| `GET /pastes/<id>` | View a paste (HTML-escaped) |
| `GET /pastes/raw/<id>` | View a paste as raw `text/plain` |

Create example:

```sh
curl -X POST https://skidleaks.com/api/pastes \
  -H "Content-Type: application/json" \
  -d '{"content":"hello world","title":"hi","expiry":"never"}'
# {"id":"Ab3dEf7h","url":"/pastes/Ab3dEf7h","rawUrl":"/pastes/raw/Ab3dEf7h","expiresAt":null}
```

`expiry` is one of `never` (default), `3600`, `86400`, `604800`, `2592000` (seconds).

## Limits

- Max paste size: 64 KiB (`MAX_PASTE_BYTES`, default `65536`)
- Create: 10/min and 100/hour per IP
- Read (view + raw): 180/min per IP
- General paste routes: 300/min per IP
- Over-limit requests get `429` with a `Retry-After` header

Paste IDs are 8 characters from a 57-symbol alphabet (unguessable,
collision-checked). Pastes are stored as `<id>.txt` + `<id>.json`
metadata in `DATA_DIR` (default `./data/pastes`) and expired pastes
are deleted automatically.

## Run

```sh
npm start            # PORT=3000 by default
# or: docker build -t skidleaks . && docker run -p 3000:3000 -v skidleaks-data:/app/data skidleaks
```

Environment: `PORT`, `HOST`, `DATA_DIR`, `MAX_PASTE_BYTES`,
`TRUST_PROXY=1` (set this when behind Cloudflare/a proxy so rate
limiting uses the real client IP from `X-Forwarded-For`).

## Deploying on skidleaks.com

The pastebin needs this Node server as the origin — it cannot run on
static-only hosting (e.g. GitHub Pages). Examples: run `server.js`
on a VPS, or use Docker, then point `skidleaks.com` at it directly
or through a Cloudflare Tunnel / Cloudflare proxy (with
`TRUST_PROXY=1`). The server also serves the existing site from
`src/` at `/`, so one process covers both.
