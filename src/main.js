'use strict';

import { BattleScene } from './game/BattleScene.js';
import { PaperHUD } from './ui/hud.js';
import { graphicsSettings, computeRenderBufferSize } from './game/graphicsSettings.js';

const battleScene = new BattleScene();

const initialBuf = computeRenderBufferSize(
  window.innerWidth,
  window.innerHeight,
  graphicsSettings.getPresetId()
);

const config = {
  type: Phaser.AUTO,
  parent: 'game-container',
  width: initialBuf.width,
  height: initialBuf.height,
  backgroundColor: '#E8E4DA',
  transparent: false,
  audio: {
    noAudio: true, // Scraps uses its own procedural Web Audio engine; avoid duplicate Phaser AudioContext
  },
  render: {
    antialias: true, // Keep smooth LINEAR texture filtering on SVGs & paper sprites
    antialiasGL: false, // Disable 4x WebGL MSAA on backbuffer (art is already pre-AA'd -> 2x-4x GPU boost!)
    mipmapFilter: 'LINEAR_MIPMAP_LINEAR', // Full trilinear mipmaps for crisp small-scale Scraps & props!
    powerPreference: 'high-performance',
    clearBeforeRender: false, // Sky board covers 100% of screen every frame
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [battleScene],
};

const game = new Phaser.Game(config);
const hud = new PaperHUD(battleScene);

function syncBackbufferToWindow() {
  const buf = computeRenderBufferSize(
    window.innerWidth,
    window.innerHeight,
    graphicsSettings.getPresetId()
  );
  if (game.scale && (game.scale.width !== buf.width || game.scale.height !== buf.height)) {
    game.scale.setGameSize(buf.width, buf.height);
  }
  game.scale?.refresh?.();
}

let resizeTimer = null;
function scheduleViewportSync(delayMs = 60) {
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    syncBackbufferToWindow();
    battleScene._updateDefaultZoom?.();
  }, delayMs);
}

window.addEventListener('resize', () => scheduleViewportSync(60));
document.addEventListener('fullscreenchange', () => {
  syncBackbufferToWindow();
  battleScene._updateDefaultZoom?.();
  // macOS fullscreen transitions animate window dimensions asynchronously; resync once settled
  setTimeout(() => {
    syncBackbufferToWindow();
    battleScene._updateDefaultZoom?.();
  }, 160);
});
document.addEventListener('webkitfullscreenchange', () => scheduleViewportSync(80));

graphicsSettings.subscribe((preset) => {
  syncBackbufferToWindow();
  battleScene.applyGraphicsPreset?.(preset);
});

battleScene.setHudCallbacks({
  onStateUpdate: (state) => hud.updateState(state),
  onTurnBanner: (info) => hud.showTurnBanner(info),
  onCtfBanner: (info) => hud.showCtfBanner(info),
  onTurnEndNotice: (info) => hud.showTurnEndNotice(info),
  onEditorUpdate: (info) => hud.updateEditorState(info),
  onReplayState: (info) => hud.updateReplayState(info),
  onLoadProgress: (info) => hud.updateLoadProgress(info),
  onGameOver: (info) => hud.showGameOver(info),
  onPauseChange: (isPaused) => hud.setPaused(isPaused),
});

window.__SCRAPS__ = {
  phaserVersion: Phaser.VERSION,
  game,
  scene: battleScene,
  hud,
  setQuality: (presetId) => graphicsSettings.setPreset(presetId),
  getQuality: () => graphicsSettings.getPreset(),
  getGraphicsSettings: () => graphicsSettings.getSettings(),
  setGraphicsOption: (key, val) => graphicsSettings.setOption(key, val),
  perf: {
    toggle: () => hud.perfUI.toggle(),
    show: () => hud.perfUI.show(),
    hide: () => hud.perfUI.hide(),
    reset: () => battleScene.perf?.reset(),
    snapshot: () => battleScene.perf?.getSnapshot() || null,
    report: () => {
      const txt = battleScene.perf?.formatTextReport() || 'Profiler unavailable';
      console.log(txt);
      return txt;
    },
  },
};

console.log(
  `Scraps booted with Phaser ${Phaser.VERSION} (${graphicsSettings.getPreset().label} GPU mode: ${initialBuf.width}x${initialBuf.height})`
);
