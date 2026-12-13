'use strict';

import { createFlagBits } from '../core/bitmask.js';

/**
 * Shared 16-bit state bitmask for `Scrap` and `HeadlessScrap`.
 * Packs all 16 boolean entity state flags into a single 32-bit integer (`scrap.flags`)
 * so movement, jumping, settling, and ragdoll state transitions execute with single
 * bitwise checks and minimal per-entity memory overhead.
 */
const SCRAP_FLAG_BITS = createFlagBits([
  'ALIVE',
  'DROWNED',
  'AI',
  'ACTIVE',
  'CHARGING',
  'GROUNDED',
  'KNOCKED',
  'SLIDING',
  'TUMBLING',
  'BACKFLIPPING',
  'GRAPPLING',
  'RAGDOLL',
  'RAGDOLL_CAN_DOMINO',
  'WALKING_NOW',
  'WAS_WALKING_LAST_TICK',
  'PENDING_RESET_TO_ROCKET',
]);

export const SCRAP_FLAGS = Object.freeze({
  ...SCRAP_FLAG_BITS,
  ALIVE_GROUNDED: SCRAP_FLAG_BITS.ALIVE | SCRAP_FLAG_BITS.GROUNDED,
  WALK_CHECK_MASK:
    SCRAP_FLAG_BITS.ALIVE |
    SCRAP_FLAG_BITS.GROUNDED |
    SCRAP_FLAG_BITS.KNOCKED |
    SCRAP_FLAG_BITS.RAGDOLL,
  JUMP_CHECK_MASK:
    SCRAP_FLAG_BITS.ALIVE |
    SCRAP_FLAG_BITS.GROUNDED |
    SCRAP_FLAG_BITS.KNOCKED |
    SCRAP_FLAG_BITS.TUMBLING |
    SCRAP_FLAG_BITS.RAGDOLL,
  SETTLED_CHECK_MASK:
    SCRAP_FLAG_BITS.GROUNDED |
    SCRAP_FLAG_BITS.RAGDOLL |
    SCRAP_FLAG_BITS.GRAPPLING |
    SCRAP_FLAG_BITS.TUMBLING |
    SCRAP_FLAG_BITS.SLIDING,
  KNOCKED_OR_TUMBLING: SCRAP_FLAG_BITS.KNOCKED | SCRAP_FLAG_BITS.TUMBLING,
  CLEAR_ON_JUMP: SCRAP_FLAG_BITS.GROUNDED | SCRAP_FLAG_BITS.SLIDING | SCRAP_FLAG_BITS.TUMBLING,
  CLEAR_ON_KNOCK_LAUNCH:
    SCRAP_FLAG_BITS.GROUNDED |
    SCRAP_FLAG_BITS.SLIDING |
    SCRAP_FLAG_BITS.TUMBLING |
    SCRAP_FLAG_BITS.BACKFLIPPING,
  CLEAR_ON_RAGDOLL_EXIT:
    SCRAP_FLAG_BITS.RAGDOLL |
    SCRAP_FLAG_BITS.KNOCKED |
    SCRAP_FLAG_BITS.TUMBLING |
    SCRAP_FLAG_BITS.SLIDING |
    SCRAP_FLAG_BITS.BACKFLIPPING |
    SCRAP_FLAG_BITS.RAGDOLL_CAN_DOMINO,
});

export const SCRAP_FLAG_ACCESSOR_MAP = Object.freeze({
  alive: SCRAP_FLAGS.ALIVE,
  drowned: SCRAP_FLAGS.DROWNED,
  isAI: SCRAP_FLAGS.AI,
  isActive: SCRAP_FLAGS.ACTIVE,
  isCharging: SCRAP_FLAGS.CHARGING,
  grounded: SCRAP_FLAGS.GROUNDED,
  isKnocked: SCRAP_FLAGS.KNOCKED,
  isSliding: SCRAP_FLAGS.SLIDING,
  isTumbling: SCRAP_FLAGS.TUMBLING,
  isBackflipping: SCRAP_FLAGS.BACKFLIPPING,
  isGrappling: SCRAP_FLAGS.GRAPPLING,
  isRagdoll: SCRAP_FLAGS.RAGDOLL,
  ragdollCanDomino: SCRAP_FLAGS.RAGDOLL_CAN_DOMINO,
  isWalkingNow: SCRAP_FLAGS.WALKING_NOW,
  wasWalkingLastTick: SCRAP_FLAGS.WAS_WALKING_LAST_TICK,
  _pendingResetToRocket: SCRAP_FLAGS.PENDING_RESET_TO_ROCKET,
});

/**
 * 13-bit packed state bitmask for Action Replay per-frame Scrap snapshots & poses.
 * Replaces 13 boolean properties per Scrap × ~600 frames in the replay ring buffer
 * with a single integer `flags`, slashing GC pressure and speeding up pose decoding.
 */
const REPLAY_SCRAP_BITS = createFlagBits([
  'ALIVE',
  'ACTIVE',
  'RAGDOLL',
  'GROUNDED',
  'SLIDING',
  'WALKING',
  'KNOCKED',
  'TUMBLING',
  'BACKFLIPPING',
  'SHOOT_POSE',
  'HURT_ACTIVE',
  'WEAPON_VISIBLE',
  'CHARGING',
]);

export const REPLAY_SCRAP_FLAGS = Object.freeze({
  ...REPLAY_SCRAP_BITS,
  TUMBLE_MODE_MASK:
    REPLAY_SCRAP_BITS.KNOCKED | REPLAY_SCRAP_BITS.TUMBLING | REPLAY_SCRAP_BITS.BACKFLIPPING,
  GROUNDED_SLIDING: REPLAY_SCRAP_BITS.GROUNDED | REPLAY_SCRAP_BITS.SLIDING,
  GROUNDED_WALKING: REPLAY_SCRAP_BITS.GROUNDED | REPLAY_SCRAP_BITS.WALKING,
  WEAPON_AIM_REQ: REPLAY_SCRAP_BITS.ACTIVE | REPLAY_SCRAP_BITS.WEAPON_VISIBLE,
  WEAPON_AIM_MASK:
    REPLAY_SCRAP_BITS.ACTIVE |
    REPLAY_SCRAP_BITS.WEAPON_VISIBLE |
    REPLAY_SCRAP_BITS.KNOCKED |
    REPLAY_SCRAP_BITS.TUMBLING |
    REPLAY_SCRAP_BITS.WALKING,
  ACTIVE_CHARGING: REPLAY_SCRAP_BITS.ACTIVE | REPLAY_SCRAP_BITS.CHARGING,
});

/**
 * Packs a live Scrap's 13 replay-relevant boolean states into a single 13-bit integer.
 * @param {object} s - Live Scrap entity
 * @returns {number}
 */
export function packReplayScrapFlags(s) {
  let f = 0;
  if (s.alive) f |= REPLAY_SCRAP_FLAGS.ALIVE;
  if (s.isActive) f |= REPLAY_SCRAP_FLAGS.ACTIVE;
  if (s.isRagdoll) f |= REPLAY_SCRAP_FLAGS.RAGDOLL;
  if (s.grounded) f |= REPLAY_SCRAP_FLAGS.GROUNDED;
  if (s.isSliding) f |= REPLAY_SCRAP_FLAGS.SLIDING;
  if (s.wasWalkingLastTick || s.isWalkingNow) f |= REPLAY_SCRAP_FLAGS.WALKING;
  if (s.isKnocked) f |= REPLAY_SCRAP_FLAGS.KNOCKED;
  if (s.isTumbling) f |= REPLAY_SCRAP_FLAGS.TUMBLING;
  if (s.isBackflipping) f |= REPLAY_SCRAP_FLAGS.BACKFLIPPING;
  if (s.shootPoseTimer > 0) f |= REPLAY_SCRAP_FLAGS.SHOOT_POSE;
  if (s.hurtTimer > 0) f |= REPLAY_SCRAP_FLAGS.HURT_ACTIVE;
  if (s.view?.weaponVisible) f |= REPLAY_SCRAP_FLAGS.WEAPON_VISIBLE;
  if (s.isCharging) f |= REPLAY_SCRAP_FLAGS.CHARGING;
  return f;
}
