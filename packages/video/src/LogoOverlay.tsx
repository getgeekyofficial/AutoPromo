import React from 'react';
import { AbsoluteFill, Img, useCurrentFrame, useVideoConfig, interpolate } from 'remotion';

interface LogoOverlayProps {
  logoUrl?: string;
  ctaText: string;
  handle?: string;
  position?: 'top-right' | 'bottom-right' | 'bottom-center';
}

export const LogoOverlay: React.FC<LogoOverlayProps> = ({
  logoUrl,
  ctaText,
  handle,
  position = 'bottom-center',
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  // Show CTA in the last 3 seconds
  const ctaStart = durationInFrames - fps * 3;
  const ctaOpacity = interpolate(
    frame,
    [ctaStart, ctaStart + fps * 0.5],
    [0, 1],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );

  const positionStyle: React.CSSProperties =
    position === 'top-right'
      ? { top: 30, right: 30 }
      : position === 'bottom-right'
        ? { bottom: 30, right: 30 }
        : { bottom: 40, left: 0, right: 0, textAlign: 'center' as const };

  return (
    <>
      {/* Logo watermark */}
      {logoUrl && (
        <div
          style={{
            position: 'absolute',
            top: 20,
            right: 20,
            opacity: 0.8,
          }}
        >
          <Img
            src={logoUrl}
            style={{ width: 60, height: 60, borderRadius: 8 }}
          />
        </div>
      )}

      {/* Handle */}
      {handle && (
        <div
          style={{
            position: 'absolute',
            top: 25,
            left: 20,
            opacity: 0.9,
          }}
        >
          <span
            style={{
              color: 'white',
              fontSize: 18,
              fontWeight: 600,
              fontFamily: 'Arial, sans-serif',
              textShadow: '0 1px 4px rgba(0,0,0,0.5)',
            }}
          >
            {handle}
          </span>
        </div>
      )}

      {/* CTA overlay at the end */}
      {frame >= ctaStart && (
        <AbsoluteFill
          style={{
            justifyContent: 'center',
            alignItems: 'center',
            opacity: ctaOpacity,
          }}
        >
          <div
            style={{
              background: 'rgba(0,0,0,0.7)',
              borderRadius: 16,
              padding: '20px 40px',
              backdropFilter: 'blur(10px)',
            }}
          >
            <p
              style={{
                color: 'white',
                fontSize: 32,
                fontWeight: 'bold',
                fontFamily: 'Arial, sans-serif',
                textAlign: 'center',
              }}
            >
              {ctaText}
            </p>
          </div>
        </AbsoluteFill>
      )}
    </>
  );
};
