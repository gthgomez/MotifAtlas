export type Event =
  | 'confirm'
  | 'cancel'
  | 'menu'
  | 'hit'
  | 'crit'
  | 'heal'
  | 'catch'
  | 'fail'
  | 'faint'
  | 'step'
  | 'encounter'
  | 'save'
  | 'awaken'
  | 'evolve'
  | 'level';
export const events: readonly Event[];
export function createEffects(
  context: AudioContext,
  destination: AudioNode,
  base?: URL,
  signal?: AbortSignal
): Promise<{
  sfxPlay: Readonly<Record<Event, () => boolean>>;
  durations: Readonly<Record<Event, number>>;
  readonly voices: number;
  stop(): void;
  dispose(): void;
}>;
