import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ScratchStorage } from '../storage/ScratchStorage';
import { ScratchErrorCode, ScratchFileError } from '../utils/errors';
import {
  DEFAULT_STORAGE_SETTING,
  expandHomePath,
  formatDisplayPath,
  isPathInsideRoot,
  resolveStoragePath,
} from '../utils/paths';
import {
  validateEntryName,
  validateRelativePath,
  validateStorageDirectoryPath,
} from '../utils/validation';

describe('Path resolution & validation utilities', () => {
  it('resolves the default storage location (~/.vscode-scratch) against home directory', () => {
    const fakeHome = path.join(os.tmpdir(), 'fake-home-user');
    const resolved = resolveStoragePath(undefined, fakeHome);
    assert.strictEqual(resolved, path.resolve(fakeHome, '.vscode-scratch'));
    assert.strictEqual(
      expandHomePath(DEFAULT_STORAGE_SETTING, fakeHome),
      path.join(fakeHome, '.vscode-scratch')
    );
  });

  it('expands tilde paths with both POSIX and Windows separators', () => {
    const fakeHome = path.join(os.tmpdir(), 'cross-platform-home');
    assert.strictEqual(expandHomePath('~', fakeHome), fakeHome);
    assert.strictEqual(
      expandHomePath('~/custom/scratches', fakeHome),
      path.join(fakeHome, 'custom/scratches')
    );
    assert.strictEqual(
      expandHomePath('~\\custom\\scratches', fakeHome),
      path.join(fakeHome, 'custom\\scratches')
    );
  });

  it('formats paths inside home directory with leading ~ for display', () => {
    const fakeHome = path.join(os.tmpdir(), 'display-home');
    const target = path.join(fakeHome, '.vscode-scratch');
    assert.strictEqual(formatDisplayPath(target, fakeHome), `~${path.sep}.vscode-scratch`);
  });

  it('rejects invalid filenames and Windows reserved device names', () => {
    assert.strictEqual(validateEntryName('').valid, false);
    assert.strictEqual(validateEntryName('   ').valid, false);
    assert.strictEqual(validateEntryName('.').valid, false);
    assert.strictEqual(validateEntryName('..').valid, false);
    assert.strictEqual(validateEntryName('a/b').valid, false);
    assert.strictEqual(validateEntryName('a\\b').valid, false);
    assert.strictEqual(validateEntryName('bad:name.ts').valid, false);
    assert.strictEqual(validateEntryName('bad*name.ts').valid, false);
    assert.strictEqual(validateEntryName('trailing.').valid, false);
    assert.strictEqual(validateEntryName('trailing ').valid, false);
    assert.strictEqual(validateEntryName('CON').valid, false);
    assert.strictEqual(validateEntryName('nul.txt').valid, false);
    assert.strictEqual(validateEntryName('COM1.js').valid, false);
    assert.strictEqual(validateEntryName('a'.repeat(256)).valid, false);

    // Valid names including extensions and dotfiles
    assert.strictEqual(validateEntryName('experiment.ts').valid, true);
    assert.strictEqual(validateEntryName('.env.local').valid, true);
    assert.strictEqual(validateEntryName('..notes.md').valid, true);
  });

  it('rejects path traversal and absolute paths in validateRelativePath', () => {
    assert.strictEqual(validateRelativePath('../escape.js').valid, false);
    assert.strictEqual(validateRelativePath('sub/../../escape.js').valid, false);
    assert.strictEqual(validateRelativePath('/etc/passwd').valid, false);
    assert.strictEqual(validateRelativePath('\\windows\\system32').valid, false);
    assert.strictEqual(validateRelativePath('C:\\temp\\a.js').valid, false);
    assert.strictEqual(validateRelativePath('~/secret.txt').valid, false);
    assert.strictEqual(validateRelativePath('nested//double.ts').valid, false);
    assert.strictEqual(validateRelativePath('bad\0name.ts').valid, false);

    const nested = validateRelativePath('experiments/sql/query.sql');
    assert.strictEqual(nested.valid, true);
    assert.deepStrictEqual(nested.segments, ['experiments', 'sql', 'query.sql']);
  });

  it('allows filenames starting with ".." inside root while rejecting parent traversal', () => {
    const root = path.resolve(os.tmpdir(), 'scratch-root-test');
    assert.strictEqual(isPathInsideRoot(root, path.join(root, '..notes.md')), true);
    assert.strictEqual(isPathInsideRoot(root, path.join(root, '..', 'outside.md')), false);
    assert.strictEqual(isPathInsideRoot(root, root, false), false);
    assert.strictEqual(isPathInsideRoot(root, root, true), true);
  });

  it('validates custom storage directory paths safely', () => {
    assert.strictEqual(validateStorageDirectoryPath('').valid, false);
    assert.strictEqual(validateStorageDirectoryPath('relative/path').valid, false);
    assert.strictEqual(validateStorageDirectoryPath('~otheruser/scratches').valid, false);
    assert.strictEqual(validateStorageDirectoryPath('/').valid, false);
    assert.strictEqual(validateStorageDirectoryPath('/tmp/valid\0path').valid, false);

    const custom = validateStorageDirectoryPath('~/my-scratches', '/home/tester');
    assert.strictEqual(custom.valid, true);
    assert.strictEqual(custom.resolvedPath, path.resolve('/home/tester/my-scratches'));
  });
});

describe('ScratchStorage filesystem operations', () => {
  let tempWorkspace: string;
  let scratchRoot: string;
  let storage: ScratchStorage;

  beforeEach(async () => {
    tempWorkspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'scratch-files-test-'));
    scratchRoot = path.join(tempWorkspace, 'scratch-root');
    storage = new ScratchStorage(scratchRoot);
  });

  afterEach(async () => {
    await fs.promises.rm(tempWorkspace, { recursive: true, force: true });
  });

  it('automatically creates the storage directory on initialization', async () => {
    assert.strictEqual(fs.existsSync(scratchRoot), false);
    await storage.ensureInitialized();
    const stat = await fs.promises.stat(scratchRoot);
    assert.strictEqual(stat.isDirectory(), true);
  });

  it('fails gracefully when configured storage path points to an existing file', async () => {
    const fileAsRoot = path.join(tempWorkspace, 'not-a-directory.txt');
    await fs.promises.writeFile(fileAsRoot, 'hello', 'utf8');

    const badStorage = new ScratchStorage(fileAsRoot);
    await assert.rejects(
      () => badStorage.ensureInitialized(),
      (err: unknown) =>
        err instanceof ScratchFileError &&
        (err.code === ScratchErrorCode.INVALID_STORAGE_PATH ||
          err.code === ScratchErrorCode.ALREADY_EXISTS)
    );
  });

  it('creates real files with various extensions and nested folders on disk', async () => {
    const jsPath = await storage.createFile('experiment.js', undefined, 'console.log(1);');
    const nestedPath = await storage.createFile('experiments/sql/query.sql', undefined, 'SELECT 1;');

    assert.strictEqual(await fs.promises.readFile(jsPath, 'utf8'), 'console.log(1);');
    assert.strictEqual(await fs.promises.readFile(nestedPath, 'utf8'), 'SELECT 1;');
    assert.strictEqual(storage.isInsideRoot(jsPath), true);
    assert.strictEqual(storage.isInsideRoot(nestedPath), true);
  });

  it('creates unique untitled scratch files without collisions', async () => {
    const first = await storage.createUniqueUntitledFile();
    const second = await storage.createUniqueUntitledFile();
    assert.strictEqual(path.basename(first), 'scratch-1.txt');
    assert.strictEqual(path.basename(second), 'scratch-2.txt');
    assert.strictEqual(fs.existsSync(first), true);
    assert.strictEqual(fs.existsSync(second), true);
  });

  it('prevents duplicate file and folder creation without overwriting existing content', async () => {
    const filePath = await storage.createFile('notes.md', undefined, 'original content');

    await assert.rejects(
      () => storage.createFile('notes.md', undefined, 'overwritten'),
      (err: unknown) =>
        err instanceof ScratchFileError && err.code === ScratchErrorCode.ALREADY_EXISTS
    );

    assert.strictEqual(await fs.promises.readFile(filePath, 'utf8'), 'original content');

    await storage.createFolder('experiments');
    await assert.rejects(
      () => storage.createFolder('experiments'),
      (err: unknown) =>
        err instanceof ScratchFileError && err.code === ScratchErrorCode.ALREADY_EXISTS
    );
  });

  it('creates nested folders and sorts folders before files alphabetically', async () => {
    await storage.createFile('z-last.py');
    await storage.createFile('a-first.ts');
    await storage.createFolder('zeta');
    await storage.createFolder('alpha/nested');

    const rootEntries = await storage.listDirectory();
    assert.deepStrictEqual(
      rootEntries.map((e) => `${e.type}:${e.name}`),
      ['directory:alpha', 'directory:zeta', 'file:a-first.ts', 'file:z-last.py']
    );

    const alphaEntries = await storage.listDirectory(path.join(scratchRoot, 'alpha'));
    assert.deepStrictEqual(
      alphaEntries.map((e) => `${e.type}:${e.name}`),
      ['directory:nested']
    );
  });

  it('renames files and folders while preventing duplicates and preserving contents', async () => {
    const filePath = await storage.createFile('draft.ts', undefined, 'export const x = 42;');
    await storage.createFile('existing.ts', undefined, 'keep me');

    await assert.rejects(
      () => storage.renameItem(filePath, 'existing.ts'),
      (err: unknown) =>
        err instanceof ScratchFileError && err.code === ScratchErrorCode.ALREADY_EXISTS
    );

    const renamedFile = await storage.renameItem(filePath, 'final.ts');
    assert.strictEqual(path.basename(renamedFile), 'final.ts');
    assert.strictEqual(fs.existsSync(filePath), false);
    assert.strictEqual(await fs.promises.readFile(renamedFile, 'utf8'), 'export const x = 42;');

    const folderPath = await storage.createFolder('old-folder');
    await storage.createFile('inside.sql', folderPath, 'SELECT 2;');
    const renamedFolder = await storage.renameItem(folderPath, 'new-folder');
    assert.strictEqual(
      await fs.promises.readFile(path.join(renamedFolder, 'inside.sql'), 'utf8'),
      'SELECT 2;'
    );
  });

  it('deletes files, empty folders, and non-empty folders only when recursive is confirmed', async () => {
    const filePath = await storage.createFile('temp.json', undefined, '{}');
    await storage.deleteItem(filePath);
    assert.strictEqual(fs.existsSync(filePath), false);

    const emptyFolder = await storage.createFolder('empty-dir');
    const emptyInfo = await storage.inspectForDelete(emptyFolder);
    assert.strictEqual(emptyInfo.isNonEmptyDirectory, false);
    await storage.deleteItem(emptyFolder);
    assert.strictEqual(fs.existsSync(emptyFolder), false);

    const populated = await storage.createFolder('populated');
    await storage.createFile('child.py', populated, 'print(1)');
    const populatedInfo = await storage.inspectForDelete(populated);
    assert.strictEqual(populatedInfo.isNonEmptyDirectory, true);
    assert.strictEqual(populatedInfo.childCount, 1);

    // Rejects deleting non-empty directory without recursive: true
    await assert.rejects(
      () => storage.deleteItem(populated, { recursive: false }),
      (err: unknown) =>
        err instanceof ScratchFileError && err.code === ScratchErrorCode.NOT_EMPTY
    );
    assert.strictEqual(fs.existsSync(populated), true);

    // Succeeds with recursive: true
    await storage.deleteItem(populated, { recursive: true });
    assert.strictEqual(fs.existsSync(populated), false);
  });

  it('prevents path traversal and refuses to delete the storage root', async () => {
    await storage.ensureInitialized();

    await assert.rejects(
      () => storage.createFile('../outside.txt'),
      (err: unknown) =>
        err instanceof ScratchFileError && err.code === ScratchErrorCode.PATH_TRAVERSAL
    );

    await assert.rejects(
      () => storage.createFolder('sub/../../outside-dir'),
      (err: unknown) =>
        err instanceof ScratchFileError && err.code === ScratchErrorCode.PATH_TRAVERSAL
    );

    await assert.rejects(
      () => storage.deleteItem(scratchRoot, { recursive: true }),
      (err: unknown) =>
        err instanceof ScratchFileError && err.code === ScratchErrorCode.CANNOT_DELETE_ROOT
    );

    const outsideFile = path.join(tempWorkspace, 'protected.txt');
    await fs.promises.writeFile(outsideFile, 'do not touch', 'utf8');

    await assert.rejects(
      () => storage.deleteItem(outsideFile),
      (err: unknown) =>
        err instanceof ScratchFileError && err.code === ScratchErrorCode.PATH_TRAVERSAL
    );
    assert.strictEqual(fs.existsSync(outsideFile), true);
  });

  it('handles symlinks safely without traversing or deleting external targets', async () => {
    await storage.ensureInitialized();

    const externalDir = path.join(tempWorkspace, 'external-secret');
    await fs.promises.mkdir(externalDir);
    const externalFile = path.join(externalDir, 'important.txt');
    await fs.promises.writeFile(externalFile, 'precious data', 'utf8');

    const folderInsideScratch = await storage.createFolder('sandbox');
    const maliciousSymlink = path.join(folderInsideScratch, 'escape-link');
    await fs.promises.symlink(externalDir, maliciousSymlink, 'dir');

    // listDirectory must NOT surface escaping symlink directories for traversal
    const entries = await storage.listDirectory(folderInsideScratch);
    assert.strictEqual(
      entries.some((e) => e.name === 'escape-link'),
      false
    );

    // Creating a file through an escaping symlink must be blocked
    await assert.rejects(
      () => storage.createFile('escape-link/pwned.txt', folderInsideScratch),
      (err: unknown) =>
        err instanceof ScratchFileError && err.code === ScratchErrorCode.SYMLINK_ESCAPE
    );

    // Recursive deletion of sandbox must unlink the symlink ONLY and preserve externalDir + externalFile
    await storage.deleteItem(folderInsideScratch, { recursive: true });
    assert.strictEqual(fs.existsSync(folderInsideScratch), false);
    assert.strictEqual(fs.existsSync(externalFile), true);
    assert.strictEqual(await fs.promises.readFile(externalFile, 'utf8'), 'precious data');
  });

  it('switches storage locations without moving, copying, or deleting existing files', async () => {
    const oldFile = await storage.createFile('keep-me.ts', undefined, 'const kept = true;');
    const newRoot = path.join(tempWorkspace, 'custom-scratch-location');

    await storage.setRootPath(newRoot);
    assert.strictEqual(storage.getRootPath(), path.resolve(newRoot));
    assert.strictEqual(fs.existsSync(newRoot), true);

    // Old directory and its file remain completely untouched
    assert.strictEqual(fs.existsSync(oldFile), true);
    assert.strictEqual(await fs.promises.readFile(oldFile, 'utf8'), 'const kept = true;');

    // New root starts clean and independent
    const newEntries = await storage.listDirectory();
    assert.strictEqual(newEntries.length, 0);
  });

  it('maps missing files cleanly to NOT_FOUND errors', async () => {
    await storage.ensureInitialized();
    const missing = path.join(scratchRoot, 'does-not-exist.ts');

    await assert.rejects(
      () => storage.renameItem(missing, 'new.ts'),
      (err: unknown) => err instanceof ScratchFileError && err.code === ScratchErrorCode.NOT_FOUND
    );

    await assert.rejects(
      () => storage.deleteItem(missing),
      (err: unknown) => err instanceof ScratchFileError && err.code === ScratchErrorCode.NOT_FOUND
    );
  });
});
