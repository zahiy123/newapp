// /co-training — the route exists (Stage 6.0); the real co-training (two trainees, live video, the app's coach for
// both by name) is Stage 6.5 and has not started.
import { Link } from 'react-router-dom';

export default function CoTrainingPlaceholder() {
  return (
    <div dir="rtl" className="max-w-2xl mx-auto p-4 space-y-3 text-gray-900">
      <h1 className="text-xl font-bold">אימון משותף</h1>
      <p className="text-sm">עוד לא נבנה (שלב 6.5): שני מתאמנים עם וידאו חי, והמאמן של האפליקציה לשניהם לפי שם. המסך הזה נפרד לגמרי ממסך האימון הקיים.</p>
      <Link to="/community" className="text-sm underline">← חזרה לקהילה</Link>
    </div>
  );
}
