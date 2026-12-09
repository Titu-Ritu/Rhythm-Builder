import '@fontsource/fredoka-one/400.css';
import './style.css';
import { renderGui } from './ui/gui';
import { updateTweens, runTimers } from './engine/tween';
import { loadSounds } from './engine/audio';
import { step } from './game/rhythm';

async function main() {
  await Promise.all([loadSounds(), document.fonts.load("40px 'Fredoka One'")]);
  document.getElementById('loading')?.remove();
  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    runTimers(); // task.delay
    step(dt); // RenderStepped: the game
    updateTweens(); // TweenService
    renderGui(); // draw the ScreenGui
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
main().catch((e) => {
  console.error(e);
  const l = document.getElementById('loading');
  if (l) l.textContent = 'Could not start: ' + (e?.message ?? e);
});
