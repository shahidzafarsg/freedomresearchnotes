# FreedomResearchNotes

A research notes manager for PDF papers, web pages and pictures, for Windows (x64 and ARM64) and macOS (Apple silicon and Intel). Each note keeps the exact place it came from: the page (as printed on the paper), the paragraph, the section and a picture of the passage on the page.

This repository holds the source code and is private. Installers are published in the public downloads repository, [shahidzafarsg/freedomresearchnotes-releases](https://github.com/shahidzafarsg/freedomresearchnotes-releases), and the app is presented on [freedomsoft.uk](https://freedomsoft.uk).

## Features

- Three panels, each collapsible and resizable: the project on the left, the document in the middle and the notes on the right.
- Projects are folders on disk, with folders inside them, drag and drop, renaming and a Trash.
- PDFs, saved web pages, pictures, websites captured as dated PDFs, and note pages for printed books and one's own ideas.
- Highlight, highlight and add to notes, add to notes, and snapshots of areas, from the selection bar, the right-click menu, the ribbon or the keyboard.
- Double-click a note to see its place, or a highlight to see its note; the arrows between the panels do the same.
- One search for notes, details and the full text of every document.
- Export to Word (.docx), a web page with a resources folder, Markdown with a resources folder, BibTeX with the notes in `annote`, and a PDF with the highlights written into it.
- New projects from Zotero, or Zotero collections imported into a project, with PDFs, details, notes and PDF annotations.
- APA 7th edition citations and references; details from the PDF, from Crossref by DOI, or by hand.
- Light and dark themes, a ribbon for the commands used most, and keyboard shortcuts for the rest.

## Development

Requirements: Node.js 24 and npm 11.

```bash
npm install
node node_modules/electron/install.js
npm run build
npm run app
```

`npm run app:dev` runs the app against the Vite dev server (`npm run dev` in another terminal). `npm run typecheck` checks the TypeScript.

| Script | What it does |
| --- | --- |
| `npm run icon` | Renders `public/favicon.svg` into `build/icon.png`, `build/frnotes.ico` and `build/frnotes.icns`. |
| `npm run notices` | Writes `THIRD_PARTY_NOTICES.md` from the packages bundled into the interface, and `build/license.txt` for the Windows installer. Run it after changing dependencies. |
| `npm run sample` | Makes the sample project in `resources/sample/` by driving the built app. Run `npm run build` first. |
| `npm run smoke` | The smoke test: opens the sample project and checks notes, navigation, search, saving and every export. `SMOKE_EXE=<packaged executable>` tests a packaged build. |
| `npm run app:dir` | A packaged app in `release/` without an installer. |
| `npm run app:build` | The installers for the current system. |

### Layout

- `electron/`: the main process. `main.cjs` (window, protocols, menus on a Mac, dialogs, exports), `project.cjs` (the project folder and every file operation), `capture.cjs` (websites as PDFs), `zotero.cjs` (reading a Zotero library), `settings.cjs`, and `preload.cjs`, the renderer's only bridge.
- `src/`: the interface (React, TypeScript, Tailwind CSS). `store/` holds the project, the interface state and every action; `lib/` holds PDF analysis, citations, search and the exporters; `components/` holds the panels, viewers and dialogs.
- `scripts/`: icons, notices, the sample project, the smoke test and publishing.
- `resources/sample/`: the sample project shipped with the app.

A project on disk is a folder with `<Name>.frnotes` (the tree and the details of each source), `pdfs/`, `web/`, `images/`, `notes/` (one JSON file per source), `screenshots/` and `exports/`.

## Releasing

1. Set the version in `package.json` and write `release-notes/v<version>.md`.
2. Commit, then tag and push: `git tag v<version>` and `git push --follow-tags`.
3. The Build workflow builds and smoke-tests the installers for Windows (x64, with ARM64 cross-built) and macOS (Apple silicon and Intel).
4. When it has finished: `node scripts/publish.mjs`. This downloads the installers from the workflow run and publishes them, with checksums and the release notes, in the public downloads repository.

The Mac apps are signed ad hoc and not notarised, and the Windows installers are not signed; the release notes explain how to open them the first time.

## Licence

Copyright © 2026 Shahid Zafar (freedomsoft.uk). Licensed under the [PolyForm Strict License 1.0.0](LICENSE): free for noncommercial use; no distribution, and no changes or new works based on the software. The bundled open-source packages keep their own licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Developed by Shahid Zafar, Multimedia University, Malaysia.
