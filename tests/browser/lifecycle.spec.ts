import { test, expect } from '@playwright/test';

test('all parts retain one audio clock through uninterrupted 3/4 loops', async ({ page }, info) => {
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const path='/src/engine/index.ts';const m=await import(path);
    const c=m.generateComposition({styleId:'ancient-monarch',moodId:'tense',sceneId:'battle',seed:3644798955,bars:8,
      tempo:180,timeSignature:{beats:3,beatUnit:4},intensity:.8,complexity:.7,variation:.4});
    const p=new m.MusicPlayer();await p.load(c);await p.play();
    const transport=p.transport; const ctx=p.engine.context;
    let attacks=0,maxLateMs=0,maxTimingErrorMs=0;
    const tracks=new Set<string>();
    for(const r of transport.runtimes.values()) {
      const voice=r.voice;
      const wrapper=Object.assign((time:number,pitch:number,velocity:number,duration:number,articulation:string)=>{
        const n=r.track.events[r.ptr];
        const expected=transport.baseTime+(n.start+r.cycle-transport.baseTick)*60/(c.meta.resolved.tempo*c.ppq);
        attacks++;tracks.add(r.track.id);
        maxLateMs=Math.max(maxLateMs,(ctx.currentTime-time)*1000);
        maxTimingErrorMs=Math.max(maxTimingErrorMs,Math.abs(time-expected)*1000);
        voice(time,pitch,velocity,duration,articulation);
      },{dispose:()=>voice.dispose?.()});
      r.voice=wrapper;
    }
    await new Promise(resolve=>setTimeout(resolve,20000));
    const cycles=Math.min(...[...transport.runtimes.values()].filter((r:any)=>r.track.events.length).map((r:any)=>r.cycle/(c.loop.endTick-c.loop.startTick)));
    p.stop();await p.dispose();return {attacks,tracks:tracks.size,cycles,maxLateMs,maxTimingErrorMs};
  });
  await info.attach('continuous-clock',{body:JSON.stringify(result),contentType:'application/json'});
  expect(result.attacks).toBeGreaterThan(100);
  expect(result.tracks).toBeGreaterThanOrEqual(4);
  expect(result.cycles).toBeGreaterThanOrEqual(2);
  expect(result.maxTimingErrorMs).toBeLessThan(10);
  expect(result.maxLateMs).toBeLessThan(10);
});
test('concurrent starts, restart and disposal own exactly one scheduler', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const path = '/src/engine/index.ts'; const m = await import(path);
    const originalSet = window.setInterval.bind(window), originalClear = window.clearInterval.bind(window);
    const active = new Set<number>();
    window.setInterval = ((handler: TimerHandler, delay?: number, ...args: any[]) => {
      const id = originalSet(handler, delay, ...args); if (delay === 25) active.add(id); return id;
    }) as typeof window.setInterval;
    window.clearInterval = ((id?: number) => { active.delete(id!); originalClear(id); }) as typeof window.clearInterval;
    const c = m.generateComposition({ styleId: 'pocket-pixel', moodId: 'joyful', sceneId: 'route', seed: 21, bars: 8, intensity: .6, complexity: .5, variation: .4 });
    const p = new m.MusicPlayer(); await p.load(c);
    await Promise.all([p.play(), p.play()]);
    const concurrent = active.size;
    p.restart(); await new Promise(r => setTimeout(r, 50));
    const restart = active.size;
    p.pause(); p.seekTick(2000); await p.play();
    const resumed = p.positionTick;
    await p.dispose();
    const after = active.size;
    window.setInterval = originalSet; window.clearInterval = originalClear;
    return { concurrent, restart, after, resumed };
  });
  expect(result.concurrent).toBe(1); expect(result.restart).toBe(1);
  expect(result.after).toBe(0); expect(result.resumed).toBeGreaterThan(1900);
});
test('stopping or disposing pending adaptive starts prevents resurrection', async ({ page }) => {
  await page.goto('/');
  const states = await page.evaluate(async () => {
    const path = '/src/engine/index.ts'; const m = await import(path);
    const result = [];
    for (const action of ['stop', 'dispose']) {
      const player = new m.MusicPlayer(); const session = new m.AdaptiveSession(player, m.buildDemoScenario(72).cues);
      const pending = session.start(); session[action](); await pending;
      result.push(player.state); session.dispose(); await player.dispose();
    }
    return result;
  });
  expect(states).toEqual(['idle', 'idle']);
});
test('ending a battle before its queued handoff keeps exploration playing', async ({ page }) => {
  await page.goto('/');
  const cue = await page.evaluate(async () => {
    const path = '/src/engine/index.ts'; const m = await import(path);
    const player = new m.MusicPlayer(); const session = new m.AdaptiveSession(player, m.buildDemoScenario(72).cues);
    await session.start();
    session.handleEvent('start-battle', undefined, 'next-beat');
    session.handleEvent('end-battle', undefined, 'next-beat');
    await new Promise(r => setTimeout(r, 1600));
    const cue = session.director.currentCueId;
    session.dispose(); await player.dispose(); return cue;
  });
  expect(cue).toBe('route');
});
test('stale adaptive continuations leave a replacement composition alone', async ({ page }) => {
  await page.goto('/');
  const results = await page.evaluate(async () => {
    const path = '/src/engine/index.ts'; const m = await import(path);
    const results = [];
    for (const action of ['dispose', 'microtask']) {
      const p = new m.MusicPlayer(); const session = new m.AdaptiveSession(p, m.buildDemoScenario(72).cues);
      const replacement = m.generateComposition({ styleId: 'metro-pulse', moodId: 'tense', sceneId: 'battle', seed: 99, bars: 8, intensity: .85, complexity: .5, variation: .4 });
      const pending = session.start();
      if (action === 'dispose') { session.dispose(); await p.load(replacement); }
      else queueMicrotask(() => { void p.load(replacement); });
      await pending;
      results.push({ state: p.state, intensity: p.intensity, counter: p.isLayerEnabled('counter'), id: p.composition.id === replacement.id });
      session.dispose(); await p.dispose();
    }
    return results;
  });
  for (const r of results) { expect(r.state).toBe('idle'); expect(r.intensity).toBe(.85); expect(r.counter).toBe(true); expect(r.id).toBe(true); }
});
test('loop seams, repeated reloads and source cleanup stay bounded in real audio', async ({ page }, info) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const path = '/src/engine/index.ts'; const m = await import(path);
    const p = new m.MusicPlayer();
    const c = m.generateComposition({ styleId: 'metro-pulse', moodId: 'tense', sceneId: 'battle', seed: 99, bars: 8, tempo: 220, intensity: .8, complexity: .7, variation: .5 });
    await p.load(c); await p.play();
    const ctx = p.engine.context;
    const create = ctx.createOscillator.bind(ctx);
    let live = 0, peak = 0, created = 0;
    ctx.createOscillator = () => {
      const source = create(); live++; created++; peak = Math.max(peak, live);
      source.addEventListener('ended', () => { live--; }); return source;
    };
    const seams = [];
    for (let i = 0; i < 10; i++) {
      await p.load(c); await p.play();
      p.seekTick(c.loop.endTick - 120);
      await new Promise(r => setTimeout(r, 180));
      seams.push(p.positionTick);
      p.pause(); p.seekTick(1000); await p.play();
      await new Promise(r => setTimeout(r, 40));
    }
    p.stop(); await new Promise(r => setTimeout(r, 150));
    const afterStop = live;
    const channels = p.engine.channels.size;
    await p.dispose();
    return { live: afterStop, peak, created, channels, seams, loopStart: c.loop.startTick, loopEnd: c.loop.endTick };
  });
  expect(result.live).toBe(0);
  expect(result.channels).toBeLessThanOrEqual(8);
  for (const tick of result.seams) expect(tick).toBeLessThan(result.loopEnd / 2);
  await info.attach('lifecycle-source-counts', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
});
