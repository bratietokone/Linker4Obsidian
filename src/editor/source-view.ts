import { MarkdownView, type App, type Editor, type TFile } from 'obsidian';

/** Only act on a uniquely identified source editor for this file. Split
 * editors for the same file and preview-only views are ambiguous. */
export function uniqueSourceView(app: App, file: TFile, editor: Editor): MarkdownView | null {
  const matches = app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view)
    .filter((view): view is MarkdownView => view instanceof MarkdownView && view.file === file);
  if (matches.length !== 1 || matches[0].editor !== editor || matches[0].getMode() !== 'source') return null;
  return matches[0];
}
