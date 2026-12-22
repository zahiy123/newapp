import { describe, it, expect } from 'vitest';
import { getAvailableSports, isLegLimited } from '../sportLogic';

const scan = (legs = [true, true], arms = [true, true], classification = '', specialProtocol = null) => ({
  limbStatus: { left_leg: { canTrain: legs[0] }, right_leg: { canTrain: legs[1] }, left_arm: { canTrain: arms[0] }, right_arm: { canTrain: arms[1] } },
  classification, specialProtocol,
});
const keys = (s) => getAvailableSports('none', s).map(x => x.key);

describe('sportLogic — the amputee-football goalkeeper is never offered to a LEG-limited trainee (owner 2026-12-22)', () => {
  it('a left below-knee amputee after the scan: amputee football yes, the goalkeeper NO', () => {
    const k = keys(scan([false, true], [true, true], 'TRANSTIBIAL_LEFT'));
    expect(k).toContain('footballAmputee');
    expect(k).not.toContain('footballAmputeeGK');
  });
  it('a leg limitation by the classification alone, or by a leg that cannot train alone — both hide the goalkeeper', () => {
    expect(keys(scan([true, true], [true, true], 'TRANSFEMORAL_RIGHT'))).not.toContain('footballAmputeeGK');
    expect(keys(scan([true, false]))).not.toContain('footballAmputeeGK');
  });
  it('an ARM amputee (both legs fine) keeps the goalkeeper; an arm + a leg amputee does not get it', () => {
    expect(keys(scan([true, true], [false, true], 'ARM_AMPUTEE_LEFT'))).toContain('footballAmputeeGK');
    expect(keys(scan([false, true], [false, true], 'ARM_AMPUTEE_LEFT TRANSTIBIAL_LEFT'))).not.toContain('footballAmputeeGK');
  });
  it('a wheelchair user (legs that cannot train): the wheelchair sports, no goalkeeper', () => {
    const k = keys(scan([false, false], [true, true], 'WHEELCHAIR', 'wheelchair'));
    expect(k).toEqual(expect.arrayContaining(['basketballWheelchair', 'tennisWheelchair', 'fitness', 'rehab']));
    expect(k).not.toContain('footballAmputeeGK');
  });
  it('BACKWARD COMPATIBLE: no leg limitation → exactly as before (the full list, the goalkeeper included as it was)', () => {
    expect(keys(scan())).toEqual(['football', 'basketball', 'tennis', 'footballAmputee', 'basketballWheelchair', 'tennisWheelchair', 'footballAmputeeGK', 'fitness', 'rehab']);
  });
  it('BACKWARD COMPATIBLE: the legacy path (no scan) is unchanged', () => {
    expect(getAvailableSports('one_leg', null).map(x => x.key)).toEqual(['footballAmputee', 'basketballWheelchair', 'tennisWheelchair', 'fitness', 'rehab']);
    expect(getAvailableSports('one_arm', null).map(x => x.key)).toContain('footballAmputeeGK');
    expect(getAvailableSports('none', null).map(x => x.key)).toEqual(['football', 'basketball', 'tennis', 'fitness', 'rehab']);
  });
  it('isLegLimited', () => {
    expect(isLegLimited({ left_leg: { canTrain: false } }, '')).toBe(true);
    expect(isLegLimited({}, 'transtibial_left')).toBe(true);
    expect(isLegLimited({ left_leg: { canTrain: true }, right_leg: { canTrain: true } }, 'ARM_AMPUTEE')).toBe(false);
    expect(isLegLimited(undefined, undefined)).toBe(false);
  });
});
