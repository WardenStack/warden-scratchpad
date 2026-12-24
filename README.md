# Warden Scratchpad for Visual Studio Code

A lightweight, JetBrains-inspired **Scratch Files** experience for Visual Studio Code.

**Warden Scratchpad** gives you a dedicated, project-independent Activity Bar sidebar where you can create, organize, and edit real filesystem-backed scratch files without polluting your Git repositories or workspace directories.

> **Core Principle:** Scratch Files changes *where* files are organized, not *how* VS Code understands or edits them.

---

## Features

- **Dedicated Activity Bar Container**: Independent Scratch Files sidebar with a custom theme-aware SVG icon and native VS Code Tree View.
- **Native Language Tooling Compatibility**: Every scratch file is a real file on disk opened via VS Code's standard document APIs—preserving syntax highlighting, IntelliSense, Language Servers (LSP), Prettier, ESLint, diagnostics, snippets, Go to Definition, and Rename Symbol.
- **Full File & Folder Management**:
  - Create scratch files with any extension (`.js`, `.ts`, `.py`, `.sql`, `.json`, `.md`, `.html`, `.css`, etc.) or nested paths (`experiments/api/query.sql`).
  - Quickly create collision-free untitled scratch files (`scratch-1.txt`, `scratch-2.txt`, …).
  - Create nested folders, collapse/expand hierarchies, rename items, and safely delete files or folders (with mandatory confirmation for non-empty folders).
  - Reveal files or folders in your operating system's file manager, or copy their absolute paths in one click.
  - Automatic Explorer refresh when files change on disk.
- **Configurable Global Storage**: Defaults to `~/.vscode-scratch` and supports custom storage directories via application-scoped VS Code settings or a native folder picker.
- **Safe & Local-First**: Strict path containment, path traversal protection, symlink-safe deletion, zero cloud sync, zero accounts, and zero telemetry.

---

## Screenshots

**Scratch Files sidebar** — nested folders, real files, native language tooling:

![Warden Scratchpad sidebar with nested scratch files and a TypeScript file open](resources/screenshots/explorer.png)

| Creating a nested scratch file | Result |
| :---: | :---: |
| ![New Scratch File prompt with a nested path](resources/screenshots/create-file.png) | ![Newly created Python scratch file opened in the editor](resources/screenshots/file-created.png) |

---

## Installation

### From VSIX (Local Package)

1. Build the extension bundle:
   ```bash
   npm install
   npm run build
   ```
2. Package into a `.vsix` file (requires `@vscode/vsce`):
   ```bash
   npx @vscode/vsce package
   ```
3. In VS Code, open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`), click the `...` menu, choose **Install from VSIX...**, and select the generated `.vsix` file.

### Running in Extension Development Host

1. Open this repository in Visual Studio Code.
2. Run `npm install`.
3. Press **F5** to build and launch a new VS Code **Extension Development Host** window with **Warden Scratchpad** active.

---

## Usage

1. Click the **Warden Scratchpad** icon in the Activity Bar (or press `Ctrl+Alt+Shift+S` / `Cmd+Alt+Shift+S`).
2. Click **New Scratch File** (`+` icon in the view toolbar, or press `Ctrl+Alt+Shift+N` / `Cmd+Alt+Shift+N`).
3. Enter a filename with an extension—such as `experiment.ts`, `query.sql`, or a nested path like `experiments/example.py`—and press **Enter**.
4. The file is created on disk inside your scratch directory and immediately opened in a normal VS Code editor tab.

### Toolbar & Context Menu Actions

- **View Toolbar**: New Scratch File, New Scratch Folder, Refresh, Collapse All, New Untitled Scratch File, Open Storage Folder, Change Storage Location.
- **Folder Context Menu**: New Scratch File, New Untitled Scratch File, New Scratch Folder, Reveal in File Manager, Copy Path, Rename, Delete.
- **File Context Menu**: Open Scratch File, Reveal in File Manager, Copy Path, Rename, Delete.

---

## Keyboard Shortcuts

All shortcuts can be customized in **File > Preferences > Keyboard Shortcuts** (`Ctrl+K Ctrl+S` / `Cmd+K Cmd+S`).

| Command | Windows / Linux | macOS | Context |
| :--- | :--- | :--- | :--- |
| New Scratch File (`scratchFiles.createFile`) | `Ctrl+Alt+Shift+N` | `Cmd+Alt+Shift+N` | Global |
| Focus Scratch Files View (`scratchFiles.focusExplorer`) | `Ctrl+Alt+Shift+S` | `Cmd+Alt+Shift+S` | Global |
| Rename (`scratchFiles.rename`) | `F2` | `Enter` | Scratch Explorer focused |
| Delete (`scratchFiles.delete`) | `Delete` | `Cmd+Backspace` | Scratch Explorer focused |

---

## Configuration Settings

Settings use **application** scope so your scratch directory stays consistent across all projects and windows.

| Setting | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `scratchFiles.storageLocation` | `string` | `~/.vscode-scratch` | Directory path on disk where scratch files are stored. Supports `~` for the user home directory. |
| `scratchFiles.confirmDelete` | `boolean` | `true` | Ask for confirmation before deleting scratch files and empty folders. Non-empty folders **always** require confirmation. |

You can also switch directories interactively via the Command Palette (`Warden Scratchpad: Change Storage Location`) or the view toolbar menu.

> **Note on changing storage locations:** Changing `scratchFiles.storageLocation` validates and initializes the new directory and refreshes the Explorer. It **never** silently moves, copies, or deletes files in your previous directory.

---

## Default Storage Locations

The `~` prefix resolves automatically to your OS user home directory:

- **Windows**: `C:\Users\<Username>\.vscode-scratch`
- **macOS**: `/Users/<username>/.vscode-scratch`
- **Linux**: `/home/<username>/.vscode-scratch`

The directory is created automatically on first use, and all files persist across VS Code restarts.

---

## Privacy & Local-First Philosophy

- **100% Local Files**: Scratch files are plain files stored directly on your local filesystem.
- **No Accounts or External Services**: No login, no cloud APIs, and no background network requests.
- **No Automatic Sync or Deletion**: Files are never automatically synchronized or purged.
- **No Telemetry**: Zero analytics or telemetry tracking.
- **User Backup Awareness**: If you choose a custom storage directory located inside an independently synced folder (such as iCloud Drive, OneDrive, or Dropbox), your OS or third-party backup provider controls syncing for that directory.

---

## Known Limitations

Because scratch files live outside your opened project workspace (by design), certain language tools have standard workspace-dependent behaviors:

- **Project-Config-Dependent Tooling**: Extensions such as ESLint, TypeScript project references, Python virtual environments, or Rust/Go analyzers may require workspace configuration files (`tsconfig.json`, `eslint.config.*`, `Cargo.toml`, `go.mod`, etc.) to enable full project-aware diagnostics, cross-file Go to Definition, or workspace-specific formatting rules.
- **Debugging**: Language debuggers that rely on `.vscode/launch.json` or project roots may require manual configuration or standalone debug commands.
- **Symlinks Outside Storage Root**: For security, symbolic links pointing outside the configured scratch storage directory are not traversed in the Explorer or followed during recursive deletion.

---

## Development

### Prerequisites

- Node.js 18+
- Visual Studio Code

### Commands

```bash
# Install dependencies
npm install

# Type-check with TypeScript
npm run lint

# Build development bundle with sourcemaps
npm run compile

# Build minified production bundle
npm run build

# Watch mode during development
npm run watch

# Run automated Mocha tests (uses temporary directories only)
npm test
```

### Architecture

```text
src/
├── extension.ts               # Extension activation & command registration
├── commands/                  # User-facing command handlers
│   ├── copyScratchPath.ts
│   ├── createScratchFile.ts
│   ├── createScratchFolder.ts
│   ├── deleteScratchItem.ts
│   ├── openScratchFile.ts
│   ├── renameScratchItem.ts
│   ├── revealScratchItem.ts
│   └── storageCommands.ts
├── explorer/                  # Native TreeDataProvider & TreeItem
│   ├── ScratchTreeItem.ts
│   └── ScratchTreeProvider.ts
├── storage/                   # Filesystem engine & VS Code settings sync
│   ├── ScratchStorage.ts
│   └── StorageConfiguration.ts
├── utils/                     # Validation, path security & error mapping
│   ├── errors.ts
│   ├── paths.ts
│   └── validation.ts
└── test/                      # Automated Mocha unit & command tests
    ├── commands.test.ts
    ├── explorer.test.ts
    ├── storage.test.ts
    └── vscodeMock.ts
```

---

## License

Released under the [MIT License](LICENSE).
