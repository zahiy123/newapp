// /sports — Stage 6.1's preview page: the 9 sports / modes in Hebrew (what is shared, how it is compared, co-training,
// the virtual pitch) + this user's classification + a compatibility example. A plain working page, not the design.
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { SPORT_MODES, SPORT_IDS, METRIC_LABELS } from './sports';
import { classify, coTrainingMatch, pitchFor, canCompare } from './classification';

const EXAMPLES = [
  { name: 'שחקן כדורגל קטועים (תותבת)', p: { sport: 'footballAmputee', mobilityAid: 'prosthesis', amputationSide: 'right', amputationLevel: 'above_knee' } },
  { name: 'שחקן כדורגל', p: { sport: 'football' } },
  { name: 'שחקן טניס בכיסא', p: { sport: 'tennisWheelchair' } },
  { name: 'מתאמן בשיקום', p: { sport: 'rehab' } },
];
const CO = { same: 'אותו אימון יחד', parallel: 'במקביל, יחד בווידאו', no: 'לא' };

export default function SportsPreview() {
  const { userProfile } = useAuth();
  const me = classify(userProfile || {});
  return (
    <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-4 text-gray-900">
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">שלב 6.1, תצוגה מקדימה בלבד: הענפים, הסיווג וההתאמה. המתג כבוי באתר.</div>
      <h1 className="text-xl font-bold">הענפים והסיווג</h1>
      <div className="rounded-lg border p-3 text-sm space-y-1">
        <div className="font-medium">הסיווג שלך</div>
        <div>{me.he}</div>
        <div className="text-gray-600">{SPORT_MODES[me.mode].compare === 'self' ? 'משווים רק מול עצמך' : 'משווים מול עצמך, או מול מתאמנים עם אותו סיווג בלבד'}</div>
        <div className="text-gray-600">{pitchFor(me).eligible ? `מגרש וירטואלי: שלב ${pitchFor(me).phase} · ${pitchFor(me).formats.join(', ')}` : `מגרש וירטואלי: ${pitchFor(me).reason}`}</div>
      </div>
      <div className="rounded-lg border p-3 text-sm space-y-1">
        <div className="font-medium">אימון משותף איתך — דוגמאות</div>
        {EXAMPLES.map(e => {
          const r = coTrainingMatch(me, e.p); const c = canCompare(me, e.p);
          return <div key={e.name}>{e.name}: <b>{CO[r.mode]}</b> · {c.allowed ? 'השוואה הוגנת אפשרית' : c.reason}</div>;
        })}
      </div>
      {SPORT_IDS.map(id => {
        const m = SPORT_MODES[id];
        return (
          <div key={id} className="rounded-lg border p-3 text-sm space-y-1">
            <div className="font-bold">{m.he}</div>
            <div className="text-gray-600">משתפים: {m.share.map(k => METRIC_LABELS[k]).join(', ')}</div>
            <div className="text-gray-600">השוואה: {m.compare === 'self' ? 'רק מול עצמך' : 'מול עצמך או סיווג דומה'}</div>
            <div className="text-gray-600">אימון משותף: עד {m.coTraining.max} · אותו אימון עם: {m.coTraining.sameWorkoutWith.map(x => SPORT_MODES[x].he).join(', ')}</div>
            <div className="text-gray-600">מגרש וירטואלי: {m.pitch ? `שלב ${m.pitch.phase} · ${m.pitch.formats.join(', ')} · ${m.pitch.roles.join(', ')}` : (m.challengesOnly ? 'אתגרים קבוצתיים בלבד' : 'אין (חדר אימון משותף)')}</div>
          </div>
        );
      })}
      <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
    </div>
  );
}
