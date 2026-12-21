// node ui_redesign/eligibility.test.mjs — the sport page's filter (preview only)
import assert from 'node:assert/strict';
import { sportsFor, DEMO } from './eligibility.mjs';
const L = (o) => ({ limbs: { left_leg: { canTrain: true }, right_leg: { canTrain: true }, left_arm: { canTrain: true }, right_arm: { canTrain: true }, ...o } });
const leg = sportsFor(DEMO);
assert.deepEqual(leg, ['footballAmputee', 'basketballWheelchair', 'tennisWheelchair', 'fitness', 'rehab']);   // = the app's own 'one_leg' mapping
assert.ok(!leg.includes('footballAmputeeGK'), 'a LEG amputee never sees the goalkeeper');
assert.ok(!leg.includes('football') && !leg.includes('basketball'), 'nor the two-leg sports');
const arm = sportsFor(L({ left_arm: { canTrain: false } }));
assert.ok(arm.includes('footballAmputeeGK'), 'an ARM amputee sees the goalkeeper');
assert.ok(!arm.includes('basketball') && arm.includes('football') && !arm.includes('footballAmputee'));
assert.deepEqual(sportsFor(L({})), ['football', 'basketball', 'tennis', 'fitness', 'rehab']);           // = 'none'
const chair = sportsFor({ ...L({ left_leg: { canTrain: false }, right_leg: { canTrain: false } }), wheelchair: true });
assert.deepEqual(chair, ['basketballWheelchair', 'tennisWheelchair', 'fitness', 'rehab']);               // = 'two_legs'
console.log('eligibility: 4 bodies OK — leg amputee:', leg.join(', '));
