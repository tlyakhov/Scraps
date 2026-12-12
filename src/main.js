'use strict';

import { BattleScene } from './game/BattleScene.js';
import { PaperHUD } from './ui/hud.js';

const battleScene = new BattleScene();

const config = {
  type: Phaser.AUTO,
  parent: 'game-container',
  width: window.innerWidth,
  height: window.innerHeight,
  backgroundColor: '#E8E4DA',
  antialias: true,
  scale: {
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [battleScene],
};

const game = new Phaser.Game(config);
const hud = new PaperHUD(battleScene);

battleScene.setHudCallbacks({
  onStateUpdate: (state) => hud.updateState(state),
  onTurnBanner: (info) => hud.showTurnBanner(info),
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
};

const badge = document.getElementById('phaser-version-badge');
if (badge) {
  badge.textContent = `Phaser ${Phaser.VERSION} • Paper-Cutout Artillery`;
}
console.log(`Scraps booted with Phaser ${Phaser.VERSION}`);
