import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import vertexShader from './shaders/universe.vert.glsl?raw';
import fragmentShader from './shaders/universe.frag.glsl?raw';
import { GALAXY, journey } from './journey';

function v3(v: [number, number, number]) {
  return new THREE.Vector3(v[0], v[1], v[2]);
}

/**
 * Полноэкранная рей-марчинг вселенная: гравитационное линзирование,
 * аккреционный диск, туманность, галактика и далёкие звёзды.
 */
export function Universe() {
  const gl = useThree((s) => s.gl);
  const bufferSize = useMemo(() => new THREE.Vector2(), []);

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
          uDiskInner: { value: 3.0 },
          uDiskOuter: { value: 6.8 },
          uDiskBrightness: { value: 1.0 },
          uDiskDoppler: { value: 0.9 },
          uDiskSpin: { value: 1.0 },
          uDiskHaze: { value: 1.0 },
          uRingBrightness: { value: 1.0 },
        },
      }),
    [],
  );

  useEffect(() => () => material.dispose(), [material]);

  useFrame(() => {
    const live = journey.live;
    const c = live.camera;
    const s = live.channels;
    const preset = live.quality.preset;
    const u = material.uniforms;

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

    u.uDiskBrightness.value = s.disk;
    u.uDiskDoppler.value = s.doppler;
    u.uDiskHaze.value = s.haze;
    u.uRingBrightness.value = s.ring;
  }, -50);

  return (
    <mesh frustumCulled={false} renderOrder={-10}>
      <planeGeometry args={[2, 2]} />
      <primitive object={material} attach="material" />
    </mesh>
  );
}
