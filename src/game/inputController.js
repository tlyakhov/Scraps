'use strict';

import {
  WORLD_W,
  WORLD_H,
  BATTLE_PHASE,
  CAMERA_CONFIG,
  computeCameraZoomBounds,
  TURN_CONFIG,
  UTILITY_CONFIG,
} from './constants.js';
import { sfx } from '../audio/sfx.js';
import { lofiMusic } from '../audio/lofiMusic.js';

const INPUT_CONFIG = Object.freeze({
  FORM_INPUT_TAGS: Object.freeze(['INPUT', 'TEXTAREA', 'SELECT']),
  PREVENT_DEFAULT_CODES: Object.freeze([
    'Space',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'Tab',
    'Backspace',
  ]),
  WEAPON_SLOT_KEYS: Object.freeze([
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
  ]),
  EDITOR_PAN_BASE_SPEED: 620,
  EDITOR_PAN_MIN_ZOOM: 0.45,
  EDITOR_BRUSH_MIN_STEP_PX: 12,
  EDITOR_BRUSH_STEP_RADIUS_FRAC: 0.38,
});

/**
 * Centralized input controller for BattleScene.
 * Owns all Phaser keyboard bindings, DOM focus/keydown guards, camera drag-pan &
 * mouse-wheel zoom, target-map click firing, turn controls, firing-phase triggers,
 * and Custom Level Editor pointer/pan interactions.
 */
export class BattleInputController {
  constructor(scene) {
    this.scene = scene;
    this.isDraggingCam = false;
    this.dragMoved = false;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.camStartScrollX = 0;
    this.camStartScrollY = 0;

    this.editorPainting = false;
    this.editorLastPaintPt = null;

    this._bindKeyboard();
    this._bindWindowGuards();
    this._bindPointerAndWheel();
  }

  _bindKeyboard() {
    const kb = this.scene.input.keyboard;
    const KC = Phaser.Input.Keyboard.KeyCodes;

    // enableCapture = false so HTML form inputs work natively
    this.keys = kb.addKeys(
      {
        left: KC.LEFT,
        right: KC.RIGHT,
        up: KC.UP,
        down: KC.DOWN,
        a: KC.A,
        d: KC.D,
        w: KC.W,
        s: KC.S,
        space: KC.SPACE,
        enter: KC.ENTER,
        backspace: KC.BACKSPACE,
        q: KC.Q,
        e: KC.E,
        p: KC.P,
        tab: KC.TAB,
        f1: KC.F1,
        f2: KC.F2,
        f3: KC.F3,
        f4: KC.F4,
        one: KC.ONE,
        two: KC.TWO,
        three: KC.THREE,
        four: KC.FOUR,
        five: KC.FIVE,
        six: KC.SIX,
        seven: KC.SEVEN,
        eight: KC.EIGHT,
        nine: KC.NINE,
        esc: KC.ESC,
      },
      false
    );

    kb.on('keydown-ESC', () => {
      const sc = this.scene;
      if (sc.actionReplay?.isPlaying) {
        sc.skipActionReplay();
        return;
      }
      if (sc.matchRunning && sc.phase !== BATTLE_PHASE.TITLE && sc.phase !== BATTLE_PHASE.GAME_OVER) {
        sc.togglePause();
      }
    });

    kb.on('keydown-P', () => {
      const sc = this.scene;
      if (sc.matchRunning && sc.phase === BATTLE_PHASE.LIVE) {
        sc.togglePause();
      }
    });

    kb.on('keydown-SPACE', () => {
      const sc = this.scene;
      if (sc.actionReplay?.isPlaying) {
        sc.skipActionReplay();
      }
    });
  }

  _bindWindowGuards() {
    const isFormTag = (tag) => !!tag && INPUT_CONFIG.FORM_INPUT_TAGS.includes(tag);

    this._onFocusIn = (e) => {
      if (isFormTag(e.target?.tagName) && this.scene.input?.keyboard) {
        this.scene.input.keyboard.enabled = false;
      }
    };
    this._onFocusOut = (e) => {
      if (isFormTag(e.target?.tagName) && this.scene.input?.keyboard) {
        this.scene.input.keyboard.enabled = true;
      }
    };
    this._onWindowKeyDown = (e) => {
      if (isFormTag(document.activeElement?.tagName)) return;
      if (INPUT_CONFIG.PREVENT_DEFAULT_CODES.includes(e.code)) {
        e.preventDefault();
      }
    };

    window.addEventListener('focusin', this._onFocusIn);
    window.addEventListener('focusout', this._onFocusOut);
    window.addEventListener('keydown', this._onWindowKeyDown);
  }

  _bindPointerAndWheel() {
    const sc = this.scene;
    sc.input.mouse?.disableContextMenu();

    sc.input.on('pointerdown', (pointer) => {
      sfx.unlock();
      lofiMusic.unlockAndStart();
      if (sc.isPaused) return;

      if (sc.isEditorMode) {
        this._handleEditorPointerDown(pointer);
        return;
      }
      this._beginCameraDrag(pointer);
    });

    sc.input.on('pointermove', (pointer) => {
      if (sc.isEditorMode) {
        this._handleEditorPointerMove(pointer);
        return;
      }
      if (!this.isDraggingCam || !pointer.isDown) return;

      const dx = pointer.x - this.dragStartX;
      const dy = pointer.y - this.dragStartY;
      if (Math.hypot(dx, dy) > CAMERA_CONFIG.DRAG_START_THRESHOLD_PX) {
        this.dragMoved = true;
        sc.manualCamTimer = CAMERA_CONFIG.MANUAL_PAN_HOLD_SEC;
        const zoom = sc.cameras.main.zoom || 1;
        sc.cameras.main.scrollX = this.camStartScrollX - dx / zoom;
        sc.cameras.main.scrollY = this.camStartScrollY - dy / zoom;
      }
    });

    sc.input.on('pointerup', (pointer) => {
      if (sc.isEditorMode) {
        this._handleEditorPointerUp();
        return;
      }
      const wasClick = this.isDraggingCam && !this.dragMoved;
      this.isDraggingCam = false;
      if (wasClick && sc.matchRunning && !sc.isPaused) {
        this._handleCanvasClick(pointer);
      }
    });

    sc.input.on('wheel', (_pointer, _gameObjects, _dx, dy) => {
      if (sc.isPaused) return;
      const cam = sc.cameras.main;
      const zb = computeCameraZoomBounds(
        cam.width,
        cam.height,
        sc.worldW || WORLD_W,
        sc.worldH || WORLD_H
      );
      // Multiplicative (logarithmic) wheel zoom keeps feel uniform from full-map to half-screen close-ups
      const zoomFactor = Math.exp(-dy * CAMERA_CONFIG.WHEEL_ZOOM_SENSITIVITY);
      sc.targetZoom = Phaser.Math.Clamp(sc.targetZoom * zoomFactor, zb.minZoom, zb.maxZoom);
    });
  }

  _beginCameraDrag(pointer) {
    const cam = this.scene.cameras.main;
    this.isDraggingCam = true;
    this.dragMoved = false;
    this.dragStartX = pointer.x;
    this.dragStartY = pointer.y;
    this.camStartScrollX = cam.scrollX;
    this.camStartScrollY = cam.scrollY;
  }

  resetDragAndPaint() {
    this.isDraggingCam = false;
    this.dragMoved = false;
    this.editorPainting = false;
    this.editorLastPaintPt = null;
  }

  _handleCanvasClick(pointer) {
    const sc = this.scene;
    if (sc.phase !== BATTLE_PHASE.LIVE || !sc.activeCharacter || sc.activeCharacter.isAI) return;
    const weapon = sc.activeCharacter.getSelectedWeapon();
    if (!weapon || !weapon.targetMap || !sc.activeCharacter.canFireNow()) return;
    const worldPt = sc.cameras.main.getWorldPoint(pointer.x, pointer.y);
    sc.fireActiveWeapon(1.0, { x: worldPt.x, y: worldPt.y });
  }

  // ---------------------------------------------------------------------------
  // Custom Level Editor Pointer & Camera Controls
  // ---------------------------------------------------------------------------

  _handleEditorPointerDown(pointer) {
    const sc = this.scene;
    const isPanMode =
      sc.editorTool.tool === 'pan' || pointer.rightButtonDown() || pointer.middleButtonDown();
    if (isPanMode) {
      this._beginCameraDrag(pointer);
      return;
    }

    const wp = sc.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const beganStroke = sc.handleEditorToolDown(wp.x, wp.y);
    if (beganStroke) {
      this.editorPainting = true;
      this.editorLastPaintPt = { x: wp.x, y: wp.y };
    }
  }

  _handleEditorPointerMove(pointer) {
    const sc = this.scene;
    const wp = sc.cameras.main.getWorldPoint(pointer.x, pointer.y);
    sc.fx?.drawEditorCursor(wp.x, wp.y, sc.editorTool);

    if (this.isDraggingCam && pointer.isDown) {
      const dx = pointer.x - this.dragStartX;
      const dy = pointer.y - this.dragStartY;
      const zoom = sc.cameras.main.zoom || 1;
      sc.cameras.main.scrollX = this.camStartScrollX - dx / zoom;
      sc.cameras.main.scrollY = this.camStartScrollY - dy / zoom;
      return;
    }

    if (this.editorPainting && pointer.isDown) {
      const minStep = Math.max(
        INPUT_CONFIG.EDITOR_BRUSH_MIN_STEP_PX,
        (sc.editorTool.radius || 54) * INPUT_CONFIG.EDITOR_BRUSH_STEP_RADIUS_FRAC
      );
      if (
        !this.editorLastPaintPt ||
        Math.hypot(wp.x - this.editorLastPaintPt.x, wp.y - this.editorLastPaintPt.y) >= minStep
      ) {
        this.editorLastPaintPt = { x: wp.x, y: wp.y };
        sc.handleEditorBrushDrag(wp.x, wp.y);
      }
    }
  }

  _handleEditorPointerUp() {
    this.isDraggingCam = false;
    this.editorPainting = false;
    this.editorLastPaintPt = null;
  }

  updateEditorCameraPan(dt) {
    const cam = this.scene.cameras.main;
    const panSpeed =
      INPUT_CONFIG.EDITOR_PAN_BASE_SPEED / Math.max(INPUT_CONFIG.EDITOR_PAN_MIN_ZOOM, cam.zoom || 1);
    if (this.keys.left.isDown || this.keys.a.isDown) cam.scrollX -= panSpeed * dt;
    if (this.keys.right.isDown || this.keys.d.isDown) cam.scrollX += panSpeed * dt;
    if (this.keys.up.isDown || this.keys.w.isDown) cam.scrollY -= panSpeed * dt;
    if (this.keys.down.isDown || this.keys.s.isDown) cam.scrollY += panSpeed * dt;
  }

  // ---------------------------------------------------------------------------
  // Battle Turn & Firing-Phase Human Controls
  // ---------------------------------------------------------------------------

  handleFiringInput() {
    const sc = this.scene;
    if (
      sc.activeCharacter &&
      !sc.activeCharacter.isAI &&
      Phaser.Input.Keyboard.JustDown(this.keys.space)
    ) {
      if (!sc.weapons.releaseActiveGrapple()) {
        sc.weapons.triggerActiveWalker();
      }
    }
  }

  handleHumanControls(dt) {
    const sc = this.scene;
    const s = sc.activeCharacter;

    // Active Scrap switching (works even if active Scrap is airborne or ragdolled!)
    if (!s || !s.isCharging) {
      if (Phaser.Input.Keyboard.JustDown(this.keys.tab) || Phaser.Input.Keyboard.JustDown(this.keys.e)) {
        sc.switchActiveCharacter?.(1);
        return;
      }
      const fKeys = [this.keys.f1, this.keys.f2, this.keys.f3, this.keys.f4];
      for (let i = 0; i < fKeys.length; i++) {
        if (Phaser.Input.Keyboard.JustDown(fKeys[i])) {
          sc.selectHumanCharacterByIndex?.(i);
          return;
        }
      }
    }

    if (!s || !s.alive || s.isRagdoll) {
      if (s?.isRagdoll) sc.fx?.clearAirstrikeReticle();
      return;
    }

    // Pressing Space while grappling releases the spring-swing early; or triggers active walker!
    if (Phaser.Input.Keyboard.JustDown(this.keys.space)) {
      if (sc.weapons?.releaseActiveGrapple(s)) return;
      if (sc.weapons?.triggerActiveWalker(s)) return;
    }

    if (!s.isCharging) {
      for (let i = 0; i < INPUT_CONFIG.WEAPON_SLOT_KEYS.length; i++) {
        const keyObj = this.keys[INPUT_CONFIG.WEAPON_SLOT_KEYS[i]];
        if (Phaser.Input.Keyboard.JustDown(keyObj)) {
          sc.selectActiveWeapon(i);
        }
      }

      const moveLeft = this.keys.left.isDown || this.keys.a.isDown;
      const moveRight = this.keys.right.isDown || this.keys.d.isDown;
      if (moveLeft && !moveRight) {
        s.walk(-1, dt, sc.terrainPhysics);
        sc.manualCamTimer = 0;
      } else if (moveRight && !moveLeft) {
        s.walk(1, dt, sc.terrainPhysics);
        sc.manualCamTimer = 0;
      }

      if (Phaser.Input.Keyboard.JustDown(this.keys.enter)) {
        s.jump(false);
        sc.manualCamTimer = 0;
      } else if (
        Phaser.Input.Keyboard.JustDown(this.keys.backspace) ||
        Phaser.Input.Keyboard.JustDown(this.keys.q)
      ) {
        s.jump(true);
        sc.manualCamTimer = 0;
      }
    }

    const aimUp = this.keys.up.isDown || this.keys.w.isDown;
    const aimDown = this.keys.down.isDown || this.keys.s.isDown;
    if (aimUp) s.adjustAim(-TURN_CONFIG.AIM_RATE_RAD_PER_SEC * dt);
    if (aimDown) s.adjustAim(TURN_CONFIG.AIM_RATE_RAD_PER_SEC * dt);

    const weapon = s.getSelectedWeapon();
    sc.fx?.clearAirstrikeReticle();
    if (!weapon) return;

    if (!s.canFireNow()) {
      s.isCharging = false;
      s.chargeRatio = 0;
      return;
    }

    if (weapon.targetMap) {
      this._handleTargetMapWeapon(s, weapon);
      return;
    }

    if (weapon.instantFire) {
      if (Phaser.Input.Keyboard.JustDown(this.keys.space)) {
        sc.fireActiveWeapon(1.0);
      }
      return;
    }

    if (this.keys.space.isDown) {
      if (!s.isCharging) {
        s.isCharging = true;
        s.chargeRatio = TURN_CONFIG.CHARGE_START_RATIO;
      } else {
        s.chargeRatio = Math.min(1.0, s.chargeRatio + dt * TURN_CONFIG.CHARGE_RATE_PER_SEC);
        if (s.chargeRatio >= 1.0) {
          s.isCharging = false;
          s.chargeRatio = 0;
          sc.fireActiveWeapon(1.0);
        }
      }
    } else if (s.isCharging) {
      const power = s.chargeRatio;
      s.isCharging = false;
      s.chargeRatio = 0;
      sc.fireActiveWeapon(power);
    } else if (Phaser.Input.Keyboard.JustDown(this.keys.space)) {
      sc.fireActiveWeapon(TURN_CONFIG.CHARGE_START_RATIO);
    }
  }

  _handleTargetMapWeapon(character, weapon) {
    const sc = this.scene;
    const ptr = sc.input.activePointer;
    const wp = sc.cameras.main.getWorldPoint(ptr.x, ptr.y);

    switch (weapon.kind) {
      case 'barrier': {
        const angle = character.getWorldAimAngle();
        const len = weapon.barrierLength || UTILITY_CONFIG.BARRIER_LENGTH_PX;
        const thick = weapon.barrierThickness || UTILITY_CONFIG.BARRIER_THICKNESS_PX;
        const range = weapon.buildRange || UTILITY_CONFIG.BARRIER_BUILD_RANGE_PX;
        const isValid = sc.weapons.canPlaceBarrier(character, weapon, wp.x, wp.y, angle);
        sc.fx?.drawBarrierPreview(
          wp.x,
          wp.y,
          angle,
          len,
          thick,
          character.centerX,
          character.centerY,
          range,
          isValid
        );
        break;
      }
      default:
        sc.fx?.drawAirstrikeReticle(wp.x, wp.y);
        break;
    }

    if (Phaser.Input.Keyboard.JustDown(this.keys.space)) {
      sc.fireActiveWeapon(1.0, { x: wp.x, y: wp.y });
    }
  }

  destroy() {
    window.removeEventListener('focusin', this._onFocusIn);
    window.removeEventListener('focusout', this._onFocusOut);
    window.removeEventListener('keydown', this._onWindowKeyDown);
  }
}
