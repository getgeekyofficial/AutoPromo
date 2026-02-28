/**
 * CLI entry point for rendering AutoPromo short-form videos.
 *
 * Usage:
 *   npx ts-node render.ts --input script.json --output out/video.mp4
 *
 * The script.json should match the video_script prompt output format:
 * {
 *   short_id: string,
 *   duration_sec: 30,
 *   scenes: [{ scene_id, visual_prompt, voice_text, caption, camera_style }],
 *   music_style: string,
 *   branding: { logo_url, cta_text, handle }
 * }
 */
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import path from 'path';
import fs from 'fs';

async function main() {
  const args = process.argv.slice(2);
  const inputIndex = args.indexOf('--input');
  const outputIndex = args.indexOf('--output');

  const inputFile = inputIndex >= 0 ? args[inputIndex + 1] : null;
  const outputFile = outputIndex >= 0 ? args[outputIndex + 1] : 'out/video.mp4';

  let scriptData;
  if (inputFile && fs.existsSync(inputFile)) {
    scriptData = JSON.parse(fs.readFileSync(inputFile, 'utf-8'));
  } else {
    console.log('No input file provided. Using default composition props.');
    scriptData = null;
  }

  console.log('Bundling Remotion project...');
  const bundleLocation = await bundle({
    entryPoint: path.resolve(__dirname, 'src/index.tsx'),
  });

  const inputProps = scriptData
    ? {
        scenes: scriptData.scenes.map((s: any) => ({
          scene_id: s.scene_id,
          visual_prompt: s.visual_prompt,
          visual_url: s.visual_url || '',
          voice_text: s.voice_text,
          caption: s.caption,
          camera_style: s.camera_style,
        })),
        branding: scriptData.branding,
      }
    : {};

  console.log('Selecting composition...');
  const composition = await selectComposition({
    serveUrl: bundleLocation,
    id: 'ShortVertical',
    inputProps,
  });

  const outputDir = path.dirname(outputFile);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  console.log(`Rendering video to ${outputFile}...`);
  await renderMedia({
    composition,
    serveUrl: bundleLocation,
    codec: 'h264',
    outputLocation: outputFile,
    inputProps,
  });

  console.log(`Video rendered successfully: ${outputFile}`);
}

main().catch((err) => {
  console.error('Render failed:', err);
  process.exit(1);
});
