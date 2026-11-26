/**
 * Krunked Dweller — Browser Entrypoint
 *
 * Mounts GameApp cleanly on #game-canvas and #ui-root with Vite HMR teardown.
 */

import { GameApp } from './app/GameApp.ts';

function boot(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root') as HTMLDivElement | null;

  if (!canvas || !uiRoot) {
    throw new Error('Krunked Dweller failed to mount: missing #game-canvas or #ui-root.');
  }

  const app = new GameApp(canvas, uiRoot);
  app.start();

  const hot = (import.meta as ImportMeta & { hot?: { dispose: (cb: () => void) => void } }).hot;
  if (hot) {
    hot.dispose(() => {
      app.dispose();
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
