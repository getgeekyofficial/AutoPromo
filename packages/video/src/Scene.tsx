import React from 'react';
import { AbsoluteFill, Img, useCurrentFrame, useVideoConfig, interpolate } from 'remotion';

interface SceneProps {
  visualUrl?: string;
  caption: string;
  cameraStyle?: string;
  backgroundColor?: string;
}

export const Scene: React.FC<SceneProps> = ({
  visualUrl,
  caption,
  cameraStyle = 'static',
  backgroundColor = '#0f172a',
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Fade in animation
  const opacity = interpolate(frame, [0, fps * 0.5], [0, 1], {
    extrapolateRight: 'clamp',
  });

  // Ken Burns zoom effect
  const scale = cameraStyle === 'zoom_in'
    ? interpolate(frame, [0, fps * 5], [1, 1.1], { extrapolateRight: 'clamp' })
    : cameraStyle === 'zoom_out'
      ? interpolate(frame, [0, fps * 5], [1.1, 1], { extrapolateRight: 'clamp' })
      : 1;

  return (
    <AbsoluteFill
      style={{
        backgroundColor,
        justifyContent: 'center',
        alignItems: 'center',
        overflow: 'hidden',
      }}
    >
      {visualUrl && (
        <div style={{ transform: `scale(${scale})`, width: '100%', height: '100%' }}>
          <Img
            src={visualUrl}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              opacity,
            }}
          />
        </div>
      )}

      {/* Dark overlay for text readability */}
      <AbsoluteFill
        style={{
          background: 'linear-gradient(transparent 40%, rgba(0,0,0,0.7) 100%)',
        }}
      />

      {/* Caption text */}
      <div
        style={{
          position: 'absolute',
          bottom: 120,
          left: 40,
          right: 40,
          opacity,
        }}
      >
        <p
          style={{
            color: 'white',
            fontSize: 42,
            fontWeight: 'bold',
            lineHeight: 1.3,
            textShadow: '0 2px 8px rgba(0,0,0,0.5)',
            fontFamily: 'Arial, sans-serif',
          }}
        >
          {caption}
        </p>
      </div>
    </AbsoluteFill>
  );
};
