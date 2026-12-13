import { useEffect, useState } from 'react';
import type { Request, Response } from './dsp.worker';

/** Cancel an obsolete preview, including a CPU-intensive resample. The
 * original buffer stays with the editor to keep every edit reversible. */
export function useAudio(active: boolean, source: Request['source'] | undefined, edit: Request['edit']) {
  const [state, set] = useState<Request & Response>();
  useEffect(() => {
    if (!active || !source) {
      set(undefined);
      return;
    }
    let worker: Worker | undefined;
    const timer = setTimeout(() => {
      try {
        worker = new Worker(new URL('./dsp.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }: MessageEvent<Response>) => {
          set({ source, edit, ...data });
          worker?.terminate();
        };
        worker.onerror = (event) => {
          set({ source, edit, error: event.message || 'The preview worker failed.' });
          worker?.terminate();
        };
        worker.postMessage({ source, edit });
      } catch (error) {
        set({ source, edit, error: String(error) });
      }
    }, 90);
    return () => {
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [active, source, edit]);
  return state && state.source === source && state.edit === edit ? state : undefined;
}
