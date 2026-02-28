import React from 'react';
import { AbsoluteFill, Sequence, useVideoConfig } from 'remotion';
import { Scene } from './Scene';
import { Captions } from './Captions';
import { LogoOverlay } from './LogoOverlay';

interface SceneData {
  scene_id: string;
  visual_prompt: string;
  visual_url?: string;
  voice_text: string;
  caption: string;
  camera_style: string;
}

interface ShortVerticalProps {
  scenes: SceneData[];
  branding: {
    logo_url?: string;
    cta_text: string;
    handle?: string;
  };
}

export const ShortVertical: React.FC<ShortVerticalProps> = ({ scenes, branding }) => {
  const { fps, durationInFrames } = useVideoConfig();

  const sceneCount = scenes.length;
  const framesPerScene = Math.floor(durationInFrames / sceneCount);

  return (
    <AbsoluteFill style={{ backgroundColor: '#0f172a' }}>
      {scenes.map((scene, index) => {
        const startFrame = index * framesPerScene;

        return (
          <Sequence
            key={scene.scene_id}
            from={startFrame}
            durationInFrames={framesPerScene}
          >
            <Scene
              visualUrl={scene.visual_url}
              caption={scene.caption}
              cameraStyle={scene.camera_style}
            />
            <Captions
              words={scene.voice_text.split(' ')}
              startFrame={0}
              endFrame={framesPerScene}
            />
          </Sequence>
        );
      })}

      {/* Logo & CTA overlay — visible throughout */}
      <LogoOverlay
        logoUrl={branding.logo_url}
        ctaText={branding.cta_text}
        handle={branding.handle}
      />
    </AbsoluteFill>
  );
};
