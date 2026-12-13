import { strToU8 } from 'fflate';
import godot from '../../../integrations/mananet/project.godot?raw';
import scene from '../../../integrations/mananet/Soundboard.tscn?raw';
import player from '../../../integrations/mananet/soundboard.gd?raw';
import godotDocs from '../../../integrations/mananet/README.md?raw';
import html from '../../../integrations/reliquary/index.html?raw';
import web from '../../../integrations/reliquary/soundboard.js?raw';
import adapter from '../../../integrations/reliquary/effects.js?raw';
import types from '../../../integrations/reliquary/effects.d.ts?raw';
import webDocs from '../../../integrations/reliquary/README.md?raw';
import license from '../../../LICENSE?raw';
import type { Profile } from './portfolio';
import type { Files, Target } from './render';

export function addSoundboard(files: Files, profile: Profile, target: Target) {
  let content: Record<string, string>;
  if (profile === 'mananet' && target === 'ogg') {
    content = {
      'project.godot': godot,
      'Soundboard.tscn': scene,
      'soundboard.gd': player,
      'README.md': godotDocs,
    };
  } else if (profile === 'reliquary' && target === 'wav') {
    content = {
      'index.html': html,
      'soundboard.js': web,
      'effects.js': adapter,
      'effects.d.ts': types,
      'README.md': webDocs,
    };
  } else return;
  for (const [path, template] of Object.entries({ ...content, 'LICENSE.txt': license }))
    files[path] = strToU8(template);
}
