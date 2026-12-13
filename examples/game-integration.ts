import { AdaptiveSession, MusicPlayer, buildDemoScenario } from '../src/engine';
/** Call from a game start button or other user gesture. */
export async function startGameMusic(seed = 42819) {
  const player = new MusicPlayer();
  const music = new AdaptiveSession(player, buildDemoScenario(seed).cues);
  await music.start();
  return {
    enterRoute: () => music.handleEvent('enter-location', { location: 'route' }),
    danger: () => music.handleEvent('increase-intensity'),
    battle: () => music.handleEvent('start-battle', undefined, 'next-measure'),
    safe: () => music.handleEvent('end-battle', undefined, 'next-phrase'),
    night: () => music.handleEvent('change-time-of-day', { timeOfDay: 'night' }),
    pause: () => player.pause(), resume: () => player.play(),
    dispose: async () => { music.dispose(); await player.dispose(); },
  };
}
