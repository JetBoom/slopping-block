# The Slopping Block

![The Slopping Block — Make no mistakes](src/lib/assets/logo.svg)

*Make no mistakes.*

A review board for AI-generated assets. Point it at a folder; every model, sound, texture, video and markdown/text idea in it (and its subfolders) shows up in a live grid. Mark each one **Keep**, **Revise** (with a comment saying what to change) or **Bad**. Agents pick up revision requests, claim them so no one else starts the same work, and deliver the next version next to the original.

- **No database.** The folder is the source of truth; reviews are hidden files next to each asset.
- **Live.** New files, folders and reviews appear for everyone viewing (WebSocket), including changes made on disk.
- **Phone friendly.** Works on a phone over Tailscale or any network.

Stack: SvelteKit 3 (adapter-node) · Svelte 5 · three.js · Bits UI · Tailwind 4 · chokidar · ws · pnpm.

## Run it

```sh
pnpm install
pnpm dev                 # http://localhost:5173, reviews ./samples
```

Production:

```sh
pnpm build
pnpm start               # http://0.0.0.0:3000, reads .env
```

| Env var | Default | |
| --- | --- | --- |
| `ASSETS_ROOT` | `./assets` (`./samples` in dev) | Folder to review. |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | Production server. |
| `WATCH_POLLING` | `false` | Poll instead of native file events (network shares, Docker Desktop). |
| `BODY_SIZE_LIMIT` | `512M` in Docker | Largest new version an agent can upload. |
| `ORIGIN` | – | Public URL when behind a proxy, so links given to agents are right. |

### Docker / Coolify

```sh
ASSETS_DIR=/srv/ai-assets docker compose up -d --build
```

`ASSETS_DIR` is mounted at `/assets` and must be writable. In Coolify, deploy the repo with the Docker Compose build pack, set `ASSETS_DIR` to the host folder your generators write to, and set `ORIGIN` to the public URL. WebSockets (`/ws`) go through Traefik without extra config.

## Reviewing

| | Key | Meaning |
| --- | --- | --- |
| Keep | `K` | Good, we'll use it. |
| Revise | `R` | Needs another version. Opens the comment box; the comment is what the agent will read. |
| Bad | `B` | Out, don't consider it any more. |
| Clear | `X` | Back to unreviewed. |

`←` `→` step through assets in the full-screen view; "Next after rating" moves on automatically. Links are shareable: `?dir=models&asset=models/crate.glb`.

Previews: glTF/GLB (incl. Draco/meshopt), FBX, OBJ, STL, PLY, DAE and 3MF in 3D. WAV/MP3/OGG/FLAC/M4A with waveforms. PNG/JPG/WebP/GIF/AVIF/SVG plus TGA/EXR/HDR, with tiling and a 3D material preview. MP4/WebM video. Markdown (rendered) and text. `.blend` files are listed but need exporting to `.glb` to preview.

### Versions

`crate.glb`, `crate_v2.glb`, `crate-v3.glb` and `crate.v4.glb` in the same folder are one asset in four versions. Cards show `v2/3`, the full-screen view has a version strip, and **Latest versions only** (view options) hides superseded ones.

### Where reviews live

`models/crate.glb` → `models/.crate.glb.status`:

```json
{
  "status": "revise",
  "updatedAt": "2026-12-17T12:15:37.111Z",
  "comments": [{ "text": "Darker planks, add a metal latch", "at": "2026-12-17T12:15:37.111Z" }],
  "claim": { "by": "claude-7f3a", "at": "…", "expiresAt": "…" },
  "revisedAs": "crate_v2.glb",
  "revisionOf": null
}
```

`status` is `keep`, `revise`, `bad` or `null`. A plain-text file containing just `keep` also works. Edits made on disk show up live, but agents should use the API below, because only the server can hand out claims safely.

## For agents: the revision queue

1. **List** open requests: assets marked Revise, not yet revised, and not claimed.
2. **Claim** one with a stable agent name. Claims last 30 minutes; claim again to extend. If someone else holds it you get an error, so pick another one.
3. Read the comments, download the file, and make the new version. Leave the original alone: the comments belong to it.
4. **Submit** the new file. It's saved as the next version (`crate.glb` → `crate_v2.glb`), linked both ways, and shows up as unreviewed. Your claim ends.
5. Can't finish? **Release** the claim.

### MCP (Claude Code and other MCP clients)

```sh
claude mcp add --transport http slopping-block http://<host>:3000/mcp
```

Tools: `list_revision_requests`, `claim_revision`, `get_asset`, `submit_revision` (with `text`, `content_base64`, or `existing` for a file already written into the folder), `release_claim`, `list_assets`.

### REST

```sh
H=http://localhost:3000
curl $H/api/agent/revisions
curl -X POST $H/api/agent/claim   -H 'content-type: application/json' -d '{"path":"models/crate.glb","agent":"me"}'
curl $H/api/agent/asset?path=models/crate.glb
curl -X POST "$H/api/agent/submit?path=models/crate.glb&agent=me" --data-binary @crate_v2.glb
curl -X POST $H/api/agent/submit  -H 'content-type: application/json' -d '{"path":"ideas/pitch.md","agent":"me","text":"# New pitch…"}'
curl -X POST $H/api/agent/release -H 'content-type: application/json' -d '{"path":"models/crate.glb","agent":"me"}'
```

There is no authentication: anyone who can reach the server can review and submit. Keep it on a private network (Tailscale, VPN) or put auth in front of it.

## Sample assets

`samples/` has three models, sounds and textures, plus markdown/text ideas. The scripts in `scripts/samples/` regenerate them (`pnpm samples` for sounds and textures; models need Blender, see that folder's README).

## Logo

`pnpm logo` rebuilds `src/lib/assets/logo.svg`, the favicon and `static/apple-touch-icon.png` from `scripts/logo/build-logo.mjs`. The scene is pixel art drawn in code; the wordmark is Comic Neue Bold (OFL) turned into paths so the slime drips hang off the real letter bottoms.
