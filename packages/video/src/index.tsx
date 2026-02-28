import { registerRoot, Composition } from 'remotion';
import { ShortVertical } from './ShortVertical';

const defaultProps = {
  scenes: [
    {
      scene_id: 'scene_1',
      visual_prompt: 'Professional office with modern tech setup',
      visual_url: '',
      voice_text: 'Did you know most businesses waste 80% of their content budget?',
      caption: 'Most businesses waste 80% of their content budget',
      camera_style: 'zoom_in',
    },
    {
      scene_id: 'scene_2',
      visual_prompt: 'AI dashboard with analytics',
      visual_url: '',
      voice_text: 'AI-powered content engines change everything.',
      caption: 'AI-powered content engines change everything',
      camera_style: 'static',
    },
    {
      scene_id: 'scene_3',
      visual_prompt: 'Social media engagement metrics going up',
      visual_url: '',
      voice_text: 'Our clients see 3x engagement in 90 days.',
      caption: '3x engagement in 90 days',
      camera_style: 'zoom_out',
    },
  ],
  branding: {
    logo_url: '',
    cta_text: 'Start your free strategy call',
    handle: '@autopromo',
  },
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="ShortVertical"
        component={ShortVertical}
        durationInFrames={30 * 30} // 30 seconds at 30fps
        fps={30}
        width={1080}
        height={1920}
        defaultProps={defaultProps}
      />
    </>
  );
};

registerRoot(RemotionRoot);
