# Fire Sharker

[Play Fire Sharker in your browser](https://tokenbrice.github.io/fire-sharker/)

A vertical arcade shooter for touch, keyboard, and gamepad. Fly solo or play local co-op with a keyboard and a controller, or two controllers. Progress saves in this browser.

Press Enter at the title screen, then select a plane to launch. Move with the arrow keys or WASD, fire with Space or Z, drop a bomb with X, and pause with Esc.

On a touchscreen, tap the title, choose a plane, and tap Launch. Slide anywhere in the left pad to fly and tap Focus to toggle precision movement. Touch flight supports solo and online co-op in both the Core and Classic campaigns on phones, foldables, and tablets.

## Run locally

With Node.js 26 and pnpm 10 installed, run `pnpm install --frozen-lockfile` and `pnpm dev`. Use `pnpm build` to produce the static site in `dist/`.

## Online co-op

On the Flight Deck, choose **2P Online** on touchscreens or **Play with a friend** on desktop. Create a Core or Classic room and share its invite link, QR code, or eight-character code. Each pilot chooses an aircraft and presses **Ready to fly**. Each device uses its own touch controls, keyboard, or gamepad. Each pilot makes their own refit picks.

For two phones on the same Wi-Fi, run `pnpm dev --host 0.0.0.0` and open the displayed network address on the first phone before sharing the invite. The dev and preview servers include the room service. Switching away from an active game holds the sortie for both pilots. A disconnected device can reclaim its seat for two minutes with its original tab open. Resume on each device that is holding the sortie. Closing or refreshing a tab discards its local simulation.

### Hosting the relay

The static client can stay on GitHub Pages. Run one persistent Node process for the WebSocket relay with `pnpm install --frozen-lockfile` and `pnpm coop:relay`. The relay reads `PORT` (default 8787) and `HOST` (default 0.0.0.0), serves `/health`, and accepts WebSocket upgrades at `/coop`. Rooms live in memory and expire on process restart. Put the relay behind HTTPS with WebSocket upgrades enabled and set `COOP_ORIGINS=https://tokenbrice.github.io` (comma-separated for multiple origins).

Set the GitHub Actions repository variable `VITE_COOP_URL` to the public relay address, such as `wss://relay.example.org/coop`, then rebuild Pages. Clients on GitHub Pages show the room service as unavailable until this variable is configured.
