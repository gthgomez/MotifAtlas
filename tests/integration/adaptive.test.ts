import { describe, expect, it } from 'vitest';
import { buildDemoScenario } from '../../src/engine/adaptive/demo';
import { MusicDirector } from '../../src/engine/adaptive/director';
import { nextBoundaryTick, cuesCompatible } from '../../src/engine/adaptive/transitions';
import { ticksPerBar } from '../../src/engine/core/time';
import { generateComposition } from '../../src/engine';

describe('adaptive director', () => {
  it('builds a demo scenario whose cues share the primary motif', () => {
    const scenario = buildDemoScenario(42819);
    expect(scenario.cues.length).toBe(3);
    const routeMotif = scenario.cues[0]!.composition.motifs.find((m) => m.name === 'primary');
    const battleMotif = scenario.cues[1]!.composition.motifs.find((m) => m.name === 'primary');
    expect(routeMotif).toBeDefined();
    expect(battleMotif).toBeDefined();
    // Same motif id + same rhythmic/pitch material (persistent identity).
    expect(battleMotif!.id).toBe(routeMotif!.id);
    expect(battleMotif!.notes.map((n) => `${n.pitchOffset}:${n.start}`)).toEqual(routeMotif!.notes.map((n) => `${n.pitchOffset}:${n.start}`));
    // Battle is a loop-only cue with higher intensity.
    expect(scenario.cues[1]!.composition.meta.resolved.sceneId).toBe('battle');
    expect(scenario.cues[1]!.composition.loop.startTick).toBe(0);
  });

  it('routes game events to boundary-aligned transition plans', () => {
    const scenario = buildDemoScenario(777);
    const director = new MusicDirector();
    for (const cue of scenario.cues) director.registerCue(cue);
    const route = scenario.cues[0]!.composition;
    const meter = route.meta.resolved.timeSignature;
    const tpBar = ticksPerBar(meter);

    // Start mid-measure; next-measure boundary must land on a bar line.
    director.syncTransport(5 * tpBar + 300, meter);
    let plans = director.handleEvent('start-battle');
    expect(plans.length).toBeGreaterThan(0);
    const horizontal = plans.find((p) => p.type === 'horizontal');
    expect(horizontal).toBeDefined();
    expect(horizontal!.boundaryTick % tpBar).toBe(0);
    expect(horizontal!.boundaryTick).toBeGreaterThan(5 * tpBar + 300);
    expect(horizontal!.targetCueId).toBe('battle');
    plans.forEach((p) => director.commitPlan(p));
    expect(director.state.currentCueId).toBe('battle');

    // Intensity changes are vertical (layer) transitions on the next beat.
    director.syncTransport(5 * tpBar + 300, meter);
    plans = director.handleEvent('increase-intensity');
    const vertical = plans.find((p) => p.type === 'vertical');
    expect(vertical).toBeDefined();
    expect(vertical!.boundary).toBe('next-beat');
    expect(vertical!.boundaryTick % 480).toBe(0);

    // End battle returns to the route cue at a phrase boundary.
    director.syncTransport(9 * tpBar, meter);
    plans = director.handleEvent('end-battle');
    const back = plans.find((p) => p.type === 'horizontal');
    expect(back).toBeDefined();
    expect(back!.targetCueId).toBe('route');

    // Time-of-day is an arrangement variation (palette swap, same notes).
    director.syncTransport(0, meter);
    plans = director.handleEvent('change-time-of-day', { timeOfDay: 'night' });
    const arrangement = plans.find((p) => p.type === 'arrangement');
    expect(arrangement).toBeDefined();
    expect(arrangement!.paletteId).toBe('music-box');
  });

  it('commits layer changes and tracks state', () => {
    const scenario = buildDemoScenario(5);
    const director = new MusicDirector();
    for (const cue of scenario.cues) director.registerCue(cue);
    director.syncTransport(0, { beats: 4, beatUnit: 4 });
    const before = director.state.enabledLayers.length;
    director.handleEvent('start-battle').forEach((p) => director.commitPlan(p));
    expect(director.state.inBattle).toBe(true);
    expect(director.state.currentCueId).toBe('battle');
    expect(director.state.enabledLayers.length).toBeGreaterThanOrEqual(before);
    // Event log records everything for UI display and debugging.
    expect(director.eventLog.length).toBeGreaterThan(0);
  });

  it('transition boundaries compute correctly', () => {
    const meter = { beats: 4, beatUnit: 4 };
    expect(nextBoundaryTick(1920 + 100, meter, 'next-measure')).toBe(3840);
    expect(nextBoundaryTick(0, meter, 'next-beat')).toBe(480);
    expect(nextBoundaryTick(480 * 3 + 5, meter, 'next-beat')).toBe(480 * 4);
    expect(nextBoundaryTick(0, meter, 'next-phrase', 4)).toBe(4 * 1920);
  });

  it('cue compatibility checks meter and tempo proximity', () => {
    const a = { meter: { beats: 4, beatUnit: 4 } as const, tempo: 100 };
    const b = { meter: { beats: 4, beatUnit: 4 } as const, tempo: 120 };
    expect(cuesCompatible(a, b)).toBe(true);
    expect(cuesCompatible(a, { ...b, tempo: 200 })).toBe(false);
    expect(cuesCompatible(a, { ...b, meter: { beats: 3, beatUnit: 4 } })).toBe(false);
  });

  it('generates compatible battle cues across seeds (no crashes)', () => {
    for (const seed of [11, 22, 33]) {
      const battle = generateComposition({
        styleId: 'pastoral-hearth',
        moodId: 'tense',
        sceneId: 'battle',
        intensity: 0.85,
        complexity: 0.6,
        variation: 0.5,
        bars: 16,
        seed,
      });
      expect(battle.tracks.length).toBeGreaterThan(0);
      expect(battle.loop.endTick).toBe(battle.totalTicks);
    }
  });
});
