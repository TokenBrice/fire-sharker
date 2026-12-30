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

#### Standalone Node process

Alternatively, run one persistent Node process with `pnpm install --frozen-lockfile` and `pnpm coop:relay`. The relay reads `PORT` (default 8787) and `HOST` (default 0.0.0.0), serves `/health`, and accepts WebSocket upgrades at `/coop`. Put the relay behind HTTPS with WebSocket upgrades enabled, set `COOP_ORIGINS=https://tokenbrice.github.io` (comma-separated for multiple origins), set `VITE_COOP_URL` to `wss://<your-host>/coop`, and rebuild Pages.
