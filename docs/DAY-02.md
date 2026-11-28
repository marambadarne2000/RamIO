# משימה 2 — מנגנון בדיקת HTTP

## מצב: הושלמה

הערת המשך: סיכום זה מתאר את מימוש משימה 2. במשימה 3 הוחלף לקוח HTTP של Java ב־Apache HttpClient 5 כדי לאפשר אימות DNS כחלק מהחיבור, ונוספו הגבלת מקביליות ובדיקות כשל. ראו DAY-03.md למצב העדכני.

במשימה 4 חובר אותו endpoint לשמירת האתרים והתוצאות ב־PostgreSQL. האמירה להלן על היעדר שמירה מתייחסת למצב בתום משימה 2; ראו DAY-04.md להתנהגות העדכנית.

מומש `POST /api/check`. ה־API מקבל URL, בודק שהוא מאושר, שולח GET ומחזיר מדידה. אין שמירה במסד בשלב הזה.

## ניסיון עצמי

מתיקיית הפרויקט להפעיל:

```powershell
.\scripts\backend.ps1 run
```

בחלון נוסף:

```powershell
Invoke-RestMethod -Method Post -Uri 'http://localhost:8080/api/check' `
  -ContentType 'application/json' -Body '{"url":"https://example.com"}'
```

תוצאה אמיתית שהתקבלה באימות ב־15 בנובמבר 2026, 12:41 לפי שעון ישראל:

```json
{
  "url": "https://example.com/",
  "status": "UP",
  "httpStatus": 200,
  "responseTimeMs": 873,
  "attemptDurationMs": 873,
  "errorType": null,
  "checkedAt": "2026-11-15T10:41:36.888278900Z"
}
```

הזמן משתנה בכל בדיקה. הוא כולל את עבודת החיבור/HTTP עד קבלת כותרות, ואינו זמן טעינת דף בדפדפן. המדידה משתמשת ב־System.nanoTime כדי לא להיות תלויה בשינוי שעון המערכת; תאריך הבדיקה משתמש ב־Instant.

## מסלול הבקשה ומה ללמוד

1. `WebsiteCheckController`: מקבל JSON, מפעיל ולידציה ומעביר את הבקשה לשירות. Controller אינו שולח בעצמו את בקשת ה־HTTP.
2. `TargetUrlPolicy`: מאשר כתובת לפי כללים ורשימת מארחים מדויקת. מנרמל host ופורט ברירת מחדל ושומר path/query מקודדים כפי שהם.
3. `WebsiteCheckService`: שולח בקשה דרך HttpClient משותף, מודד זמן ומייצר תוצאה. אותו שירות ישמש בהמשך בדיקות ידניות ומתוזמנות.
4. `CheckResult`: record עם טיפוסים מוגדרים; Spring הופך אותו ל־JSON.
5. `CheckExceptionHandler`: מחזיר שגיאות קלט אחידות בלי stack trace או פרטי מערכת פנימיים.
6. `MonitorProperties` ו־`MonitorConfiguration`: מפרידים הגדרות וקביעת HttpClient מהלוגיקה העסקית.

## כללי התוצאה

| מצב | משמעות |
|---|---|
| UP | התקבלה תשובת 2xx |
| REDIRECT | התקבלה תשובת 3xx; היעד החדש לא נבדק |
| DOWN עם קוד HTTP | התקבלה תשובת 4xx/5xx |
| DOWN בלי קוד HTTP | לא התקבלה תגובה: למשל TIMEOUT או CONNECTION |

כשל תקשורת מחזיר `httpStatus=null` ו־`responseTimeMs=null`, ומשך הניסיון מופיע ב־`attemptDurationMs`. תשובת 404/503 היא תוצאת ניטור תקפה ולכן בקשת ה־API עצמה עדיין מחזירה 200. קלט שגוי מחזיר 400 ו־`application/problem+json`.

## הגדרות וגבולות

- הדומיינים היחידים המאושרים כברירת מחדל: example.com ו־www.example.com. זו רשימת יעדים מהימנים שמנוהלת בשרת; משתמש API אינו יכול להוסיף אליה דומיין.
- HTTP/HTTPS בלבד, פורטים רגילים, ללא credentials או fragment. אין תמיכה בכתובות IP או בדומייני משנה שלא אושרו במפורש.
- תקציב הבדיקה 5 שניות; חיבור 3 שניות. גם ההמתנה של השירות לתוצאת הבקשה מוגבלת.
- אין מעקב אוטומטי אחר redirects. גוף התגובה נסגר עם קבלת הכותרות ולא נקרא במלואו.
- השרת מקומי. רשימת יעדים מהימנים אינה הגנת רשת מלאה לכתובות חופשיות; אין הבטחה כאן להגנה מפני DNS rebinding. במשימה 3 נרחיב את מדיניות היעדים והכיסוי לשגיאות DNS/TLS/חיבור. אין להוסיף דומיינים לא מהימנים או לפתוח גישה ציבורית בשלב הזה.
- החריג לשרת localhost קיים בקוד הבדיקות בלבד באמצעות החלפת policy; אין מתג production שמאפשר יעדים פנימיים.

## אימות שהושלם

- `backend.ps1 package`: BUILD SUCCESS.
- 38 בדיקות עברו, ללא שגיאות או דילוגים.
- בדיקות URL: כתובות שגויות, scheme אסור, credentials, פורט חריג, IP פנימי, דומיין מתחזה/לא מאושר, רשימה ריקה ושימור קידוד.
- בדיקות HTTP דרך Spring ושרת דמה: 200, 404, 503, הפניה שלא נעקבת, timeout בכותרות וגוף איטי שלא מעכב את התוצאה.
- בקשות חסרות/ריקות ו־JSON שבור מחזירים Problem Details אחיד.
- קובץ ה־JAR הארוז הופעל ונבדק מול HTTPS אמיתי של example.com. שרת האימות נעצר בסיום.
- לוג הבנייה: `.tools/day02-build.log`; תוצאת הבדיקה האמיתית: `.tools/day02-live-check.json`.

מקורות Java הרלוונטיים: https://docs.oracle.com/en/java/javase/21/docs/api/java.net.http/java/net/http/HttpClient.html ו־https://docs.oracle.com/en/java/javase/21/docs/api/java.net.http/java/net/http/HttpResponse.BodyHandlers.html.
