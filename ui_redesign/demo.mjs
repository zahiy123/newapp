// THE UI REDESIGN — an INTERACTIVE local demo of screens 01–10 (owner 2026-12-22). PREVIEW ONLY: demo data only, no
// client/ code, nothing uploaded. Writes ONE standalone file — ui_redesign/demo/index.html (the kit's CSS inlined) — that
// opens straight from the disk (file://). The screens are the SAME bodies as the mockups (build.mjs PAGES); this file
// only wires the taps between them. Run: node ui_redesign/demo.mjs   ·   the list of stubs: ui_redesign/demo/STUBS.md
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { PAGES, renderPhone, SCAN_SIMS, REPORT_MODAL, REPORT_ACK, POSTURE_OF, PARSE_VIEW, SPORT_LIST, RS_MODAL, PLAN_VIEW, CK_VIEW, TRAIN_VIEW, PHYSIO_VIEW, PHYSIO_NOTES, PAIN_VIEW, REST_VIEW, DEBRIEF, DEBRIEF_CARD, DONE_VIEW, SUMMARY_VIEW, SUMMARY_DATA, CARE_VIEW, CARE_SHARED, DEMO_CARE, PROGRESS_VIEW, DEMO_PROGRESS, STATS_VIEW, DEMO_STATS, pTop, pRow, pDemo, STUB_VIEW, PROFILE_VIEW, DEMO_PROFILE, RESET_VIEW, THERAPIST_VIEW, TODAY_VIEW, CHECK_VIEW, BRIEF_VIEW, PORTAL_VIEW, PATIENT_VIEW, DEMO_PORTAL, WL_SCALE } from './build.mjs';
import { painZones, painOutcome } from './painFor.mjs';
import { checkinFor } from './checkinFor.mjs';
import { planFor } from './planFor.mjs';
import { trackOfChoice, isSportTrack, goalFlow, aimPresets, speedLabel, rehabGoals, musclesFor, NON_SPORT, WHEELCHAIR_SPORTS } from './goalsFor.mjs';
import { parseLimit } from './limitParse.mjs';
import { sportsFor, LABEL } from './eligibility.mjs';

const here = dirname(fileURLToPath(import.meta.url));

// what each tap does: [screen, the element's text (contains), the action] — 'go:<id>' | 'back' | 'stub:<why>' | a special
export const WIRES = [
  ['01', 'כניסה כמתאמן', 'go:02'], ['01', 'כניסה כפיזיותרפיסט', 'go:th'], ['01', 'אין לך חשבון? הרשמה', 'go:03'],
  ['02', 'חזרה', 'back'], ['02', 'התחבר', 'go:09'], ['02', 'שכחתי סיסמה', 'go:02r'], ['02', 'הירשם', 'go:03'],
  ['03', 'חזרה', 'back'], ['03', 'הרשם', 'go:04'], ['03', 'התחבר', 'go:02'],
  ['04', 'הבא – התחל סריקה', 'go:05'],
  ['05', 'ביטול', 'back'],
  ['06', 'מאשר', 'go:06p'],
  ['06p', 'שמור', 'go:07'], ['06', 'דווח על טעות', 'modal:report'],
  ['07', 'המשך', 'goals:start'],
  ['08c', 'המשך', 'goals:afterMuscles'], ['08r', 'המשך', 'goals:afterRehab'],
  ['08h', 'המשך לתוכנית האימונים שלי', 'go:11'],
  ['09', 'התחל אימון', 'go:10b'], ['09', 'לתוכנית האימונים המלאה', 'go:11'],
];
// THE GAPS vs the real app (client/ at HEAD — ProfileGate.jsx, Profile.jsx, ScanFindings.jsx, AnatomicScan.jsx, OnboardingProgress.jsx)
export const GAPS = `# פערים בין הדמו (01 עד 10) לבין האפליקציה האמיתית (client/)
נבדק מול הקוד החי (HEAD): \`ProfileGate.jsx\` (סדר השלבים), \`Profile.jsx\` (שלב הפרופיל), \`ScanFindings.jsx\` ("מה זיהתה הסריקה"), \`AnatomicScan.jsx\` ו-\`OnboardingProgress.jsx\`.

**הזרימה האמיתית:** פרטים, סריקה, פרופיל, ספורט, מטרות. השלב הראשון מכיל שם מלא, מגדר, גיל, גובה ומשקל ("הבא – התחל סריקה"). אחריו הסריקה. אחריה הפרופיל: חמשת הפרטים שוב (לעריכה), "מה זיהתה הסריקה" (לקריאה בלבד, מהסריקה), רמה בספורט, ימי אימון, מקום, ציוד ו"שמור", שמוביל לבחירת ענף.

| # | מה היה בדמו | מה יש באפליקציה | מה עשינו |
|---|---|---|---|
| 1 | מסך 04 (פרטים) הכיל גם מוגבלות, צד ורמת קטיעה ואמצעי תנועה | השלב הראשון: שם מלא, מגדר, גיל, גובה, משקל בלבד | **תוקן:** 04 מכיל רק את חמשת השדות, בסדר של האפליקציה |
| 2 | מוגבלות, קטיעה ועזר נשאלו ידנית | **אין שאלון ידני.** הנתונים מגיעים רק מהסריקה ומוצגים לקריאה בלבד ב"מה זיהתה הסריקה" (עם "משהו לא נכון? סריקה חוזרת") | **תוקן:** הממצאים מוצגים אוטומטית ב-06 (תוצאות הסריקה) ובחלון "דווח על טעות". לפי בקשתך (22.12) הם כבר לא מוצגים שוב ב-06p. אף שדה לא נמחק מהאפליקציה; הם נשמרים בפרופיל מהסריקה |
| 3 | לא היה מסך לשלב "פרופיל" | שלב 3: Profile.jsx (פרטים, ממצאי סריקה, רמה, ימים, מקום, ציוד, "שמור") | **נוסף:** 06p בסדר הזה (בלי חמשת הפרטים ובלי "מה זיהתה הסריקה", לפי בקשתך), עם האפשרויות האמיתיות (רמה: מתחיל / בינוני / מתקדם/מקצועי; ימים 2–6; מקום: בית / חצר / מגרש / חדר כושר; ציוד: משקל גוף בלבד / משקולות / גומיות התנגדות) |
| 4 | — | **אין שדה לפציעה או מגבלה נוספת** (ב-preview: "פציעה או מגבלה נוספת" ב-06, לפני "מאשר" / "דווח על טעות"; ב-06p כבר אין את "מה זיהתה הסריקה" ואת ההערות) | **נוסף ב-preview בלבד.** ביישום יידרשו שדה חדש בפרופיל ושינוי ב-Profile.jsx, באישור. ⚠ בטיחות: כאב לא נכתב כטקסט חופשי; באפליקציה יש לו חלון משלו (אזור ודירוג 0–10), ולכן ההערה לא תחליף אותו |
| 5 | מגדר כשלוש לחצנים | מגדר כרשימה נפתחת (--- / זכר / נקבה / אחר) | עיצוב בלבד, אותן אפשרויות |
| 6 | — | בסריקה יש שלב "האם זה נכון?" (זיהוי מנח: עומד / כיסא / קביים) | עדיין לא בדמו (06ב במפה) |
| 7 | — | מסלול שיקום (RehabSelection.jsx): "שיקום בלבד" / "שיקום + ענף", ובו בחירת ענף מתוך הענפים שהסריקה מתירה, בלי כושר ושיקום. המסך נפתח **אחרי** בחירת "שיקום" בדף הענף | **ב-preview (22.12):** "שיקום עם ענף" ככרטיס ב-07 עצמו; לחיצה עליו פותחת **חלון קטן** עם הענפים לפי אותו סינון (אישור חסום בלי בחירה; ביטול / ✕ / רקע / Esc סוגרים). ביישום: להחליט אם לאחד את RehabSelection לתוך דף הענף, באישור |
| 8 | 06: "מאשר" הוביל לבחירת ענף | אחרי הסריקה בא שלב הפרופיל, ורק אחריו הענף | **תוקן:** "מאשר" מוביל ל-06p, ו"שמור" ב-06p מוביל ל-07 |
| 9 | 06p הציג שוב את חמשת הפרטים, כמו האפליקציה | Profile.jsx (שלב 3) מציג שוב שם, מגדר, גיל, גובה ומשקל לעריכה. אותו מסך משמש גם ל"עריכת פרופיל" (/profile) | **בחירה של זהי (22.12):** ב-06p אין את חמשת הפרטים, כדי שלא יופיעו פעמיים. ביישום: להסתיר אותם רק בזרימת ההרשמה ולהשאיר אותם בעריכת הפרופיל, באישור |

| 10 | "דווח על טעות" היה stub | באפליקציה אין טופס דיווח על טעות בסריקה; יש רק "סריקה חוזרת" | **ב-preview:** חלון עם מה שהסריקה זיהתה כרגע, תיאור המגבלה **בטקסט חופשי** עם פיענוח מקומי ותצוגה של מה שהובן (ברור / לא ברור, ואז לבדיקה), עזר ניידות, איפוס, טקסט חופשי, "שמור והחל" / "סריקה חוזרת" / "ביטול", ושורת התייחסות ב-06. ⚠ ביישום: באפליקציה הממצאים מגיעים **רק** מהסריקה; תיקון ידני שמשנה אותם (והענפים שנגזרים מהם) דורש החלטה שלך ומקום לשמור את הדיווח. הפיענוח בדמו הוא רשימת מילים מקומית; ביישום אפשר מודל שפה, אבל עם אישור ובדיקה |

| 11 | שאלון המטרות היה זהה לכל בחירה | המטרות נקבעות לפי המסלול (trackGoals.js): ענף: מהירות / כוח מתפרץ / טכניקה / זריזות; כושר: כוח / סיבולת / ניידות; שיקום: חיזוק ממוקד / יציבות / טווח תנועה; שיקום + ענף: מטרות השיקום + "שילוב כלי הענף בשיקום" | **ב-preview (22.12):** ענף ממשי: טכניקה + **כוח מתפרץ** (08x). שיקום עם ענף: טכניקה בענף + **מטרות השיקום** (08r) כולל "שילוב תנועות ה<ענף> בשיקום". שיקום בלבד: מטרות השיקום. כושר כללי: **"עלייה במסת שריר או חיטוב" ראשונה** (08m; מסת שריר: בלי שאלת ירידה במשקל; חיטוב: ירידה במשקל מסומנת), בלי טכניקה, והכוח הרגיל נשמר. ענפי כיסא גלגלים: **"מהירות עם הכיסא גלגלים"**. "כל הגוף" בשרירים מסמן את כל הקבוצות שהגוף יכול לאמן (כמו getAvailableMuscleGroups), עם שינוי ידני. **הוסר:** 08s ("מה ש<ענף> דורש") ורשימות המטרות לפי ענף מסוים. ⚠ ביישום: באפליקציה אין שאלה על מסת שריר / חיטוב, ואין "מהירות עם הכיסא" (שינוי ב-trackGoals.js, באישור) |

| 12 | "המשך לתוכנית האימונים שלי" (08h) הוביל לבית | באפליקציה התוכנית מוצגת בדף הבית (Dashboard.jsx, "/"), עם שבועות וימים. היא נבנית בשרת (Claude, claude.js) ומהקטלוג (planBuilder / equipmentFit), לפי הפרופיל, הסריקה והציוד. אין דף "אימונים" נפרד בסרגל | **ב-preview (22.12):** דף 11 "תוכנית האימונים שלי": סימולציה מקומית (planFor.mjs) לפי הענף / המסלול (07), המטרות (08), עזר הניידות והמגבלה מהסריקה (כולל תיקון ידני או פיענוח, "עודכן לפי הדיווח שלך"), הימים והמקום (06p). כרטיס ליום, ו"התחל אימון" ביום של היום. סרגל הבית בתחתית עם "אימונים" פעיל. ⚠ ביישום: התרגילים יגיעו מהשרת ומהקטלוג, לא מרשימת הדמו; דף "אימונים" נפרד דורש route חדש, באישור |

| 13 | צ'ק-אין בשני מסכים (10, ואז 10b) | באפליקציה החיה (HEAD): מסך צ'ק-אין אחד (מאמן, סגנון דיבור, מקום, כדור, "איך אתה מתאמן היום"). בגרסה המקומית שלך (לא הועלתה): שני שלבים. הכדור נשאל בענפי כדור **וגם בשיקום + ענף**; העזרים רק לקטוע רגל שלא בכיסא | **ב-preview (22.12):** **מסך הכנה אחד (10b)**, ומסך 10 הוסר: "כמו בפעם הקודמת" (ממלא את הצ'ק-אין האחרון), איפה מתאמנים, כדור (רק בענף כדור; לא בשיקום בלבד ולא בכושר כללי), **"עם איזה עזרים אנחנו היום?"** לפי הגוף, "מי מאמן אותך?", ו**"▶ התחל אימון"** שמוביל ישר לאימון (15, 16). נכנסים אליו מ"התחל אימון" בבית (09) ובתוכנית (11). ⚠ לא בדמו: סגנון הדיבור של המאמן ובחירת הציוד. כיסא יומיומי / ספורט ופרוטזת יד אינם באפליקציה (שינוי ב-dailyCheckIn.js, באישור) |
| 14 | — | האימון עצמו: Training.jsx (מצלמה, צללית, ספירת חזרות, מאמן חי, חלון כאב) | **ב-preview (22.12):** מוקאפ של תחילת 12–19: **15 חימום** (סופר לאחור מ-0:30, צללית מעל המתאמן, כתובית מאמן, "כואב לי", "הפסקה") ו**16 תרגיל** (התרגילים של היום מהתוכנית, חזרות "X מתוך 8" ודיוק, "לתרגיל הבא" / "סיום האימון"). הצללית לפי העזר: קביים, כיסא או עמידה. כתובית המאמן היא טקסט לדוגמה; באפליקציה המאמן החי מדבר (אין משפטים קבועים). סדר המסך (עודכן 22.12): כותרת התרגיל של עכשיו, כתובית המאמן **מעל** המצלמה, המצלמה, ו"התרגיל הבא" **מתחת** לה. אין כפתור החלפת מאמן (הבחירה מ-10b נשמרת). מתג הצללית מחוץ למצלמה, עם 3 מצבים במחזור: קטנה (תמונה קטנה בפינת המצלמה), גדולה (מעל המתאמן, גדולה ממנו), מוסתרת. המסך נפתח במצב "רגילה". ⚠ באפליקציה יש מתג הצללית של Training.jsx; שלושת המצבים הם שינוי שם, באישור. בתוכנית אין שמות כלליים ("מעגל כוח לכל הגוף" הוחלף בתרגילים עצמם). עדיין דמה: 12 לפני אימון, 13 בדיקת מצלמה, 17 חלון כאב, 18 מנוחה, 19 סיכום. Training.jsx **לא נוגע** (חוק הברזל) |

| 15 | — | באפליקציה הערות הפיזיותרפיסט צמודות **לכל תרגיל** (clinicianPlan.js, clinicianNote עד 200 תווים) ומוצגות במהלך האימון (Training.jsx). **אין מסך הערות לפני האימון** | **ב-preview (22.12):** 12p "הערות הפיזיותרפיסט": אחרי 10b ולפני החימום, **רק כשיש הערות מטפל**. מוצגות ההערות המרכזיות, ו"▶ התחל אימון" הוא הדרך היחידה להתחיל (בלי מעבר אוטומטי). "→ חזרה להכנה" מחזיר ל-10b. בלי הערות: ישר לחימום, כמו קודם. בדמו יש מתג בצד ("יש / אין הערות מטפל"). ההערות הן טקסט לדוגמה לפי העזר (קביים / פרוטזה / כיסא / בלי). ⚠ ביישום: לאסוף את clinicianNote של תרגילי היום (ואולי הערה כללית של המטפל, שדה חדש) למסך אחד, באישור |

| 16 | "כואב לי" היה stub | באפליקציה: רמזור הכאב (painTrafficLight.js). 0–3: ממשיכים; 4–5: עומס מדורג (×0.8 ו+15 שניות, ובדיווח צהוב שני ×0.65 ו+30 שניות); 6–10: התרגיל נעצר, וגם **מצב בטוח** (עומס מינימלי, פעם אחת לתרגיל); אזורים PAIN_ZONES ("גדם" לקטוע); אפשר גם בקול ("כואב לי") | **ב-preview (22.12):** חלון 17 לפי אותם ספים ואזורים, והאימון מושהה בזמן שהוא פתוח. ⚠ לא בדמו: הרמה השנייה של הצהוב (×0.65), מצב בטוח, ודיווח בקול (הוסר לבקשתך ב-11.03; כפתורים בלבד). ההסתרה של ברך וקרסול בכיסא גלגלים **אינה** באפליקציה (שם zonesFor מסנן רק את "גדם"); שינוי ב-painTrafficLight.js, באישור |

| 17 | מסך 18 היה "מנוחה בין תרגילים" עם הערות שמכוונות קדימה | באפליקציה המנוחה היא **בין סטים** (Training.jsx): הספירה (restSeconds, ועוד 15 או 30 אחרי כאב), "סט X/Y סט הושלם!", הניתוח מ-coachBrain/debrief.js ("הדבר המרכזי לתיקון" עם למה ואיך, "מה היה טוב", "בסט הבא — מטרה אחת"; בסט האחרון "על זה נעבוד בפעם הבאה"), "דלג על מנוחה"; ואחרי הסט האחרון "כל הסטים הושלמו!" עם סימן לכל סט ו"תרגיל הבא" / "סיים אימון" | **הוחזר לאפליקציה (22.12):** 18 = מנוחה בין סטים, ו-18d = כל הסטים הושלמו, באותו תוכן ובאותה לוגיקה, בעיצוב ה-preview. הטקסטים לדוגמה, אבל במבנה של האפליקציה. בדמו לכל תרגיל 2 סטים של 8 חזרות (התוכנית האמיתית קובעת). ⚠ לא בדמו: שורת הרגל של הסט הבא (בתרגילים עם החלפת צד) ו"המאמן מסיים את הניתוח" כשהניתוח מאחר |
| 18 | — | סיכום האימון: WorkoutSummary.jsx. "אימון הושלם!" בלי שם; קלוריות תמיד ("⌚ דרוש חיבור לשעון" כשאין שעון); "ביצועים לפי תרגיל" (Chart.js); "דוח האימון"; "פירוט תרגילים"; סיכום המאמן; "למסך ההתקדמות" ו"חזרה לתוכנית"; בלי סרגל | **ב-preview (22.12):** "<שם>, אימון מושלם!"; קלוריות רק עם שעון; בלי גרפים; סיכום המאמן מעל; כרטיס קטן לכל תרגיל, ופרטיו בחלון צף מעל הכרטיס עם "מה היה טוב" ו"מה לשפר"; טלפון בגובה רגיל עם גלילה; הסרגל התחתון במקום הכפתורים. ⚠ ביישום: לחבר את השם (profile.name) ואת מצב השעון (חיבור לשעון עדיין לא קיים באפליקציה); לשמור "מה היה טוב" לכל תרגיל (היום רק בניתוח המנוחה); הסרגל בדף האימון דורש שינוי ב-Training.jsx / WorkoutSummary.jsx, באישור. לא בדמו: התאמת עומס, חציות של הגבול הקליני, שינויי רמת מורכבות, מצב בטוח |

| 19 | "המטפל שלי" היה stub | MyCare.jsx: שם המטפל וממתי הוא רואה (portal.myClinician), ניתוק עם אישור, קוד הזמנה עם הסכמה ורשימת מה שמשותף, ו"מי צפה בנתונים שלי ומתי" (clinic /my-audit); הערות המטפל ותרגיליו ב-clinicianPlan.js | **ב-preview (צומצם 22.12):** דף 20 = כרטיס המטפל, "הנחיות פעילות", "מה המטפל רואה" ו"שלח הודעה", וסרגל בתחתית. **לא בדף, בכוונה:** "מי צפה ומתי", "ניתוק מהמטפל" (שניהם קיימים באפליקציה; ביישום צריך להחליט איפה הם יישארו, למשל בהגדרות, כי הניתוק והשקיפות הם זכות של המתאמן) ו"תרגילים מהמטפל" (מופיעים בתוכנית). **מסומן "דמו" (אין מקור באפליקציה היום):** המקצוע, רשימת "הנחיות פעילות" כללית, "עודכן לפני…", ו**"הודעה למטפל"** (כפתור שפותח וסוגר את אזור הכתיבה, והרשימה עם עריכה ומחיקה; סגור כברירת מחדל). בדמו הן נשמרות רק במכשיר של הצופה; **באפליקציה אין ערוץ הודעות למטפל**, וביישום יידרשו אחסון בשרת, חיבור לפורטל המטפל (ClinicianPortal) והתראות, באישור. השם "מיכל לוי" והתאריכים הם נתוני דמו |

| 20 | "התקדמות" היה stub | Progress.jsx: הכותרת והשורה "כל מספר כאן נמדד…", רמת מורכבות התרגילים (loadStep) ושינויי מורכבות, תרגילים (exerciseTrends: גרף Chart.js של הדיוק, השינוי מהראשון, "עוד חוזר — המיקוד", "תוקן"), טווחי תנועה (romProgress: מהסריקה / ייחוס / הכי גבוה), היסטוריית כאב (painHistory), "האימונים שלי" (דוח מלא, WorkoutReport), ו"חזרה" | **ב-preview (23.12):** דף 25 באותם חלקים ובאותו סדר, בעיצוב כהה: קו קטן במקום Chart.js, פס התקדמות לטווח התנועה, דוח קצר במקום WorkoutReport המלא, והסרגל התחתון במקום "חזרה". הנתונים לדוגמה; בדמו האימון שבוצע נוסף ל"האימונים שלי" ולהיסטוריית הכאב. ⚠ לא בדמו: פירוט שינויי המורכבות (העלאה / הורדה לכל תרגיל), התצוגה למטפל (forClinician) |

| 21 | "סטטיסטיקות" היה stub | Stats.jsx ("סטטיסטיקות והתקדמות"): לשוניות אימון / מצב משחק; קוביות (סה"כ אימונים הושלמו / חלקי, קלוריות "דרוש חיבור לשעון", משך ממוצע, רצף); גרפי Chart.js (חזרות, קלוריות, משך, ציון AI); שיאים אישיים; סיכומי המאמן; ובמצב משחק משחקים, גולים, עבירות, משך, גולים למשחק והיסטוריה | **ב-preview (23.12):** דף 26 באותם חלקים: עמודות וקו פשוטים במקום Chart.js; **בלי "קלוריות לאורך זמן" ובלי קוביית הקלוריות כשאין שעון** (באפליקציה מופיע "דרוש חיבור לשעון"); מצב משחק מסומן כמוקפא (#130) עם מספרי דמו; הסרגל התחתון. נתוני דמו |

| 22 | המסכים שנותרו (23.12) | באפליקציה: Login (איפוס סיסמה), ClinicianPortal / PatientView / PlanBuilder / ClinicalLimitsEditor, AnatomicScan (אישור המנח), DailyCheckIn (סגנון המאמן), Training (מטרת היום), Dashboard (אין תוכנית / סיום תוכנית); בלי עמוד פרופיל נפרד מהאווטר, בלי פעמון התראות, בלי קהילה או מצב משחק בסרגל, ובלי מסכי רשימת היום ובדיקת ציוד נפרדים | **ב-preview:** 02r, th, 06ב (כרטיס ב-06), 08ב ו-09ב (בתוך 11), 10ב (ב-10b), 12, 13, 14, pf, הפעמון, cm / gm, 21, 22, 23. **מסומן דמו / stub:** האימייל לא נשלח; אישור המטפל בבדיקה השנייה; הודעות הקהילה בפעמון; cm / gm ריקים (מוקפאים); נתוני הפורטל לדוגמה; השמירה בתוכנית / במגבלות נשארת בדף; "צור תוכנית חדשה" מחזיר את אותה תוכנית עם "תוכנית 2". **לא נבנו, בהחלטה:** 06ג (קיים ב-07), 09ג (במקומו pf), 24 (מנהל). **27.12 — 4 עדכונים (כולם דמו):** עיגול התקדמות בבית; "הערה למאמן" במנוחה במקום "כואב לי"; "חיזוק" מהמטפל (22) שמוצג בבולט ב-20 ובפעמון; שאלת ירידה במשקל עם סקאלה 1–5. ⚠ ביישום: באפליקציה "כואב לי" קיים גם במנוחה (שם מנגנון הבטיחות), ולכן הסרתו דורשת החלטה. אין שדה הערות למאמן, אין ערוץ חיזוק מהמטפל, ואין כמות ק"ג ב-weightLoss (שינוי ב-trackGoals / PatientView / Training.jsx, באישור). **23 — בניית התוכנית (עודכן 23.12):** שלושה מצבים, משולבת עם AI / AI בלבד / ידנית מלאה, והערה ומגבלה קלינית לכל תרגיל. **כל ההצעות, ציון ההתאמה והשמירה הם דמו.** באפליקציה (PlanBuilder.jsx) יש תוכנית אוטומטית או משולבת עם תרגילים מהקטלוג ותרגילים "משלך", הערה לכל תרגיל (clinicianNote), ומגבלות קליניות כלליות (ClinicalLimitsEditor). **אין** באפליקציה "AI בלבד" עם ציון, **ואין** מגבלה קלינית ברמת תרגיל; ביישום יידרשו שדות חדשים ושינוי ב-PlanBuilder, באישור. ⚠ ביישום: עמוד פרופיל מהאווטר, פעמון, פריטי סרגל חדשים, ומסכי 12–14 נפרדים הם שינויים באפליקציה (Training.jsx / Dashboard / App.jsx: חוק הברזל), באישור |

**הקהילה (6.0–6.8)** מוקפאת ולא נגענו בה. **client/** לא השתנה.
`;

// the bottom bar / the header's small items (by their own markers)
export const BAR_STUBS = {  };
export const OTHER_STUBS = [['06', 'דווח על טעות → "שלח"', 'חלון אמיתי: תיקון הבעיה מעדכן את הסימולציה המקומית (06 / 06p / 07 / 08a) ושורת התייחסות ב-06; שום דבר לא נשלח לשרת'], ['04 עד 10', 'שדות הקלט (אימייל, סיסמה, גיל…)', 'מוצגים כערכי דמה, לא ניתנים להקלדה']];

// the goals questionnaire: yes / no → the next screen; strength yes → the muscles
const WIZARD = { '08a': ['technique'], '08x': ['power'], '08b': ['strength'], '08d': ['aerobic'], '08e': ['weightLoss'], '08f': ['speed'], '08g': ['flexibility'] };
const GOAL_HE = { aim: ['🎚️', 'מסת שריר או חיטוב'], technique: ['🎯', 'שיפור טכניקה'], power: ['🚀', 'כוח מתפרץ'], rehab: ['🏥', 'מטרות השיקום'], strength: ['💪', 'כוח'], aerobic: ['🫁', 'כושר אירובי'], weightLoss: ['⚖️', 'ירידה במשקל'], speed: ['⚡', 'מהירות'], flexibility: ['🤸', 'גמישות'] };
const SCREEN_GOAL = { '08m': 'aim', '08a': 'technique', '08x': 'power', '08r': 'rehab', '08b': 'strength', '08d': 'aerobic', '08e': 'weightLoss', '08f': 'speed', '08g': 'flexibility' };

const ORDER = ['01', '02', '02r', 'th', '03', '04', '05', '06', '06p', '07', '08m', '08a', '08x', '08r', '08b', '08c', '08d', '08e', '08f', '08g', '08h', '11', '09', 'pf', '10b', '12', '12p', '13', '14', '15', '16', '18', '18d', '19', '20', '25', '26', 'cm', 'gm', '21', '22'];
const pages = ORDER.map(id => PAGES.find(p => p.id === id)).filter(Boolean);

const css = readFileSync(join(here, 'kit.css'), 'utf8');
const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>דמו אינטראקטיבי · 01 עד 10</title><style>${css}
  body { gap: 28px; align-items: flex-start; }
  .demo-side { width: 230px; position: sticky; top: 24px; display: flex; flex-direction: column; gap: 6px; direction: rtl; }
  .demo-side h3 { font-size: 15px; margin-bottom: 4px; } .demo-side .tiny { margin-bottom: 8px; }
  .demo-side button { text-align: right; background: rgba(255,255,255,.04); border: 1px solid var(--line); color: var(--muted); border-radius: 10px; padding: 6px 10px; font: inherit; font-size: 13px; cursor: pointer; }
  .demo-side button.cur { color: #0b111e; background: var(--lime); font-weight: 700; }
  section[data-id] { display: none; } section[data-id].cur { display: block; }
  [data-tap] { cursor: pointer; } [data-tap]:active { transform: scale(.98); }
  .seg > div, .opt, .g8-row, .wz-yes, .wz-no { cursor: pointer; }
  .toast { position: fixed; bottom: 28px; left: 50%; transform: translateX(-50%) translateY(30px); opacity: 0; transition: .25s; background: #1f2937; border: 1px solid var(--amber); color: var(--text);
    padding: 10px 16px; border-radius: 14px; font-size: 14px; direction: rtl; box-shadow: 0 0 20px var(--amber-glow); z-index: 99; max-width: 90vw; }
  .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
  .phone .screen { overflow-y: auto; scrollbar-width: none; } .phone .screen::-webkit-scrollbar { display: none; }
  /* (owner 2026-12-22 — shared with others) on a phone: the side panel is a menu behind a button, the phone mockup fits the width */
  .demo-menu-btn { display: none; }
  @media (max-width: 700px) {
    body { flex-direction: column; align-items: center; gap: 12px; padding: 12px max(12px, env(safe-area-inset-right, 0px)) 24px max(12px, env(safe-area-inset-left, 0px)); }
    .demo-menu-btn { display: block; width: 100%; max-width: 420px; padding: 12px 14px; border-radius: 14px; border: 1px solid var(--line); background: rgba(255,255,255,.06); color: var(--text); font: inherit; font-size: 15px; font-weight: 700; text-align: right; cursor: pointer; }
    .demo-side { position: static; width: 100%; max-width: 420px; display: none; }
    .demo-side.open { display: flex; }
  }
</style></head><body>
<button class="demo-menu-btn" type="button">☰ תפריט הדמו · מסכים וסימולציות</button>
<div class="demo-side"><h3>דמו · המאמן האישי · כל המסכים</h3><div class="tiny">נתוני דמה בלבד · שום דבר לא נשמר · לחיצה על "דמו" = עדיין לא מחובר</div>
${pages.map(p => `<button data-jump="${p.id}">${p.id} · ${p.name}</button>`).join('')}
<button data-reset="1" style="margin-top:8px">↺ התחל מחדש</button>
<h3 style="margin-top:14px">🧪 סימולציית סריקה</h3><div class="tiny">התוצאה מתעדכנת ב-06 (תוצאות), ב-06p (מה זיהתה הסריקה), ב-07 (הענפים) וב-08a</div>
${Object.entries(SCAN_SIMS).map(([k, v]) => `<button data-sim="${k}">${v.label}</button>`).join('')}
<h3 style="margin-top:14px">🧑‍⚕️ הערות פיזיותרפיסט</h3><div class="tiny">מצב בדיקה: עם הערות, מסך ההערות (12p) נפתח לפני האימון; בלי, ישר לחימום</div>
<button data-physio="1" class="cur">יש הערות מטפל ✓</button>
<h3 style="margin-top:14px">⌚ שעון</h3><div class="tiny">קלוריות בסיכום רק כשיש שעון מחובר</div>
<button data-watch="1">אין שעון מחובר</button>
<h3 style="margin-top:14px">📅 תוכנית</h3><div class="tiny">מצב בדיקה: סיום התוכנית → "צור תוכנית חדשה" בדף 11</div>
<button data-plandone="1">התוכנית פעילה</button></div>
${pages.map(p => `<section data-id="${p.id}">${renderPhone(p.id === '08e' ? { ...p, body: p.body.replace(WL_SCALE(true, 3), WL_SCALE(false, 0)) } : p.id === '06' ? { ...p, body: p.body + REPORT_ACK + REPORT_MODAL(false) } : p.id === '07' ? { ...p, body: p.body + RS_MODAL([], LABEL) } : p)}</section>`).join('\n')}
<div class="toast" id="toast"></div>
<script>
const WIRES = ${JSON.stringify(WIRES)}; const BAR_STUBS = ${JSON.stringify(BAR_STUBS)}; const WIZARD = ${JSON.stringify(WIZARD)}; const GOAL_HE = ${JSON.stringify(GOAL_HE)}; const SCREEN_GOAL = ${JSON.stringify(SCREEN_GOAL)};
const state = { stack: [], answers: {}, muscles: new Set(['פלג גוף תחתון', 'ליבה']), aim: null, rehab: new Set(['חיזוק שרירים ממוקד', 'יציבות ושיווי משקל']), sim: 'dani', sport: null, track: 'sport', rehabSport: null };
const SCAN_SIMS = ${JSON.stringify(SCAN_SIMS)}; const LABEL = ${JSON.stringify(LABEL)}; const ORDER = Object.keys(LABEL);
const sportsFor = ${sportsFor.toString()}; const POSTURE_OF = ${JSON.stringify(POSTURE_OF)};
const parseLimit = ${parseLimit.toString()}; const PARSE_VIEW = ${PARSE_VIEW.toString()};
const SPORT_LIST = ${SPORT_LIST.toString()}; const PLAN_VIEW = ${PLAN_VIEW.toString()}; const CK_VIEW = ${CK_VIEW.toString()}; const TRAIN_VIEW = ${TRAIN_VIEW.toString()}; const PHYSIO_VIEW = ${PHYSIO_VIEW.toString()}; const PHYSIO_NOTES = ${PHYSIO_NOTES.toString()}; const PAIN_VIEW = ${PAIN_VIEW.toString()}; const REST_VIEW = ${REST_VIEW.toString()}; const DEBRIEF = ${DEBRIEF.toString()}; const DEBRIEF_CARD = ${DEBRIEF_CARD.toString()}; const DONE_VIEW = ${DONE_VIEW.toString()}; const SUMMARY_VIEW = ${SUMMARY_VIEW.toString()}; const SUMMARY_DATA = ${SUMMARY_DATA.toString()}; const CARE_VIEW = ${CARE_VIEW.toString()}; const CARE_SHARED = ${JSON.stringify(CARE_SHARED)}; const DEMO_CARE = ${JSON.stringify(DEMO_CARE)}; const PROGRESS_VIEW = ${PROGRESS_VIEW.toString()}; const STATS_VIEW = ${STATS_VIEW.toString()}; const DEMO_STATS = ${JSON.stringify(DEMO_STATS)};
const pTop = ${pTop.toString()}; const pRow = ${pRow.toString()}; const pDemo = ${JSON.stringify(pDemo)};
const STUB_VIEW = ${STUB_VIEW.toString()}; const PROFILE_VIEW = ${PROFILE_VIEW.toString()}; const DEMO_PROFILE = ${JSON.stringify(DEMO_PROFILE)}; const RESET_VIEW = ${RESET_VIEW.toString()}; const THERAPIST_VIEW = ${THERAPIST_VIEW.toString()};
const TODAY_VIEW = ${TODAY_VIEW.toString()}; const CHECK_VIEW = ${CHECK_VIEW.toString()}; const BRIEF_VIEW = ${BRIEF_VIEW.toString()}; const PORTAL_VIEW = ${PORTAL_VIEW.toString()}; const PATIENT_VIEW = ${PATIENT_VIEW.toString()}; const DEMO_PORTAL = ${JSON.stringify(DEMO_PORTAL)}; const WL_SCALE = ${WL_SCALE.toString()}; const DEMO_PROGRESS = ${JSON.stringify(DEMO_PROGRESS)}; const painZones = ${painZones.toString()}; const painOutcome = ${painOutcome.toString()}; const checkinFor = ${checkinFor.toString()}; const planFor = ${planFor.toString()}; const RS_MODAL = ${RS_MODAL.toString()};
const trackOfChoice = ${trackOfChoice.toString()}; const isSportTrack = ${isSportTrack.toString()}; const goalFlow = ${goalFlow.toString()}; const aimPresets = ${aimPresets.toString()};
const WHEELCHAIR_SPORTS = ${JSON.stringify(WHEELCHAIR_SPORTS)}; const speedLabel = ${speedLabel.toString()}; const rehabGoals = ${rehabGoals.toString()}; const musclesFor = ${musclesFor.toString()}; const NON_SPORT = ${JSON.stringify(NON_SPORT)};
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const sec = (id) => document.querySelector('section[data-id="' + id + '"]');
let toastT = 0;
function toast(msg) { const t = document.getElementById('toast'); t.textContent = 'דמו: ' + msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
function show(id, push = true) {
  const cur = document.querySelector('section.cur');
  if (cur && push && cur.dataset.id !== id) state.stack.push(cur.dataset.id);
  $$('section[data-id]').forEach(s => s.classList.toggle('cur', s.dataset.id === id));
  $$('[data-jump]').forEach(b => b.classList.toggle('cur', b.dataset.jump === id));
  history.replaceState(null, '', '#' + id);
  if (id === '05') runScan();
  syncProgress(id);
  if (id === '08h') renderSummary();
  if (id === '11' && cur && cur.dataset.id === '08h') state.planBuilding = true;   // 08ב: the plan is built right here (no separate screen)
  if (id === '11') renderPlan();
  clearInterval(state.trT);
  const onTab = sec(id)?.querySelector('.tabscroll .on'); if (onTab) onTab.scrollIntoView({ inline: 'nearest', block: 'nearest' });   // the active bar item always in view
  if (id === '10b') renderCheckin();
  if (id === '12p' && !state.tr) { state.today = state.today || { coach: 'מאמן' }; renderPlan(); state.tr = { exercises: state.plan.week[0].exercises.filter(e => !e.startsWith('חימום')), i: 0, aid: (state.cur && state.cur.aid) || '', coach: 'מאמן', rep: 0, target: 8, acc: 86 }; sec('12p').querySelector('.screen').innerHTML = PHYSIO_VIEW(PHYSIO_NOTES(state.tr.aid)); }
  if (id === '15') runWarmup();
  if (id === '16') runExercise();
  if (id === '18') runRest();
  if (id === '18d') renderDone();
  if (id === '19') renderSummary19();
  if (id === '20') renderCare();
  if (id === '25') renderProgress();
  if (id === '26') renderStats();
  if (id === 'pf') renderProfile();
  if (id === 'cm') sec('cm').querySelector('.screen').innerHTML = STUB_VIEW('קהילה', '👥', 'הקהילה תגיע בהמשך');
  if (id === '02r') { state.resetSends = state.resetSends || 0; renderReset(state.resetSends >= 3 ? 'blocked' : 'form'); }
  if (id === 'th') renderTh(state.thState || 'login');
  if (id === '12') renderToday();
  if (id === '13') runCheck();
  if (id === '14') sec('14').querySelector('.screen').innerHTML = BRIEF_VIEW(state.plan.week[0], state.tr.aid);
  if (id === '21') renderPortal();
  if (id === '22') renderPatient();
  if (id === '09') updateBell();
  if (id === '08c') syncMuscles();
}
function back() { const prev = state.stack.pop(); if (prev) show(prev, false); }
function act(a) { if (a === 'go:07' && state.editProfile && document.querySelector('section.cur')?.dataset.id === '06p') { state.editProfile = false; show('pf'); return toast('הפרופיל נשמר (דמו)'); } if (a === 'goals:start') return startGoals(); if (a === 'goals:afterMuscles') return show(nextOf('08b')); if (a === 'goals:afterRehab') { state.answers.rehab = state.rehab.size > 0; return show(nextOf('08r')); } if (a === 'modal:report') return openReport(); if (a === 'back') return back(); if (a.startsWith('go:')) return show(a.slice(3)); if (a.startsWith('stub:')) return toast(a.slice(5)); }
// wire the taps by their text (the screens are the mockups' own markup)
for (const [id, text, a] of WIRES) {
  const s = sec(id); if (!s) continue;
  const el = $$('.cta, .btn, .link, span, div', s).filter(e => e.children.length <= 2 && e.textContent.trim().includes(text)).sort((x, y) => x.textContent.length - y.textContent.length)[0];
  if (el) { el.dataset.tap = a; el.addEventListener('click', (e) => { e.stopPropagation(); act(a); }); }
}
// the bottom bar (scrolls on the home page) + the header's bell / avatar
const PAGE_OF_TAB = { 'בית': '09', 'אימונים': '11', 'המטפל שלי': '20', 'התקדמות': '25', 'סטטיסטיקות': '26', 'קהילה': 'cm', 'מצב משחק': 'gm' };
$$('.tabbar > div, .tabscroll .track > div').forEach(d => { const t = d.textContent.trim(); d.dataset.tap = 'bar'; d.addEventListener('click', () => {
  const to = PAGE_OF_TAB[t]; const here = document.querySelector('section.cur').dataset.id;
  if (to) return to === here ? toast('אתה כבר בעמוד "' + t + '"') : show(to);
  toast((BAR_STUBS[t] || t) + ' עוד לא בנוי');
}); });
$$('section[data-id="09"] .avatar').forEach(a => { a.dataset.tap = 'go:pf'; a.style.cursor = 'pointer'; a.addEventListener('click', () => show('pf')); });
$$('section[data-id="09"] .bell').forEach(a => { a.dataset.tap = 'bell'; a.style.cursor = 'pointer'; a.addEventListener('click', (e) => { e.stopPropagation(); toggleNotes(); }); });
// choices: a segment = one of its group; a sport card = one; the check-in's "like last time"
$$('.seg').forEach(g => $$(':scope > div', g).forEach(o => o.addEventListener('click', () => { $$(':scope > div', g).forEach(x => x.classList.remove('on')); o.classList.add('on'); })));

// the goals questionnaire: yes / no → the next; strength yes → the muscles; back ↩
const flowNow = () => goalFlow(state.track, state.aim);
function wlScale(on) { const s = sec('08e'); s.querySelector('.wz-scale').outerHTML = WL_SCALE(on, state.wlKg || 0); const a = s.querySelector('.wz-auto'); a.textContent = on ? 'בחר כמה, ואז נמשיך לשאלה הבאה' : 'הבחירה עוברת אוטומטית לשאלה הבאה'; }
sec('08e').addEventListener('click', (e) => { const n = e.target.closest('.wl-n'); if (!n) return; state.wlKg = Number(n.dataset.n); state.answers.weightLoss = true; wlScale(true); setTimeout(() => show(nextOf('08e')), 250); });
const nextOf = (id) => { const f = flowNow(); const i = f.indexOf(id === '08c' ? '08b' : id); return f[i + 1] || '08h'; };
$$('section[data-id="08m"] [data-aim]').forEach(o => o.addEventListener('click', () => {
  $$('section[data-id="08m"] [data-aim]').forEach(x => x.classList.toggle('on', x === o)); state.aim = o.dataset.aim; state.answers.aim = true;
  delete state.answers.weightLoss; Object.assign(state.answers, aimPresets(state.aim)); show(nextOf('08m'));
}));
function syncRehab() {
  const box = sec('08r').querySelector('.r8-list'); const sp = goalSport();
  const list = rehabGoals(state.track, state.track === 'rehab_sport' && sp ? LABEL[sp][1] : null);
  for (const t of [...state.rehab]) if (!list.includes(t)) state.rehab.delete(t);
  box.innerHTML = list.map((t, i) => '<div class="g8-row ' + (state.rehab.has(t) ? 'on' : '') + '"><span class="ico">' + ['💪', '⚖️', '🔄', '🏅'][i] + '</span><span>' + t + '</span><span class="box">✓</span></div>').join('');
  const n = state.rehab.size; sec('08r').querySelector('.wz-auto').textContent = n ? 'נבחרו ' + n + ' מטרות שיקום' : 'בחר לפחות מטרה אחת, או המשך';
}
sec('08r').querySelector('.r8-list').addEventListener('click', (e) => { const r = e.target.closest('.g8-row'); if (!r) return; const t = r.children[1].textContent.trim(); if (state.rehab.has(t)) state.rehab.delete(t); else state.rehab.add(t); syncRehab(); });
for (const [id, [goal]] of Object.entries(WIZARD)) {
  const s = sec(id); if (!s) continue;
  s.querySelector('.wz-yes').addEventListener('click', () => { state.answers[goal] = true; if (id === '08e') return wlScale(true); show(goal === 'strength' ? '08c' : nextOf(id)); });
  s.querySelector('.wz-no').addEventListener('click', () => { state.answers[goal] = false; if (goal === 'strength') state.muscles.clear(); if (id === '08e') { state.wlKg = null; wlScale(false); } show(nextOf(id)); });
}
$$('.wz-back').forEach(b => { b.dataset.tap = 'back'; b.addEventListener('click', back); });
function syncMuscles() {
  const can = musclesFor(state.cur && state.cur.body); for (const t of [...state.muscles]) if (!can.includes(t)) state.muscles.delete(t);
  $$('section[data-id="08c"] .g8-row').forEach(r => { const t = r.children[1].textContent.trim(); r.style.display = can.includes(t) ? '' : 'none'; r.classList.toggle('on', state.muscles.has(t)); });
  countMuscles();
}
function countMuscles() { const n = state.muscles.size; const t = $$('section[data-id="08c"] .wz-auto')[0]; if (t) t.textContent = n ? 'נבחרו ' + n + ' קבוצות שרירים' : 'בחר לפחות קבוצה אחת'; }
$$('section[data-id="08c"] .g8-row').forEach(r => r.addEventListener('click', () => {
  // "כל הגוף" marks every group this body can train; each can still be changed by hand (all marked again → "כל הגוף" on)
  const t = r.children[1].textContent.trim(); const can = musclesFor(state.cur && state.cur.body); const parts = can.filter(x => x !== 'כל הגוף');
  if (t === 'כל הגוף') { if (state.muscles.has(t)) state.muscles.clear(); else can.forEach(x => state.muscles.add(x)); }
  else { if (state.muscles.has(t)) state.muscles.delete(t); else state.muscles.add(t); if (parts.every(x => state.muscles.has(x))) state.muscles.add('כל הגוף'); else state.muscles.delete('כל הגוף'); }
  syncMuscles();
}));
function renderSummary() {
  const box = $$('section[data-id="08h"] .card')[0]; if (!box) return;
  const ids = flowNow().slice(); if (state.track === 'fitness' && !ids.includes('08e') && 'weightLoss' in state.answers) ids.push('08e');
  const AIM_HE = { mass: 'עלייה במסת שריר', tone: 'חיטוב', none: 'אף אחד מהם' };
  const rows = Object.keys(GOAL_HE).filter(k => ids.some(id => SCREEN_GOAL[id] === k)).map(k => {
    const e = GOAL_HE[k][0]; const t = k === 'speed' ? speedLabel(goalSport()) : GOAL_HE[k][1];
    const v = k === 'weightLoss' && state.answers[k] === true && state.wlKg ? '✓ כן · ' + state.wlKg + ' ק״ג' : k === 'aim' ? (AIM_HE[state.aim] || '—') : k === 'rehab' ? (state.rehab.size ? state.rehab.size + ' נבחרו' : 'לא') : state.answers[k] === true ? '✓ כן' : (k in state.answers ? 'לא' : '—');
    const on = k === 'aim' ? (state.aim && state.aim !== 'none') : k === 'rehab' ? state.rehab.size > 0 : state.answers[k] === true;
    return '<div class="wz-sum ' + (on ? 'on' : '') + '"><span class="e">' + e + '</span><span>' + t + '</span><span class="v">' + v + '</span></div>';
  }).join('');
  const chips = (label, set) => '<div class="divider" style="margin:4px 0"></div><div class="row" style="flex-wrap:wrap;gap:6px"><span class="tiny">' + label + '</span>' + ([...set].map(x => '<span class="chip lime">' + x + '</span>').join('') || '<span class="tiny">לא נבחרו</span>') + '</div>';
  box.innerHTML = rows + (state.answers.strength ? chips('שרירים לחיזוק:', state.muscles) : '') + (ids.includes('08r') && state.rehab.size ? chips('בשיקום:', state.rehab) : '');
}
// the scan: the bar fills, the timer counts down → the result
let scanT = 0;
function runScan() {
  clearInterval(scanT); const s = sec('05'); const bar = s.querySelector('.bar > i'); const pct = $$('.sub', s).find(e => /%$/.test(e.textContent.trim())); const clock = $$('.chip.sky', s)[0];
  let p = 0; scanT = setInterval(() => { p += 4; bar.style.width = Math.min(100, p) + '%'; if (pct) pct.textContent = Math.min(100, p) + '%'; if (clock) clock.textContent = '00:' + String(Math.max(0, 60 - Math.round(p * 0.6))).padStart(2, '0');
    if (!document.querySelector('section[data-id="05"].cur')) { clearInterval(scanT); return; }
    if (p >= 100) { clearInterval(scanT); setTimeout(() => show('06'), 400); } }, 160);
}
$$('[data-jump]').forEach(b => b.addEventListener('click', () => show(b.dataset.jump)));
document.querySelector('[data-reset]').addEventListener('click', () => { state.stack = []; state.answers = {}; state.muscles = new Set(['פלג גוף תחתון', 'ליבה']); show('01', false); });
// THE SCAN SIMULATION — one outcome feeds the scan's result (06), the profile's "מה זיהתה הסריקה" (06p), the sports (07)
// and question 1 (08a), the same chain as the app (the scan → ScanFindings → the sport filter → the goals)
function applyScan(key, fix) {
  const base = typeof key === 'object' ? key : SCAN_SIMS[key]; state.sim = typeof key === 'object' ? 'custom' : key; state.base = base; state.fix = fix || null;
  const aid = fix ? (fix.aid === 'ללא' ? null : fix.aid) : base.aid;
  const v = { ...base, aid, posture: fix ? POSTURE_OF[fix.aid] : base.posture, body: fix ? { ...base.body, wheelchair: fix.aid === 'כיסא גלגלים' } : base.body };
  state.cur = v;
  const s6 = sec('06'); s6.querySelector('.scan-aid').textContent = v.aid || 'לא זוהו'; s6.querySelector('.scan-posture').textContent = v.posture;
  s6.querySelector('.scan-rows').innerHTML = v.rows.map(([l, t, c]) => '<div class="row between"><span>' + l + '</span><span class="chip ' + c + '">' + t + '</span></div>').join('');
  const list = sportsFor(v.body); state.sport = list[0];
  state.track = 'sport'; state.rehabSport = null; state.list = list; sec('07').querySelector('.sport-list').innerHTML = SPORT_LIST(list, v.aid, list[0], LABEL);
  const rb = sec('07').querySelector('.rs-back'); if (rb) rb.querySelector('.rs-list').innerHTML = list.filter(k => !NON_SPORT.includes(k)).map(k => '<div class="opt" data-rs="' + k + '" style="height:56px"><div class="ic">' + LABEL[k][0] + '</div><div><b>' + LABEL[k][1] + '</b></div></div>').join('');
  syncSportQuestion();
  const pz = s6.querySelector('.pz-card'); if (pz) { const k = v.aid === 'כיסא גלגלים' ? 'כיסא גלגלים' : v.aid === 'קביים' ? 'קביים' : 'עמידה';
    pz.querySelector('.pz-now').textContent = k === 'כיסא גלגלים' ? 'יושב בכיסא גלגלים' : k === 'קביים' ? 'נעזר בקביים' : 'עומד'; $$('.pz-seg > div', pz).forEach(x => x.classList.toggle('on', x.textContent === k)); }
  $$('[data-sim]').forEach(b => b.classList.toggle('cur', b.dataset.sim === state.scanned));
}
// the sport the goals talk about: the chosen sport, or (rehab with a sport) the sport picked for the rehab
function goalSport() { return state.track === 'rehab_sport' ? state.rehabSport : state.sport; }
function syncSportQuestion() {
  const sp = goalSport();
  // speed: "speed with the wheelchair" in a wheelchair sport
  const sq = sec('08f').querySelector('.wz-q'); if (sq) sq.textContent = 'האם אחת המטרות שלך היא ' + speedLabel(sp) + '?';
  const sh = sec('08f').querySelector('.wz-hint'); if (sh) sh.textContent = WHEELCHAIR_SPORTS.includes(sp) ? 'האצות, עצירות וסיבובים עם הכיסא' : 'זריזות, תגובה ושינויי כיוון';
  syncRehab();
  if (!sp || !LABEL[sp]) return;
  const q = sec('08a').querySelector('.wz-q'); if (q) q.textContent = 'האם אתה רוצה שיפור טכניקה ב' + LABEL[sp][1] + '?';
  const p = sec('08x').querySelector('.wz-q'); if (p) p.textContent = 'האם אתה רוצה לשפר כוח מתפרץ ב' + LABEL[sp][1] + '?';
}
// page 11: the plan from the choices so far — the sport / track (07), the goals (08), the aid + the limitation (the scan, incl. a
// manual fix / the text reading on 06r), the days + the place (06p)
function startTraining() {
  renderPlan(); const day = state.plan.week[0];
  state.tr = { exercises: day.exercises.filter(e => !e.startsWith('חימום')), i: 0, set: 1, sets: 2, aid: state.today.aid || (state.cur && state.cur.aid) || '', coach: state.today.coach, rep: 0, target: 8, acc: 86 };
  state.session = { start: Date.now(), ex: [] }; state.painLog = [];
  // the physio's notes first — only when the trainee has any (the demo's switch); otherwise straight to the warm-up, as before
  show('12');   // today's list first; then the physio's notes (if any) → 13 the check → 14 the briefing → 15 the warm-up
}
state.physio = true;
$$('[data-physio]').forEach(b => b.addEventListener('click', () => { state.physio = !state.physio; b.classList.toggle('cur', state.physio); b.textContent = state.physio ? 'יש הערות מטפל ✓' : 'אין הערות מטפל'; toast(state.physio ? 'מצב בדיקה: יש הערות פיזיותרפיסט' : 'מצב בדיקה: אין הערות — ישר לאימון'); }));
sec('12p').addEventListener('click', (e) => {
  if (e.target.closest('.ph-start')) return show('13');            // the ONLY way on from here (→ the equipment check)
  if (e.target.closest('.ph-back')) return show('10b');
});
function trRender(stage) { sec(stage === 'warm' ? '15' : '16').querySelector('.screen').innerHTML = TRAIN_VIEW(stage, state.tr); }
function runWarmup() {
  if (!state.tr) { state.today = state.today || { coach: 'מאמן' }; startTraining(); return; }
  let left = 30; state.tr.clock = '0:30'; trRender('warm');
  state.trT = setInterval(() => { if (state.paused) return; left--; state.tr.clock = '0:' + String(left).padStart(2, '0'); const c = sec('15').querySelector('.tr-clock'); if (c) c.textContent = state.tr.clock; if (left <= 0) { clearInterval(state.trT); show('16'); } }, 1000);
}
function runExercise() {
  if (!state.tr) return; state.tr.rep = state.tr.rep || 0; trRender('ex');
  state.trT = setInterval(() => {
    if (state.paused) return; const t = state.tr;
    if (t.rep >= t.target) { clearInterval(state.trT); return setDone(); }
    t.rep++; t.acc = 78 + ((t.rep * 7 + t.set * 5 + t.i * 3) % 16); trRender('ex');
  }, 350);
}
// THE APP'S FLOW (Training.jsx): a set done → the rest between sets (18) → the next set; the last set → "כל הסטים הושלמו!" (18d)
// → "תרגיל הבא" / "סיים אימון" only when the trainee is ready → the summary (19)
function exRec() { const t = state.tr; let e = state.session.ex[t.i]; if (!e) { e = state.session.ex[t.i] = { name: t.exercises[t.i], target: 8, setsTarget: t.sets, sets: [], lighter: false, stopped: false }; } return e; }
function setDone(stopped) {
  const t = state.tr; if (t.setRecorded === t.i + ':' + t.set) return; t.setRecorded = t.i + ':' + t.set;
  const e = exRec(); e.sets.push({ reps: t.rep, acc: t.acc || 80 }); if (stopped) e.stopped = true;
  t.lastItems = DEBRIEF({ aid: t.aid, reps: t.rep || t.target, lastSet: stopped || t.set >= t.sets, stopped });
  if (!e.problem) e.problem = t.lastItems.find(x => x.kind === 'fix').title.split(': ')[1].split('.')[0];
  if (!e.good) e.good = t.lastItems.find(x => x.kind === 'good').title.replace('מה היה טוב: ', '');
  setTimeout(() => show(!stopped && t.set < t.sets ? '18' : '18d'), stopped ? 0 : 450);
}
function nextSet() { const t = state.tr; clearInterval(state.trT); t.set++; t.rep = 0; show('16'); }
function runRest() {
  const t = state.tr; if (!t) return;
  let left = 60 + (t.painHere === 'yellow' ? 15 : 0); let pending = true;
  const view = () => { sec('18').querySelector('.screen').innerHTML = REST_VIEW({ set: t.set, sets: t.sets, done: t.exercises[t.i], clock: left, extra: t.painHere === 'yellow', items: t.lastItems, pending, notes: t.coachNotes || [] }); };
  view(); setTimeout(() => { pending = false; const card = sec('18').querySelector('.rest-debrief'); if (card) card.outerHTML = DEBRIEF_CARD(t.lastItems, false); }, 1200);   // only the analysis card — an open note keeps its text
  state.trT = setInterval(() => { if (state.paused) return; left--; const c = sec('18').querySelector('.rest-clock'); if (c) c.textContent = left; if (left <= 0) nextSet(); }, 1000);
}
function renderDone() {
  const t = state.tr; if (!t) return; const e = exRec();
  sec('18d').querySelector('.screen').innerHTML = DONE_VIEW({ exercise: t.exercises[t.i], i: t.i, n: t.exercises.length, stopped: e.stopped, last: t.i + 1 >= t.exercises.length,
    sets: e.sets.map(s => ({ q: s.acc >= 90 ? 'perfect' : s.acc >= 75 ? 'good' : 'needs' })), items: t.lastItems });
}
function nextExercise() { const t = state.tr; clearInterval(state.trT); t.i++; t.set = 1; t.rep = 0; t.target = 8; t.painHere = null; show('16'); }
// 19's exercise card → its details in a FLOATING POPOVER above it (one at a time; ✕ / a tap outside / Esc / the card again close it)
function closePops() { $$('section[data-id="19"] .sum-ex').forEach(c => { c.classList.remove('open'); c.style.borderColor = ''; c.querySelector('.sum-pop').style.display = 'none'; const a = c.querySelector('.sum-arrow'); a.textContent = '▼'; a.style.background = 'var(--card2)'; a.style.color = 'var(--muted)'; c.querySelector('.sum-head').setAttribute('aria-expanded', 'false'); }); }
sec('19').addEventListener('click', (e) => {
  if (e.target.closest('.sum-x')) return closePops();
  if (e.target.closest('.sum-pop')) return;
  const h = e.target.closest('.sum-head'); if (!h) return closePops();
  const c = h.closest('.sum-ex'); const was = c.classList.contains('open'); closePops(); if (was) return;
  c.classList.add('open'); c.style.borderColor = 'rgba(56,189,248,.6)'; c.querySelector('.sum-pop').style.display = 'block';
  const a = c.querySelector('.sum-arrow'); a.textContent = '▲'; a.style.background = 'rgba(56,189,248,.18)'; a.style.color = 'var(--sky)'; h.setAttribute('aria-expanded', 'true');
  const scr = sec('19').querySelector('.screen'); const pop = c.querySelector('.sum-pop'); const top = pop.getBoundingClientRect().top - scr.getBoundingClientRect().top;
  if (top < 40) scr.scrollBy({ top: top - 50, behavior: 'smooth' });   // the popover always in view
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePops(); if (careMsgs.open && document.querySelector('section.cur')?.dataset.id === '20') setMsgOpen(false); } });
state.watch = false;
$$('[data-plandone]').forEach(b => b.addEventListener('click', () => { state.planDone = !state.planDone; b.classList.toggle('cur', state.planDone); b.textContent = state.planDone ? 'התוכנית הסתיימה ✓' : 'התוכנית פעילה'; if (document.querySelector('section.cur')?.dataset.id === '11') renderPlan(); toast(state.planDone ? 'מצב בדיקה: התוכנית הסתיימה' : 'התוכנית פעילה'); }));
$$('[data-watch]').forEach(b => b.addEventListener('click', () => { state.watch = !state.watch; b.classList.toggle('cur', state.watch); b.textContent = state.watch ? 'שעון מחובר ✓' : 'אין שעון מחובר'; toast(state.watch ? 'שעון מחובר — קלוריות בסיכום' : 'אין שעון — בלי קלוריות'); const cur = document.querySelector('section.cur')?.dataset.id; if (cur === '19') renderSummary19(); if (cur === '26') renderStats(); }));
// 20 — the clinician page: the notes follow the trainee's aid; the quick actions open a small sheet on the page
function renderCare() {
  const aid = (state.tr && state.tr.aid) || (state.cur && state.cur.aid) || 'קביים';
  const draft = sec('20').querySelector('.ct-msg-in')?.value || '';
  sec('20').querySelector('.screen').innerHTML = CARE_VIEW({ ...DEMO_CARE, notes: PHYSIO_NOTES(aid), msgs: careMsgs.list, msgOpen: careMsgs.open, kudos: (state.portal.patients[0].kudos || [])[0] });
  const ta = sec('20').querySelector('.ct-msg-in'); ta.value = draft; if (careMsgs.editing) { sec('20').querySelector('.ct-send').textContent = 'שמור שינוי'; sec('20').querySelector('.ct-cancel-edit').style.display = ''; }
}
// 20's messages to the clinician — DEMO ONLY (no channel in the app): kept in the page's memory, and in this browser's storage when
// it is allowed (a private window / a blocked phone storage → memory only, no error)
const careMsgs = { list: [], editing: null, open: false };
function setMsgOpen(v) { careMsgs.open = v; if (!v) careMsgs.editing = null; renderCare(); if (v) { const ta = sec('20').querySelector('.ct-msg-in'); ta.focus(); ta.scrollIntoView({ block: 'nearest' }); } }
const MSG_KEY = 'aicoach-demo.careMsgs';
try { const raw = localStorage.getItem(MSG_KEY); if (raw) careMsgs.list = JSON.parse(raw) || []; } catch (e) { careMsgs.list = []; }
function saveMsgs() { try { localStorage.setItem(MSG_KEY, JSON.stringify(careMsgs.list)); } catch (e) { /* storage blocked — memory only */ } }
function nowHe() { const d = new Date(); return 'היום בשעה ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
function careSheet(html) { const s = sec('20').querySelector('.ct-sheet'); s.innerHTML = html + '<div class="btn ct-close" style="margin-top:4px">סגור</div>'; s.style.display = 'flex'; s.scrollIntoView({ block: 'nearest' }); }
sec('20').addEventListener('click', (e) => {
  if (e.target.closest('.ct-close')) { sec('20').querySelector('.ct-sheet').style.display = 'none'; return; }
  if (e.target.closest('.ct-shared')) return careSheet('<b>👁 מה המטפל רואה</b>' + CARE_SHARED.map(x => '<span style="font-size:14px">• ' + x + '</span>').join('') + '<span class="tiny">רק המטפל הזה. כל צפייה נרשמת ותראה אותה כאן. אפשר לנתק בכל רגע.</span>');
  if (e.target.closest('.ct-msg')) return setMsgOpen(!careMsgs.open);          // the button opens / closes the area
  if (e.target.closest('.ct-msg-x')) return setMsgOpen(false);
  if (e.target.closest('.ct-send')) {
    const ta = sec('20').querySelector('.ct-msg-in'); const t = ta.value.trim();
    if (!t) { sec('20').querySelector('.ct-msg-err').style.display = 'block'; return; }
    if (careMsgs.editing) { const m = careMsgs.list.find(x => x.id === careMsgs.editing); if (m) { m.text = t; m.edited = true; } careMsgs.editing = null; toast('ההודעה עודכנה (דמו)'); }
    else { careMsgs.list.unshift({ id: 'm' + Date.now(), text: t, when: nowHe() }); toast('ההודעה נשמרה במכשיר (דמו — לא נשלחה למטפל)'); }
    saveMsgs(); ta.value = ''; return renderCare();
  }
  if (e.target.closest('.ct-cancel-edit')) { careMsgs.editing = null; sec('20').querySelector('.ct-msg-in').value = ''; return renderCare(); }
  const item = e.target.closest('.ct-msg-item');
  if (item && e.target.closest('.ct-del')) { careMsgs.list = careMsgs.list.filter(x => x.id !== item.dataset.mid); if (careMsgs.editing === item.dataset.mid) careMsgs.editing = null; saveMsgs(); renderCare(); return toast('ההודעה נמחקה'); }
  if (item && e.target.closest('.ct-edit')) {
    const m = careMsgs.list.find(x => x.id === item.dataset.mid); careMsgs.editing = m.id; renderCare();
    const ta = sec('20').querySelector('.ct-msg-in'); ta.value = m.text; ta.focus(); ta.scrollIntoView({ block: 'center' }); return;
  }
});
// 25 — the progress page: the demo's history + (when a workout was done in this demo) today's workout and its pain reports on top
function renderProgress() {
  const p = JSON.parse(JSON.stringify(DEMO_PROGRESS));
  if (state.session && state.session.ex.length) {
    const data = SUMMARY_DATA(state.session, state.painLog || []);
    const reps = data.exercises.reduce((a, e) => a + e.repsActual, 0), target = data.exercises.reduce((a, e) => a + e.repsTarget, 0);
    const accs = data.exercises.flatMap(e => e.acc); const avg = accs.length ? Math.round(accs.reduce((a, x) => a + x, 0) / accs.length) : 0;
    p.workouts.unshift({ date: 'היום', n: data.exercises.length, report: [['חזרות', reps + ' מתוך ' + target], ['דיוק ממוצע', avg + '%'], ['כאב', data.pain.length ? data.pain.map(x => x.level + ' מתוך 10' + (x.zone ? ' · ' + x.zone : '')).join(' / ') : 'לא דווח']] });
    p.pain = data.pain.map(x => ({ level: x.level, zone: x.zone, exercise: x.exercise, date: 'היום' })).concat(p.pain);
  }
  sec('25').querySelector('.screen').innerHTML = PROGRESS_VIEW(p);
}
sec('25').addEventListener('click', (e) => {
  const h = e.target.closest('.pg-w-head'); if (!h) return; const c = h.closest('.pg-w'); const body = c.querySelector('.pg-w-body'); const open = body.style.display === 'none';
  body.style.display = open ? 'flex' : 'none'; c.querySelector('.pg-w-arrow').textContent = open ? '▲' : '▼';
});
// 26 — the statistics: the demo history (+ today's demo workout when one was done); the tabs; calories only with the watch switch
state.statsTab = 'train';
function renderStats() {
  const s = JSON.parse(JSON.stringify(DEMO_STATS));
  if (state.session && state.session.ex.length) {
    const data = SUMMARY_DATA(state.session, state.painLog || []); const reps = data.exercises.reduce((a, e) => a + e.repsActual, 0);
    const accs = data.exercises.flatMap(e => e.acc); const avg = accs.length ? accs.reduce((a, x) => a + x, 0) / accs.length : 80;
    s.workouts.push({ date: 'היום', reps, min: data.minutes, q: Math.round(avg) / 10, done: !data.exercises.some(e => e.stopped), n: data.exercises.length, kcal: Math.round(data.minutes * 7 + reps * 0.5), sum: data.summary });
  }
  sec('26').querySelector('.screen').innerHTML = STATS_VIEW(s, state.statsTab, state.watch);
}
sec('26').addEventListener('click', (e) => { const t = e.target.closest('[data-st]'); if (!t) return; state.statsTab = t.dataset.st; renderStats(); sec('26').querySelector('.screen').scrollTop = 0; });
// 06ב — "האם זה נכון?" (the posture) inside the scan's result: a different choice updates the aid (like a manual fix)
sec('06').querySelector('.pz-seg').addEventListener('click', (e) => { const o = e.target.closest('.pz-seg > div'); if (!o) return; const v = o.textContent;
  applyScan(state.sim === 'custom' ? state.base : state.sim, { aid: v === 'עמידה' ? 'ללא' : v }); toast('עודכן: ' + v); });

// pf — the profile (the avatar): what was set for the trainee; edit → the profile step (06p) and back; log out → the entry
function seg06pAll(label) { return seg06p(label); }
function renderProfile() {
  const v = state.cur || {}; const sp = goalSport(); const goals = Object.keys(GOAL_HE).filter(k => state.answers[k] === true && k !== 'aim' && k !== 'rehab').map(k => GOAL_HE[k][1]);
  const eq = $$('section[data-id="06p"] .eq .chip.lime').map(c => c.textContent).join(' · ');
  const name = (sec('04').querySelector('.input')?.textContent || DEMO_PROFILE.name).trim();
  sec('pf').querySelector('.screen').innerHTML = PROFILE_VIEW({ ...DEMO_PROFILE, name, scan: v.summary || DEMO_PROFILE.scan, aid: v.aid || '',
    track: state.track === 'rehab_sport' ? 'שיקום + ' + (sp ? LABEL[sp][1] : '') : state.track === 'rehab_only' ? 'שיקום ושיפור תפקוד' : sp && LABEL[sp] ? LABEL[sp][1] : DEMO_PROFILE.track,
    goals: goals.length ? goals.join(' · ') : DEMO_PROFILE.goals, level: seg06p('רמה') || DEMO_PROFILE.level, days: seg06p('ימי אימון') || DEMO_PROFILE.days, place: seg06p('מקום אימון') || DEMO_PROFILE.place, equipment: eq || DEMO_PROFILE.equipment });
}
sec('pf').addEventListener('click', (e) => {
  if (e.target.closest('.pf-edit')) { state.editProfile = true; show('06p'); return toast('עריכת פרופיל — "שמור" מחזיר לפרופיל'); }
  if (e.target.closest('.pf-logout')) { state.stack = []; show('01', false); return toast('התנתקת (דמו)'); }
});

// the bell — a badge + a small list: the clinician's notes (when there are any) + the community's messages (demo)
function notes() { const n = []; if (state.kudosNew) n.push(['💚', 'מיכל שלחה לך חיזוק', '20']); if (state.physio) n.push(['🧑‍⚕️', 'מיכל עדכנה את ההנחיות הפעילות', '20']); n.push(['👥', 'קהילה: 2 הודעות חדשות (דמו)', 'cm']); return n; }
function updateBell() { const bell = sec('09').querySelector('.bell'); if (!bell) return; const n = state.notesRead ? 0 : notes().length; bell.innerHTML = '🔔' + (n ? '<span class="nt-n" style="position:absolute;top:-6px;left:-6px;min-width:18px;height:18px;border-radius:9px;background:var(--amber);color:#0b111e;font-size:11px;font-weight:800;display:grid;place-items:center;padding:0 4px">' + n + '</span>' : ''); bell.classList.toggle('read', !n); }
function toggleNotes(force) {
  const ph = sec('09').querySelector('.phone'); let s = ph.querySelector('.nt-sheet');
  if (s) { s.remove(); if (force !== true) return; }
  if (force === false) return;
  s = document.createElement('div'); s.className = 'nt-sheet card col';
  s.style.cssText = 'position:absolute;top:92px;left:16px;right:16px;z-index:30;gap:8px;background:var(--bg2);border-color:rgba(56,189,248,.5);box-shadow:0 14px 36px rgba(0,0,0,.6)';
  s.innerHTML = '<div class="row between"><b style="font-size:15px">🔔 התראות</b><span class="nt-x" style="cursor:pointer;color:var(--muted);font-size:18px">✕</span></div>' + notes().map(([i, t, to]) => '<div class="row nt-item" data-to="' + to + '" style="gap:10px;cursor:pointer;padding:8px 10px;border-radius:12px;background:rgba(255,255,255,.03);border:1px solid var(--line)"><span style="font-size:18px">' + i + '</span><span style="font-size:14px;flex:1">' + t + '</span><span style="color:var(--muted)">←</span></div>').join('');
  ph.appendChild(s); state.notesRead = true; updateBell();
}
sec('09').addEventListener('click', (e) => { const it = e.target.closest('.nt-item'); if (it) { toggleNotes(false); sec('09').querySelector('.nt-sheet')?.remove(); return show(it.dataset.to); } if (e.target.closest('.nt-x')) return sec('09').querySelector('.nt-sheet')?.remove(); if (!e.target.closest('.nt-sheet') && !e.target.closest('.bell')) sec('09').querySelector('.nt-sheet')?.remove(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') sec('09').querySelector('.nt-sheet')?.remove(); });
// a new clinician note brings the badge back (the demo's switch)
$$('[data-physio]').forEach(b => b.addEventListener('click', () => { state.notesRead = false; updateBell(); }));

// 02r — the password reset; th — the clinician's entry / request
function renderReset(s) { sec('02r').querySelector('.screen').innerHTML = RESET_VIEW(s); }
sec('02r').addEventListener('click', (e) => {
  if (e.target.closest('.rs-back')) return show('02');
  if (e.target.closest('.rs-again')) { state.resetSends++; return renderReset(state.resetSends >= 3 ? 'blocked' : 'form'); }
  if (e.target.closest('.rs-send')) { const v = sec('02r').querySelector('.rs-email').value.trim(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { sec('02r').querySelector('.rs-err').style.display = 'block'; return; } state.resetSends++; return renderReset(state.resetSends >= 3 ? 'blocked' : 'sent'); }
});
function renderTh(s) { state.thState = s; sec('th').querySelector('.screen').innerHTML = THERAPIST_VIEW(s); }
sec('th').addEventListener('click', (e) => {
  const t = e.target.closest('[data-th]'); if (t) return renderTh(t.dataset.th === 'request' ? (state.thPending ? 'pending' : 'request') : 'login');
  if (e.target.closest('.th-login')) { toast('כניסה לפורטל (דמו)'); return show('21'); }
  if (e.target.closest('.th-trainee')) return show('01');
  if (e.target.closest('.th-send')) { if (!sec('th').querySelector('.th-name').value.trim()) { sec('th').querySelector('.th-err').style.display = 'block'; return; } state.thPending = true; return renderTh('pending'); }
  if (e.target.closest('.th-check')) { state.thChecks = (state.thChecks || 0) + 1; if (state.thChecks < 2) return toast('עדיין ממתינה לאישור'); state.thPending = false; toast('החשבון אושר (דמו) — ברוכה הבאה לפורטל'); return show('21'); }
});

// 12 — today's list; 13 — the equipment + space check (after the physio's notes); 14 — the briefing (right after 13)
function renderToday() { if (!state.tr) return; sec('12').querySelector('.screen').innerHTML = TODAY_VIEW(state.plan.week[0], state.tr.sets); }
sec('12').addEventListener('click', (e) => {
  if (e.target.closest('.td-back')) return show('10b');
  if (e.target.closest('.td-start')) { if (state.physio) { sec('12p').querySelector('.screen').innerHTML = PHYSIO_VIEW(PHYSIO_NOTES(state.tr.aid)); return show('12p'); } return show('13'); }
});
function runCheck() {
  const t = state.today || {}; const items = [['מצלמה פועלת', 0], ['כל הגוף בתוך המסגרת', 0], ['מרחב פנוי של כ-2 על 2 מטר', 0]];
  if (t.ball === 'כן') items.push(['כדור בהישג יד', 0]); if (t.aid) items.push([t.aid + ' מוכנים', 0]);
  let k = 0; const draw = () => { sec('13').querySelector('.screen').innerHTML = CHECK_VIEW(items, k >= items.length); };
  draw(); state.trT = setInterval(() => { if (k < items.length) { items[k][1] = 1; k++; draw(); } else clearInterval(state.trT); }, 300);
}
sec('13').addEventListener('click', (e) => { if (e.target.closest('.ec-next')) show('14'); });
sec('14').addEventListener('click', (e) => { if (e.target.closest('.br-start')) show('15'); });

// 21 / 22 (+ 23) — the clinician portal (demo data; the trainee's bar is not shown here)
state.portal = JSON.parse(JSON.stringify(DEMO_PORTAL)); state.pv = 0; state.pvTab = 'rom';
const CATALOG = ['סקוואט לכיסא', 'פלאנק על הברכיים', 'הרחקות כתף בגומייה', 'עמידה על רגל אחת עם תמיכה'];
function renderPortal() { sec('21').querySelector('.screen').innerHTML = PORTAL_VIEW(state.portal); }
function renderPatient() { sec('22').querySelector('.screen').innerHTML = PATIENT_VIEW(state.portal.patients[state.pv], state.pvTab); }
sec('21').addEventListener('click', (e) => {
  if (e.target.closest('.pt-out')) { state.stack = []; return show('01', false); }
  if (e.target.closest('.pt-newcode')) { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let c = ''; for (let i = 0; i < 6; i++) c += A[Math.floor(Math.random() * A.length)]; state.portal.code = c.slice(0, 3) + '-' + c.slice(3); renderPortal(); return toast('נוצר קוד הזמנה (דמו)'); }
  const p = e.target.closest('.pt-patient'); if (p) { state.pv = Number(p.dataset.p); state.pvTab = 'rom'; return show('22'); }
});
// 23 — the plan tab: the list of the current mode (combined → plan, manual → manual; AI only is read-only); the typed fields are
// read back before every re-render so nothing typed is lost
function pvList(pt) { return pt.mode === 'manual' ? pt.manual : pt.plan; }
function pvSync(pt) {
  if ((pt.mode || 'mixed') === 'ai') return;
  const L = pvList(pt);
  $$('.pv-ex', sec('22')).forEach(x => { const e = L[Number(x.dataset.i)]; if (!e) return; const n = x.querySelector('.pv-name'); if (n) e.name = n.value; const no = x.querySelector('.pv-note'); if (no) e.note = no.value; const li = x.querySelector('.pv-lim'); if (li) e.limit = li.value; });
  const g = sec('22').querySelector('.pv-gnote'); if (g) pt.gnote = g.value;
}
sec('22').addEventListener('click', (e) => {
  const pt = state.portal.patients[state.pv];
  if (e.target.closest('.pt-out')) { state.stack = []; return show('01', false); }
  if (e.target.closest('.pv-back')) return show('21');
  const tb = e.target.closest('[data-pv]'); if (tb) { if (state.pvTab === 'plan') pvSync(pt); state.pvTab = tb.dataset.pv; return renderPatient(); }
  const kq = e.target.closest('.pv-kq'); if (kq) { sec('22').querySelector('.pv-kudos-in').value = kq.textContent; return; }
  if (e.target.closest('.pv-kudos-send')) { const ta = sec('22').querySelector('.pv-kudos-in'); const v = ta.value.trim(); if (!v) { sec('22').querySelector('.pv-kudos-err').style.display = 'block'; return; }
    pt.kudos = [{ text: v, when: 'היום' }].concat(pt.kudos || []); if (state.pv === 0) { state.kudosNew = true; state.notesRead = false; } renderPatient(); return toast('החיזוק נשלח — המטופל יראה אותו ב"המטפל שלי" (דמו)'); }
  const md = e.target.closest('[data-mode]'); if (md) { pvSync(pt); pt.mode = md.dataset.mode; renderPatient(); return toast({ mixed: 'משולבת עם AI (דמו)', ai: 'AI בלבד — הצעה (דמו)', manual: 'ידנית מלאה (דמו)' }[pt.mode]); }
  const st = e.target.closest('.pv-step'); if (st) { pvSync(pt); const i = Number(st.closest('.pv-ex').dataset.i); const k = st.dataset.k; const lim = { sets: [1, 10, 1], reps: [1, 300, 1], rest: [0, 600, 15] }[k]; const L = pvList(pt); L[i][k] = Math.min(lim[1], Math.max(lim[0], L[i][k] + Number(st.dataset.d) * lim[2])); return renderPatient(); }
  if (e.target.closest('.pv-rm')) { pvSync(pt); pvList(pt).splice(Number(e.target.closest('.pv-ex').dataset.i), 1); return renderPatient(); }
  if (e.target.closest('.pv-add')) { pvSync(pt); const L = pvList(pt); if (pt.mode === 'manual') L.push({ name: '', sets: 2, reps: 10, rest: 45 }); else L.push({ name: CATALOG[L.length % CATALOG.length], sets: 2, reps: 10, rest: 45 }); renderPatient(); if (pt.mode === 'manual') { const ins = $$('.pv-name', sec('22')); ins[ins.length - 1].focus(); } return; }
  if (e.target.closest('.pv-adopt')) { pt.plan = JSON.parse(JSON.stringify(pt.aiPlan)).map(x => ({ ...x, ai: true })); pt.mode = 'mixed'; renderPatient(); return toast('ההצעה הועברה לטיוטה לעריכה (דמו)'); }
  if (e.target.closest('.pv-save')) {
    pvSync(pt);
    if (pt.mode === 'manual' && pt.manual.some(x => !String(x.name || '').trim())) { sec('22').querySelector('.pv-err').style.display = 'block'; return toast('לכל תרגיל צריך שם'); }
    if ((pt.mode || 'mixed') !== 'ai' && !pvList(pt).length) return toast('הוסף לפחות תרגיל אחד');
    return toast('נשמר. ייכנס לתוקף באימון הבא של המטופל (דמו)');
  }
});

function renderSummary19() {
  if (!state.session) return;
  const data = SUMMARY_DATA(state.session, state.painLog || []);
  const nm = (sec('04').querySelector('.input')?.textContent || '').trim().split(' ')[0];   // the first name from the details (04)
  sec('19').querySelector('.screen').innerHTML = SUMMARY_VIEW({ ...data, name: nm || '', watch: state.watch, kcal: Math.round(data.minutes * 7 + data.exercises.reduce((a, e) => a + e.repsActual, 0) * 0.5) });
  sec('19').querySelector('.screen').scrollTop = 0;
}
for (const id of ['15', '16', '18', '18d']) sec(id).addEventListener('click', (e) => {
  if (e.target.closest('.rest-skip')) return nextSet();
  if (e.target.closest('.rest-note-btn')) { const box = sec('18').querySelector('.rest-note'); const open = box.style.display === 'none'; box.style.display = open ? 'flex' : 'none'; state.paused = open; if (open) box.querySelector('textarea').focus(); return; }
  if (e.target.closest('.rest-note-cancel')) { sec('18').querySelector('.rest-note').style.display = 'none'; state.paused = false; return; }
  if (e.target.closest('.rest-note-save')) {
    const ta = sec('18').querySelector('.rest-note-in'); const v = ta.value.trim(); if (!v) { ta.focus(); return toast('כתוב משהו לפני השמירה'); }
    const t = state.tr; t.coachNotes = (t.coachNotes || []).concat(v); state.paused = false;
    const list = '<div class="col rest-notes" style="gap:5px">' + t.coachNotes.map(n => '<div class="row" style="gap:8px;font-size:13px;padding:7px 10px;border-radius:10px;background:rgba(56,189,248,.07);border:1px solid rgba(56,189,248,.3)"><span>📝</span><span style="flex:1;min-width:0">' + n.replace(/</g, '&lt;') + '</span><span class="tiny" style="flex:none">נשמר</span></div>').join('') + '</div>';
    const scr = sec('18').querySelector('.screen'); scr.querySelector('.rest-notes')?.remove(); scr.querySelector('.rest-note').insertAdjacentHTML('beforebegin', list);
    sec('18').querySelector('.rest-note').style.display = 'none'; ta.value = ''; return toast('ההערה נשמרה — המאמן יקבל אותה (דמו)');
  }
  if (e.target.closest('.done-next')) { const t = state.tr; return t.i + 1 < t.exercises.length ? nextExercise() : show('19'); }
  // the Ghost cycles small → large → hidden → small (from the normal start); only the picture changes — the countdown / the reps go on
  if (e.target.closest('.tr-ghost')) { const NEXT = { normal: 'small', small: 'big', big: 'hidden', hidden: 'small' }; state.tr.ghostMode = NEXT[state.tr.ghostMode || 'normal'];
    trRender(id === '15' ? 'warm' : 'ex'); return toast('צללית: ' + ({ small: 'קטנה', big: 'גדולה', hidden: 'מוסתרת' })[state.tr.ghostMode]); }
  if (e.target.closest('.tr-pain')) return openPain(id);
  if (e.target.closest('.tr-pause')) { state.paused = !state.paused; e.target.closest('.tr-pause').textContent = state.paused ? '▶ המשך' : '⏸ הפסקה'; return toast(state.paused ? 'האימון מושהה' : 'ממשיכים'); }
  if (e.target.closest('.tr-skip')) { clearInterval(state.trT); return show('16'); }
  if (e.target.closest('.tr-next')) { clearInterval(state.trT); return setDone(); }
});
// 17 — THE PAIN WINDOW over 15 / 16: the training pauses while it is open; ✕ / ביטול / Esc / the backdrop close it without a
// report; "שמור" → the app's traffic light (painOutcome) → a short feedback → back to the training with its effect
state.painLog = [];
function painHost(id) { return sec(id).querySelector('.phone'); }
function renderPain() { const h = painHost(state.pain.id); let w = h.querySelector('.pm-host'); if (!w) { w = document.createElement('div'); w.className = 'pm-host'; h.appendChild(w); } w.innerHTML = PAIN_VIEW(state.pain.zones, state.pain); }
function openPain(id) {
  const v = state.cur || {}; state.pain = { id, level: null, zone: null, out: null, wasPaused: !!state.paused, zones: painZones({ body: v.body || {}, aid: (state.tr && state.tr.aid) || v.aid || null }) };
  state.paused = true; renderPain();
}
function closePain(apply) {
  const p = state.pain; if (!p) return; const h = painHost(p.id).querySelector('.pm-host'); if (h) h.innerHTML = '';
  state.pain = null; state.paused = p.wasPaused;
  if (!apply || !p.out) return toast('בוטל — ממשיכים באימון');
  const t = state.tr;
  if (p.id === '18' || p.id === '18d') return toast(p.out.action === 'stop' ? 'הדיווח נשמר ביומן הכאב' : 'הדיווח נשמר — ממשיכים');
  if (p.out.action === 'reduce' && p.id === '16') { t.painHere = 'yellow'; exRec().lighter = true; t.target = p.out.reps; if (t.rep >= t.target) t.rep = t.target; trRender('ex'); if (t.rep >= t.target) clearInterval(state.trT); return toast('ממשיכים: ' + t.target + ' חזרות'); }
  if (p.out.action === 'stop') {
    clearInterval(state.trT);
    if (p.id === '15') return show('16');
    t.painHere = 'red'; setDone(true); return toast('התרגיל נעצר — הדיווח נשמר ביומן הכאב');
  }
  toast('ממשיכים באימון');
}
document.addEventListener('click', (e) => {
  const p = state.pain; if (!p) return; const host = painHost(p.id).querySelector('.pm-host'); if (!host || !host.contains(e.target)) return;
  e.stopPropagation();
  const lv = e.target.closest('[data-lvl]'); if (lv) { p.level = Number(lv.dataset.lvl); return renderPain(); }
  const z = e.target.closest('[data-zone]'); if (z) { p.zone = p.zone === z.dataset.zone ? null : z.dataset.zone; return renderPain(); }
  if (e.target.closest('.pm-save')) {
    if (p.level == null) { host.querySelector('.pm-err').style.display = 'block'; return; }
    const zoneHe = p.zone ? (p.zones.find(x => x[0] === p.zone) || [])[1] : '';
    p.out = painOutcome(p.level, { target: (state.tr && state.tr.target) || 8, zone: zoneHe });
    state.painLog.push({ level: p.level, zone: p.zone, zoneHe, light: p.out.light, exercise: p.id === '15' ? 'חימום' : state.tr.exercises[state.tr.i], at: Date.now() });
    return renderPain();
  }
  if (e.target.closest('.pm-resume')) return closePain(true);
  if (e.target.closest('.pm-cancel') || e.target.closest('.pm-x') || e.target.classList.contains('pm-back')) return closePain(false);
}, true);
function seg06p(label) { const f = $$('section[data-id="06p"] .field').find(x => x.querySelector('label')?.textContent.includes(label)); return f?.querySelector('.seg > .on')?.textContent.trim(); }
function renderPlan() {
  const ids = flowNow(); const sp = goalSport(); const v = state.cur || {};
  const goals = ['technique', 'power', 'strength', 'aerobic', 'weightLoss', 'speed', 'flexibility'].filter(k => state.answers[k] === true);
  const plan = planFor({ track: state.track, sport: sp, sportName: sp && LABEL[sp] ? LABEL[sp][1] : '', goals, aim: state.track === 'fitness' ? state.aim : null,
    rehab: ids.includes('08r') ? [...state.rehab] : [], muscles: state.answers.strength ? [...state.muscles] : [], aid: v.aid || null,
    limitSummary: v.summary || '', fixed: !!state.fix || state.sim === 'custom', body: v.body || {}, days: Number(seg06p('ימי אימון')) || 3, place: seg06p('מקום אימון') || 'בית' });
  state.plan = plan;
  const scr = sec('11').querySelector('.screen');
  if (state.planBuilding) { scr.innerHTML = pTop('תוכנית האימונים שלי') + '<div class="card col pl-building" style="align-items:center;gap:10px;padding:30px 16px;text-align:center"><span style="font-size:34px">⏳</span><b style="font-size:16px">יוצר תוכנית אימונים מותאמת אישית…</b><span class="tiny">לפי הענף, המטרות והסריקה שלך</span></div>';
    clearTimeout(state.planT); state.planT = setTimeout(() => { state.planBuilding = false; if (document.querySelector('section.cur')?.dataset.id === '11') renderPlan(); }, 900); return; }
  let html = PLAN_VIEW(plan);
  if ((state.planNo || 1) > 1) html = html.replace('שבוע 1 · נבנתה', 'תוכנית ' + state.planNo + ' · שבוע 1 · נבנתה');
  if (state.planDone) html = '<div class="card col pl-done" style="gap:8px;border-color:rgba(163,230,53,.5)"><b style="font-size:17px">🎉 סיימת את כל התוכנית!</b><span style="font-size:14px;line-height:1.5">אפשר ליצור תוכנית חדשה לפי הפרופיל וההתקדמות שלך: דיוק ממוצע 87%, רמת מורכבות 2 ← 3.</span><div class="cta pl-new">צור תוכנית חדשה</div></div>' + html;
  scr.innerHTML = html;
}
sec('11').addEventListener('click', (e) => { if (e.target.closest('.plan-start')) return show('10b'); if (e.target.closest('.pl-new')) { state.planDone = false; state.planNo = (state.planNo || 1) + 1; state.planBuilding = true; renderPlan(); document.querySelector('[data-plandone]').classList.remove('cur'); document.querySelector('[data-plandone]').textContent = 'התוכנית פעילה'; } });
// 10 → 10b: the check-in's step 2, built for THIS trainee (the place from 10; the ball / the aids by the track + the body + the aid)
function renderCheckin() {
  const v = state.cur || {}; const q = checkinFor({ track: state.track, sport: goalSport(), body: v.body || {}, aid: v.aid || null });
  const last = state.lastToday; const place = (last && last.place) || seg06p('מקום אימון') || 'בית';
  state.checkin = { q }; sec('10b').querySelector('.screen').innerHTML = CK_VIEW(q, place, true, 'מאמן', last ? [last.place, last.ball ? 'כדור: ' + last.ball : null, last.aid, last.coach].filter(Boolean).join(' · ') : 'עדיין אין אימון קודם');
}
sec('10b').addEventListener('click', (e) => {
  const o = e.target.closest('.seg > div');
  if (o) { $$(':scope > div', o.parentNode).forEach(x => x.classList.toggle('on', x === o));
    if (o.parentNode.classList.contains('ck-aid')) { const n = sec('10b').querySelector('.ck-note'); const t = state.checkin.q.notes[o.textContent.trim()]; n.textContent = t || ''; n.style.display = t ? '' : 'none'; }
    return; }
  if (e.target.closest('.ck-back')) return back();
  if (e.target.closest('.ck-same')) {
    const last = state.lastToday; if (!last) return toast('עדיין אין אימון קודם — בחר הפעם');
    const setSeg = (cls, v) => { const g = sec('10b').querySelector('.' + cls); if (!g || !v) return; $$(':scope > div', g).forEach(x => x.classList.toggle('on', x.textContent.trim() === v)); };
    setSeg('ck-place', last.place); setSeg('ck-ball', last.ball); setSeg('ck-aid', last.aid); setSeg('ck-coach', last.coach);
    sec('10b').querySelector('.ck-same').classList.add('on'); return toast('הבחירות של הפעם הקודמת מולאו');
  }
  if (e.target.closest('.ck-start')) {
    const val = (c) => sec('10b').querySelector('.' + c + ' > .on')?.textContent.trim();
    state.today = { place: val('ck-place'), ball: val('ck-ball') || null, aid: val('ck-aid') || null, coach: val('ck-coach') };
    state.today.style = sec('10b').querySelector('.ck-style > .on b')?.textContent || 'מאוזן';
    state.lastToday = state.today; startTraining();
  }
});
function syncProgress(id) {
  const f = flowNow(); const total = f.length;
  const n = id === '08h' ? total : id === '08c' ? f.indexOf('08b') + 1 : f.indexOf(id) + 1; if (n < 1) return;
  const s = sec(id); const bar = s.querySelector('.wz-prog i'); if (bar) bar.style.width = Math.round(n / total * 100) + '%';
  const meta = s.querySelectorAll('.wz-meta span')[1]; if (meta && !['08c', '08h', '08r'].includes(id)) meta.textContent = 'שאלה ' + n + ' מתוך ' + total;
}
function startGoals() {
  if (state.track === 'rehab_sport' && !state.rehabSport) { openRs(); return; }
  if (state.track !== 'fitness') state.aim = null;
  const keep = goalFlow(state.track).map(id => SCREEN_GOAL[id]).concat(state.track === 'fitness' ? ['weightLoss'] : []); for (const k of Object.keys(state.answers)) if (!keep.includes(k)) delete state.answers[k];
  syncSportQuestion(); show(flowNow()[0]);
}
// 07: a sport card selects it; "שיקום עם ענף" opens the WINDOW (the sports the body can do) — the track changes only on אישור
const rsb = sec('07').querySelector('.rs-back'); let rsPick = null;
function prevCard() { return state.track === 'rehab_sport' ? 'rehab_sport' : state.sport; }
function markCard(k) { $$('.sport-list > .opt', sec('07')).forEach(x => x.classList.toggle('on', x.dataset.sport === k)); }
function openRs() { rsPick = state.rehabSport; $$('[data-rs]', rsb).forEach(c => c.classList.toggle('on', c.dataset.rs === rsPick)); rsb.querySelector('.rs-err').style.display = 'none'; rsb.style.display = 'flex'; }
function closeRs() { rsb.style.display = 'none'; markCard(prevCard()); }
sec('07').querySelector('.sport-list').addEventListener('click', (e) => {
  const o = e.target.closest('.opt'); if (!o) return;
  if (o.dataset.sport === 'rehab_sport') { markCard('rehab_sport'); openRs(); return; }
  markCard(o.dataset.sport); state.track = trackOfChoice(o.dataset.sport); state.sport = o.dataset.sport; syncSportQuestion();
});
rsb.querySelector('.rs-list').addEventListener('click', (e) => { const c = e.target.closest('[data-rs]'); if (!c) return; rsPick = c.dataset.rs; $$('[data-rs]', rsb).forEach(x => x.classList.toggle('on', x === c)); rsb.querySelector('.rs-err').style.display = 'none'; });
rsb.querySelector('.rs-ok').addEventListener('click', () => {
  if (!rsPick) { rsb.querySelector('.rs-err').style.display = 'block'; return; }
  state.rehabSport = rsPick; state.track = 'rehab_sport'; rsb.style.display = 'none'; markCard('rehab_sport');
  sec('07').querySelector('.rs-chosen').textContent = 'שיקום + ' + LABEL[rsPick][1] + ' · לשינוי לחץ שוב';
  syncSportQuestion(); toast('שיקום עם ' + LABEL[rsPick][1]);
});
rsb.querySelector('.rs-cancel').addEventListener('click', closeRs); rsb.querySelector('.rs-x').addEventListener('click', closeRs);
rsb.addEventListener('click', (e) => { if (e.target === rsb) closeRs(); });
// Esc closes an open window (the rehab-sport window or the scan-report window)
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (state.pain) { closePain(false); return; } if (rsb.style.display !== 'none') closeRs(); const rmb = sec('06').querySelector('.rm-back'); if (rmb && rmb.style.display !== 'none') rmb.style.display = 'none'; });
$$('[data-sim]').forEach(b => b.addEventListener('click', () => { state.scanned = b.dataset.sim; $$('.rm-ack').forEach(x => x.style.display = 'none'); applyScan(b.dataset.sim); toast('סימולציית סריקה: ' + SCAN_SIMS[b.dataset.sim].label); }));
// 06p: the equipment chips toggle (several). 06: the extra injury / limitation field takes real typing (demo only — nothing is saved)
$$('.eq .chip', sec('06p')).forEach(c => { c.style.cursor = 'pointer'; c.addEventListener('click', () => c.classList.toggle('lime')); });
const extra = sec('06').querySelector('.extra-in');
if (extra) { const ta = document.createElement('textarea'); ta.className = 'input'; ta.classList.add('extra-ta'); ta.placeholder = extra.textContent; ta.style.cssText = 'height:64px;padding-top:10px;resize:none;font:inherit;width:100%'; extra.replaceWith(ta); }
state.scanned = 'dani'; applyScan('dani');
// "דווח על טעות" (06): the window — what the scan found NOW; the limitation in the trainee's OWN WORDS, read locally (parseLimit)
// with a live preview of what was understood (clear / unclear → for review); the mobility aid; reset;
// "שמור והחל" (updates 06 / 07 / 08a + an acknowledgement on 06 — demo only), "סריקה חוזרת" (→ 05), "ביטול"
state.reports = [];
const rm = sec('06').querySelector('.rm-back');
const mkTa = (box, h) => { const ta = document.createElement('textarea'); ta.className = 'input'; ta.placeholder = box.textContent; ta.style.cssText = 'height:' + h + 'px;padding-top:10px;resize:none;font:inherit;width:100%'; box.replaceWith(ta); return ta; };
const limTa = mkTa(rm.querySelector('.rm-limtext'), 46); limTa.classList.add('rm-lim-in');
const pick = { aid: null, reset: false };
const parsed = () => parseLimit(limTa.value);
function showParse() { rm.querySelector('.rm-parse').innerHTML = PARSE_VIEW(parsed(), state.base.summary); }
function showPick() { $$('[data-aid]', rm).forEach(c => c.classList.toggle('lime', c.dataset.aid === pick.aid)); }
function openReport() {
  const v = state.cur; rm.querySelector('.rm-sum').textContent = v.summary; rm.querySelector('.rm-pos').textContent = v.posture; rm.querySelector('.rm-aid').textContent = v.aid || 'ללא';
  pick.aid = v.aid || 'ללא'; pick.reset = false; showPick(); limTa.value = ''; showParse();
  rm.querySelector('.rm-err').style.display = 'none'; rm.style.display = 'flex'; setTimeout(() => limTa.focus(), 50);
}
function closeReport() { rm.style.display = 'none'; }
limTa.addEventListener('input', () => { pick.reset = false; showParse(); });
$$('[data-aid]', rm).forEach(c => c.addEventListener('click', () => { pick.aid = c.dataset.aid; pick.reset = false; showPick(); }));
rm.querySelector('.rm-reset').addEventListener('click', () => { const s = SCAN_SIMS[state.scanned]; pick.aid = s.aid || 'ללא'; pick.reset = true; limTa.value = ''; showPick();
  rm.querySelector('.rm-parse').innerHTML = PARSE_VIEW({ status: 'empty' }, s.summary); toast('אופס לתוצאת הסריקה'); });
rm.querySelector('.rm-cancel').addEventListener('click', closeReport); rm.querySelector('.rm-x').addEventListener('click', closeReport);
rm.querySelector('.rm-rescan').addEventListener('click', () => { closeReport(); show('05'); });
rm.addEventListener('click', (e) => { if (e.target === rm) closeReport(); });
rm.querySelector('.rm-send').addEventListener('click', () => {
  const r = parsed(); const v = state.cur;
  const aidChanged = pick.aid !== (v.aid || 'ללא');
  if (!pick.reset && r.status === 'empty' && !aidChanged) { rm.querySelector('.rm-err').style.display = 'block'; return; }
  const scan = SCAN_SIMS[state.scanned];
  let ack;
  if (pick.reset) { applyScan(state.scanned); ack = 'חזרנו לתוצאת הסריקה'; }
  else {
    const base = r.status === 'ok' ? { ...scan, summary: r.summary, rows: r.rows, body: r.body } : state.base;
    const fixAid = aidChanged || r.status === 'ok';
    applyScan(base === scan ? state.scanned : base, fixAid ? { aid: pick.aid } : (state.fix || null));
    ack = r.status === 'ok' ? 'המערכת הבינה: ' + r.summary.replace(/[.]$/, '') + ' · עזר ניידות: ' + pick.aid
      : r.status === 'unclear' ? 'המגבלה שתיארת ("' + limTa.value.trim() + '") נשלחה לבדיקה — ' + r.reason + ' הממצאים לא שונו' + (aidChanged ? '; עזר הניידות עודכן: ' + pick.aid : '')
      : 'עזר הניידות עודכן: ' + pick.aid;
  }
  ack += r.status === 'unclear' && !pick.reset ? '.' : ' — הענפים והשאלה הראשונה עודכנו בהתאם.';
  state.reports.push({ limitText: limTa.value.trim(), understood: r, aid: pick.aid, at: Date.now() }); closeReport();
  const box = sec('06').querySelector('.rm-ack'); box.querySelector('.rm-ack-txt').textContent = ack; box.style.display = 'flex';
  toast(r.status === 'unclear' && !pick.reset ? 'הדיווח נקלט — המגבלה נשלחה לבדיקה (בדמו בלבד)' : 'הדיווח נקלט — הסימולציה עודכנה (בדמו בלבד)');
});
window.__demo = state;
// the phone mockup scales down on a narrow screen (390px + the frame = 410px)
function fitPhones() { const z = Math.min(1, (window.innerWidth - 24) / 410); $$('.phone').forEach(p => { p.style.zoom = z < 1 ? String(z) : ''; }); }
fitPhones(); window.addEventListener('resize', fitPhones);
const menuBtn = document.querySelector('.demo-menu-btn'); const side = document.querySelector('.demo-side');
menuBtn.addEventListener('click', () => { side.classList.toggle('open'); menuBtn.textContent = side.classList.contains('open') ? '✕ סגור את תפריט הדמו' : '☰ תפריט הדמו · מסכים וסימולציות'; });
side.addEventListener('click', (e) => { if (e.target.closest('[data-jump]') && window.innerWidth <= 700) { side.classList.remove('open'); menuBtn.textContent = '☰ תפריט הדמו · מסכים וסימולציות'; window.scrollTo(0, 0); } });
show((location.hash || '#01').slice(1), false);
</script></body></html>`;
mkdirSync(join(here, 'demo'), { recursive: true });
writeFileSync(join(here, 'demo', 'index.html'), html);
const share = html
  .replace(/^<!doctype html><html[^>]*><head><meta charset="utf-8"><meta name="viewport"[^>]*>\n/, '')
  .replace('<title>דמו אינטראקטיבי · 01 עד 10</title>', '<title>דמו המאמן האישי</title>')
  .replace('</style></head><body>', '\n  :root { color-scheme: dark; } html { direction: rtl; }\n</style>')
  .replace('</script></body></html>', '</script>');
if (share.includes('<head>') || share.includes('<body>') || !share.startsWith('<title>')) throw new Error('share: the skeleton tags are still there');
writeFileSync(join(here, 'demo', 'share.html'), share);

// the list of what is still a mock / a stub
const stubs = [
  ...WIRES.filter(w => w[2].startsWith('stub:')).map(([id, t, a]) => `| ${id} | ${t} | ${a.slice(5)} |`),
  ...Object.entries(BAR_STUBS).map(([t, why]) => `| 09 | הסרגל התחתון: "${t}" | ${why} — עוד לא בנוי |`),
  ...OTHER_STUBS.map(([id, t, why]) => `| ${id} | ${t} | ${why} |`),
];
writeFileSync(join(here, 'demo', 'STUBS.md'), `# הדמו האינטראקטיבי (מסכים 01 עד 10): מה עדיין דמה (mock / stub)\nפתיחה: \`ui_redesign/demo/index.html\` (קובץ אחד שנפתח מהמחשב). נתוני דמה בלבד, ושום דבר לא נשמר.\n\n| מסך | כפתור / אזור | מצב |\n|---|---|---|\n${stubs.join('\n')}\n`);
writeFileSync(join(here, 'demo', 'GAPS.md'), GAPS);
console.log('demo written:', pages.length, 'screens,', stubs.length, 'stubs');
