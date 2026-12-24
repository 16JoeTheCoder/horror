// Contact shadows (CS17.5): N8AO at half resolution, inside the one drawing of the scene. Its own way would be a second target without
// antialiasing and the scene twice more for what is transparent. Here an empty mesh is the first transparent thing in the list: when its turn comes
// everything solid stands, and the shadow is multiplied into the HDR target. Light beams, lasers, mist and sky are drawn after it, the gun and the
// faces after those, so none of them ever gets any, and nothing is copied or clamped on the way.
import * as THREE from 'three';
import { N8AOPass } from 'n8ao';

export type AoQuality = 'off' | 'low' | 'medium';
export type AoMode = 'Combined' | 'Split' | 'AO' | 'No AO';
/** Metres: a person, a trench, a trolley. */
const RADIUS = 1.6, FALLOFF = 0.65, INTENSITY = 2.2;
/** What nearly touches does not count. Without it every flat wall loses a few percent and a closed room 7%; with it the corners do the work. */
const BIAS = 0.12;
/** The last step of N8AO mixes the shadow with the picture. With white in place of the picture it gives the bare factor, in every display mode. */
const PICTURE = 'vec4 sceneTexel = texture2D(sceneDiffuse, vUv);';

export class ContactShadows {
  private n8: N8AOPass | null = null; private quality: AoQuality = 'low'; private mode: AoMode = 'Combined';
  private readonly able: boolean; private readonly nothing = new THREE.Scene(); private readonly cue: THREE.Mesh;
  /** How often it has run. */
  frames = 0;

  constructor(private renderer: THREE.WebGLRenderer, private target: THREE.WebGLRenderTarget) {
    this.able = renderer.extensions.has('EXT_color_buffer_float'); // its depth is 32 bit
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
    const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, colorWrite: false, fog: false });
    const cue = this.cue = new THREE.Mesh(g, m); cue.name = 'contact_shadows'; cue.frustumCulled = false; cue.renderOrder = -1e9; cue.visible = false; cue.matrixAutoUpdate = false;
    cue.onBeforeRender = (_r, scene, camera) => this.run(scene as THREE.Scene, camera);
  }

  /** The scene that gets them. */
  attach(scene: THREE.Scene) { scene.add(this.cue); }
  set(q: AoQuality) { if (q === this.quality) return; this.quality = q; if (q === 'off') this.free(); else if (this.n8) this.tune(this.n8, q); }
  /** Around the drawing for the player's own eyes. Every other view of the scene, the screens of the desk above all, goes without. */
  begin() { this.cue.visible = this.able && this.quality !== 'off'; }
  end() { this.cue.visible = false; }
  resize() { this.n8?.setSize(this.target.width, this.target.height); }

  private tune(p: N8AOPass, q: 'low' | 'medium') {
    p.setQualityMode(q === 'low' ? 'Low' : 'Medium'); const c = p.configuration;
    c.halfRes = true; c.depthAwareUpsampling = true; c.aoRadius = RADIUS; c.distanceFalloff = FALLOFF; c.intensity = INTENSITY; c.biasOffset = BIAS; c.color = new THREE.Color(0x000000); c.gammaCorrection = false;
  }
  private make(q: 'low' | 'medium'): N8AOPass {
    const t = this.target, p = new N8AOPass(this.nothing, new THREE.PerspectiveCamera(), t.width, t.height);
    p.autoDetectTransparency = false; p.configuration.transparencyAware = false; p.configuration.autoRenderBeauty = false; p.beautyRenderTarget.dispose(); p.beautyRenderTarget = t;
    this.tune(p, q); p.setDisplayMode(this.mode); p.setSize(t.width, t.height);
    const m = p.standardCompositerMaterial; if (!m.fragmentShader.includes(PICTURE)) throw new Error('n8ao has moved its last step');
    m.fragmentShader = m.fragmentShader.replace(PICTURE, 'vec4 sceneTexel = vec4(1.0);'); m.blendSrc = THREE.ZeroFactor; m.blendDst = THREE.SrcColorFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; this.blend(p);
    return p;
  }
  private blend(p: N8AOPass) { p.standardCompositerMaterial.blending = this.mode === 'AO' ? THREE.NoBlending : THREE.CustomBlending; }

  private run(scene: THREE.Scene, camera: THREE.Camera) {
    const R = this.renderer, t = this.target; if (this.quality === 'off' || R.getRenderTarget() !== t) return;
    const p = this.n8 ??= this.make(this.quality), depth = t.resolveDepthBuffer, mips = t.texture.generateMipmaps, shadows = R.shadowMap.autoUpdate, due = R.shadowMap.needsUpdate;
    R.shadowMap.autoUpdate = R.shadowMap.needsUpdate = false; t.texture.generateMipmaps = false;
    // Drawing nothing hands over the depth of all that is solid so far.
    t.resolveDepthBuffer = true; R.render(this.nothing, camera); t.resolveDepthBuffer = false;
    p.scene = scene; p.camera = camera; p.render(R, t, null); this.frames++;
    t.resolveDepthBuffer = depth; t.texture.generateMipmaps = mips; R.shadowMap.autoUpdate = shadows; R.shadowMap.needsUpdate = due; R.setRenderTarget(t);
  }

  /** For the checks. */
  show(mode: AoMode) { this.mode = mode; if (this.n8) { this.n8.setDisplayMode(mode); this.blend(this.n8); } }
  stats() {
    const c = this.n8?.configuration;
    return { active: this.able && this.quality !== 'off' && !!this.n8, halfRes: !!c?.halfRes, quality: this.quality, beautyHalfFloat: (this.n8?.beautyRenderTarget ?? this.target).texture.type === THREE.HalfFloatType, gammaCorrection: !!c?.gammaCorrection,
      aoSamples: c?.aoSamples ?? 0, denoiseSamples: c?.denoiseSamples ?? 0, size: this.n8 ? [this.n8.writeTargetInternal.width, this.n8.writeTargetInternal.height] : [0, 0], frames: this.frames };
  }

  /** Off means off: nothing of it stays on the graphics card. */
  private free() {
    const p = this.n8; if (!p) return; this.n8 = null;
    for (const x of [p.writeTargetInternal, p.readTargetInternal, p.accumulationRenderTarget, p.depthDownsampleTarget, p.depthMipAtlas, p.bluenoise, p.effectShaderQuad, p.poissonBlurQuad, p.effectCompositerQuad, p.accumulationQuad, p.depthDownsampleQuad, p.neuralCompositerMaterial]) x?.dispose();
  }
  dispose() { this.free(); this.cue.removeFromParent(); this.cue.geometry.dispose(); (this.cue.material as THREE.Material).dispose(); }
}
