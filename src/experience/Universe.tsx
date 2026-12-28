import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import vertexShader from './shaders/universe.vert.glsl?raw';
import fragmentShader from './shaders/universe.frag.glsl?raw';
import { EIN_GALAXY, GALAXY, journey } from './journey';
import { buildStarMap } from './starfield';

function v3(v: [number, number, number]) {
  return new THREE.Vector3(v[0], v[1], v[2]);
}

/**
 * Полноэкранная рей-марчинг вселенная: гравитационное линзирование,
 * аккреционный диск с короной, струи, кольцо Эйнштейна, реальное звёздное
 * небо (HYG), туманность и обсерваторные оверлеи (сетка, кольца, плоский режим).
 */
export function Universe() {
  const gl = useThree((s) => s.gl);
  const bufferSize = useMemo(() => new THREE.Vector2(), []);
  // Карта реальных звёзд: 2048×1024 на ПК, 1024×512 на мобильных.
  const starMap = useMemo(() => buildStarMap(journey.live.mobile), []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uResolution: { value: new THREE.Vector2(1920, 1080) },
          uTime: { value: 0 },
          uCamPos: { value: new THREE.Vector3(0, 10, 100) },
          uCamRight: { value: new THREE.Vector3(1, 0, 0) },
          uCamUp: { value: new THREE.Vector3(0, 1, 0) },
          uCamFwd: { value: new THREE.Vector3(0, 0, -1) },
          uTanHalfFov: { value: Math.tan((46 * Math.PI) / 360) },
          uAspect: { value: 16 / 9 },
          uSteps: { value: 140 },
          uStepScale: { value: 1.04 },
          uPixelAngle: { value: 0.0008 },
          uOctaves: { value: 1 },
          uNebulaOct: { value: 3 },
          uLowCost: { value: 0 },
          uStarLayers: { value: 4 },
          uStars: { value: 1 },
          uNebula: { value: 0.8 },
          uGalaxy: { value: 1 },
          uGalaxyDir: { value: v3(GALAXY.dir) },
          uGalaxyRight: { value: v3(GALAXY.right) },
          uGalaxyUp: { value: v3(GALAXY.up) },
          uGalaxySize: { value: 0.066 },
          uEinGain: { value: 0.46 },
          uEinDir: { value: v3(EIN_GALAXY.dir) },
          uEinRight: { value: v3(EIN_GALAXY.right) },
          uEinUp: { value: v3(EIN_GALAXY.up) },
          uEinSize: { value: EIN_GALAXY.size },
          uStarMap: { value: starMap },
          uCatGain: { value: 3.4 },
          uDiskInner: { value: 3.0 },
          uDiskOuter: { value: 6.8 },
          uDiskBrightness: { value: 1.0 },
          uDiskDoppler: { value: 0.9 },
          uDiskSpin: { value: 1.0 },
          uDiskHaze: { value: 1.0 },
          uRingBrightness: { value: 1.0 },
          uJet: { value: 0 },
          uSignal: { value: 0 },
          uGrid: { value: 0 },
          uFlat: { value: 0 },
          uRings: { value: 0 },
          uHighlight: { value: 0 },
        },
      }),
    [starMap],
  );

  useEffect(
    () => () => {
      material.dispose();
      starMap.dispose();
    },
    [material, starMap],
  );

  useFrame(() => {
    const live = journey.live;
    const c = live.camera;
    const s = live.channels;
    const preset = live.quality.preset;
    const u = material.uniforms;
    const obs = live.mode === 'observatory';

    gl.getDrawingBufferSize(bufferSize);
    u.uResolution.value.copy(bufferSize);
    u.uTime.value = live.time;

    u.uCamPos.value.set(c.pos[0], c.pos[1], c.pos[2]);
    u.uCamRight.value.set(c.right[0], c.right[1], c.right[2]);
    u.uCamUp.value.set(c.up[0], c.up[1], c.up[2]);
    u.uCamFwd.value.set(c.fwd[0], c.fwd[1], c.fwd[2]);
    u.uTanHalfFov.value = c.tanHalf;
    u.uAspect.value = c.aspect;

    u.uSteps.value = preset.steps;
    u.uStepScale.value = preset.stepScale;
    u.uNebulaOct.value = preset.nebulaOct;
    u.uLowCost.value = preset.lowCost ? 1 : 0;
    u.uStarLayers.value = preset.starLayers;
    u.uPixelAngle.value = (2 * c.tanHalf) / Math.max(1, bufferSize.y);

    u.uStars.value = s.stars;
    u.uNebula.value = s.nebula;
    u.uGalaxy.value = s.galaxy;
    u.uCatGain.value = preset.lowCost ? 2.9 : 3.4;

    u.uDiskBrightness.value = s.disk;
    u.uDiskDoppler.value = s.doppler;
    u.uDiskHaze.value = s.haze;
    u.uRingBrightness.value = s.ring;
    u.uJet.value = s.jet;
    u.uSignal.value = s.signal;

    // Оверлеи обсерватории и подсветка выносок.
    const o = live.obs;
    u.uGrid.value = obs && o.grid ? 1 : 0;
    u.uFlat.value = obs && o.flat ? 1 : 0;
    u.uRings.value = obs && o.rings ? 1 : 0;
    u.uHighlight.value = obs ? 0 : live.highlight;
  }, -50);

  return (
    <mesh frustumCulled={false} renderOrder={-10}>
      <planeGeometry args={[2, 2]} />
      <primitive object={material} attach="material" />
    </mesh>
  );
}
