import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { callGroq, getAIProvider, getGroqKey, setGroqKey, GROQ_VISION_MODEL } from '../utils/groq';
import { callCustomProvider, clearCustomProviderKey, getCustomProvider, saveCustomProvider, customServerUrl, pagesMode, ofmPreset } from '../utils/customProvider';

export function AIProviderSettings() {
  const [provider, setProvider] = useState(getAIProvider);
  const [key, setKey] = useState(getGroqKey);
  const [custom, setCustom] = useState(getCustomProvider);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    if (pagesMode && (provider !== 'custom' || (custom.baseUrl && !custom.useServer))) return;
    void fetch(`${customServerUrl}/config`, { signal: controller.signal, credentials: 'omit', redirect: 'error' }).then(async response => {
      if (!response.ok || !(response.headers.get('content-type') || '').includes('application/json')) return;
      const data = await response.json();
      if (!data.configured || controller.signal.aborted) return;
      const current = getCustomProvider();
      if (current.baseUrl && !current.useServer) return;
      const config = { baseUrl: data.baseUrl, model: data.model, apiKey: '', useServer: true };
      saveCustomProvider(config); setCustom(config);
      if (!current.baseUrl || !localStorage.getItem('pasokhbarg_ai_provider')) {
        localStorage.setItem('pasokhbarg_ai_provider', 'custom'); setProvider('custom');
      }
    }).catch(() => {});
    return () => controller.abort();
  }, [provider, custom.useServer]);
  return <section className="bg-white rounded-2xl border border-indigo-100/80 p-6 space-y-4" aria-labelledby="ai-provider-heading">
    <h2 id="ai-provider-heading" className="font-bold flex items-center gap-2"><Sparkles size={20} />سرویس پردازش تصویر و پاسخنامه</h2>
    <label className="field-label">ارائه‌دهنده<select value={provider} onChange={e => {
      const value = e.target.value as ReturnType<typeof getAIProvider>;
      localStorage.setItem('pasokhbarg_ai_provider', value); setProvider(value); setMessage('');
    }} disabled={busy}><option value="gemini">Google Gemini</option><option value="groq">Groq — مدل تصویری با پلن رایگان</option><option value="custom">سرویس سفارشی — سازگار با OpenAI</option></select></label>
    {provider === 'custom' && <>
      {!custom.useServer && <button type="button" disabled={busy} className="px-4 py-3 rounded-2xl bg-slate-100 text-slate-800" onClick={() => {
        setCustom({ ...ofmPreset, apiKey: '', useServer: pagesMode });
        if (pagesMode) { setFailed(false); setMessage('برای بررسی اتصال خصوصی، ذخیره و تست اتصال را بزن.'); return; }
        setFailed(false); setMessage('آدرس و مدل OUR FREE MODEL آماده شد. کلید برنامه را وارد کن و تست اتصال بزن. برنامه باید روی همین دستگاه باز باشد؛ اجازهٔ شبکهٔ محلی مرورگر و CORS سرویس هم لازم است.');
      }}>تنظیم OUR FREE MODEL روی همین دستگاه</button>}
      {custom.useServer && <p role="status" className="text-sm text-emerald-800 leading-7">اتصال خصوصی این دستگاه انتخاب شده است؛ نیازی به وارد کردن کلید در مرورگر نیست.</p>}
      {pagesMode && custom.useServer && <button type="button" disabled={busy} className="px-4 py-3 rounded-2xl bg-slate-100" onClick={() => { setCustom({ ...custom, useServer: false }); setMessage(''); }}>تنظیم دستی سرویس دیگر</button>}
      <p className="text-sm text-slate-700 leading-7">مدل بینایی دلخواهت را برای تشخیص محدودهٔ سؤال و استخراج پاسخنامه وصل کن. برش نهایی روی دستگاه انجام می‌شود؛ تصویر و متن انتخابی مستقیماً به آدرس زیر ارسال می‌شوند. فقط آدرس سرویس مورد اعتمادت را وارد کن.</p>
      <fieldset disabled={busy} className="space-y-4">
        <label className="field-label">آدرس پایهٔ API یا آدرس کامل Chat Completions<input disabled={custom.useServer} type="url" dir="ltr" autoComplete="off" spellCheck={false} placeholder="https://api.example.com/v1" value={custom.baseUrl} onChange={e => { setCustom({ ...custom, baseUrl: e.target.value }); setMessage(''); }} /></label>
        <label className="field-label">نام دقیق مدل بینایی<input disabled={custom.useServer} dir="ltr" autoComplete="off" spellCheck={false} placeholder="provider/vision-model" value={custom.model} onChange={e => { setCustom({ ...custom, model: e.target.value }); setMessage(''); }} /></label>
        {!custom.useServer && <label className="field-label">کلید API سرویس سفارشی<input type="password" dir="ltr" autoComplete="off" spellCheck={false} placeholder="sk-…" value={custom.apiKey} onChange={e => { setCustom({ ...custom, apiKey: e.target.value }); setMessage(''); }} /></label>}
        <p className="text-xs text-slate-600 leading-6">{custom.useServer ? 'کلید در فایل خصوصی .env می‌ماند. برنامهٔ OUR FREE MODEL و سرور محلی پاسخنامه باید باز باشند. برای اتصال از گیت‌هاب، start-pages.cmd را اجرا کن و اگر مرورگر پرسید، اجازهٔ دسترسی به شبکهٔ محلی بده.' : 'آدرس باید مسیر نسخهٔ سرویس (مثل /v1) را هم داشته باشد. کلید فقط تا پایان نشست همین تب نگهداری می‌شود؛ آدرس و مدل روی این مرورگر می‌مانند. کلید خالی برای سرویس محلی بدون احراز هویت مجاز است. سرویس باید CORS و قالب OpenAI Chat Completions را پشتیبانی کند؛ برای اجرای محلی می‌توانی از http://localhost استفاده کنی.'}</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="px-4 py-3 rounded-2xl bg-violet-600 text-white font-bold disabled:opacity-60" onClick={() => {
            try { saveCustomProvider(custom); setFailed(false); setMessage('تنظیمات سرویس سفارشی ذخیره شد.'); }
            catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : 'ذخیره ناموفق بود.'); }
          }}>ذخیره تنظیمات</button>
          <button type="button" className="px-4 py-3 rounded-2xl bg-slate-100" onClick={async () => {
            setBusy(true); setFailed(false); setMessage('در حال تست اتصال…');
            try {
              saveCustomProvider(custom);
              const result = await callCustomProvider('test', {}, custom);
              if (result.ok !== true) throw new Error('پاسخ تست معتبر نبود.');
              setMessage('تنظیمات ذخیره شد و اتصال برقرار است. این تست متنی است؛ دقت برش را با یک صفحهٔ نمونه بررسی کن.');
            } catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : 'تست اتصال ناموفق بود.'); }
            finally { setBusy(false); }
          }}>{busy ? 'در حال بررسی…' : 'ذخیره و تست اتصال'}</button>
          {!custom.useServer && <button type="button" className="px-4 py-3 rounded-2xl bg-slate-100" onClick={() => { clearCustomProviderKey(); setCustom({ ...custom, apiKey: '' }); setFailed(false); setMessage('کلید سرویس سفارشی از این تب حذف شد.'); }}>حذف کلید تب</button>}
        </div>
      </fieldset>
      <p className="text-xs text-slate-600 leading-6">پس از ویرایش، تنظیمات را ذخیره کن. انتخاب مدل Gemini در سایر بخش‌ها روی این سرویس اثری ندارد. نتیجهٔ برش را بازبینی کن؛ مدل متنی برای تشخیص تصویر کافی نیست.</p>
      {message && <p role="status" className={failed ? 'text-sm text-rose-700' : 'text-sm text-emerald-800'}>{message}</p>}
    </>}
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
