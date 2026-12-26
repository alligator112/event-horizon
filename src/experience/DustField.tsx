import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import vertexShader from './shaders/dust.vert.glsl?raw';
import fragmentShader from './shaders/dust.frag.glsl?raw';
import { journey } from './journey';

const MAX_DUST = 2800;
const DUST_BOX: [number, number, number] = [60, 42, 62];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildDustGeometry(): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  // Шесть вершин квада; реальные координаты углов — в aCorner.
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(18), 3));
  geo.setAttribute(
    'aCorner',
    new THREE.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1], 2),
  );

  const rnd = mulberry32(0xe10707);
  const seeds = new Float32Array(MAX_DUST * 3);
  const meta = new Float32Array(MAX_DUST * 4);

  for (let i = 0; i < MAX_DUST; i++) {
    seeds[i * 3 + 0] = rnd();
    seeds[i * 3 + 1] = rnd();
    seeds[i * 3 + 2] = rnd();

    const kind = rnd();
    let size: number;
    let brightness: number;
    let stretchType = 0;
    if (kind < 0.76) {
      // Дальние звёздочки и мелкая пыль.
      size = 0.013 + 0.032 * Math.pow(rnd(), 1.9);
      brightness = 0.55 + 1.55 * Math.pow(rnd(), 2.2);
    } else if (kind < 0.94) {
      // Пылинки поближе.
      size = 0.044 + 0.042 * rnd();
      brightness = 0.22 + 0.45 * Math.pow(rnd(), 1.6);
      stretchType = 1;
    } else if (kind < 0.992) {
      // Мягкие боке-частицы.
      size = 0.085 + 0.075 * rnd();
      brightness = 0.07 + 0.12 * rnd();
      stretchType = 1;
    } else {
      // Редкие большие расфокусированные огни у самой камеры.
      size = 0.17 + 0.11 * rnd();
      brightness = 0.03 + 0.055 * rnd();
      stretchType = 1;
    }

    let temp = 0.5 + (rnd() - 0.5) * 0.5;
    const colorRoll = rnd();
    if (colorRoll < 0.16) temp = 0.1 + rnd() * 0.18;
    else if (colorRoll > 0.88) temp = 0.82 + rnd() * 0.16;

    meta[i * 4 + 0] = size;
    meta[i * 4 + 1] = brightness;
    meta[i * 4 + 2] = THREE.MathUtils.clamp(temp, 0, 1);
    meta[i * 4 + 3] = stretchType * 4 + rnd();
  }

  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 3));
  geo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(meta, 4));
  geo.instanceCount = MAX_DUST;
  return geo;
}

/**
 * Слой объёмной космической пыли и близких звёзд. Живёт в виртуальной
 * камере путешествия, поэтому летящие частицы согласованы с рей-марчингом.
 */
export function DustField() {
  const gl = useThree((s) => s.gl);
  const geometry = useMemo(buildDustGeometry, []);
  const bufferSize = useMemo(() => new THREE.Vector2(), []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        uniforms: {
          uCamPos: { value: new THREE.Vector3() },
          uCamRight: { value: new THREE.Vector3(1, 0, 0) },
          uCamUp: { value: new THREE.Vector3(0, 1, 0) },
          uCamFwd: { value: new THREE.Vector3(0, 0, -1) },
          uBox: { value: new THREE.Vector3(...DUST_BOX) },
          uTanHalfFov: { value: 0.42 },
          uAspect: { value: 16 / 9 },
          uViewHeight: { value: 1080 },
          uTime: { value: 0 },
          uDustOpacity: { value: 0.9 },
          uStreak: { value: 0 },
          uSizeScale: { value: 1 },
          uMaskRadius: { value: 0.1 },
          uMaskCenter: { value: new THREE.Vector2() },
        },
      }),
    [],
  );

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useFrame(() => {
    const live = journey.live;
    const c = live.camera;
    const s = live.channels;
    const u = material.uniforms;

    gl.getDrawingBufferSize(bufferSize);
    u.uCamPos.value.set(c.pos[0], c.pos[1], c.pos[2]);
    u.uCamRight.value.set(c.right[0], c.right[1], c.right[2]);
    u.uCamUp.value.set(c.up[0], c.up[1], c.up[2]);
    u.uCamFwd.value.set(c.fwd[0], c.fwd[1], c.fwd[2]);
    u.uTanHalfFov.value = c.tanHalf;
    u.uAspect.value = c.aspect;
    u.uViewHeight.value = Math.max(1, bufferSize.y);
    u.uTime.value = live.time;
    u.uDustOpacity.value = s.dust;
    u.uStreak.value = s.streak * (live.reducedMotion ? 0.25 : 1);
    u.uSizeScale.value = s.dustSize;
    u.uMaskCenter.value.set(c.bhNdcX, c.bhNdcY);
    u.uMaskRadius.value = Math.min(1.9, c.shadowR * 1.06 + 0.01);

    const count = Math.min(MAX_DUST, live.quality.preset.dust);
    if (geometry.instanceCount !== count) geometry.instanceCount = count;
  }, -40);

  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={10} />;
}
