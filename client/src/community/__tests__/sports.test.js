import { describe, it, expect } from 'vitest';
import { SPORT_MODES, SPORT_IDS, shareableFor, sportLabel } from '../sports.js';
import { classify, modeOf, mobilityOf, limbOf, canCompare, fairGroup, coTrainingMatch, pitchFor, pitchCompatible } from '../classification.js';
import { PAYLOAD_FIELDS, SPORTS, buildShare } from '../model.js';

const owner = { sport: 'footballAmputee', mobilityAid: 'crutches', amputationSide: 'left', amputationLevel: 'below_knee' };
const keeper = { sport: 'footballAmputeeGK', amputationSide: 'right', amputationLevel: 'below_elbow' };

describe('6.1 — the 9 sports / modes', () => {
  it('exactly the 9 of the plan, each with a Hebrew label, the same list the profile model accepts', () => {
    expect(SPORT_IDS).toEqual(['football', 'footballAmputee', 'basketball', 'basketballWheelchair', 'tennis', 'tennisWheelchair', 'fitness', 'rehabSport', 'rehab']);
    expect(SPORT_IDS).toEqual([...SPORTS]);
    for (const id of SPORT_IDS) expect(SPORT_MODES[id].he).toMatch(/[֐-׿]/);
    expect(sportLabel('basketballWheelchair')).toBe('כדורסל בכיסאות גלגלים');
  });
  it('what is shared stays inside the payload whitelist; rehab shares no exercise names / sport', () => {
    for (const id of SPORT_IDS) for (const k of shareableFor(id)) expect(PAYLOAD_FIELDS).toContain(k);
    expect(shareableFor('rehab')).not.toContain('exercises'); expect(shareableFor('rehabSport')).not.toContain('exercises');
    expect(shareableFor('football')).toContain('exercises');
    expect(buildShare({ owner: 'u', ageBand: '18+', kind: 'progress_card', sport: 'rehab', payload: { minutes: 20, exercises: ['הרמת אגן'] } }).ok).toBe(false);
    expect(buildShare({ owner: 'u', ageBand: '18+', kind: 'progress_card', sport: 'rehab', payload: { minutes: 20, workouts: 3 } }).ok).toBe(true);
    expect(buildShare({ owner: 'u', ageBand: '18+', kind: 'progress_card', sport: 'football', payload: { exercises: ['נגיעות בכדור'] } }).ok).toBe(true);
  });
});

describe('6.1 — the classification (from the profile as it is)', () => {
  it('the owner: amputee football · a left leg below the knee · crutches', () => {
    const c = classify(owner);
    expect(c).toMatchObject({ mode: 'footballAmputee', family: 'football', mobility: 'crutches', limb: { type: 'leg', side: 'left', level: 'below_knee' }, key: 'football|leg|aided' });
    expect(c.he).toBe('כדורגל קטועים · קטיעת רגל שמאל מתחת לברך · קביים');
  });
  it('the amputee-football keeper is an ARM amputee; the tracks: rehab through a sport / rehab', () => {
    expect(limbOf(keeper)).toMatchObject({ type: 'arm', side: 'right' });
    expect(modeOf(keeper)).toBe('footballAmputee');
    expect(mobilityOf(keeper)).toBe('none');
    expect(modeOf({ sport: 'football', trainingTrack: 'rehab_sport', rehabSport: 'football' })).toBe('rehabSport');
    expect(modeOf({ sport: 'rehab' })).toBe('rehab'); expect(modeOf({ trainingTrack: 'rehab_only', sport: 'tennis' })).toBe('rehab');
    expect(modeOf({ sport: 'unknown' })).toBe('fitness');
  });
  it('a wheelchair sport is always the wheelchair group; a prosthesis is "aided"', () => {
    expect(classify({ sport: 'basketballWheelchair' }).mobility).toBe('wheelchair');
    expect(classify({ sport: 'tennisWheelchair', mobilityAid: 'none' }).key).toBe('tennis|no_limb|wheelchair');
    expect(classify({ sport: 'fitness', mobilityAid: 'prosthesis', amputationLevel: 'above_knee', amputationSide: 'right' }).key).toBe('fitness|leg|aided');
  });
});

describe('6.1 — FAIR comparisons', () => {
  it('rehab → only against yourself; a different classification → yourself; the same → fair', () => {
    expect(canCompare({ sport: 'rehab' }, { sport: 'rehab' })).toMatchObject({ allowed: false, basis: 'self' });
    expect(canCompare(owner, { sport: 'football' })).toMatchObject({ allowed: false, basis: 'self' });     // an amputee vs a non-amputee
    expect(canCompare(owner, { sport: 'footballAmputee', mobilityAid: 'prosthesis', amputationLevel: 'above_knee', amputationSide: 'right' })).toMatchObject({ allowed: true, basis: 'class' });
    expect(canCompare(owner, keeper).allowed).toBe(false);                                                // a leg vs an arm
  });
  it('a fair leaderboard holds only the same classification; rehab has none', () => {
    const members = [owner, keeper, { sport: 'football' }, { sport: 'footballAmputee', amputationLevel: 'above_knee', amputationSide: 'left', mobilityAid: 'crutches' }];
    expect(fairGroup(owner, members)).toHaveLength(2);
    expect(fairGroup({ sport: 'rehab' }, members)).toEqual([]);
  });
});

describe('6.1 — co-training compatibility', () => {
  it('the same sport + mobility → the same workout; different sports / mobility / rehab → parallel (together on video)', () => {
    expect(coTrainingMatch(owner, { sport: 'footballAmputee', mobilityAid: 'prosthesis' }).mode).toBe('same');
    expect(coTrainingMatch(owner, { sport: 'football' }).mode).toBe('same');                              // the same workout family, different levels
    expect(coTrainingMatch(owner, { sport: 'tennis' }).mode).toBe('parallel');
    expect(coTrainingMatch({ sport: 'basketball' }, { sport: 'basketballWheelchair' }).mode).toBe('parallel');
    const r = coTrainingMatch(owner, { sport: 'rehab' });
    expect(r.mode).toBe('parallel'); expect(r.reasons[0]).toContain('שיקום');
  });
  it('the size limits: rehab 2, tennis 4, the others 6', () => {
    expect(coTrainingMatch({ sport: 'rehab' }, { sport: 'rehab' }, { people: 3 }).mode).toBe('no');
    expect(coTrainingMatch({ sport: 'tennis' }, { sport: 'tennis' }, { people: 5 }).mode).toBe('no');
    expect(coTrainingMatch(owner, owner, { people: 6 }).mode).toBe('same');
  });
});

describe('6.1 — the virtual pitch', () => {
  it('who gets a pitch: football first (the WAFF laws for amputee football), basketball second, tennis + soft rehab third; fitness / rehab none', () => {
    expect(pitchFor(owner)).toMatchObject({ eligible: true, phase: 1, laws: 'WAFF' });
    expect(pitchFor({ sport: 'basketballWheelchair' }).phase).toBe(2);
    expect(pitchFor({ sport: 'tennis' }).formats).toEqual(['1v1', '2v2']);
    expect(pitchFor({ sport: 'fitness' }).eligible).toBe(false);
    expect(pitchFor({ sport: 'rehab' }).eligible).toBe(false);
    expect(pitchFor({ trainingTrack: 'rehab_sport', rehabSport: 'football' })).toMatchObject({ eligible: true, soft: true });
  });
  it('who can share one pitch: the same family + the same mobility world; soft rehab only with soft rehab', () => {
    expect(pitchCompatible([owner, keeper, { sport: 'football' }])).toMatchObject({ ok: true });
    expect(pitchCompatible([owner, { sport: 'basketball' }]).ok).toBe(false);
    expect(pitchCompatible([{ sport: 'basketball' }, { sport: 'basketballWheelchair' }]).ok).toBe(false);
    expect(pitchCompatible([{ sport: 'basketballWheelchair' }, { sport: 'basketballWheelchair' }]).formats).toEqual(['1v1', '2v2', '3v3']);
    expect(pitchCompatible([owner, { trainingTrack: 'rehab_sport', rehabSport: 'football' }]).ok).toBe(false);
  });
});
