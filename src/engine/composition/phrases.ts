import type { NoteEvent } from '../core/types';

/** Find adjacent two- or four-bar statements even if rubato or a cadence
 * changed a few attacks. Compare pitch and onset together, ignoring gates. */
export function repeatedPhrases(events: NoteEvent[], bar: number, bars: number, ppq: number) {
  const rows = Array.from({ length:bars }, () => [] as number[]);
  for (const e of events) {
    const index = Math.floor(e.start/bar);
    const point = Math.round((e.start%bar)*4/ppq);
    rows[index]?.push(point*128+e.pitch);
  }
  for (const row of rows) row.sort((a,b)=>a-b);
  const matches: { start: number; length: number }[] = [];
  for (let i=0; i<bars; i++) {
    for (const size of [4,2]) {
      if (i+size*2>bars) continue;
      let hits=0, total=0;
      for (let j=i; j<i+size; j++) {
        const first=rows[j]!, second=rows[j+size]!;
        total+=Math.max(first.length,second.length);
        hits+=first.filter((p,k)=>second[k]===p).length;
      }
      if (hits >= 4 && hits >= total*.8) {
        matches.push({start:i+size,length:size});
        i+=size*2-1;
        break;
      }
    }
  }
  return matches;
}
