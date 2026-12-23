// Weather on the glass of the body camera: drops where the rain can reach it, and breath when it is close, cold and quick. Two
// numbers for BodycamPass and nothing else: no geometry, no draw call, nothing compiled later. Both only swell and dry; nothing
// blinks. Reduced flashes stops the drops from running and leaves the breath out.
export class LensWeather {
  gentle = false;
  /** Drops on the glass, and mist from the mouth, 0..1. */
  rain = 0; fog = 0;
  private t = 0;
  /** Every frame. open = the sky is above you; spray = 0..1, falling water next to you; pitch = where the camera looks, + = up;
   *  air = 0..1, how hard you breathe (fear, or running). */
  update(dt: number, v: { rain: number; open: boolean; spray: number; pitch: number; air: number }): void {
    const c = (x: number) => Math.min(1, Math.max(0, x)), wet = Math.max(v.open ? c(v.rain) * c(0.55 + 0.75 * v.pitch) : 0, c(v.spray) * 0.8);
    this.rain += (wet - this.rain) * (1 - Math.exp(-dt / (wet > this.rain ? 1.6 : 5))); if (this.rain < 0.004) this.rain = 0;
    // In and out: it mists over fast and clears slowly, faster the harder you breathe.
    const air = this.gentle ? 0 : c((v.air - 0.18) / 0.55); this.t += dt * (0.30 + 0.38 * air); const out = Math.max(0, Math.sin(this.t * 6.2832)) ** 1.6 * air; this.fog += (out - this.fog) * (1 - Math.exp(-dt / (out > this.fog ? 0.22 : 0.75))); if (this.fog < 0.004) this.fog = 0;
  }
  clear() { this.rain = this.fog = 0; }
}
