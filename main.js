const { EditorSuggest, Platform, Plugin, PluginSettingTab, Setting, SuggestModal, addIcon, moment, prepareFuzzySearch, setIcon } = require('obsidian');
const { syntaxTree } = require('@codemirror/language');
const { StateField } = require('@codemirror/state');
const { showTooltip } = require('@codemirror/view');

// "mark" is the syntax node name that shows the button as active. "names" are typed after a slash.
const FORMATS = [
  { id: 'bold', label: 'Bold', icon: 'lucide-bold', command: 'editor:toggle-bold', mark: 'strong', names: ['b', 'bold'] },
  { id: 'italic', label: 'Italic', icon: 'lucide-italic', command: 'editor:toggle-italics', mark: 'em', names: ['i', 'italic'] },
  {
    id: 'strikethrough',
    label: 'Strikethrough',
    icon: 'lucide-strikethrough',
    command: 'editor:toggle-strikethrough',
    mark: 'strikethrough',
    names: ['s', 'strike', 'strikethrough'],
  },
  { id: 'code', label: 'Code', icon: 'lucide-code', command: 'editor:toggle-code', mark: 'inline-code', names: ['c', 'code'] },
];
const CALLOUT_ICONS = {
  note: 'lucide-pencil',
  info: 'lucide-info',
  tip: 'lucide-flame',
  warning: 'lucide-alert-triangle',
  danger: 'lucide-zap',
  question: 'lucide-help-circle',
};
const DEFAULT_CALLOUTS = ['NOTE', 'TIP', 'WARNING'];
const SLASH = /(?:^|\s)\/([\p{L}\p{N}-]*)$/u;
const LINKABLE = new Set(['md', 'canvas', 'base', 'pdf']);
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

const MAX_SUGGESTIONS = 30;
const BEST_COUNT = 6;
const RECENT_COUNT = 5;
const FEW_MATCHES = 5;
const READ_BATCH = 200;
// Properties at the top of a note, and HTML comments.
const HIDDEN_TEXT = /^---\n[\s\S]*?\n---\n|<!--[\s\S]*?-->/g;
const BAR_GAP = 6;
const EXCERPT_BEFORE = 40;
const EXCERPT_AFTER = 120;

// Points a note gets in the picker. A match in the name is 1.
const EXACT_MATCH = 2;
const TEXT_WEIGHT = 0.6;
const NEW_WEIGHT = 0.8;
const CONTEXT_WEIGHT = 0.3;
const ARCHIVE_PENALTY = 0.4;
const MIN_MATCH = 0.3;
const MIN_STEM = 4;

const MAX_NOTE_NAME = 100;

// The icons make.md used, scaled from its 24 px canvas to the 100 px one addIcon expects.
const LINK_ICONS = {
  'selection-bar-link':
    '<path d="M14.0857 9.91427C13.2523 9.08107 12.122 8.613 10.9435 8.613C9.765 8.613 8.63474 9.08107 7.80128 9.91427L3.35684 14.3587C2.93235 14.7687 2.59376 15.2591 2.36083 15.8014C2.1279 16.3436 2.0053 16.9268 2.00017 17.5169C1.99504 18.1071 2.10749 18.6923 2.33096 19.2385C2.55443 19.7847 2.88445 20.281 3.30175 20.6983C3.71905 21.1156 4.21528 21.4456 4.76148 21.669C5.30769 21.8925 5.89293 22.005 6.48306 21.9998C7.07319 21.9947 7.65639 21.8721 8.19863 21.6392C8.74087 21.4062 9.23129 21.0677 9.64128 20.6432L10.8657 19.4198M10.0235 13.9765C10.857 14.8097 11.9872 15.2778 13.1657 15.2778C14.3442 15.2778 15.4745 14.8097 16.3079 13.9765L20.7524 9.53205C21.562 8.69382 22.01 7.57114 21.9998 6.40582C21.9897 5.24051 21.5223 4.12578 20.6982 3.30175C19.8742 2.47771 18.7595 2.01029 17.5942 2.00017C16.4289 1.99004 15.3062 2.43802 14.4679 3.24761L13.2457 4.46983" stroke-linecap="round" stroke-linejoin="round"/>',
  'selection-bar-note-link':
    '<path d="M11.3 16C9.36701 16 7.8 14.433 7.8 12.5C7.8 10.567 9.36701 9 11.3 9"/><path d="M13.4 9C15.333 9 16.9 10.567 16.9 12.5C16.9 14.433 15.333 16 13.4 16"/><line x1="0.8" y1="12.2" x2="7.8" y2="12.2"/><line x1="16.2" y1="12.2" x2="23.2" y2="12.2"/>',
};

const noteName = (text) =>
  text.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+/, '').slice(0, MAX_NOTE_NAME).trim();

const toWords = (text) => text.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
// A cut ending still matches: "Helsingin" finds "Helsinki", "transcription" finds "Transcript".
const toStem = (word) => word.slice(0, Math.max(MIN_STEM, word.length - 3));
const halving = (age, half) => half / (half + Math.max(0, age));

function nameDate(name) {
  const iso = name.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    return Date.UTC(iso[1], iso[2] - 1, iso[3]);
  }
  const finnish = name.match(/(\d{1,2})\.(0?[1-9]|1[0-2])\.(\d{4})/);
  return finnish ? Date.UTC(finnish[3], finnish[2] - 1, finnish[1]) : null;
}

function wordScore(word, nameWords) {
  if (nameWords.includes(word)) {
    return 1;
  }
  if (nameWords.some((name) => name.startsWith(word))) {
    return 0.9;
  }
  return nameWords.some((name) => name.startsWith(toStem(word))) ? 0.5 : 0;
}

function findStem(text, stem) {
  let at = text.indexOf(stem);
  while (at > 0 && /[\p{L}\p{N}]/u.test(text[at - 1])) {
    at = text.indexOf(stem, at + 1);
  }
  return at;
}

const isUnder = (file, folders) => folders.some((folder) => file.path.startsWith(`${folder}/`));

function describeNote(file, { lastFolders, neverNew }) {
  const dated = nameDate(file.basename);
  // Bulk copies reset file times, so a clearly older date in the name is the note's real date.
  const isOlder = dated !== null && file.stat.ctime - dated > 2 * DAY;
  return {
    file,
    words: toWords(file.basename),
    dated: isOlder ? dated : null,
    date: isOlder ? dated : file.stat.ctime,
    isArchive: isUnder(file, lastFolders),
    isNeverNew: neverNew.includes(file.path),
  };
}

// Name or content match, plus how new the file is and how well its name fits the line being edited.
function scoreNote(note, words, context, text, now) {
  const inName = words.reduce((sum, word) => sum + wordScore(word, note.words), 0) / words.length;
  const inText = text ? words.filter((word) => findStem(text, toStem(word)) >= 0).length / words.length : 0;
  const title = words.join(' ');
  const name = note.words.join(' ');
  const match = name === title ? EXACT_MATCH : Math.max(inName + (name.startsWith(title) ? 0.1 : 0), inText * TEXT_WEIGHT);
  if (match < MIN_MATCH) {
    return null;
  }

  const shared = context.filter((word) => wordScore(word, note.words) >= 0.9).length;
  const score =
    match +
    (note.isNeverNew ? 0 : halving((now - note.file.stat.ctime) / DAY, 1) * NEW_WEIGHT) +
    Math.min(1, shared / 2) * CONTEXT_WEIGHT -
    (note.isArchive ? ARCHIVE_PENALTY : 0);
  return { ...note, score, isTextHit: inName === 0 };
}

function rankNotes(notes, query, context, texts, now = Date.now()) {
  const words = toWords(query);
  if (!words.length) {
    return [];
  }

  const found = notes.map((note) => scoreNote(note, words, context, texts.get(note.file.path), now)).filter(Boolean);
  if (found.length < FEW_MATCHES) {
    const fuzzy = prepareFuzzySearch(query.trim());
    const known = new Set(found.map(({ file }) => file));
    for (const note of notes) {
      const loose = known.has(note.file) ? null : fuzzy(note.file.basename);
      if (loose) {
        found.push({ ...note, score: loose.score - 10 });
      }
    }
  }
  return found.sort((a, b) => b.score - a.score || b.date - a.date);
}

const newestNotes = (notes) =>
  notes.filter((note) => !note.isArchive && !note.isNeverNew).sort((a, b) => b.file.stat.ctime - a.file.stat.ctime);

const inSection = (section, notes) => notes.map((note, i) => ({ ...note, section: i === 0 ? section : null }));

// Accepts an icon name, an emoji, and make.md's "lucide//name" and "emoji//1f600".
function drawIcon(value) {
  const icon = createSpan({ cls: 'selection-bar-icon' });
  if (typeof value !== 'string' || !value) {
    setIcon(icon, 'file');
    return icon;
  }

  const [set, name] = value.includes('//') ? value.split('//') : [null, value];
  if (set === 'emoji') {
    icon.setText(String.fromCodePoint(...name.split('-').map((code) => parseInt(code, 16))));
  } else if (/^[a-z0-9-]+$/.test(name)) {
    setIcon(icon, name);
  } else {
    icon.setText(name);
  }
  return icon;
}

function drawMarked(el, text, stems) {
  const pattern = stems.length ? new RegExp(`(^|[^\\p{L}\\p{N}])((?:${stems.join('|')})[\\p{L}\\p{N}]*)`, 'giu') : /$^/g;
  let end = 0;
  for (const { 0: whole, 1: before, 2: word, index } of text.matchAll(pattern)) {
    el.appendText(text.slice(end, index + before.length));
    el.createSpan({ cls: 'suggestion-highlight', text: word });
    end = index + whole.length;
  }
  el.appendText(text.slice(end));
}

class NotePicker extends SuggestModal {
  constructor(app, settings, { query, context, source, onPick }) {
    super(app);
    this.settings = settings;
    this.limit = MAX_SUGGESTIONS;
    this.query = query;
    this.context = context;
    this.onPick = onPick;
    this.linked = app.metadataCache.resolvedLinks[source] ?? {};
    this.emptyStateText = 'No notes found';
    this.modalEl.addClass('selection-bar-picker');
    const field = this.modalEl.querySelector('.prompt-input-container');
    if (field) {
      setIcon(field.createSpan({ cls: 'selection-bar-search' }), 'lucide-search');
    }
    // Obsidian's × empties a filled field first, and this one opens filled.
    this.modalEl.querySelector('.search-input-clear-button')?.addEventListener(
      'click',
      (event) => {
        event.stopImmediatePropagation();
        this.close();
      },
      { capture: true },
    );
    this.setPlaceholder('Search for notes...');
    this.setInstructions([
      { command: '↑↓', purpose: 'to navigate' },
      { command: '↵', purpose: 'to link to the note' },
      { command: 'esc', purpose: 'to dismiss' },
    ]);
    this.texts = new Map();
    this.notes = app.vault
      .getFiles()
      .filter((file) => LINKABLE.has(file.extension) && file.path !== source && !app.metadataCache.isUserIgnored(file.path))
      .map((file) => describeNote(file, settings));
  }

  onOpen() {
    super.onOpen();
    this.inputEl.value = this.query;
    this.inputEl.select();
    this.updateSuggestions();
    // A phone has too little memory for the text of a large vault, so it searches names only.
    if (!Platform.isMobile) {
      this.loadTexts();
    }
  }

  onClose() {
    super.onClose();
    this.isClosed = true;
    this.texts.clear();
  }

  // Note texts are held only while the picker is open.
  async loadTexts() {
    const files = this.notes
      .map(({ file }) => file)
      .filter((file) => file.extension === 'md' && !isUnder(file, this.settings.nameOnlyFolders))
      .sort((a, b) => b.stat.ctime - a.stat.ctime);

    for (let i = 0; i < files.length; i += READ_BATCH) {
      const batch = files.slice(i, i + READ_BATCH);
      const texts = await Promise.all(batch.map((file) => this.app.vault.cachedRead(file).catch(() => '')));
      if (this.isClosed) {
        return;
      }
      batch.forEach((file, n) => this.texts.set(file.path, texts[n].normalize('NFC').toLowerCase()));
      if (i === 0) {
        this.refresh();
      }
    }
    this.refresh();
  }

  // Redrawing moves the selection to the top, so it stops once the user has moved it.
  refresh() {
    if (this.chooser.selectedItem === 0) {
      this.updateSuggestions();
    }
  }

  getSuggestions(query) {
    this.stems = toWords(query).map(toStem);
    const newest = newestNotes(this.notes);
    if (!this.stems.length) {
      return inSection('Recent', newest.slice(0, MAX_SUGGESTIONS));
    }

    const matches = rankNotes(this.notes, query, this.context, this.texts);
    if (query !== this.query) {
      return inSection('Matches', matches.slice(0, MAX_SUGGESTIONS));
    }

    const best = matches.slice(0, BEST_COUNT);
    const isNew = (note) => !best.some(({ file }) => file === note.file);
    const recent = newest.filter(isNew).slice(0, RECENT_COUNT);
    const rest = matches.slice(BEST_COUNT).filter((note) => !recent.some(({ file }) => file === note.file));
    return [...inSection('Best matches', best), ...inSection('Recent', recent), ...inSection('More matches', rest)];
  }

  renderSuggestion(note, el) {
    const { file, section, isTextHit } = note;
    if (section) {
      el.before(createDiv({ cls: 'selection-bar-section', text: section }));
    }

    const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
    el.addClass('selection-bar-note');
    if (this.settings.showIcons) {
      el.append(drawIcon(frontmatter?.icon ?? frontmatter?.sticker));
    }
    const body = el.createDiv({ cls: 'selection-bar-note-body' });
    drawMarked(body.createDiv(), file.extension === 'md' ? file.basename : file.name, this.stems);
    body.createDiv({ cls: 'selection-bar-meta', text: this.describe(note, frontmatter).join(' · ') });
    if (isTextHit) {
      this.drawExcerpt(file, body.createDiv({ cls: 'selection-bar-excerpt' }));
    }
  }

  describe({ file, dated, isNeverNew }, frontmatter) {
    const { ctime, mtime } = file.stat;
    const ago = (time) => moment(time).fromNow();
    let facts = dated ? [`Dated ${ago(dated)}`, `added ${ago(ctime)}`] : [`Created ${ago(ctime)}`];
    if (isNeverNew) {
      facts = [`Modified ${ago(mtime)}`];
    } else if (mtime - ctime > MINUTE) {
      facts.push(`modified ${ago(mtime)}`);
    }
    if (!file.parent.isRoot()) {
      facts.push(file.parent.path);
    }
    if (frontmatter?.duration) {
      facts.push(String(frontmatter.duration));
    }
    if (this.linked[file.path]) {
      facts.push('already linked here');
    }
    return facts;
  }

  async drawExcerpt(file, el) {
    const { stems } = this;
    const text = (await this.app.vault.cachedRead(file)).normalize('NFC').replace(HIDDEN_TEXT, '');
    const at = stems.map((stem) => findStem(text.toLowerCase(), stem)).find((index) => index >= 0) ?? 0;
    const start = Math.max(0, at - EXCERPT_BEFORE);
    drawMarked(el, text.slice(start, at + EXCERPT_AFTER).replace(/\s+/g, ' ').trim(), stems);
  }

  onChooseSuggestion({ file }) {
    this.onPick(file);
  }
}

// Formatting buttons above selected text.
// Everything the toolbar and the slash menu can do, in toolbar order. A divider goes between groups.
function listActions(bar, callouts) {
  return [
    ...FORMATS.map((format) => ({ ...format, group: 'format', run: () => bar.app.commands.executeCommandById(format.command) })),
    { id: 'link', label: 'Link', icon: 'selection-bar-link', group: 'format', names: ['link', 'url'], run: (editor) => bar.insertUrlLink(editor) },
    {
      id: 'note-link',
      label: 'Link to note',
      icon: 'selection-bar-note-link',
      group: 'note',
      names: ['ln', 'note', 'linkto'],
      run: (editor) => bar.pickNote(editor),
    },
    {
      id: 'new-note',
      label: 'New note',
      icon: 'lucide-file-plus',
      group: 'note',
      names: ['new', 'newnote'],
      needsText: true,
      run: (editor) => bar.createNote(editor),
    },
    ...callouts.map((type) => ({
      id: `callout-${type.toLowerCase()}`,
      label: `Callout: ${type.charAt(0) + type.slice(1).toLowerCase()}`,
      icon: CALLOUT_ICONS[type.toLowerCase()] ?? 'lucide-quote',
      group: 'callout',
      names: ['callout', type.toLowerCase()],
      run: (editor) => bar.insertCallout(editor, type),
    })),
  ];
}

// Exact names first, then names and labels that start with what was typed.
function findActions(actions, query) {
  const typed = query.toLowerCase();
  const score = ({ names, label }) => {
    if (names.includes(typed)) {
      return 2;
    }
    const words = [...names, ...label.toLowerCase().split(/[\s:]+/)];
    return words.some((word) => word.startsWith(typed)) ? 1 : 0;
  };
  return actions
    .map((action) => ({ action, rank: score(action) }))
    .filter(({ rank }) => rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .map(({ action }) => action);
}

function calloutText(type, text) {
  const body = text ? text.split('\n').map((line) => `> ${line}`.trimEnd()) : ['> '];
  return [`> [!${type}]`, ...body].join('\n');
}

// Buttons above selected text.
class SelectionBar {
  constructor(app, settings) {
    this.app = app;
    this.settings = settings;
  }

  actions() {
    return listActions(this, this.settings.callouts);
  }

  extension() {
    const tooltip = (state) => {
      const { from, to, empty } = state.selection.main;
      if (empty || !state.sliceDoc(from, to).trim()) {
        return null;
      }
      return { pos: from, above: true, create: (view) => ({ dom: this.render(view), offset: { x: 0, y: BAR_GAP } }) };
    };

    return StateField.define({
      create: tooltip,
      update: (value, tr) => (tr.docChanged || tr.selection ? tooltip(tr.state) : value),
      provide: (field) => showTooltip.from(field),
    });
  }

  render(view) {
    const bar = createDiv({ cls: 'selection-bar' });
    // Keeps the selection when a button is pressed.
    bar.addEventListener('mousedown', (event) => event.preventDefault());

    const marks = syntaxTree(view.state).resolveInner(view.state.selection.main.from, 1).name.split('_');
    const shown = this.actions().filter(({ id }) => !this.settings.hiddenButtons.includes(id));
    shown.forEach((action, index) => {
      if (index > 0 && action.group !== shown[index - 1].group) {
        bar.createDiv({ cls: 'selection-bar-divider' });
      }
      const button = bar.createDiv({ cls: 'clickable-icon', attr: { 'aria-label': action.label } });
      setIcon(button, action.icon);
      button.toggleClass('is-active', Boolean(action.mark) && marks.includes(action.mark));
      button.addEventListener('click', () => {
        const editor = this.app.workspace.activeEditor?.editor;
        if (editor) {
          action.run(editor);
        }
      });
    });
    return bar;
  }

  insertUrlLink(editor) {
    const from = editor.getCursor('from');
    const insert = `[${editor.getSelection()}]()`;
    editor.replaceSelection(insert);
    editor.setCursor(editor.offsetToPos(editor.posToOffset(from) + insert.length - 1));
    editor.focus();
  }

  // A selection becomes a callout of its whole lines; without one, the callout starts on a new line.
  insertCallout(editor, type) {
    let from = editor.getCursor('from');
    let to = editor.getCursor('to');
    let lead = from.ch > 0 ? '\n' : '';
    if (editor.somethingSelected()) {
      from = { line: from.line, ch: 0 };
      to = { line: to.line, ch: editor.getLine(to.line).length };
      lead = '';
    }
    const insert = lead + calloutText(type, editor.getRange(from, to));
    editor.replaceRange(insert, from, to);
    editor.setCursor(editor.offsetToPos(editor.posToOffset(from) + insert.length));
    editor.focus();
  }

  pickNote(editor) {
    const from = editor.getCursor('from');
    const to = editor.getCursor('to');
    const text = editor.getRange(from, to);
    new NotePicker(this.app, this.settings, {
      query: text.replace(/\s+/g, ' ').trim(),
      context: toWords(editor.getLine(from.line).replace(text, ' ')).filter((word) => word.length >= MIN_STEM),
      source: this.app.workspace.getActiveFile()?.path ?? '',
      onPick: (file) => this.linkTo(editor, { from, to, text }, file),
    }).open();
  }

  async createNote(editor) {
    const from = editor.getCursor('from');
    const to = editor.getCursor('to');
    const text = editor.getRange(from, to);
    const name = noteName(text);
    if (!name) {
      return;
    }

    const folder = this.app.workspace.getActiveFile()?.parent ?? this.app.vault.getRoot();
    const path = folder.isRoot() ? `${name}.md` : `${folder.path}/${name}.md`;
    const file = this.app.vault.getFileByPath(path) ?? (await this.app.vault.create(path, ''));
    this.linkTo(editor, { from, to, text }, file);
  }

  linkTo(editor, { from, to, text }, file) {
    // Sync or another pane may have changed the text while the picker was open.
    if (editor.getRange(from, to) !== text) {
      return;
    }

    const source = this.app.workspace.getActiveFile()?.path ?? '';
    const alias = !text || text === file.basename ? undefined : text.replace(/\s+/g, ' ');
    const insert = this.app.fileManager.generateMarkdownLink(file, source, '', alias);
    editor.replaceRange(insert, from, to);
    editor.setCursor(editor.offsetToPos(editor.posToOffset(from) + insert.length));
    editor.focus();
  }
}

// The same actions after a slash: "/b", "/bold", "/callout".
class SlashMenu extends EditorSuggest {
  constructor(app, bar) {
    super(app);
    this.bar = bar;
  }

  onTrigger(cursor, editor) {
    const match = editor.getLine(cursor.line).slice(0, cursor.ch).match(SLASH);
    if (!this.bar.settings.slashCommands || !match) {
      return null;
    }
    return { start: { line: cursor.line, ch: cursor.ch - match[1].length - 1 }, end: cursor, query: match[1] };
  }

  getSuggestions({ query }) {
    return findActions(
      this.bar.actions().filter(({ needsText }) => !needsText),
      query,
    );
  }

  renderSuggestion(action, el) {
    el.addClass('selection-bar-slash');
    setIcon(el.createSpan({ cls: 'selection-bar-icon' }), action.icon);
    el.createSpan({ text: action.label });
    el.createSpan({ cls: 'selection-bar-slash-name', text: `/${action.names[0]}` });
  }

  selectSuggestion(action) {
    const { editor, start, end } = this.context;
    editor.replaceRange('', start, end);
    editor.setCursor(start);
    action.run(editor);
  }
}

const toPaths = (text) => text.split('\n').map((line) => line.trim().replace(/^\/+|\/+$/g, '')).filter(Boolean);
const toTypes = (text) => text.split(/[\s,]+/).map((type) => type.replace(/[^\p{L}\p{N}-]/gu, '').toUpperCase()).filter(Boolean);

class SelectionBarSettings extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl, plugin } = this;
    const { settings } = plugin;
    containerEl.empty();

    this.addToggle('slashCommands', 'Slash commands', 'Type / and a name, such as /b or /callout, to run a toolbar action.');
    new Setting(containerEl)
      .setName('Callout types')
      .setDesc('One per line, such as NOTE, TIP or WARNING. Each gets a toolbar button and a slash command.')
      .addTextArea((area) =>
        area.setValue(settings.callouts.join('\n')).onChange(async (text) => {
          settings.callouts = toTypes(text);
          await plugin.saveData(settings);
        }),
      )
      .addExtraButton((button) =>
        button
          .setIcon('refresh-cw')
          .setTooltip('Show the new types in the list below')
          .onClick(() => this.display()),
      );

    new Setting(containerEl).setName('Toolbar').setHeading();
    for (const { id, label } of plugin.bar.actions()) {
      new Setting(containerEl).setName(label).addToggle((toggle) =>
        toggle.setValue(!settings.hiddenButtons.includes(id)).onChange((isShown) => {
          settings.hiddenButtons = settings.hiddenButtons.filter((hidden) => hidden !== id);
          if (!isShown) {
            settings.hiddenButtons.push(id);
          }
          return plugin.saveData(settings);
        }),
      );
    }

    new Setting(containerEl).setName('Note picker').setHeading();
    this.addToggle('showIcons', 'Icons', 'Show an icon beside each note: its own icon property, or a file icon.');
    this.addPaths('neverNew', 'Notes that never count as new', 'For notes that another app or a script rewrites, which gives them a new creation date.');
    this.addPaths('lastFolders', 'Folders listed last', 'Old archives, for example. Their notes come after other notes that match about as well.');
    this.addPaths('nameOnlyFolders', 'Folders searched by name only', 'For folders with a lot of text. The picker reads the text of other notes when it opens.');
  }

  addToggle(key, name, description) {
    const { settings } = this.plugin;
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(description)
      .addToggle((toggle) =>
        toggle.setValue(settings[key]).onChange((value) => {
          settings[key] = value;
          return this.plugin.saveData(settings);
        }),
      );
  }

  addPaths(key, name, description) {
    const { settings } = this.plugin;
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(`${description} One path per line.`)
      .addTextArea((area) =>
        area.setValue(settings[key].join('\n')).onChange((text) => {
          settings[key] = toPaths(text);
          return this.plugin.saveData(settings);
        }),
      );
  }
}

const DEFAULTS = {
  slashCommands: true,
  callouts: DEFAULT_CALLOUTS,
  hiddenButtons: [],
  showIcons: false,
  neverNew: [],
  lastFolders: [],
  nameOnlyFolders: [],
};

module.exports = class SelectionBarPlugin extends Plugin {
  async onload() {
    this.settings = { ...DEFAULTS, ...(await this.loadData()) };
    this.bar = new SelectionBar(this.app, this.settings);
    this.addSettingTab(new SelectionBarSettings(this.app, this));

    for (const [name, shapes] of Object.entries(LINK_ICONS)) {
      addIcon(name, `<g transform="scale(4.1667)" fill="none" stroke="currentColor" stroke-width="2">${shapes}</g>`);
    }
    // On phones and tablets the toolbar would cover the system's own selection menu.
    if (Platform.isMobile) {
      this.addCommands();
    } else {
      this.registerEditorExtension(this.bar.extension());
    }
    this.registerEditorSuggest(new SlashMenu(this.app, this.bar));
  }

  // For Obsidian's mobile toolbar. Obsidian has its own commands for the formats.
  addCommands() {
    for (const { id, label, icon, group, run } of this.bar.actions()) {
      if (group !== 'format') {
        this.addCommand({ id, name: label, icon, editorCallback: (editor) => run(editor) });
      }
    }
  }
};
