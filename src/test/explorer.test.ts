import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { installVscodeMock, mockState, resetMockState, triggerConfigChange } from './vscodeMock';

installVscodeMock();

import { CONTEXT_SCRATCH_FILE, CONTEXT_SCRATCH_FOLDER } from '../explorer/ScratchTreeItem';
import { ScratchTreeProvider } from '../explorer/ScratchTreeProvider';
import { ScratchStorage } from '../storage/ScratchStorage';
import { StorageConfiguration } from '../storage/StorageConfiguration';

describe('ScratchTreeProvider & StorageConfiguration', () => {
  let tempDir: string;
  let rootDir: string;
  let storage: ScratchStorage;
  let treeProvider: ScratchTreeProvider;

  beforeEach(async () => {
    resetMockState();
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'scratch-explorer-test-'));
    rootDir = path.join(tempDir, 'scratches');
    storage = new ScratchStorage(rootDir);
    treeProvider = new ScratchTreeProvider(storage);
  });

  afterEach(async () => {
    treeProvider.dispose();
    await fs.promises.rm(tempDir, { recursive: true, force: true });
  });

  it('generates a hierarchical Explorer tree with native file URIs and context values', async () => {
    await storage.createFile('notes.md', undefined, '# Notes');
    await storage.createFile('experiments/example.ts', undefined, 'export const a = 1;');
    await storage.createFile('experiments/component.tsx', undefined, 'export {};');

    const rootItems = await treeProvider.getChildren();
    assert.strictEqual(rootItems.length, 2);

    const folderItem = rootItems[0];
    const fileItem = rootItems[1];

    assert.strictEqual(folderItem.label, 'experiments');
    assert.strictEqual(folderItem.isDirectory, true);
    assert.strictEqual(folderItem.contextValue, CONTEXT_SCRATCH_FOLDER);
    assert.strictEqual(folderItem.command, undefined);
    assert.strictEqual(folderItem.resourceUri?.scheme, 'file');

    assert.strictEqual(fileItem.label, 'notes.md');
    assert.strictEqual(fileItem.isDirectory, false);
    assert.strictEqual(fileItem.contextValue, CONTEXT_SCRATCH_FILE);
    assert.strictEqual(fileItem.command?.command, 'scratchFiles.openFile');
    assert.strictEqual(fileItem.resourceUri?.fsPath, path.join(rootDir, 'notes.md'));

    const nestedItems = await treeProvider.getChildren(folderItem);
    assert.deepStrictEqual(
      nestedItems.map((i) => i.label),
      ['component.tsx', 'example.ts']
    );

    // Parent resolution supports TreeView.reveal
    const parent = treeProvider.getParent(nestedItems[0]);
    assert.ok(parent);
    assert.strictEqual(parent?.label, 'experiments');
    assert.strictEqual(treeProvider.getParent(folderItem), undefined);
  });

  it('fires onDidChangeTreeData when refresh() is called', () => {
    let fired = 0;
    const sub = treeProvider.onDidChangeTreeData(() => {
      fired++;
    });

    treeProvider.refresh();
    assert.strictEqual(fired, 1);
    sub.dispose();
  });

  it('handles storage configuration changes gracefully and preserves old files', async () => {
    mockState.configValues.set('scratchFiles.storageLocation', rootDir);
    const storageConfig = new StorageConfiguration(storage);
    await storageConfig.initialize();

    const originalFile = await storage.createFile('original.py', undefined, 'print("safe")');

    const changedRoots: Array<{ previousRoot: string; currentRoot: string }> = [];
    storageConfig.onDidChangeStorageRoot((event) => changedRoots.push(event));

    // Switch to a valid new custom storage directory
    const secondRoot = path.join(tempDir, 'second-scratches');
    mockState.configValues.set('scratchFiles.storageLocation', secondRoot);
    triggerConfigChange('scratchFiles.storageLocation');

    // Allow async handler to settle
    await new Promise((resolve) => setTimeout(resolve, 25));

    assert.strictEqual(storage.getRootPath(), path.resolve(secondRoot));
    assert.strictEqual(changedRoots.length, 1);
    assert.strictEqual(fs.existsSync(originalFile), true);
    assert.strictEqual(fs.existsSync(secondRoot), true);

    // Setting an invalid relative path should show an error and preserve current valid root
    mockState.configValues.set('scratchFiles.storageLocation', 'not/an/absolute/path');
    triggerConfigChange('scratchFiles.storageLocation');
    await new Promise((resolve) => setTimeout(resolve, 25));

    assert.strictEqual(storage.getRootPath(), path.resolve(secondRoot));
    assert.strictEqual(
      mockState.notifications.some((n) => n.level === 'error'),
      true
    );

    storageConfig.dispose();
  });
});
