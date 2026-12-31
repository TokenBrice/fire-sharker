# Fire Sharker

[Play Fire Sharker in your browser](https://tokenbrice.github.io/fire-sharker/)

A vertical arcade shooter for touch, keyboard, and gamepad. Fly solo or play local co-op with a keyboard and a controller, or two controllers. Progress saves in this browser.

Press Enter at the title screen, then select a plane to launch. Move with the arrow keys or WASD, fire with Space or Z, drop a bomb with X, and pause with Esc. Hold Shift for Focus, press V or E to use a fitted Active Module, and press T or Tab to toggle autofire.

On a touchscreen, tap the title, choose a plane, and tap Launch. On tall phones, drag anywhere in the arena to bring up the floating stick. Use your other thumb for Focus, Bomb and any fitted actions. The buttons fade when a pilot or danger passes underneath and still respond to touch. Tap Pause to find Fullscreen on supported devices. Wider layouts have a separate steering pad on the left.

Tap Focus to toggle precision movement. Touch flight supports solo and online co-op in both the Core and Classic campaigns on phones, foldables, and tablets.

The floating stick stays active until you return to center or lift your finger. To try relative steering, add `?touch=relative` to the game URL. Drag across the pad for a short movement and lift to stop. Both modes respect each aircraft’s speed and Focus.

Focus also changes your shot with some weapon upgrades. With Cyan Shrike’s Choke, Focus narrows the fan at full range with an extra close-range bonus; release Focus for the wide sweep. During boss fights, brass corners mark the parts guarding a core you just hit. Parts marked **OPT** count toward Full Dismantle even after the core opens.

## Campaigns

Choose from six planes and 20 playable stages. **Core** spans 10 sectors in five Acts, each sector with its own boss. Refit after S1–S8, with two Overhaul picks at S5. S9 leads straight to the finale. Destroy every hardpoint by the time the last core falls on a Core boss to earn one of six Trophy Boons.

**Classic** opens with a mini-boss stage and has nine end bosses from C2 through C10. Refit after each of the first nine stages. Both campaigns offer 23 System Modules with room for six per pilot. Arcade Pure skips refits.

Beat the Core finale to unlock Threat Ranks 1–5. Each plane earns its own badges, starting at Threat 0. See the [design guide](CORE_DESIGN.md) for plane stats and boss rewards.

## Run locally

With Node.js (`^22.22.2 || ^24.15.0 || >=26.0.0`, CI pins Node 26) and pnpm (`>=9.0.0`, CI pins pnpm 10) installed, run `pnpm install --frozen-lockfile` and `pnpm dev`. Use `pnpm build` to produce the static site in `dist/`.

To run or package the optional Tauri v2 desktop shell, install Rust (`>= 1.90`) and either run standalone `pnpm dlx @tauri-apps/cli@2 dev` / `pnpm dlx @tauri-apps/cli@2 build`, or install `@tauri-apps/cli@2` locally (or `cargo install tauri-cli --version ^2`) to use `pnpm tauri:dev` / `pnpm tauri:build` (or `cargo tauri dev` / `cargo tauri build`).

## Online co-op

On the Flight Deck, choose **2P Online** on touchscreens or **Play with a friend** on desktop. Create a Core or Classic room and share its invite link, QR code, or eight-character code. Each pilot chooses an aircraft and presses **Ready to fly**. Each device uses its own touch controls, keyboard, or gamepad. Each pilot makes their own refit picks.

For two phones on the same Wi-Fi, run `pnpm dev --host 0.0.0.0` and open the displayed network address on the first phone before sharing the invite. The dev and preview servers include the room service. Switching away from an active game holds the sortie for both pilots. A disconnected device can reclaim its seat for two minutes with its original tab open. Resume on each device that is holding the sortie. Closing or refreshing a tab discards its local simulation.

### Hosting the relay

The static client stays on GitHub Pages. Clients on GitHub Pages show the room service as unavailable until the GitHub Actions repository variable `VITE_COOP_URL` is configured and Pages is rebuilt.

#### Cloudflare Workers + Durable Objects (recommended, Free plan)

`server/cloudflare/` wraps the shared room protocol in a SQLite-backed Durable Object compatible with the Cloudflare Workers Free plan:

1. Authenticate and deploy the Worker:
   ```bash
   npx wrangler login
   npx wrangler deploy --config server/cloudflare/wrangler.jsonc
   ```
   Wrangler prints the Worker URL (for example `https://fire-sharker-coop.<your-subdomain>.workers.dev`). `COOP_ORIGINS` defaults to `https://tokenbrice.github.io` in `server/cloudflare/wrangler.jsonc`.
2. Point GitHub Pages at the deployed relay and rebuild:
   ```bash
   gh variable set VITE_COOP_URL --body "wss://fire-sharker-coop.<your-subdomain>.workers.dev/coop"
   gh workflow run pages.yml
   ```

Storage writes fit the Free plan's 100,000 rows a day. The relay saves a room at once when it changes structurally (create, join, ready, start, refit pick, hold, disconnect, reconnect, finish). Combat inputs alone are saved at most every 2 seconds, about 2,000 rows an hour with alarms instead of one or more rows per input. Incoming messages are now the tighter limit: Cloudflare bills 20 WebSocket messages as one of the plan's 100,000 daily requests, so two pilots sending 60 inputs a second each use about 21,600 an hour, or roughly 4.5 hours of play a day across all rooms.

A room that goes idle saves its last inputs before it can hibernate. If Cloudflare restarts the object mid-combat, for example during `wrangler deploy`, up to 2 seconds of inputs can be lost. The pilots are then told that the room ended; they never continue out of sync.

#### Standalone Node process

Alternatively, run one persistent Node process with `pnpm install --frozen-lockfile` and `pnpm coop:relay`. The relay reads `PORT` (default 8787) and `HOST` (default 0.0.0.0), serves `/health`, and accepts WebSocket upgrades at `/coop`. Put the relay behind HTTPS with WebSocket upgrades enabled, set `COOP_ORIGINS=https://tokenbrice.github.io` (comma-separated for multiple origins), set `VITE_COOP_URL` to `wss://<your-host>/coop`, and rebuild Pages.

Behind a reverse proxy, also set `TRUST_PROXY=1`. Otherwise the relay sees every player as the proxy's address and they share one set of limits. The relay then uses the last `X-Forwarded-For` entry, or the last `Forwarded` entry when the first header has no valid address. The proxy must append the client's address to `X-Forwarded-For` or overwrite the header, and strip any `Forwarded` header it does not set itself, so clients cannot forge the address. Leave it unset when clients connect directly, because they could forge the header.

| Variable | Default | Limit per IP address (per /64 for IPv6) |
| --- | --- | --- |
| `COOP_MAX_SOCKETS_PER_IP` | 32 | Open connections; more are refused with HTTP 429 |
| `COOP_MAX_ROOMS_PER_IP` | 16 | Open rooms |
| `COOP_CREATE_LIMIT` | 10 | Rooms created per window |
| `COOP_CREATE_WINDOW_MS` | 60000 | Length of that window |

On both relays, a host who leaves the app to share the invite keeps an unstarted room for two minutes.
