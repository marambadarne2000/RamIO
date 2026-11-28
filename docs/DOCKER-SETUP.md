# הכנת Docker — הושלמה ואומתה

## המצב המאומת

Windows 11 Home, Hypervisor פעיל. WSL 3.0.5.0 הותקן דרך winget בתהליך מנהל. Virtual Machine Platform הופעל, והמשתמשת אתחלה את Windows. Docker Desktop 4.99.0 הותקן למשתמש באמצעות מתקין רשמי שאומת ב־SHA-256 ובחתימת Docker Inc. CLI 29.9.3 ו־Compose 5.7.0 אומתו.

לאחר האתחול זוהה רישום התקנת Docker חסר ב־Windows. הרצה חוזרת של המתקין הרשמי החזירה קוד 0 ויצרה את רישום ההתקנה. המנוע עלה בהצלחה, ו־`docker run --rm hello-world` הוריד והריץ קונטיינר והחזיר `Hello from Docker!`. אין צורך בשינוי BIOS. לוגים ותוצאות נשמרו ב־`.tools`, שאינה נכללת ב־Git. מתקין MSI חלופי של WSL הורד ואומת אך לא הופעל, כי ההתקנה המקורית הצליחה.

## אימות חוזר בעת הצורך

להפעיל Docker Desktop ולהריץ מתיקיית הפרויקט:

```powershell
.\scripts\check-environment.ps1 -RunContainerTest
```

הבדיקה הורצה בהצלחה לאחר האתחול: כל שמונה הבדיקות PASS וקוד יציאה 0. אין צורך ליצור חשבון Docker לצורך הפרויקט. הסקריפט מוצא את Docker גם אם חלון הטרמינל טרם קיבל PATH מעודכן, ובודק גם Git, Java, Node, npm ו־WSL.

## תנאי סיום

יש לקבל הצלחה בכל שלוש הפקודות, כולל צד השרת של Docker:

```powershell
docker version
docker compose version
docker run --rm hello-world
```

כל תנאי הסיום עברו. מוכנות Docker ומשימה 1 מסומנות כמושלמות ב־README, DAY-01 ו־ROADMAP. התקנת CLI לבדה אינה תחליף לבדיקת המנוע והרצת קונטיינר.

מקור רשמי: https://docs.docker.com/desktop/setup/install/windows-install/
