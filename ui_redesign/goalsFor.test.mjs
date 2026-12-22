import { trackOfChoice, goalFlow, sportGoalQ } from './goalsFor.mjs';
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) { console.log('FAIL ' + m, a); process.exitCode = 1; } else console.log('ok   ' + m); };
eq(goalFlow(trackOfChoice('fitness')).includes('08a'), false, 'fitness → no technique');
eq(goalFlow(trackOfChoice('rehab')).includes('08a') || goalFlow(trackOfChoice('rehab')).includes('08s'), false, 'rehab only → no technique / sport goal');
eq(goalFlow(trackOfChoice('footballAmputee')).slice(0, 2), ['08a', '08s'], 'a real sport → technique + sport goal');
eq(goalFlow(trackOfChoice('football')).slice(0, 2), ['08a', '08s'], 'football → technique + sport goal');
eq(goalFlow(trackOfChoice('rehab_sport')).slice(0, 2), ['08a', '08s'], 'rehab with a sport → technique + sport goal');
eq(sportGoalQ('footballAmputee', 'כדורגל קטועים', 'rehab_sport')[0], 'האם לשלב את כלי הכדורגל קטועים בשיקום?', 'rehab + sport wording');
