import type { Plugin } from 'obsidian';

/** Install one delegated capture listener per workspace window. */
export function registerReadingViewClicks(plugin: Plugin, click: (event: MouseEvent) => void): void {
  const workspace = plugin.app.workspace;
  const documents = new Map<Window, Document>();
  let disposed = false;

  const attach = (doc: Document): void => {
    const win = doc.defaultView;
    if (disposed || !win || documents.has(win)) return;
    doc.addEventListener('click', click, true);
    documents.set(win, doc);
  };
  const detach = (win: Window): void => {
    const doc = documents.get(win);
    if (!doc) return;
    doc.removeEventListener('click', click, true);
    documents.delete(win);
  };

  plugin.registerEvent(workspace.on('window-open', (_container, win) => attach(win.document)));
  plugin.registerEvent(workspace.on('window-close', (_container, win) => detach(win)));
  // Main document and any windows restored before the plugin was enabled.
  workspace.onLayoutReady(() => {
    if (disposed) return;
    attach(workspace.containerEl.ownerDocument);
    workspace.iterateAllLeaves(leaf => attach(leaf.view.containerEl.ownerDocument));
  });
  plugin.register(() => {
    disposed = true;
    for (const win of documents.keys()) detach(win);
  });
}
