# משימה 3 — הגבלת יעדים וטיפול בכשלי רשת

## מצב: הושלמה

ה־API נותר `POST /api/check`. נוספו הגנות על יעד החיבור, טיפול מוכח בכשלים והגבלת עומס. שרת הפיתוח מההפעלה שנקטעה זוהה ונעצר; גם שרת האימות החדש נעצר בסיום.

## מה השתנה ולמה

בדיקת שם דומיין אינה מספיקה: דומיין יכול להחזיר כתובת רשת פנימית, ואף לשנות את תשובת ה־DNS בין בדיקה לחיבור. המימוש משתמש כעת ב־Apache HttpClient 5 וב־PublicDnsResolver שמוסר למנגנון החיבור את כתובות ה־IP שכבר נבדקו. אין קריאת DNS נפרדת לחיבור אחרי האימות. שם הדומיין המקורי נשמר לצורך HTTP ואימות תעודת TLS.

לא הוספנו אפשרות לשלוח בקשה לכל אתר באינטרנט: עדיין נדרשת התאמה מדויקת לרשימת הדומיינים המאושרת בשרת. HTTP/HTTPS בלבד, ללא פרטי התחברות, fragment, פורט חריג או כתובת IP שמוזנת ישירות.

## קבצים מרכזיים

- `PublicAddressPolicy`: מדיניות שמרנית לכתובות ציבוריות. חוסמת כתובות פנימיות, loopback, link-local, multicast, טווחי metadata, CGNAT, תיעוד וטווחי תרגום/מעבר מיוחדים של IPv6.
- `PublicDnsResolver`: פותר את שם המארח, בודק את כל הכתובות ומוסר לחיבור את התשובה המאומתת. אפילו תשובה מעורבת של IP ציבורי ופרטי נדחית כולה.
- `MonitorConfiguration`: מגדיר DNS מאומת, אימות TLS רגיל, ללא redirects/retries/cookies, וארבעה workers ללא תור המתנה.
- `WebsiteCheckService`: מודד את זמן הכותרות באמצעות שעון מונוטוני, מגביל את משך ההמתנה הכולל ומבטל בקשה שחרגה מהזמן. סגירת התגובה מיידית, ללא קריאת גוף הדף.
- `CheckExceptionHandler`: מחזיר שגיאת יעד 400 או עומס 503 עם Problem Details. לא מחזיר פרטי exception פנימיים.

## התנהגות במצבי כשל

| מצב | HTTP של ה־API | תוצאה |
|---|---|---|
| תשובת אתר 200/302/404/503 | 200 | קוד האתר ומצב UP/REDIRECT/DOWN |
| DNS שלא הצליח | 200 | DOWN, errorType=DNS |
| תעודת TLS לא מהימנה | 200 | DOWN, errorType=TLS |
| חיבור שנדחה | 200 | DOWN, errorType=CONNECTION |
| חריגה מתקציב הזמן, כולל המתנה ל־DNS | 200 | DOWN, errorType=TIMEOUT |
| כתובת לא מאושרת או DNS המצביע ליעד חסום | 400 | Invalid check request |
| כל ארבעת מקומות העבודה תפוסים | 503 | Monitoring busy, Retry-After: 1 |

בכשל רשת לא ממציאים קוד HTTP או זמן תגובה: השדות האלה null ומשך הניסיון נמדד בנפרד. תקציב הזמן הוא 5 שניות כברירת מחדל, וחיבור מוגבל ל־3 שניות. אם קריאת DNS של מערכת ההפעלה עצמה אינה מגיבה לביטול, ההמתנה של ה־API בכל זאת מסתיימת; מספר העבודות שנותרו ברקע מוגבל לארבע. כך לא נוצר תור או מספר threads בלתי מוגבלים.

## מה נבדק

- `backend.ps1 package` הסתיים ב־BUILD SUCCESS.
- 94 בדיקות עברו: כל בדיקות משימה 2 ועוד בדיקות כתובות IPv4/IPv6, תשובות DNS מעורבות, תשובת DNS שמשתנה לחיבור הבא וכשלי רשת דרך ה־API.
- בדיקת TLS משתמשת בשרת HTTPS מקומי עם תעודה עצמית. הלקוח דוחה אותה באמצעות אימות התעודות הרגיל; לא שונה מאגר האמון של Windows או Java.
- fixture בשם `untrusted-test.p12` מכיל מפתח לבדיקה בלבד עם הסיסמה הגלויה `test-only`. הוא נטען רק בקוד הבדיקות ואין להשתמש בו בתשתית אמיתית.
- נבדקו ביטול DNS שנתקע ודחיית עומס עם Retry-After. חריגי localhost וה־DNS קיימים במימושי בדיקה בלבד.
- ה־JAR הארוז נבדק מול `https://example.com/`: UP, HTTP 200, זמן כותרות 601ms, משך ניסיון 602ms, בתאריך 15 בנובמבר 2026 בשעה 12:54 לפי שעון ישראל.
- בקשת יעד `http://127.0.0.1` נדחתה ב־HTTP 400 בשרת הארוז.
- לוג הבנייה: `.tools/day03-build.log`; מדידה אמיתית: `.tools/day03-live-check.json`.

## גבולות הפרויקט המקומי

לא הוגדר firewall או proxy יציאה במערכת ההפעלה. אימות כתובות בחיבור הוא שכבת הגנה של האפליקציה, ולא הצהרה שהשירות מוכן לפרסום ציבורי. ההיקף נשאר מערכת אישית מקומית; פרסום ציבורי דורש הרשאות ומדיניות יציאת רשת ברמת התשתית.

## מקורות

- [Apache DnsResolver](https://hc.apache.org/components/httpcomponents-client-5.3.x/5.3.1/httpclient5/apidocs/org/apache/hc/client5/http/DnsResolver.html)
- [מנהל חיבורים עם DnsResolver](https://hc.apache.org/components/httpcomponents-client-5.4.x/5.4.4/httpclient5/apidocs/org/apache/hc/client5/http/impl/io/PoolingHttpClientConnectionManagerBuilder.html)
- [OWASP SSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)

המשימה הבאה: PostgreSQL ו־Flyway לשמירת אתרים ותוצאות בדיקות.
