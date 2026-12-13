import { test, expect } from '@playwright/test';

test('expressive articulations respect note-off and quiet velocities remain quiet', async ({ page }, info) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const path='/src/engine/index.ts'; const m=await import(path);
    const ctx=new OfflineAudioContext(2,10*22050,22050);
    const gain=ctx.createGain();gain.gain.value=.12;gain.connect(ctx.destination);
    m.getInstrumentBuilder('brass-lead')(ctx,gain,120)(0,67,90,8,'tenuto');
    const rendered=await ctx.startRendering(); const data=rendered.getChannelData(0);
    let late=0;for(let i=Math.floor(8.5*22050);i<9*22050;i++)late=Math.max(late,Math.abs(data[i]!));
    const levels=[];
    for(const v of [24,96]) {
      const c=new OfflineAudioContext(1,22050,22050),g=c.createGain();g.gain.value=.1;g.connect(c.destination);
      m.getInstrumentBuilder('triangle-lead')(c,g,120)(0,67,v,.7,'normal');
      const d=(await c.startRendering()).getChannelData(0);
      levels.push(Math.sqrt(d.reduce((sum,x)=>sum+x*x,0)/d.length));
    }
    return { late, quietToLoud:levels[0]!/levels[1]! };
  });
  await info.attach('expression',{body:JSON.stringify(result),contentType:'application/json'});
  expect(result.late).toBeLessThan(.0001);
  expect(result.quietToLoud).toBeLessThan(.35);
});

test('every original patch produces finite audio, including notes scheduled far ahead', async ({ page }, info) => {
  await page.goto('/');
  const results = await page.evaluate(async () => {
    const path = '/src/engine/index.ts'; const m = await import(path);
    const results = [];
    for (const id of m.INSTRUMENT_IDS) {
      const ctx = new OfflineAudioContext(2, 5 * 22050, 22050);
      const gain = ctx.createGain(); gain.gain.value=.12; gain.connect(ctx.destination);
      const voice = m.getInstrumentBuilder(id)(ctx, gain, 120);
      const range=m.INSTRUMENTS[id].range;
      const pitch=Math.max(range[0],Math.min(range[1],id.includes('bass')?40:67));
      for (let i=0;i<16;i++) voice(.05+i*.22, id.endsWith('kit') ? [36,38,42,46][i%4] : pitch, 90, .16, 'normal');
      const b = await ctx.startRendering(); const data=b.getChannelData(0);
      const rms = (a:number,z:number) => Math.sqrt(data.slice(a,z).reduce((s,x) => s+x*x,0)/(z-a));
      results.push({ id, early: rms(2205,11025), late:rms(3*22050,3.8*22050), finite:data.every(Number.isFinite), peak:data.reduce((s,x)=>Math.max(s,Math.abs(x)),0) });
    }
    return results;
  });
  for (const r of results) { expect(r.finite,r.id).toBe(true); expect(r.early,r.id).toBeGreaterThan(.0001); expect(r.late,r.id).toBeGreaterThan(.0001); }
  await info.attach('patch-measurements', { body: JSON.stringify(results,null,2), contentType:'application/json' });
});

test('lower boss patches keep body and reduce upper harmonics at the same pitch', async ({page},info)=>{
  await page.goto('/');
  const results=await page.evaluate(async()=>{
    const path='/src/engine/index.ts',m=await import(path),results=[];
    for(const [before,after] of [['battle-brass','low-brass'],['battle-strings','cello-motor']])
    for(const pitch of [45,55,64]) {
      const levels=[];
      for(const id of [before,after]) {
        const ctx=new OfflineAudioContext(3,2*22050,22050);
        const merger=ctx.createChannelMerger(3);merger.connect(ctx.destination);
        const gain=ctx.createGain();gain.gain.value=.1;gain.connect(merger,0,0);
        const body=ctx.createBiquadFilter();body.type='lowpass';body.frequency.value=1000;
        const top=ctx.createBiquadFilter();top.type='highpass';top.frequency.value=2500;
        gain.connect(body);body.connect(merger,0,1);gain.connect(top);top.connect(merger,0,2);
        m.getInstrumentBuilder(id)(ctx,gain,160)(.02,pitch,96,1,'normal');
        const buffer=await ctx.startRendering();
        const energy=(channel:number)=>buffer.getChannelData(channel).reduce((s,x)=>s+x*x,0);
        const total=energy(0);
        levels.push({id,total,bodyShare:energy(1)/total,upperShare:energy(2)/total});
      }
      results.push({pitch,before:levels[0]!,after:levels[1]!});
    }
    return results;
  });
  for(const r of results) {
    expect(r.after.total).toBeGreaterThan(0);
    expect(r.after.upperShare,r.after.id+' pitch '+r.pitch).toBeLessThan(r.before.upperShare);
    expect(r.after.bodyShare).toBeGreaterThan(r.after.upperShare);
  }
  await info.attach('boss-patch-bands',{body:JSON.stringify(results,null,2),contentType:'application/json'});
});

test('offline composition render has sound throughout, stereo, correct duration and tail', async ({ page }, info) => {
  await page.goto('/');
  const results = await page.evaluate(async () => {
    const path='/src/engine/index.ts'; const m=await import(path);
    const c=m.generateComposition({styleId:'brassbound-expedition',moodId:'adventurous',sceneId:'route',seed:42819,bars:16,intensity:.6,complexity:.5,variation:.4});
    const r=await m.renderComposition(c);
    const l=r.channels[0], right=r.channels[1];
    const windows=[];
    for(let s=0;s<c.durationSec-2;s+=4){ const a=Math.floor(s*r.sampleRate),z=Math.min(l.length,a+2*r.sampleRate); let sum=0;for(let i=a;i<z;i++)sum+=l[i]*l[i];windows.push(Math.sqrt(sum/(z-a))); }
    let peak=0,diff=0;for(let i=0;i<l.length;i++){peak=Math.max(peak,Math.abs(l[i]),Math.abs(right[i]));diff+=Math.abs(l[i]-right[i]);}
    return { windows, peak, stereoDifference:diff/l.length, duration:l.length/r.sampleRate, expected:c.durationSec+4, tailPeak: Math.max(...l.slice(-4410).map(Math.abs)) };
  });
  expect(results.duration).toBeCloseTo(results.expected,3);
  expect(results.stereoDifference).toBeGreaterThan(.0001);
  expect(results.peak).toBeGreaterThan(.01); expect(results.peak).toBeLessThan(1);
  for(const rms of results.windows) expect(rms).toBeGreaterThan(.001);
  expect(results.tailPeak).toBeLessThan(.01);
  await info.attach('render-measurements',{body:JSON.stringify(results,null,2),contentType:'application/json'});
});
test('unsorted imported note arrays render identically to sorted playback order', async ({ page }) => {
  await page.goto('/');
  const difference = await page.evaluate(async () => {
    const path = '/src/engine/index.ts'; const m = await import(path);
    const c = m.generateComposition({ styleId: 'pocket-pixel', moodId: 'joyful', sceneId: 'route', seed: 21, bars: 8, intensity: .6, complexity: .5, variation: .4 });
    const t = c.tracks[0]; const e = t.events[0];
    c.tracks = [{ ...t, events: [{ ...e, start: 0, duration: 480 }, { ...e, start: c.totalTicks - 1920, duration: 480 }] }];
    const a = await m.renderComposition(c, { sampleRate: 22050 });
    c.tracks[0].events.reverse();
    const b = await m.renderComposition(c, { sampleRate: 22050 });
    let diff = 0; for (let i=0; i<a.channels[0].length; i++) diff = Math.max(diff, Math.abs(a.channels[0][i]-b.channels[0][i]));
    return diff;
  });
  expect(difference).toBeLessThan(.00001);
});
