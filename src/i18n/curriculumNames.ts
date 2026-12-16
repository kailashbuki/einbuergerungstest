// Display names for curriculum worlds and levels.
//
// `src/data/curriculum.json` carries an English `name` per world and level; it
// is the fallback only. The shown name comes from the UI tables under
// `curriculum.world.<id>` / `curriculum.level.<id>`, so every interface
// language gets its own. Ids never change (stored sessions reference them), so
// they are the stable keys.
//
// The Heimat world and its single level are named after the learner's state
// (`"Bayern"`): a proper noun, the same in every language, so it is passed
// through untouched.

import { isHeimatLevelId } from '@/lib/curriculum';
import type { Level, World } from '@/types';
import { EN_MESSAGES } from './index';

type Translate = (key: string) => string;

function localised(t: Translate, key: string, fallback: string): string {
  return EN_MESSAGES[key] === undefined ? fallback : t(key);
}

export function worldName(t: Translate, world: Pick<World, 'id' | 'name' | 'heimat'>): string {
  if (world.heimat) return world.name;
  return localised(t, `curriculum.world.${world.id}`, world.name);
}

export function levelName(t: Translate, level: Pick<Level, 'id' | 'name'>): string {
  if (isHeimatLevelId(level.id)) return level.name;
  return localised(t, `curriculum.level.${level.id}`, level.name);
}
