import { describe, it, expect } from 'vitest';
import { clipFor, exerciseKey, traineeOf } from '../clipFor.js';

const ok = { state: 'ok' };
const LEFT_BK_CRUTCHES = { left_leg: { state: 'absent', level: 'below_knee' }, right_leg: ok, crutches: true };
const LEFT_BK_PROSTHESIS = { left_leg: { state: 'prosthetic', level: 'below_knee' }, right_leg: ok };
const WHEELCHAIR = { wheelchair: true };

describe('coach3d clipFor', () => {
  it('reads the trainee from the limb profile', () => {
    expect(traineeOf({})).toEqual({ who: 'regular', side: null });
    expect(traineeOf(LEFT_BK_CRUTCHES)).toEqual({ who: 'crutches', side: 'L' });
    expect(traineeOf(LEFT_BK_PROSTHESIS)).toEqual({ who: 'prosthesis', side: 'L' });
    expect(traineeOf(WHEELCHAIR).who).toBe('wheelchair');
    expect(traineeOf({ right_arm: { state: 'absent', level: 'below_elbow' } })).toEqual({ who: 'arm', side: 'R' });
  });
  it('maps the app exercise to the coach key: catalog pattern, warm-up move, own-name clip, cueKey alias', () => {
    expect(exerciseKey({ catalogId: 'squat|standard|full|both|s3r10' })).toBe('squat');
    expect(exerciseKey({ move: 'arm_circles' })).toBe('armCircles');
    expect(exerciseKey({ name: 'סקוואט סומו עם משקולת', cueKey: 'squat' })).toBe('squat_sumo');
    expect(exerciseKey({ cueKey: 'bridge' })).toBe('gluteBridge');
    expect(exerciseKey({ cueKey: 'crutchDribble' })).toBe('crutchDribble');
    expect(exerciseKey({ cueKey: 'nothing' })).toBe(null);
  });
  it('a regular trainee plays the base clip, the partial range when the catalog asks for it', () => {
    expect(clipFor({ catalogId: 'squat|standard|full|both|s3r10' }).clip).toBe('EX_squat');
    expect(clipFor({ catalogId: 'squat|controlled|partial|both|s3r10' }).clip).toBe('EX_squat__partial');
  });
  it('a wheelchair user gets the seated clip, or nothing (→ the Ghost)', () => {
    expect(clipFor({ cueKey: 'wcPushSprint' }, WHEELCHAIR).clip).toBe('EX_wcPushSprint');
    expect(clipFor({ catalogId: 'shoulderPress|standard|full|both|s3r10' }, WHEELCHAIR)).toMatchObject({ clip: 'EX_shoulderPress__seated', seated: true });
    expect(clipFor({ catalogId: 'squat|standard|full|both|s3r10' }, WHEELCHAIR)).toBe(null);
  });
  it('on crutches: never standing on one leg without support', () => {
    // a ball drill → the dedicated crutch drill, the stump on the left
    expect(clipFor({ catalogId: 'shadowKick|standard|full|right|s3r10' }, LEFT_BK_CRUTCHES)).toMatchObject({ clip: 'EX_amputeeKick', crutch: true });
    expect(clipFor({ cueKey: 'dribbling' }, LEFT_BK_CRUTCHES).clip).toBe('EX_crutchDribble');
    // a right stump → the mirrored drill
    expect(clipFor({ cueKey: 'crutchDribble' }, { right_leg: { state: 'absent', level: 'below_knee' }, left_leg: ok, crutches: true }).clip).toBe('EX_crutchDribble__mirror');
    // standing drills → the on-crutches clip; arm drills → seated; floor → the base clip
    expect(clipFor({ catalogId: 'singleLegSquat|standard|full|both|s3r10' }, LEFT_BK_CRUTCHES)).toMatchObject({ clip: 'EX_singleLegSquat__crutchL', crutch: true });
    expect(clipFor({ catalogId: 'shoulderPress|standard|full|both|s3r10' }, LEFT_BK_CRUTCHES)).toMatchObject({ clip: 'EX_shoulderPress__seated', seated: true });
    expect(clipFor({ catalogId: 'plank|standard|full|both|h3x30' }, LEFT_BK_CRUTCHES).clip).toBe('EX_plank');
    expect(clipFor({ cueKey: 'jump' }, LEFT_BK_CRUTCHES)).toBe(null);
  });
  it('a prosthesis: the working (sound) leg carries the body', () => {
    expect(clipFor({ catalogId: 'singleLegSquat|standard|full|both|s3r10' }, LEFT_BK_PROSTHESIS).clip).toBe('EX_singleLegSquat__mirror');
  });
  it('the drills made for a wheelchair / crutches are not shown to a regular trainee', () => {
    expect(clipFor({ cueKey: 'wcPushSprint' })).toBe(null);
    expect(clipFor({ cueKey: 'amputeeKick' })).toBe(null);
  });
});
