import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

test('generate, compare the audible mix, keep, undo, restore and lock a passage', async ({page},info)=>{
  await page.goto('/');
  const button = (name:string)=>page.getByRole('button',{name,exact:true});
  await page.getByText('Structure options',{exact:true}).click();
  await page.getByRole('combobox',{name:'Form',exact:true}).selectOption('journey');
  await page.getByLabel('Length (bars)').selectOption('80');
  await button('Generate music').click();
  await expect(button('Toggle loop')).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('.workshop')).toHaveCount(1);
  await page.getByText('Composition workshop · 80 bars').click();
  await page.getByLabel('From bar',{exact:true}).fill('9');
  await page.getByLabel('Through bar',{exact:true}).fill('12');
  await button('Compare takes').click();
  await expect(button('Keep take 1')).toBeVisible({timeout:40000});
  await button('Original').click();
  await expect.poll(()=>page.locator('.workshop audio').evaluate((a:HTMLAudioElement)=>a.currentTime)).toBeGreaterThan(0);
  await button('Take 1').click();
  await expect.poll(()=>page.locator('.workshop audio').evaluate((a:HTMLAudioElement)=>a.currentTime)).toBeGreaterThan(0);
  await page.locator('.workshop').screenshot({path:info.outputPath('workshop.png')});
  await button('Edit Lead notes').focus();
  await page.keyboard.press('Enter');
  await expect(button('Close note editor')).toBeVisible();
  await button('Keep take 1').click();
  await expect(button('Close note editor')).toHaveCount(0);
  await expect(button('Keep original')).toHaveCount(0);
  await expect(page.getByText('Decision history')).toBeVisible();
  await button('Undo note edit').click();
  await expect(page.getByText('Decision history')).toHaveCount(0);
  await button('Redo note edit').click();
  await button('Lock passage').click();
  await button('Unlock').click();
  await page.getByRole('combobox',{name:'Revision',exact:true}).selectOption('intensity',{timeout:5000});
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByLabel('Middle level')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  const scan=await new AxeBuilder({page}).include('.workshop').withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
  expect(scan.violations.map(v=>[v.id,v.nodes[0]?.target])).toEqual([]);
});

test('passage comparisons use the same measured loudness and honor cancellation',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const path='/src/engine/index.ts', m=await import(path);
    const s=m.composeCue({...m.cueSettings('route',32),bars:48,form:'journey'});
    const arg={first:8,last:11,idea:'accompaniment'};
    const controller=new AbortController();
    controller.abort();
    const cancelled=await m.comparePassages(s,arg,{signal:controller.signal}).then(()=>false,()=>true);
    const group=await m.comparePassages(s,arg);
    const levels=group.takes.map((t:{wav:Uint8Array})=>m.measure(m.decodeWav(t.wav)).lufs);
    return {cancelled, levels,target:group.target};
  });
  expect(result.cancelled).toBe(true);
  expect(result.levels.length).toBeGreaterThan(1);
  for(const level of result.levels) expect(Math.abs(level-result.target)).toBeLessThan(.2);
});
