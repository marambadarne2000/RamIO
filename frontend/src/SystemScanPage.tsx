import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiError, mutateWebsite, useResource } from './api'
import { Button, PageHeading } from './components'
import { t } from './i18n'
import type { Website } from './types'

export function SystemScanPage(){
  const [url,setUrl]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[created,setCreated]=useState<number|null>(null)
  const navigate=useNavigate()
  const active=useResource<{running:boolean}>('/api/audits/active',true)
  useEffect(()=>{const timer=window.setInterval(active.reload,3000);return()=>clearInterval(timer)},[active.reload])
  async function start(event:FormEvent){
    event.preventDefault();if(busy)return;setError('');setCreated(null);setBusy(true)
    try{
      let target:URL
      try{target=new URL(url.trim());if(!['http:','https:'].includes(target.protocol)||target.username||target.password||target.hash)throw Error()}catch{setError('הזיני כתובת HTTP או HTTPS מלאה, ללא פרטי התחברות או סיומת עוגן.');return}
      const response=await fetch('/api/websites',{signal:AbortSignal.timeout(12000)})
      if(!response.ok)throw new ApiError(response.status)
      const existing=await response.json() as Website[]
      let website=existing.find(site=>new URL(site.url).href===target.href)
      if(!website){
        try{website=(await mutateWebsite<Website>('/api/websites','POST',{name:target.hostname.slice(0,120),url:target.href}))!}
        catch(failure){
          if(failure instanceof ApiError&&failure.code==='DUPLICATE_URL'){
            const fresh=await fetch('/api/websites',{signal:AbortSignal.timeout(12000)});if(!fresh.ok)throw failure
            website=((await fresh.json()) as Website[]).find(site=>new URL(site.url).href===target.href)
          }else throw failure
        }
      }
      if(!website)throw new ApiError(0)
      setCreated(website.id)
      const job=await mutateWebsite<{id:number}>(`/api/websites/${website.id}/audit/browser`,'POST')
      navigate(`/websites/${website.id}/diagnostics?scan=${job!.id}`)
    }catch(failure){
      setError(failure instanceof ApiError&&failure.code==='WEBSITE_LIMIT'?'הגעת למגבלת 10 מערכות שמורות. הסירי מערכת לפני הוספת מערכת חדשה.':failure instanceof ApiError&&failure.status===503?'הסריקה לא אושרה כרגע. ייתכן שתהליך אחר פועל; בדקי את הדשבורד לפני ניסיון נוסף.':failure instanceof ApiError&&failure.status===400?'הכתובת אינה נתמכת. יש להשתמש בדומיין ציבורי תקין ובפורט HTTP או HTTPS רגיל.':'לא התקבל אישור להפעלת הסריקה. בדקי חיבור והיסטוריית סריקות לפני ניסיון נוסף.')
      active.reload()
    }finally{setBusy(false)}
  }
  return <><PageHeading eyebrow="RamI/O" title={t('בדיקת מערכת מקישור')} description={t('מכניסים קישור, מגלים מסכים ופעולות ומבצעים בדיקות ממשק עם ראיות ותוכנית בדיקה.')} />
    <section className="panel new-system-scan"><form onSubmit={start} aria-busy={busy}><label htmlFor="system-url">{t('כתובת המערכת לבדיקה')}</label><input id="system-url" name="url" type="url" dir="ltr" inputMode="url" autoComplete="url" value={url} onChange={event=>setUrl(event.target.value)} placeholder="https://example.com" maxLength={2048} required disabled={busy}/><p>{t('הסריקה פועלת בדפדפן מבודד. פעולות כתיבה והתחברות אינן מתבצעות ללא תרחיש מורשה.')}</p><Button type="submit" variant="primary" disabled={busy||!!active.data?.running}>{t(busy?'מכינים סריקה…':'גילוי המערכת והתחלת בדיקה')}</Button>{active.data?.running&&<p className="scan-busy">{t('סריקה אחרת פועלת כעת. המתיני לסיומה ואז הפעילי סריקה נוספת.')}</p>}{error&&<p className="form-error" role="alert">{t(error)}</p>}{created&&error&&<Link className="solution-link" to={`/websites/${created}/diagnostics`}>{t('פתיחת דשבורד המערכת')}</Link>}</form></section>
    <section className="panel scan-explanation"><h2>{t('מה תקבלי בדוח')}</h2><ul>{['מפת המסכים שנמצאו וצילום של כל מסך שנבדק.','תוכנית בדיקה עם הפעולה, המיקום, הציפייה והתוצאה בפועל.','בדיקות ניווט, תפריטים, לשוניות, תצוגת נייד ואילוצי שדות מוצהרים.','תקלות עם ראיות, פעולות שלא בוצעו והסיבה לכך, והיסטוריה שנשמרת.'].map(text=><li key={text}>{t(text)}</li>)}</ul><p>{t('אין להסיק מהסריקה תקינות עסקית מלאה. אזורים סגורים או פעולות ללא תוצאה צפויה מסומנים במפורש.')}</p></section>
  </>
}
