import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { Director } from './Director';
import { Universe } from './Universe';
import { DustField } from './DustField';
import { PostPipeline } from './PostPipeline';
import type { QualityMode } from './journey';

interface SceneCanvasProps {
  qualityMode: QualityMode;
  onReady: () => void;
}

/**
 * Единственный полноэкранный WebGL-холст. R3F отвечает за жизненный цикл
 * рендерера; кадром управляет собственный режиссёр и EffectComposer.
 */
export function SceneCanvas({ qualityMode, onReady }: SceneCanvasProps) {
  return (
    <div className="scene-canvas" aria-hidden="true">
      <Canvas
        frameloop="always"
        dpr={[1, 1.5]}
        flat
        gl={{
          antialias: false,
          alpha: false,
          depth: false,
          stencil: false,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: false,
          failIfMajorPerformanceCaveat: false,
        }}
        camera={{ fov: 50, aspect: 16 / 9, near: 0.1, far: 200, position: [0, 0, 5] }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.NoToneMapping;
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.setClearColor(0x000000, 1);
          gl.autoClear = true;
        }}
      >
        <color attach="background" args={['#000000']} />
        <Director qualityMode={qualityMode} />
        <Universe />
        <DustField />
        <PostPipeline onReady={onReady} />
      </Canvas>
    </div>
  );
}
