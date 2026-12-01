// Post-processing for the 'high' graphics tier: a soft bloom that only catches truly bright things
// (crystals, server LEDs, unicorn horns, sun glints, motes, sparkles), a gentle vignette that pulls the
// eye to the island, and ACES tone mapping (the composer renders to a linear HDR buffer, so the
// renderer's own tone mapping no longer applies and must be redone here as the last effect).
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';

export function PostFX() {
  return (
    <EffectComposer multisampling={4} enableNormalPass={false}>
      <Bloom mipmapBlur luminanceThreshold={0.92} luminanceSmoothing={0.12} intensity={0.55} radius={0.7} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.32} darkness={0.42} eskil={false} />
    </EffectComposer>
  );
}
