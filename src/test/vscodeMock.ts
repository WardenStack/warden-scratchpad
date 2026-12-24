import * as path from 'path';
import Module from 'module';

export interface MockNotification {
  level: 'info' | 'warning' | 'error';
  message: string;
  options?: unknown;
  items?: string[];
}

export interface MockExecutedCommand {
  command: string;
  args: unknown[];
}

export class MockEventEmitter<T> {
  private listeners = new Set<(e: T) => unknown>();

  public readonly event = (listener: (e: T) => unknown) => {
    this.listeners.add(listener);
    return {
      dispose: () => {
        this.listeners.delete(listener);
      },
    };
  };

  public fire(data: T): void {
    for (const listener of [...this.listeners]) {
      listener(data);
    }
  }

  public dispose(): void {
    this.listeners.clear();
  }
}

export class MockUri {
  public readonly scheme: string;
  public readonly fsPath: string;
  public readonly path: string;

  private constructor(scheme: string, fsPath: string) {
    this.scheme = scheme;
    this.fsPath = fsPath;
    this.path = fsPath.replace(/\\/g, '/');
  }

  public static file(fsPath: string): MockUri {
    return new MockUri('file', path.resolve(fsPath));
  }

  public toString(): string {
    return `${this.scheme}://${this.path}`;
  }
}

export class MockThemeIcon {
  public static readonly File = new MockThemeIcon('file');
  public static readonly Folder = new MockThemeIcon('folder');

  constructor(public readonly id: string) {}
}

export enum MockTreeItemCollapsibleState {
  None = 0,
  Collapsed = 1,
  Expanded = 2,
}

export enum MockConfigurationTarget {
  Global = 1,
  Workspace = 2,
  WorkspaceFolder = 3,
}

export class MockTreeItem {
  public id?: string;
  public resourceUri?: MockUri;
  public iconPath?: MockThemeIcon;
  public contextValue?: string;
  public tooltip?: string;
  public description?: string;
  public command?: { command: string; title: string; arguments?: unknown[] };

  constructor(
    public label: string,
    public collapsibleState: MockTreeItemCollapsibleState = MockTreeItemCollapsibleState.None
  ) {}
}

export class MockRelativePattern {
  constructor(
    public readonly baseUri: MockUri,
    public readonly pattern: string
  ) {}
}

export interface MockState {
  configValues: Map<string, unknown>;
  configUpdateTargets: Array<{ key: string; value: unknown; target: unknown }>;
  notifications: MockNotification[];
  executedCommands: MockExecutedCommand[];
  openedDocuments: MockUri[];
  shownDocuments: MockUri[];
  clipboardText: string;
  nextInputBoxValue: string | undefined;
  lastInputBoxOptions: {
    validateInput?: (value: string) => string | undefined | Promise<string | undefined>;
    value?: string;
    valueSelection?: [number, number];
  } | null;
  nextWarningChoice: string | undefined;
  nextOpenDialogResult: MockUri[] | undefined;
  activeTextEditor: {
    document: {
      uri: MockUri;
      isDirty: boolean;
      save: () => Promise<boolean>;
    };
  } | undefined;
}

const configChangeEmitter = new MockEventEmitter<{
  affectsConfiguration: (section: string) => boolean;
}>();

export const mockState: MockState = {
  configValues: new Map<string, unknown>(),
  configUpdateTargets: [],
  notifications: [],
  executedCommands: [],
  openedDocuments: [],
  shownDocuments: [],
  clipboardText: '',
  nextInputBoxValue: undefined,
  lastInputBoxOptions: null,
  nextWarningChoice: undefined,
  nextOpenDialogResult: undefined,
  activeTextEditor: undefined,
};

export function resetMockState(): void {
  mockState.configValues.clear();
  mockState.configUpdateTargets.length = 0;
  mockState.notifications.length = 0;
  mockState.executedCommands.length = 0;
  mockState.openedDocuments.length = 0;
  mockState.shownDocuments.length = 0;
  mockState.clipboardText = '';
  mockState.nextInputBoxValue = undefined;
  mockState.lastInputBoxOptions = null;
  mockState.nextWarningChoice = undefined;
  mockState.nextOpenDialogResult = undefined;
  mockState.activeTextEditor = undefined;
}

export function triggerConfigChange(affectedSection: string): void {
  configChangeEmitter.fire({
    affectsConfiguration: (section: string) =>
      section === affectedSection || affectedSection.startsWith(`${section}.`),
  });
}

const vscodeMock = {
  EventEmitter: MockEventEmitter,
  Uri: MockUri,
  ThemeIcon: MockThemeIcon,
  TreeItem: MockTreeItem,
  TreeItemCollapsibleState: MockTreeItemCollapsibleState,
  ConfigurationTarget: MockConfigurationTarget,
  RelativePattern: MockRelativePattern,
  window: {
    get activeTextEditor() {
      return mockState.activeTextEditor;
    },
    showInputBox: async (options?: {
      validateInput?: (value: string) => string | undefined | Promise<string | undefined>;
      value?: string;
      valueSelection?: [number, number];
    }) => {
      mockState.lastInputBoxOptions = options ?? null;
      return mockState.nextInputBoxValue;
    },
    showOpenDialog: async () => mockState.nextOpenDialogResult,
    showInformationMessage: async (message: string, ...rest: unknown[]) => {
      mockState.notifications.push({ level: 'info', message, options: rest[0] });
      return undefined;
    },
    showWarningMessage: async (message: string, optionsOrItem?: unknown, ...items: string[]) => {
      const hasOptions = typeof optionsOrItem === 'object' && optionsOrItem !== null;
      mockState.notifications.push({
        level: 'warning',
        message,
        options: hasOptions ? optionsOrItem : undefined,
        items: hasOptions ? items : [String(optionsOrItem ?? ''), ...items].filter(Boolean),
      });
      return mockState.nextWarningChoice;
    },
    showErrorMessage: async (message: string, ...rest: unknown[]) => {
      mockState.notifications.push({ level: 'error', message, options: rest[0] });
      return undefined;
    },
    showTextDocument: async (doc: { uri: MockUri }) => {
      mockState.shownDocuments.push(doc.uri);
      return { document: doc };
    },
    createTreeView: () => ({
      visible: true,
      selection: [],
      description: undefined,
      reveal: async () => undefined,
      dispose: () => undefined,
    }),
  },
  workspace: {
    getConfiguration: (section?: string) => ({
      get: <T>(key: string, defaultValue?: T): T | undefined => {
        const fullKey = section ? `${section}.${key}` : key;
        if (mockState.configValues.has(fullKey)) {
          return mockState.configValues.get(fullKey) as T;
        }
        return defaultValue;
      },
      update: async (key: string, value: unknown, target?: unknown) => {
        const fullKey = section ? `${section}.${key}` : key;
        mockState.configValues.set(fullKey, value);
        mockState.configUpdateTargets.push({ key: fullKey, value, target });
      },
    }),
    onDidChangeConfiguration: configChangeEmitter.event,
    openTextDocument: async (uri: MockUri) => {
      mockState.openedDocuments.push(uri);
      return {
        uri,
        isDirty: false,
        save: async () => true,
      };
    },
    createFileSystemWatcher: () => ({
      onDidCreate: () => ({ dispose: () => undefined }),
      onDidDelete: () => ({ dispose: () => undefined }),
      onDidChange: () => ({ dispose: () => undefined }),
      dispose: () => undefined,
    }),
  },
  commands: {
    executeCommand: async (command: string, ...args: unknown[]) => {
      mockState.executedCommands.push({ command, args });
      return undefined;
    },
    registerCommand: (_command: string, _callback: (...args: unknown[]) => unknown) => ({
      dispose: () => undefined,
    }),
  },
  env: {
    clipboard: {
      writeText: async (text: string) => {
        mockState.clipboardText = text;
      },
      readText: async () => mockState.clipboardText,
    },
  },
};

let installed = false;

export function installVscodeMock(): void {
  if (installed) {
    return;
  }
  installed = true;

  const moduleAny = Module as unknown as {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
  };
  const originalLoad = moduleAny._load;
  moduleAny._load = function (request: string, parent: unknown, isMain: boolean): unknown {
    if (request === 'vscode') {
      return vscodeMock;
    }
    return originalLoad.call(this, request, parent, isMain);
  };
}

installVscodeMock();
