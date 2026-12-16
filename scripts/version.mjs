// Build label shown on the menu: "build <commit count>" (+ if tracked files had uncommitted changes).
// The count needs full git history (pages.yml checks out with fetch-depth 0). Used by vite.config.ts.
import { execSync } from 'node:child_process';

export function version() {
  try {
    const git = (a) => execSync(`git ${a}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const dirty = git('status --porcelain --untracked-files=no') ? '+' : '';
    return `build ${git('rev-list --count HEAD')}${dirty}`;
  } catch {
    return 'build dev';
  }
}
