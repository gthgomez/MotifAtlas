import { createEffects, events } from './effects.js';
const el = (id) => document.getElementById(id);
const start = el('start'),
  stop = el('stop'),
  status = el('status');
const meter = document.querySelector('meter');
let context,
  kit,
  analyser,
  frame,
  max = 0;
const buttons = events.map((name, i) => {
  const button = document.createElement('button');
  const label = document.createElement('small');
  label.textContent = String(i + 1).padStart(2, '0');
  label.setAttribute('aria-hidden', 'true');
  button.append(label, document.createTextNode(name));
  button.disabled = true;
  button.dataset.event = name;
  button.onclick = async () => {
    try {
      if (context.state !== 'running') await context.resume();
      if (!kit.sfxPlay[name]()) {
        status.value = 'Four voices in use';
        return;
      }
      max = 0;
      meter.dataset.peak = '0';
      status.value = name + '.wav  ·  ' + Math.round(kit.durations[name] * 1000) + ' ms';
      button.dataset.active = '';
      setTimeout(() => delete button.dataset.active, kit.durations[name] * 1000);
    } catch (error) {
      status.value = error.message;
    }
  };
  el('keys').append(button);
  return button;
});
start.onclick = async () => {
  start.disabled = true;
  try {
    status.value = 'Checking and decoding 15 files…';
    context = new AudioContext();
    await context.resume();
    analyser = context.createAnalyser();
    analyser.fftSize = 4096;
    analyser.connect(context.destination);
    kit = await createEffects(context, analyser);
    for (const b of buttons) b.disabled = false;
    stop.disabled = false;
    start.textContent = 'Sound enabled';
    status.value = '15 events ready';
    buttons[0].focus();
    const data = new Float32Array(analyser.fftSize);
    function update() {
      analyser.getFloatTimeDomainData(data);
      let value = 0;
      for (const x of data) value = Math.max(value, Math.abs(x));
      max = Math.max(value, max);
      meter.value = Math.max(meter.value * 0.83, value);
      meter.dataset.peak = max.toFixed(6);
      meter.dataset.voices = String(kit.voices);
      frame = requestAnimationFrame(update);
    }
    update();
  } catch (error) {
    status.value = error.message;
    await context?.close();
    start.disabled = false;
  }
};
stop.onclick = () => {
  kit.stop();
  status.value = 'Stopped';
};
window.addEventListener('pagehide', () => {
  cancelAnimationFrame(frame);
  kit?.dispose();
  if (context?.state !== 'closed') void context?.close();
  for (const b of buttons) b.disabled = true;
  stop.disabled = true;
  start.disabled = false;
  start.textContent = 'Enable sound';
  status.value = 'Audio is off';
});
