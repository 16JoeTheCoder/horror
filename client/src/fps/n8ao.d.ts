// n8ao 2.1.2 ships no types: what ContactShadows.ts uses of it, read from its source.
declare module 'n8ao' {
  import type { Camera, Color, Material, Scene, Texture, WebGLRenderer, WebGLRenderTarget } from 'three';
  interface Quad { material: Material; dispose(): void }
  export class N8AOPass {
    constructor(scene: Scene, camera: Camera, width?: number, height?: number);
    configuration: {
      aoSamples: number; denoiseSamples: number; denoiseRadius: number; aoRadius: number; distanceFalloff: number; intensity: number; biasOffset: number; color: Color; gammaCorrection: boolean;
      halfRes: boolean; depthAwareUpsampling: boolean; autoRenderBeauty: boolean; transparencyAware: boolean; neuralDenoise: boolean;
    };
    scene: Scene; camera: Camera; autoDetectTransparency: boolean; bluenoise: Texture;
    beautyRenderTarget: WebGLRenderTarget; writeTargetInternal: WebGLRenderTarget; readTargetInternal: WebGLRenderTarget; accumulationRenderTarget: WebGLRenderTarget; depthDownsampleTarget: WebGLRenderTarget | null;
    depthMipAtlas: { dispose(): void }; effectShaderQuad: Quad; poissonBlurQuad: Quad; effectCompositerQuad: Quad; accumulationQuad: Quad; depthDownsampleQuad: Quad | null;
    standardCompositerMaterial: Material & { fragmentShader: string }; neuralCompositerMaterial: Material | null;
    setQualityMode(mode: 'Performance' | 'Low' | 'Medium' | 'High' | 'Ultra'): void;
    setDisplayMode(mode: 'Combined' | 'AO' | 'No AO' | 'Split' | 'Split AO'): void;
    setSize(width: number, height: number): void;
    render(renderer: WebGLRenderer, writeBuffer: WebGLRenderTarget, readBuffer: WebGLRenderTarget | null): void;
  }
}
