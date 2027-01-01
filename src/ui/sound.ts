// Short wooden knocks made on the fly, so there are no sound files to ship.
import { getData } from '../lib/store.ts';

let ctx: AudioContext | undefined;
function knock(at: number, pitch: number, loud: number, length = 0.07) {
  const c = ctx!, t = c.currentTime + at;
  const osc = c.createOscillator(), gain = c.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(pitch * 1.8, t);
  osc.frequency.exponentialRampToValueAtTime(pitch, t + 0.02);
  gain.gain.setValueAtTime(loud, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(c.destination);
  osc.start(t);
  osc.stop(t + length + 0.02);
}

export type Sound = 'move' | 'capture' | 'check' | 'end' | 'good' | 'bad';
export function sound(kind: Sound) {
  if (!getData().settings.sound) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    if (kind === 'move') knock(0, 190, 0.35);
    else if (kind === 'capture') { knock(0, 150, 0.45); knock(0.045, 240, 0.3); }
    else if (kind === 'check') { knock(0, 190, 0.35); knock(0.09, 420, 0.22, 0.14); }
    else if (kind === 'end') { knock(0, 196, 0.3, 0.3); knock(0.16, 147, 0.3, 0.5); }
    else if (kind === 'good') { knock(0, 392, 0.2, 0.18); knock(0.1, 523, 0.2, 0.28); }
    else knock(0, 110, 0.35, 0.22);
  } catch { /* no audio device */ }
}
export const moveSound = (san: string) => sound(/[+#]/.test(san) ? 'check' : san.includes('x') ? 'capture' : 'move');
