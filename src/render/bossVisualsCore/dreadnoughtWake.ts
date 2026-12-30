import { Rectangle, Texture, type Sprite } from 'pixi.js';
import { RENDER_SCALE } from '@content/display';
import type { SpriteAtlas } from '../sprites/atlas';
import { V8_CS2_WASH_FRAMES } from './coreS2Fortress';

// The authored wash advances two rows every other tick. Keep the bow, contact foam
// and first eight pixels aft of the screws rigid. Below that, adjacent strips share
// the same edge and follow the hull's previous positions at one row per tick.
const STERN = 58;
const ROWS = 16;
const HISTORY = 256;
const PREFIX = 'v8b_cs2_wash_';

export class DreadnoughtWake {
  private readonly samples = new Float32Array(HISTORY);
  private lastTick = -1;
  private readonly frames = new Map<string, Texture[]>();

  reset(): void {
    this.lastTick = -1;
  }

  sample(tick: number, x: number): void {
    if (this.lastTick < 0 || tick !== this.lastTick + 1) this.samples.fill(x);
    this.samples[tick % HISTORY] = x;
    this.lastTick = tick;
  }

  /** Pre-cut texture views share the sector atlas. No per-frame allocation or uploads. */
  mount(atlas: SpriteAtlas): void {
    this.dispose();
    for (let i = 0; i < V8_CS2_WASH_FRAMES; i++) {
      const id = PREFIX + i;
      if (!atlas.has(id)) continue;
      const { texture, anchorY } = atlas.entry(id);
      const f = texture.frame;
      const head = Math.round(anchorY * f.height) + STERN;
      if (head >= f.height || f.height - head >= HISTORY) continue;
      const bands: Texture[] = [];
      for (let row = 0; row < f.height;) {
        const height = row === 0 ? head : Math.min(ROWS, f.height - row);
        bands.push(new Texture({
          source: texture.source,
          frame: new Rectangle(f.x, f.y + row, f.width, height),
          label: id + ':row' + row,
        }));
        row += height;
      }
      this.frames.set(id, bands);
    }
  }

  dispose(): void {
    for (const bands of this.frames.values()) for (const texture of bands) texture.destroy(false);
    this.frames.clear();
    this.reset();
  }

  draw(id: string, pool: { next(texture: Texture): Sprite }, x: number, y: number, opacity: number, alpha: number): boolean {
    const bands = this.frames.get(id);
    if (!bands || this.lastTick < 0) return false;
    const bow = bands[0]!;
    let top = Math.round(x * RENDER_SCALE);
    let row = Math.round((y + STERN) * RENDER_SCALE) - bow.height * RENDER_SCALE;
    for (let i = 0; i < bands.length; i++) {
      const band = bands[i]!;
      const h = band.height * RENDER_SCALE;
      let bottom = top;
      if (i > 0) {
        const index = this.lastTick + HISTORY - i * ROWS;
        const a = this.samples[(index - 1) % HISTORY]!;
        const b = this.samples[index % HISTORY]!;
        bottom = Math.round((a + (b - a) * alpha) * RENDER_SCALE);
      }
      const sprite = pool.next(band);
      sprite.anchor.set(0.5, 0);
      sprite.position.set(top, row);
      sprite.alpha = opacity;
      // Pixi's Y basis is (sin(skew.x), cos(skew.x)) * scale.y.
      sprite.skew.x = Math.atan2(bottom - top, h);
      sprite.scale.set(RENDER_SCALE, Math.hypot(bottom - top, h) / band.height);
      row += h;
      top = bottom;
    }
    return true;
  }
}
