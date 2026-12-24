import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  MockConfigurationTarget,
  MockUri,
  installVscodeMock,
  mockState,
  resetMockState,
} from './vscodeMock';

installVscodeMock();

import { copyScratchPath } from '../commands/copyScratchPath';
import { createScratchFile, createUntitledScratchFile } from '../commands/createScratchFile';
import { createScratchFolder } from '../commands/createScratchFolder';
import { deleteScratchItem } from '../commands/deleteScratchItem';
import { openScratchFile } from '../commands/openScratchFile';
import { renameScratchItem } from '../commands/renameScratchItem';
import { revealScratchItem } from '../commands/revealScratchItem';
import { changeStorageLocation, openStorageFolder } from '../commands/storageCommands';
import { ScratchTreeProvider } from '../explorer/ScratchTreeProvider';
import { ScratchStorage } from '../storage/ScratchStorage';
import { StorageConfiguration } from '../storage/StorageConfiguration';

describe('Scratch Files commands', () => {
  let tempDir: string;
  let rootDir: string;
  let storage: ScratchStorage;
  let storageConfig: StorageConfiguration;
  let treeProvider: ScratchTreeProvider;

  beforeEach(async () => {
    resetMockState();
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'scratch-commands-test-'));
    rootDir = path.join(tempDir, 'scratches');
    mockState.configValues.set('scratchFiles.storageLocation', rootDir);
    mockState.configValues.set('scratchFiles.confirmDelete', true);

    storage = new ScratchStorage(rootDir);
    storageConfig = new StorageConfiguration(storage);
    await storageConfig.initialize();
    treeProvider = new ScratchTreeProvider(storage);
  });

  afterEach(async () => {
    treeProvider.dispose();
    storageConfig.dispose();
    await fs.promises.rm(tempDir, { recursive: true, force: true });
  });

  it('creates a scratch file on disk and opens it natively via Uri.file', async () => {
    mockState.nextInputBoxValue = 'experiments/query.sql';

    const createdPath = await createScratchFile(storage, treeProvider);
    assert.strictEqual(createdPath, path.join(rootDir, 'experiments', 'query.sql'));
    assert.strictEqual(fs.existsSync(createdPath!), true);

    // Opened using native filesystem URI (not virtual document)
    assert.strictEqual(mockState.openedDocuments.length, 1);
    assert.strictEqual(mockState.openedDocuments[0].scheme, 'file');
    assert.strictEqual(mockState.openedDocuments[0].fsPath, createdPath);
    assert.strictEqual(mockState.shownDocuments.length, 1);

    // Live input validator rejects duplicates and traversal
    const validateInput = mockState.lastInputBoxOptions?.validateInput;
    assert.ok(validateInput);
    const duplicateError = await validateInput!('experiments/query.sql');
    assert.ok(duplicateError && duplicateError.toLowerCase().includes('already exists'));
    const traversalError = await validateInput!('../outside.sql');
    assert.ok(traversalError);
  });

  it('creates untitled scratch files on disk and opens them immediately', async () => {
    const first = await createUntitledScratchFile(storage, treeProvider);
    assert.strictEqual(path.basename(first!), 'scratch-1.txt');
    assert.strictEqual(fs.existsSync(first!), true);
    assert.strictEqual(mockState.openedDocuments[0].fsPath, first);
  });

  it('creates folders and opens files natively via openScratchFile', async () => {
    mockState.nextInputBoxValue = 'playground/ts';
    const createdFolder = await createScratchFolder(storage, treeProvider);
    assert.strictEqual(createdFolder, path.join(rootDir, 'playground', 'ts'));
    assert.strictEqual(fs.existsSync(createdFolder!), true);

    const filePath = await storage.createFile('demo.ts', createdFolder, 'export const ok = true;');
    const item = treeProvider.createItemForPath(filePath, 'file');
    await openScratchFile(storage, treeProvider, item);
    assert.strictEqual(mockState.openedDocuments[0].fsPath, filePath);
  });

  it('renames a scratch item with basename stem selection and updates disk', async () => {
    const filePath = await storage.createFile('old-script.py', undefined, 'x = 1');
    const item = treeProvider.createItemForPath(filePath, 'file');

    mockState.nextInputBoxValue = 'new-script.py';
    const renamed = await renameScratchItem(storage, treeProvider, undefined, item);

    assert.strictEqual(renamed, path.join(rootDir, 'new-script.py'));
    assert.deepStrictEqual(mockState.lastInputBoxOptions?.valueSelection, [0, 'old-script'.length]);
    assert.strictEqual(fs.existsSync(filePath), false);
    assert.strictEqual(await fs.promises.readFile(renamed!, 'utf8'), 'x = 1');
  });

  it('requires modal confirmation before deleting non-empty folders and respects cancel', async () => {
    const folder = await storage.createFolder('api');
    await storage.createFile('request.http', folder, 'GET https://example.com');
    const folderItem = treeProvider.createItemForPath(folder, 'directory');

    // Even if confirmDelete is false, non-empty folders MUST still prompt
    mockState.configValues.set('scratchFiles.confirmDelete', false);
    mockState.nextWarningChoice = undefined; // User cancels

    const cancelledResult = await deleteScratchItem(
      storage,
      storageConfig,
      treeProvider,
      undefined,
      folderItem
    );
    assert.strictEqual(cancelledResult, false);
    assert.strictEqual(fs.existsSync(folder), true);
    assert.strictEqual(
      mockState.notifications.some((n) => n.level === 'warning' && n.message.includes('contents')),
      true
    );

    // User confirms deletion
    mockState.nextWarningChoice = 'Delete';
    const deletedResult = await deleteScratchItem(
      storage,
      storageConfig,
      treeProvider,
      undefined,
      folderItem
    );
    assert.strictEqual(deletedResult, true);
    assert.strictEqual(fs.existsSync(folder), false);
  });

  it('copies absolute path and reveals scratch items in OS file manager', async () => {
    const filePath = await storage.createFile('notes.md');
    const item = treeProvider.createItemForPath(filePath, 'file');

    const copied = await copyScratchPath(storage, undefined, item);
    assert.strictEqual(copied, filePath);
    assert.strictEqual(mockState.clipboardText, filePath);

    const revealed = await revealScratchItem(storage, undefined, item);
    assert.strictEqual(revealed, true);
    assert.strictEqual(mockState.executedCommands[0].command, 'revealFileInOS');
    assert.strictEqual((mockState.executedCommands[0].args[0] as MockUri).fsPath, filePath);

    const openedStorage = await openStorageFolder(storage);
    assert.strictEqual(openedStorage, true);
    assert.strictEqual(mockState.executedCommands[1].command, 'revealFileInOS');
  });

  it('changes storage location via folder picker using Global config scope and preserves old files', async () => {
    const oldFile = await storage.createFile('keep.sql', undefined, 'SELECT 42;');
    const newStorageDir = path.join(tempDir, 'new-scratch-home');
    await fs.promises.mkdir(newStorageDir, { recursive: true });

    mockState.nextOpenDialogResult = [MockUri.file(newStorageDir)];

    let updatedRootCallbackValue: string | undefined;
    const result = await changeStorageLocation(
      storage,
      storageConfig,
      treeProvider,
      (root) => {
        updatedRootCallbackValue = root;
      }
    );

    assert.strictEqual(result, path.resolve(newStorageDir));
    assert.strictEqual(updatedRootCallbackValue, path.resolve(newStorageDir));
    assert.strictEqual(storage.getRootPath(), path.resolve(newStorageDir));

    // Persisted at application (Global) scope
    const updateRecord = mockState.configUpdateTargets.find(
      (u) => u.key === 'scratchFiles.storageLocation'
    );
    assert.ok(updateRecord);
    assert.strictEqual(updateRecord?.target, MockConfigurationTarget.Global);

    // Previous directory and files are completely untouched
    assert.strictEqual(fs.existsSync(oldFile), true);
    assert.strictEqual(await fs.promises.readFile(oldFile, 'utf8'), 'SELECT 42;');
  });
});
