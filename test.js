const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');

// main.js has no build step, so its functions are read out of it with Obsidian stubbed.
const NAMES = 'rankNotes, toWords, describeNote, noteName, listActions, findActions, calloutText';
const stubs = { obsidian: { Plugin: Object, PluginSettingTab: Object, SuggestModal: Object, EditorSuggest: Object, prepareFuzzySearch: () => () => null } };
const source = `${readFileSync(`${__dirname}/main.js`, 'utf8')}\nreturn { ${NAMES} };`;
const { rankNotes, toWords, describeNote, noteName, listActions, findActions, calloutText } = new Function('require', 'module', source)((name) => stubs[name] ?? {}, {});

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 5, 15);

const note = (path, daysOld) => {
  const ctime = NOW - daysOld * DAY;
  return describeNote({ path, basename: path.split('/').pop().replace('.md', ''), stat: { ctime, mtime: ctime } }, {
    lastFolders: ['Archive'],
    neverNew: ['Log.md'],
  });
};
const first = (notes, query, line = '', texts = {}) =>
  rankNotes(notes, query, toWords(line), new Map(Object.entries(texts)), NOW)[0]?.file.path;

test('a new note with the word in its text beats an old one with it in the name', () => {
  const notes = [note('Old transcription.md', 400), note('Daily.md', 0)];
  assert.equal(first(notes, 'transcription', '', { 'Daily.md': '## transcript' }), 'Daily.md');
});

test('a note that never counts as new does not win by its creation time', () => {
  const texts = { 'Log.md': 'alex', 'Weekly.md': 'alex' };
  assert.equal(first([note('Log.md', 0), note('Weekly.md', 5)], 'alex', '', texts), 'Weekly.md');
});

test('an exact name wins however old it is', () => {
  assert.equal(first([note('Linux tips.md', 0), note('Linux.md', 900)], 'linux'), 'Linux.md');
});

test('words around the selection break a tie', () => {
  const notes = [note('Prep Acme.md', 30), note('Prep Globex.md', 30)];
  assert.equal(first(notes, 'prep', 'Meeting with Globex'), 'Prep Globex.md');
});

test('folders listed last come last', () => {
  assert.equal(first([note('Archive/Garden.md', 10), note('Notes/Garden plan.md', 10)], 'garden plans'), 'Notes/Garden plan.md');
});

test('a day-first date in the name is not read month-first', () => {
  assert.equal(note('Plan 3.4.2026.md', 0).date, Date.UTC(2026, 3, 3));
});

test('characters that break links are left out of new note names', () => {
  assert.equal(noteName('What: is [[this]] / that?'), 'What is this that');
});

const actions = listActions({ app: {} }, ['NOTE', 'TIP', 'WARNING']);
const ids = (query) => findActions(actions, query).map(({ id }) => id);

test('a short slash name finds its action first', () => {
  assert.equal(ids('b')[0], 'bold');
  assert.equal(ids('s')[0], 'strikethrough');
});

test('/callout lists every callout type', () => {
  assert.deepEqual(ids('callout'), ['callout-note', 'callout-tip', 'callout-warning']);
});

test('a callout wraps each selected line', () => {
  assert.equal(calloutText('NOTE', 'one\ntwo'), '> [!NOTE]\n> one\n> two');
  assert.equal(calloutText('TIP', ''), '> [!TIP]\n> ');
});
