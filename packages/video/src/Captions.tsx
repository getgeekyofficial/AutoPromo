import React from 'react';
import { useCurrentFrame, useVideoConfig, interpolate } from 'remotion';

interface CaptionsProps {
  words: string[];
  startFrame: number;
  endFrame: number;
  color?: string;
  fontSize?: number;
}

export const Captions: React.FC<CaptionsProps> = ({
  words,
  startFrame,
  endFrame,
  color = '#ffffff',
  fontSize = 36,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const totalFrames = endFrame - startFrame;
  const framesPerWord = totalFrames / words.length;

  return (
    <div
      style={{
        position: 'absolute',
        bottom: 200,
        left: 30,
        right: 30,
        textAlign: 'center',
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: 8,
      }}
    >
      {words.map((word, index) => {
        const wordStart = startFrame + index * framesPerWord;
        const isActive = frame >= wordStart;

        const wordOpacity = interpolate(
          frame,
          [wordStart, wordStart + fps * 0.15],
          [0, 1],
          { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
        );

        const wordScale = interpolate(
          frame,
          [wordStart, wordStart + fps * 0.1],
          [0.8, 1],
          { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
        );

        return (
          <span
            key={index}
            style={{
              color: isActive ? color : 'rgba(255,255,255,0.3)',
              fontSize,
              fontWeight: 'bold',
              fontFamily: 'Arial, sans-serif',
              opacity: wordOpacity,
              transform: `scale(${wordScale})`,
              textShadow: isActive ? '0 2px 8px rgba(0,0,0,0.6)' : 'none',
              transition: 'color 0.1s ease',
            }}
          >
            {word}
          </span>
        );
      })}
    </div>
  );
};
