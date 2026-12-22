import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { callGroq, getAIProvider, getGroqKey, setGroqKey, GROQ_VISION_MODEL } from '../utils/groq';

export function AIProviderSettings() {
  const [provider, setProvider] = useState(getAIProvider);
  const [key, setKey] = useState(getGroqKey);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  return <section className="bg-white rounded-2xl border border-indigo-100/80 p-6 space-y-4" aria-labelledby="ai-provider-heading">
    <h2 id="ai-provider-heading" className="font-bold flex items-center gap-2"><Sparkles size={20} />سرویس پردازش تصویر و پاسخنامه</h2>
    <label className="field-label">ارائه‌دهنده<select value={provider} onChange={e => {
      const value = e.target.value as 'gemini' | 'groq';
      localStorage.setItem('pasokhbarg_ai_provider', value); setProvider(value); setMessage('');
    }}><option value="gemini">Google Gemini</option><option value="groq">Groq — مدل تصویری با پلن رایگان</option></select></label>
    {provider === 'groq' && <>
      <div className="p-4 rounded-2xl bg-sky-50 text-sm leading-7"><strong dir="ltr">{GROQ_VISION_MODEL}</strong><p>تشخیص محدودهٔ سؤال، خواندن تصویر و استخراج کلید. خود برش روی دستگاه انجام می‌شود؛ صفحات انتخابی برای تشخیص به Groq ارسال می‌شوند. نتیجهٔ هوش مصنوعی را پیش از شروع آزمون بازبینی کن.</p></div>
      <label className="field-label">کلید شخصی Groq<input type="password" autoComplete="off" spellCheck={false} dir="ltr" placeholder="gsk_…" value={key} onChange={e => { setKey(e.target.value); setMessage(''); }} /></label>
      <p className="text-xs text-slate-600 leading-6">کلید پس از ذخیره فقط در حافظهٔ همین تب (sessionStorage) می‌ماند و داخل نسخهٔ پشتیبان نیست. برای سرور محلی می‌توانی GROQ_API_KEY را در .env تنظیم کنی. در نسخهٔ استاتیک، درخواست با کلید شخصی مستقیماً به Groq می‌رود؛ روی دستگاه مشترک کلیدت را وارد نکن.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy} className="px-4 py-3 rounded-2xl bg-violet-600 text-white font-bold disabled:opacity-60" onClick={async () => {
          setGroqKey(key); setBusy(true); setFailed(false); setMessage('در حال تست اتصال…');
          try { const result = await callGroq('test', {}); if (result.ok !== true) throw new Error('پاسخ تست معتبر نبود.'); setMessage('کلید ذخیره شد و اتصال Groq برقرار است.'); }
          catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : 'تست اتصال ناموفق بود.'); }
          finally { setBusy(false); }
        }}>{busy ? 'در حال بررسی…' : 'ذخیره و تست Groq'}</button>
        <button type="button" className="px-4 py-3 rounded-2xl bg-slate-100" onClick={() => { setGroqKey(''); setKey(''); setFailed(false); setMessage('کلید این تب حذف شد؛ کلید سرور، اگر تنظیم شده، همچنان فعال است.'); }}>حذف کلید تب</button>
      </div>
      {message && <p role="status" className={failed ? 'text-sm text-rose-700' : 'text-sm text-emerald-800'}>{message}</p>}
      <p className="text-xs text-slate-600 leading-6">پلن رایگان فعلی محدودیت درخواست و توکن دارد (حداکثر ۳ تصویر در هر درخواست). رایگان‌ماندن یا دسترسی همیشگی تضمین‌شده نیست. <a className="underline text-violet-800" href="https://console.groq.com/keys" target="_blank" rel="noreferrer">ساخت کلید</a> · <a className="underline text-violet-800" href="https://console.groq.com/docs/rate-limits" target="_blank" rel="noreferrer">سهمیه‌های فعلی</a></p>
    </>}
  </section>;
}
