<h1>✏️ Selection Bar</h1>

<p>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-1.4.0-7c5cfc?style=for-the-badge" alt="Version 1.4.0"></a>
  <img src="https://img.shields.io/badge/Obsidian-483699?style=for-the-badge&logo=obsidian&logoColor=white" alt="Obsidian">
  <img src="https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black" alt="JavaScript">
  <img src="https://img.shields.io/badge/dependencies-0-333333?style=for-the-badge" alt="No dependencies">
</p>

<p>
  <b>Format selected text, add callouts and link to the right note, from a small toolbar or a slash command.</b>
</p>

<img src="docs/toolbar.png" width="680" alt="A black toolbar above the selected word transcription, with buttons for bold, italic, strikethrough, code, link, link to note, new note and 3 callouts">

Select text and a toolbar opens above it. The main button is Link to note: it finds the note you mean, also when the selected word is only in the note's text, and turns the selection into a link.

## Quick install with Claude Code or another AI agent

Paste this prompt into Claude Code or another coding agent:

```markdown
Install the Obsidian plugin https://github.com/rollecode/obsidian-selection-bar into my vault.
Ask me for the vault's folder if you do not know it.
Download main.js, manifest.json and styles.css from the latest release into .obsidian/plugins/selection-bar/ in the vault.
Do not restart Obsidian. Tell me to reload it and to turn on Selection Bar in Settings, Community plugins.
```

## Features

### ✍️ Formatting

Bold, italic, strikethrough, code and a link with an empty address to fill in. A button is lit when the selection already has that format, and a second click removes it.

### 🔗 Link to note

<img src="docs/picker.png" width="720" alt="Note picker for the word transcription: best matches with the matching line of text, then recent notes, each with its age, folder and recording length">

The picker opens with the selected text as the search and 3 groups: best matches, recent notes and more matches. Each row shows when the note was created and modified, its folder, the matching line of text, the `duration` property if there is one, and whether the current note links to it already.

Notes are ranked by these:

- The words in the note's name, or in its text
- How new the file is
- How many words of the line you are editing are in the note's name

Word endings can differ, so `transcription` finds `Transcript`. Type to search for something else.

### 📝 New note

Makes a note named after the selection in the current note's folder and links to it.

### 💬 Callouts

Turns the selected lines into a callout, such as `> [!NOTE]`. NOTE, TIP and WARNING are there by default, and the types are a setting.

### ⌨️ Slash commands

<img src="docs/slash.png" width="420" alt="Typing /callout lists the 3 callout types">

Type `/` and a name to do the same without selecting anything first: `/b` or `/bold`, `/i`, `/s`, `/c`, `/link`, `/ln` for link to note, and `/callout` or the type, such as `/tip`. Enter picks the first match. Obsidian's own Slash commands core plugin also opens on `/`, so turn off one of the two.

## Settings

- **Slash commands**: on by default
- **Callout types**: one per line
- **Toolbar**: which buttons the toolbar shows
- **Icons in the note picker**: off by default. Shows a note's `icon` property, or a file icon
- **Notes that never count as new**: for notes that another app or a script rewrites, such as `CHANGELOG.md`
- **Folders listed last**: old archives, for example
- **Folders searched by name only**: for folders with a lot of text

The toolbar is black in light and dark themes. Change its colours in a CSS snippet:

```css
body {
  --selection-bar-background: #000;
  --selection-bar-color: #a7a9b0;
  --selection-bar-color-active: #fff;
  --selection-bar-hover: rgb(255 255 255 / 0.1);
}
```

## Resource use

There is no index and nothing runs in the background. The picker reads the notes when it opens, newest first, and drops their text when it closes. Nothing leaves your computer.

## Installation

Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/rollecode/obsidian-selection-bar/releases/latest) into `.obsidian/plugins/selection-bar/` in your vault. Then reload Obsidian and turn on Selection Bar in Settings, Community plugins.

### Phones and tablets

Install it with [BRAT](https://github.com/TfTHacker/obsidian42-brat): add `rollecode/obsidian-selection-bar` as a beta plugin.

The floating toolbar is for the desktop app, because it would cover the system's own selection menu. On phones and tablets the slash commands work the same way, and Link to note, New note and the callouts are commands that you can add to Obsidian's mobile toolbar in its settings. The note picker searches names only, to save memory.

## Development

There is no build step: `main.js` is the source. Run the ranking tests with Node:

```bash
node --test test.js
```

## License

MIT. The 2 link icons are from [make.md](https://github.com/Make-md/makemd), MIT, copyright 2022 JP Cen.
