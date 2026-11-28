# משימה 6 — היסטוריית בדיקות, סיכומים ונתונים לגרפים

## מצב: הושלמה

ה־Backend מספק כעת את הנתונים הדרושים ל־Dashboard ולעמוד פרטי האתר: מצב אחרון, היסטוריה מדופדפת, סיכומי טווח וסדרת זמנים לגרף. הממשק הגרפי יתחיל במשימה 7.

## הנתיבים

| נתיב | מה מקבלים |
|---|---|
| GET /api/websites | רשימה עם status, stale ו־lastCheck לכל אתר |
| GET /api/websites/{id} | פרטי אתר עם אותם שדות מצב |
| GET /api/websites/{id}/checks | היסטוריה, סיכום וסדרת זמנים של אתר אחד |
| GET /api/dashboard | ספירות אתרים, סיכום בדיקות, סדרת זמנים ורשימת אתרים |

להפעלה: `./scripts/backend.ps1 run`, כאשר Docker Desktop פועל.

```powershell
Invoke-RestMethod 'http://localhost:8080/api/dashboard'
Invoke-RestMethod 'http://localhost:8080/api/websites/1/checks?limit=20&offset=0'
```

יש להחליף 1 במזהה אתר קיים. דוגמה לטווח מפורש:

```text
/api/dashboard?from=2026-11-15T00:00:00Z&to=2026-11-17T00:00:00Z
/api/websites/1/checks?from=2026-11-15T00:00:00Z&to=2026-11-17T00:00:00Z&limit=10&offset=0
```

## טווח זמן ודפדוף

- ברירת מחדל: 24 שעות עד זמן הבקשה. אם רק to מסופק, from מחושב כ־24 שעות לפניו; אם רק from מסופק, to הוא זמן הבקשה.
- from כלול; to אינו כלול. נדרשים from < to וטווח של עד 30 ימים. חותמות הזמן דורשות timezone מפורש ומנורמלות לדיוק microseconds של המסד.
- limit ברירת מחדל 100, בין 1 ל־100. offset ברירת מחדל 0, בין 0 ל־10000.
- תשובת ההיסטוריה כוללת websiteId, window, limit, offset, total, hasMore, summary, responseTimeSeries ו־items.
- items מסודרים מהחדש לישן לפי checkedAt ואז id. יש לשמור את אותו from/to בתהליך הדפדוף. בכל בקשה הנתונים נקראים ב־snapshot עקבי.
- summary והגרף מכסים את כל הבדיקות בטווח, גם אם items מכיל עמוד יחיד. אתר קיים ללא בדיקות מחזיר היסטוריה ריקה; מזהה לא קיים מחזיר 404.
- טווח או ערכי דפדוף לא תקינים מחזירים 400 עם INVALID_ANALYTICS_REQUEST ו־Problem Details.

## משמעות המדדים

CheckStatistics כולל:

| שדה | משמעות |
|---|---|
| totalChecks | כל הבדיקות בטווח |
| successfulChecks | בדיקות UP — תשובות 2xx |
| redirectChecks | בדיקות REDIRECT — תשובות 3xx |
| failedChecks | בדיקות DOWN, כולל כשלי תקשורת |
| networkFailures | בדיקות ללא תגובת HTTP, חלק מתוך failedChecks |
| responseTimeSamples | מספר הבדיקות שבהן התקבל זמן תגובת HTTP |
| successRatePercent | successfulChecks / totalChecks × 100, בעיגול לשתי ספרות |
| avgResponseTimeMs | ממוצע משוקלל לפי דגימות של זמני תגובת HTTP |
| firstCheckAt / lastCheckAt | המדידה הראשונה והאחרונה בטווח |

הממוצע כולל גם תגובות HTTP של 404/503 ושל הפניה, כי התקבלה בהן תגובה נמדדת. כשלי DNS/TLS/חיבור ו־timeout אינם הופכים לאפס מילישניות. כאשר אין בדיקות, אחוז ההצלחה הוא null; כשאין זמני HTTP, הממוצע הוא null. אפס מילישניות שנמדד בפועל נשמר כאפס אמיתי. אחוז ההצלחה אינו מדידה של זמינות רציפה בזמן.

## סדרת הזמנים

לטווח עד 24 שעות, bucketSeconds=3600. לטווח ארוך יותר, bucketSeconds=86400. המקטעים מתחילים ב־from שנבחר, ולא בהכרח בחצות או בשעה עגולה. המקטע האחרון מסתיים ב־to גם אם הוא חלקי.

כל TimeBucket כולל גבולות, ספירות, מספר דגימות HTTP וממוצע. מקטע ריק נשאר בסדרה עם ספירות אפס וממוצע null כדי לאפשר לגרף להציג פער בנתונים. אין הורדת כל ההיסטוריה לזיכרון לשם חישוב הסיכומים: המסד מבצע aggregation ומחזיר מקטעים מוגבלים בכמותם.

## מצב אחרון וספירות אתרים

lastCheck הוא המדידה האחרונה מכל ההיסטוריה, בלי קשר לטווח הסיכום. status הוא UP/REDIRECT/DOWN, או NOT_CHECKED כאשר לא קיימת מדידה. stale מסומן כאשר המדידה בת עשר דקות ומעלה. לאתר שלא נבדק lastCheck=null ו־stale=false; מצבו NOT_CHECKED.

paused נפרד ממצב התוצאה: אתר מושהה יכול להחזיק תוצאת UP או DOWN מהעבר. WebsiteCounts מציג total, active, paused, latestUp, latestRedirect, latestDown, notChecked ו־activeStale. ארבע ספירות המצב האחרונות מסתכמות לכל האתרים, כולל מושהים. activeStale סופר רק תוצאות ישנות של אתרים פעילים.

לכן ייתכן שאתר מציג תוצאה ישנה, אך totalChecks בטווח 24 שעות הוא אפס. אפשר לבחור טווח רחב יותר להיסטוריה; אין יצירת דגימות שלא התרחשו.

## מימוש ולמידה

- AnalyticsService משתמש בשאילתות פרמטריות של NamedParameterJdbcTemplate לחישוב counts, FILTER, AVG וקבוצות זמן ב־PostgreSQL.
- הבדיקה האחרונה לכל אתר נשלפת בשאילתת DISTINCT ON אחת עבור כל רשימת האתרים. סדר נוסף לפי id מכריע זמני בדיקה זהים.
- קריאות הסיכום פועלות בעסקה לקריאה בלבד עם REPEATABLE READ, כך שהרשימה, ההיסטוריה והסיכומים באותה בקשה משתמשים באותו snapshot.
- Clock מוזרק מאפשר בדיקות עם זמן קבוע במקום בדיקות תלויות בשעון הקיר.
- V3 מוסיף אינדקס checked_at לסריקה של טווחי זמן. migrations קודמים לא שונו ונתוני הפיתוח נשמרו.

## אימות שהושלם

- BUILD SUCCESS ו־180 בדיקות עברו, כולל 36 בדיקות חדשות.
- נבדקו מסד ריק, אתר שלא נבדק, מידע ישן, אתר מושהה, כשלי רשת, שוויון בזמנים ו־URL שאופס.
- נבדקו offset/limit, סיכום מכל הדגימות למרות הגבלת עמוד, בידוד בין אתרים וגבולות from/to בדיוק microsecond.
- נבדקו אחוזים, ממוצע משוקלל, אפס מילישניות אמיתי, מקטעים ריקים ומקטע אחרון חלקי.
- ה־JAR הארוז נבדק מול מסד הפיתוח הקיים: אתר אחד עם מדידה אחת בשבעת הימים שנבחרו ואפס בדיקות ב־24 השעות האחרונות.
- הושוו טביעות של כל שורות האתרים ותוצאות הבדיקות לפני ואחרי הקריאות; הנתונים נשארו זהים. לא בוצעו בדיקות רשת ציבוריות במהלך אימות הקריאה.

```powershell
.\scripts\backend.ps1 package
.\scripts\verify-analytics.ps1
```

הלוגים: `.tools/day06-build.log` ו־`.tools/day06-analytics-verification.json`. שרת האימות נעצר בסיום; מסד הפיתוח נשאר פעיל.

מקורות: [PostgreSQL SELECT ו־DISTINCT ON](https://www.postgresql.org/docs/17/sql-select.html), [aggregate FILTER](https://www.postgresql.org/docs/17/sql-expressions.html), [Spring NamedParameterJdbcTemplate](https://docs.spring.io/spring-framework/reference/data-access/jdbc/core.html).

המשימה הבאה: React + TypeScript, ניווט ושפה עיצובית בצבעי Terracotta Cloud.
