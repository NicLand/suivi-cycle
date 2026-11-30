import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, emptyData } from '../js/storage.js';
import { THEME_IDS } from '../js/themes.js';

test('thème : valeur par défaut, valeur valide conservée, valeur inconnue rejetée', () => {
  assert.equal(emptyData().settings.theme, 'framboise');
  assert.equal(normalize({ settings: { theme: 'ocean' }, days: {} }).settings.theme, 'ocean');
  assert.equal(normalize({ settings: { theme: 'fluo' }, days: {} }).settings.theme, 'framboise');
  assert.equal(normalize({ days: {} }).settings.theme, 'framboise'); // anciennes sauvegardes
});

test('chaque thème a ses styles clair et sombre', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
  for (const id of THEME_IDS.filter((t) => t !== 'framboise')) {
    assert.equal(css.split(`:root[data-theme="${id}"]`).length - 1, 2, id);
  }
});
