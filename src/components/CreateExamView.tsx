import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  ArrowRight,
  Sparkles,
  FileText,
  Scissors,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Plus,
  Trash2,
  Wand2,
  Save,
  FolderOpen,
  KeyRound,
  Wifi,
} from 'lucide-react';
import {
  DifficultyLevel,
  OptionChoice,
  BoundingBoxQuestion,
  SavedAnswerKeyTemplate,
  ExamSection,
} from '../types/exam';
import {
  toFarsiDigits,
  parseFarsiInt,
  parseAnswerKeyFromTextLocal,
  getOptionLabel,
} from '../utils/farsi';
import {
  renderPdfFileToImages,
  loadImageFileToRenderedPage,
  extractAnswerKeyWithAI,
  detectQuestionsOnPageWithAI,
  detectQuestionBandsVisualFallback,
  cropImageFromBoundingBox,
  generateSampleTestSheetPage,
  RenderedPageImage,
  fetchAIStatus,
  saveGeminiApiKey,
  testGeminiConnection,
  getStoredGeminiApiKey,
} from '../utils/pdfAndVision';
import { PdfPagePicker } from './PdfPagePicker';
import { estimateDifficultyScore, levelFromScore } from '../utils/examDifficulty';
import { ExamSectionsEditor, newSection, SUBJECTS } from './ExamSectionsEditor';
import { AIProviderSettings } from './AIProviderSettings';
import { getAIProvider } from '../utils/groq';
import { validateSections } from '../utils/examSections';
import { CropEditor } from './CropEditor';
import { moveBox, setBound, reviewBoxes, type Bounds } from '../utils/questionLayout';
import { analyzeQuestionDifficulty } from '../utils/analyzeDifficulty';
import type { QuestionDifficulty } from '../utils/difficultyRubric';

interface CreateExamViewProps {
  initialFocusMode?: 'form' | 'ai_key' | 'ai_slicer';
  optionLabelStyle: 'numeric' | 'alphabetic';
  defaultNegativeMarking: boolean;
  defaultShowScoreImmediately: boolean;
  savedAnswerKeys: SavedAnswerKeyTemplate[];
  onSaveAnswerKeyTemplate: (template: Omit<SavedAnswerKeyTemplate, 'id' | 'createdAt'>) => void;
  onCreateExam: (config: {
    title: string;
    subject: string;
    sections?: ExamSection[];
    topic: string;
    questionCount: number;
    durationMinutes: number;
    difficulty: DifficultyLevel;
    difficultyScore?: number;
    difficultyAnalysis?: QuestionDifficulty[];
    difficultyAuto?: boolean;
    hasNegativeMarking: boolean;
    showScoreImmediately: boolean;
    answerKey: Record<number, OptionChoice>;
    explanations: Record<number, string>;
    croppedImagesByQuestion: Record<number, string>;
  }) => void;
  onCancel: () => void;
}

export const CreateExamView: React.FC<CreateExamViewProps> = ({
  initialFocusMode = 'form',
  optionLabelStyle,
  defaultNegativeMarking,
  defaultShowScoreImmediately,
  savedAnswerKeys,
  onSaveAnswerKeyTemplate,
  onCreateExam,
  onCancel,
}) => {
  // فرم مشخصات آزمون
  const [title, setTitle] = useState<string>('');
  const [sections, setSections] = useState<ExamSection[]>(() => [newSection()]);
  const subject = sections.map(s => s.subject.trim()).join(' + ');
  const topic = sections.map(s => s.topic.trim()).filter(Boolean).join(' / ');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('متوسط');
  const [isAutoDifficulty, setIsAutoDifficulty] = useState<boolean>(true);
  const [hasNegativeMarking, setHasNegativeMarking] = useState<boolean>(defaultNegativeMarking);
  const [showScoreImmediately, setShowScoreImmediately] = useState<boolean>(
    defaultShowScoreImmediately
  );
  const [formError, setFormError] = useState<string | null>(null);

  // پنل سمت چپ: تب بین «استخراج پاسخنامه» و «برش هوشمند سوالات PDF/تصویر»
  const [studioMode, setStudioMode] = useState<'answer_key' | 'question_slicer'>(
    initialFocusMode === 'ai_slicer' ? 'question_slicer' : 'answer_key'
  );

  // استخراج کلید پاسخنامه
  const [keySourceTab, setKeySourceTab] = useState<'file' | 'image' | 'text'>('file');
  const [rawKeyText, setRawKeyText] = useState<string>('');
  const [answerKey, setAnswerKey] = useState<Record<number, OptionChoice>>({});
  const [explanations, setExplanations] = useState<Record<number, string>>({});
  const [isExtractingKey, setIsExtractingKey] = useState<boolean>(false);
  const [keyStatusMessage, setKeyStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [showManualKeyGrid, setShowManualKeyGrid] = useState<boolean>(false);

  // پیش‌نمایش PDF و انتخاب محدوده صفحه برای استخراج پاسخنامه و برش سوالات
  const [keyPdfFile, setKeyPdfFile] = useState<File | null>(null);
  const [keySelectedPages, setKeySelectedPages] = useState<number[]>([]);
  const [keyIncludeExplanations, setKeyIncludeExplanations] = useState<boolean>(false);
  const [slicerPdfFile, setSlicerPdfFile] = useState<File | null>(null);
  const [slicerSelectedPages, setSlicerSelectedPages] = useState<number[]>([]);
  const [isPreparingKey, setIsPreparingKey] = useState<boolean>(false);

  // برش هوشمند سوالات با بینایی ماشین
  const [renderedPages, setRenderedPages] = useState<RenderedPageImage[]>([]);
  const [detectedBoxes, setDetectedBoxes] = useState<BoundingBoxQuestion[]>([]);
  const [isSlicingQuestions, setIsSlicingQuestions] = useState<boolean>(false);
  const [slicerStatus, setSlicerStatus] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);
  const [fallbackPageIndices, setFallbackPageIndices] = useState<number[]>([]);
  const [manualPageIndex, setManualPageIndex] = useState(0);
  const [cropHistory, setCropHistory] = useState<BoundingBoxQuestion[][]>([]);
  const originalBoxes = useRef(new Map<string, Bounds>());
  const [difficultyAnalysis, setDifficultyAnalysis] = useState<{ fingerprint: string; questions: QuestionDifficulty[] } | null>(null);
  const [isAnalyzingDifficulty, setIsAnalyzingDifficulty] = useState(false);
  const [difficultyMessage, setDifficultyMessage] = useState('');
  const sourceIdentity = useRef({ pages: renderedPages, version: 0 });
  if (sourceIdentity.current.pages !== renderedPages) sourceIdentity.current = { pages: renderedPages, version: sourceIdentity.current.version + 1 };
  const cropFingerprint = JSON.stringify([sourceIdentity.current.version, detectedBoxes.map(b => [b.id, b.pageIndex, b.questionNumber, b.xmin, b.ymin, b.xmax, b.ymax])]);
  const currentFingerprint = useRef(cropFingerprint); currentFingerprint.current = cropFingerprint;
  const cropWarnings = useMemo(() => reviewBoxes(detectedBoxes), [detectedBoxes]);

  // Crop edits are synchronous. Only attach an asynchronous image if its bounds are still current.
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const pending = detectedBoxes.filter(b => !b.croppedDataUrl);
      const updates = await Promise.all(pending.map(async box => {
        const page = renderedPages[box.pageIndex];
        if (!page) return null;
        try { return { box, image: await cropImageFromBoundingBox(page.dataUrl, box) }; }
        catch { return null; }
      }));
      if (cancelled || !updates.some(Boolean)) return;
      setDetectedBoxes(previous => previous.map(box => {
        const update = updates.find(u => u?.box === box);
        return update ? { ...box, croppedDataUrl: update.image } : box;
      }));
    }, 120);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [detectedBoxes, renderedPages]);

  // وضعیت کلید Gemini API برای نمایش راهنمای سریع در صورت نبود کلید
  const [hasAnyAIKey, setHasAnyAIKey] = useState<boolean>(() => Boolean(getStoredGeminiApiKey()));
  const [inlineApiKey, setInlineApiKey] = useState<string>('');
  const [isTestingInlineKey, setIsTestingInlineKey] = useState<boolean>(false);
  const [inlineKeyMsg, setInlineKeyMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    fetchAIStatus().then((st) => {
      setHasAnyAIKey(st.hasServerKey || st.hasBrowserKey);
    });
  }, []);

  const handleQuickSaveAndTestKey = async () => {
    const trimmed = inlineApiKey.trim();
    if (!trimmed) {
      setInlineKeyMsg({ type: 'error', text: 'لطفاً کلید Gemini API خود را وارد کنید.' });
      return;
    }
    setIsTestingInlineKey(true);
    setInlineKeyMsg(null);
    try {
      await saveGeminiApiKey(trimmed, true);
      const testRes = await testGeminiConnection(trimmed);
      if (testRes.success) {
        setHasAnyAIKey(true);
        setInlineKeyMsg({
          type: 'success',
          text: `متصل شد (${testRes.model} · ${toFarsiDigits(testRes.latencyMs ?? 0)} میلی‌ثانیه)`,
        });
      } else {
        setInlineKeyMsg({
          type: 'error',
          text: testRes.error || 'کلید معتبر نیست یا اتصال برقرار نشد.',
        });
      }
    } catch (err: unknown) {
      setInlineKeyMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'خطا در تست اتصال کلید',
      });
    } finally {
      setIsTestingInlineKey(false);
    }
  };

  const keyFileInputRef = useRef<HTMLInputElement>(null);
  const keyImageInputRef = useRef<HTMLInputElement>(null);
  const slicerFileInputRef = useRef<HTMLInputElement>(null);

  const questionCount = sections.reduce((n, s) => n + s.questionCount, 0);
  const durationMinutes = sections.reduce((n, s) => n + s.durationMinutes, 0);
  // Never redistribute a multi-subject paper silently when importing keys or images.
  const setQuestionCountStr = (value: string) => {
    const count = parseFarsiInt(value, 20);
    setSections(previous => previous.length === 1 ? [{ ...previous[0], questionCount: Math.min(200, Math.max(1, count)) }] : previous);
  };

  // No timer/count-based guess: missing content analysis stays explicitly unknown.
  const difficultyEstimate = useMemo(() => {
    const questions = difficultyAnalysis?.fingerprint === cropFingerprint ? difficultyAnalysis.questions : [];
    const score = estimateDifficultyScore(questions);
    const complete = questions.length === questionCount && Array.from({ length: questionCount }, (_, i) => i + 1).every(n => questions.some(q => q.questionNumber === n));
    return { score, level: score === undefined ? undefined : levelFromScore(score), questions, complete };
  }, [difficultyAnalysis, cropFingerprint, questionCount]);

  const handleAnalyzeDifficulty = async () => {
    const ready = detectedBoxes.filter(b => b.croppedDataUrl);
    if (!ready.length || ready.length !== detectedBoxes.length) { setDifficultyMessage('ابتدا سؤال‌ها را بارگذاری و برش‌ها را بازبینی کن.'); return; }
    if (new Set(ready.map(b => b.questionNumber)).size !== ready.length) { setDifficultyMessage('شماره‌های تکراری را اصلاح کن.'); return; }
    const fingerprint = cropFingerprint;
    setIsAnalyzingDifficulty(true); setDifficultyMessage('در حال بررسی نوع سؤال، استدلال، ترکیب مفاهیم، محاسبات و دام گزینه‌ها...');
    try {
      const previous = difficultyEstimate.complete ? [] : difficultyEstimate.questions;
      const done = new Set(previous.map(q => q.questionNumber));
      const pending = ready.filter(b => !done.has(b.questionNumber));
      const merge = (items: QuestionDifficulty[]) => [...previous, ...items].sort((a, b) => a.questionNumber - b.questionNumber);
      const questions = merge(await analyzeQuestionDifficulty(pending, partial => {
        if (currentFingerprint.current !== fingerprint) throw new Error('کادرها تغییر کردند؛ تحلیل را دوباره اجرا کن.');
        setDifficultyAnalysis({ fingerprint, questions: merge(partial) });
        setDifficultyMessage(`تحلیل ${toFarsiDigits(previous.length + partial.length)} از ${toFarsiDigits(ready.length)} سؤال`);
      }));
      if (currentFingerprint.current !== fingerprint) { setDifficultyMessage('کادرها حین تحلیل تغییر کردند؛ تحلیل را دوباره اجرا کن.'); return; }
      setDifficultyAnalysis({ fingerprint, questions });
      setDifficultyMessage(`${toFarsiDigits(questions.length)} از ${toFarsiDigits(ready.length)} سؤال قابل تحلیل بود. این ارزیابی مدل است، نه سختی قطعی یا آماری.`);
    } catch (err) { setDifficultyMessage(err instanceof Error ? err.message : 'تحلیل سختی ناموفق بود.'); }
    finally { setIsAnalyzingDifficulty(false); }
  };

  // اعمال نتیجه استخراج کلید روی فرم
  const applyExtractedKey = (
    result: { answers: Record<number, OptionChoice>; explanations: Record<number, string> },
    sourceLabel: string
  ) => {
    const count = Object.keys(result.answers).length;
    if (count === 0) {
      setKeyStatusMessage({
        type: 'error',
        text: 'کلیدی در این محتوا یافت نشد. می‌توانید از تب «از متن» یا جدول دستی استفاده کنید.',
      });
      return;
    }
    setAnswerKey((prev) => ({ ...prev, ...result.answers }));
    setExplanations((prev) => ({ ...prev, ...result.explanations }));
    if (count > questionCount && sections.length === 1) {
      setQuestionCountStr(toFarsiDigits(count));
    }
    setShowManualKeyGrid(true);
    setKeyStatusMessage({
      type: 'success',
      text: `کلید ${toFarsiDigits(count)} سوال ${sourceLabel} استخراج شد.`,
    });
  };

  // پردازش آپلود فایل PDF یا تصویر برای استخراج کلید پاسخنامه
  const handleKeyFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setKeyStatusMessage(null);

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      // برای PDF ابتدا پیش‌نمایش صفحات نمایش داده می‌شود تا کاربر محدوده درس را انتخاب کند
      setKeyPdfFile(file);
      setKeySelectedPages([]);
      setKeyStatusMessage({
        type: 'info',
        text: 'پیش‌نمایش صفحات آماده می‌شود. محدوده صفحات همان درس را انتخاب کنید و سپس دکمه «استخراج کلید» را بزنید.',
      });
      e.target.value = '';
      return;
    }

    setIsExtractingKey(true);
    setKeyStatusMessage({
      type: 'info',
      text: `در حال پردازش تصویر «${file.name}» و استخراج کلید با هوش مصنوعی...`,
    });

    try {
      const page = await loadImageFileToRenderedPage(file, 1);
      const result = await extractAnswerKeyWithAI({
        imagesBase64: [{ mimeType: 'image/jpeg', data: page.dataUrl }],
        expectedCount: questionCount,
        includeExplanations: keyIncludeExplanations,
      });
      applyExtractedKey(result, 'با هوش مصنوعی از تصویر');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'خطا در استخراج پاسخنامه';
      setKeyStatusMessage({ type: 'error', text: msg });
    } finally {
      setIsExtractingKey(false);
      e.target.value = '';
    }
  };

  // استخراج کلید فقط از محدوده صفحات انتخاب‌شده (صرفه‌جویی در توکن)
  const handleExtractKeyFromSelectedPages = async () => {
    if (!keyPdfFile) return;
    if (keySelectedPages.length === 0) {
      setKeyStatusMessage({ type: 'error', text: 'حداقل یک صفحه از PDF را انتخاب کنید.' });
      return;
    }

    setIsPreparingKey(true);
    setIsExtractingKey(true);
    setKeyStatusMessage({
      type: 'info',
      text: `در حال رندر ${toFarsiDigits(keySelectedPages.length)} صفحه انتخاب‌شده و استخراج کلید...`,
    });

    try {
      const pages = await renderPdfFileToImages(
        keyPdfFile,
        keySelectedPages.length,
        1.45,
        keySelectedPages
      );
      if (pages.length === 0) {
        throw new Error('صفحه‌های انتخاب‌شده قابل خواندن نبودند.');
      }
      const result = await extractAnswerKeyWithAI({
        imagesBase64: pages.map((p) => ({ mimeType: 'image/jpeg', data: p.dataUrl })),
        expectedCount: questionCount,
        includeExplanations: keyIncludeExplanations,
      });
      applyExtractedKey(result, 'از محدوده صفحات انتخاب‌شده');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'خطا در استخراج پاسخنامه';
      setKeyStatusMessage({ type: 'error', text: msg });
    } finally {
      setIsPreparingKey(false);
      setIsExtractingKey(false);
    }
  };

  // استخراج کلید از متن تایپ‌شده (هم پارسر آنی محلی و هم هوش مصنوعی برای متن‌های تشریحی پیچیده)
  const handleExtractKeyFromText = async (useAI: boolean) => {
    if (!rawKeyText.trim()) {
      setKeyStatusMessage({ type: 'error', text: 'لطفاً ابتدا متن کلید یا پاسخنامه را وارد کنید.' });
      return;
    }

    const localParsed = parseAnswerKeyFromTextLocal(rawKeyText, 200);
    const localCount = Object.keys(localParsed).length;

    if (!useAI && localCount > 0) {
      setAnswerKey((prev) => ({ ...prev, ...localParsed }));
      setShowManualKeyGrid(true);
      setKeyStatusMessage({
        type: 'success',
        text: `${toFarsiDigits(localCount)} کلید به صورت آنی از متن استخراج و ثبت شد.`,
      });
      return;
    }

    setIsExtractingKey(true);
    setKeyStatusMessage({
      type: 'info',
      text: 'در حال تحلیل متن پاسخنامه با هوش مصنوعی...',
    });

    try {
      const aiResult = await extractAnswerKeyWithAI({
        textInput: rawKeyText,
        expectedCount: questionCount,
        includeExplanations: keyIncludeExplanations,
      });
      const aiCount = Object.keys(aiResult.answers).length;
      if (aiCount > 0) {
        setAnswerKey((prev) => ({ ...prev, ...aiResult.answers }));
        setExplanations((prev) => ({ ...prev, ...aiResult.explanations }));
        setShowManualKeyGrid(true);
        setKeyStatusMessage({
          type: 'success',
          text: `کلید ${toFarsiDigits(aiCount)} سوال با هوش مصنوعی از متن استخراج شد.`,
        });
      } else if (localCount > 0) {
        setAnswerKey((prev) => ({ ...prev, ...localParsed }));
        setShowManualKeyGrid(true);
        setKeyStatusMessage({
          type: 'success',
          text: `${toFarsiDigits(localCount)} کلید از متن استخراج شد.`,
        });
      } else {
        setKeyStatusMessage({
          type: 'error',
          text: 'پاسخی در متن پیدا نشد. فرمت پیشنهادی: ۱-۳، ۲-۱، ۳-۴',
        });
      }
    } catch {
      if (localCount > 0) {
        setAnswerKey((prev) => ({ ...prev, ...localParsed }));
        setShowManualKeyGrid(true);
        setKeyStatusMessage({
          type: 'success',
          text: `${toFarsiDigits(localCount)} کلید توسط مفسر داخلی استخراج شد.`,
        });
      } else {
        setKeyStatusMessage({
          type: 'error',
          text: 'خطا در تحلیل متن. لطفاً کلیدها را با فرمت ۱-۳، ۲-۱ وارد کنید.',
        });
      }
    } finally {
      setIsExtractingKey(false);
    }
  };

  // تشخیص و برش سوالات روی صفحات رندرشده (مشترک بین آپلود مستقیم و محدوده انتخاب‌شده)
  const runQuestionSlicing = async (allPages: RenderedPageImage[]) => {
    setCropHistory([]); originalBoxes.current.clear(); setManualPageIndex(0);
    setRenderedPages(allPages);
    const allBoxes: BoundingBoxQuestion[] = [];
    const usedNumbers = new Set<number>();
    let nextQNum = 1;
    let fallbackPagesCount = 0;
    let lastFallbackError: string | undefined;
    let lastModelUsed: string | undefined;
    let anyEscalated = false;
    const failedIndices: number[] = [];

    for (let pIdx = 0; pIdx < allPages.length; pIdx++) {
      const { boxes, usedFallback, errorReason, modelUsed, escalated } =
        await detectQuestionsOnPageWithAI(allPages[pIdx], pIdx, nextQNum);

      if (usedFallback) {
        fallbackPagesCount++;
        failedIndices.push(pIdx);
        if (errorReason) lastFallbackError = errorReason;
      }
      if (modelUsed) lastModelUsed = modelUsed;
      if (escalated) anyEscalated = true;

      for (const b of boxes) {
        // حفظ شماره سوال واقعی تشخیص‌داده‌شده توسط AI در صورت معتبر و یکتا بودن
        let assignedNum = b.questionNumber;
        if (!assignedNum || assignedNum < 1) {
          while (usedNumbers.has(nextQNum)) nextQNum++;
          assignedNum = nextQNum;
        }
        usedNumbers.add(assignedNum);
        nextQNum = Math.max(nextQNum, assignedNum + 1);
        allBoxes.push({ ...b, questionNumber: assignedNum });
      }
    }

    setFallbackPageIndices(failedIndices);
    setDetectedBoxes(allBoxes);
    if (allBoxes.length > 0) {
      setSelectedBoxId(allBoxes[0].id);
      setQuestionCountStr(toFarsiDigits(Math.max(questionCount, allBoxes.length)));
      if (fallbackPagesCount > 0) {
        setSlicerStatus({
          type: 'error',
          text: `هشدار: هوش مصنوعی در ${toFarsiDigits(
            fallbackPagesCount
          )} صفحه با خطا مواجه شد (${
            lastFallbackError || 'خطای موقت سرور'
          }). برای این صفحات برش حدسی ساخته نشد؛ دوباره تلاش کن یا کادر دستی بکش.`,
        });
      } else {
        const modelNote = lastModelUsed
          ? ` (مدل: ${lastModelUsed}${anyEscalated ? ' · ارتقای هوشمند فعال شد' : ''})`
          : '';
        setSlicerStatus({
          type: 'success',
          text: `${toFarsiDigits(allBoxes.length)} کادر پیشنهادی ساخته شد.${modelNote} کامل بودن صورت سؤال، شکل‌ها و چهار گزینه را بازبینی کن.`,
        });
      }
    } else {
      setSlicerStatus({
        type: 'error',
        text:
          lastFallbackError ||
          'سوالی به صورت خودکار تفکیک نشد. می‌توانید با دکمه «افزودن باکس برش» کادر سوال را مشخص کنید.',
      });
    }
  };

  // پردازش آپلود فایل PDF یا تصویر سوالات جهت برش خودکار هر سوال (Question Slicer)
  const handleQuestionSlicerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const first = files[0];
    const isPdf =
      first.type === 'application/pdf' || first.name.toLowerCase().endsWith('.pdf');

    // برای PDF تک‌فایلی، ابتدا پیش‌نمایش و انتخاب محدوده صفحه
    if (isPdf && files.length === 1) {
      setSlicerPdfFile(first);
      setSlicerSelectedPages([]);
      setSlicerStatus({
        type: 'info',
        text: 'پیش‌نمایش صفحات PDF آماده می‌شود. محدوده صفحات همان درس را انتخاب و سپس «برش صفحات انتخاب‌شده» را بزنید.',
      });
      e.target.value = '';
      return;
    }

    setIsSlicingQuestions(true);
    setSlicerStatus({
      type: 'info',
      text: 'در حال رندر صفحات با کیفیت بالا و تشخیص باکس هر سوال با بینایی ماشین...',
    });

    try {
      const allPages: RenderedPageImage[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
          const pdfPages = await renderPdfFileToImages(f, 20, 1.8);
          allPages.push(...pdfPages);
        } else {
          const imgPage = await loadImageFileToRenderedPage(f, allPages.length + 1);
          allPages.push(imgPage);
        }
      }
      setSlicerPdfFile(null);
      await runQuestionSlicing(allPages);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'خطا در برش فایل سوالات';
      setSlicerStatus({ type: 'error', text: msg });
    } finally {
      setIsSlicingQuestions(false);
      e.target.value = '';
    }
  };

  // برش فقط محدوده صفحات انتخاب‌شده از PDF سوالات
  const handleSliceSelectedPages = async () => {
    if (!slicerPdfFile) return;
    if (slicerSelectedPages.length === 0) {
      setSlicerStatus({ type: 'error', text: 'حداقل یک صفحه از PDF را انتخاب کنید.' });
      return;
    }

    setIsSlicingQuestions(true);
    setSlicerStatus({
      type: 'info',
      text: `در حال رندر و برش ${toFarsiDigits(slicerSelectedPages.length)} صفحه انتخاب‌شده با بینایی ماشین...`,
    });

    try {
      const pages = await renderPdfFileToImages(
        slicerPdfFile,
        slicerSelectedPages.length,
        1.8,
        slicerSelectedPages
      );
      if (pages.length === 0) {
        throw new Error('صفحه‌های انتخاب‌شده قابل خواندن نبودند.');
      }
      await runQuestionSlicing(pages);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'خطا در برش صفحات انتخاب‌شده';
      setSlicerStatus({ type: 'error', text: msg });
    } finally {
      setIsSlicingQuestions(false);
    }
  };

  const handleRetryFailedPages = async () => {
    if (fallbackPageIndices.length === 0 || renderedPages.length === 0) return;
    setIsSlicingQuestions(true);
    setSlicerStatus({
      type: 'info',
      text: `در حال تلاش مجدد با هوش مصنوعی برای ${toFarsiDigits(fallbackPageIndices.length)} صفحه...`,
    });

    try {
      const stillFailed: number[] = [];
      let lastErr: string | undefined;
      let updatedBoxes = detectedBoxes.filter((b) => !fallbackPageIndices.includes(b.pageIndex));

      for (const pIdx of fallbackPageIndices) {
        const page = renderedPages[pIdx];
        if (!page) continue;
        const startHint =
          updatedBoxes.filter((b) => b.pageIndex < pIdx).length + 1;
        const res = await detectQuestionsOnPageWithAI(page, pIdx, startHint);
        if (res.usedFallback) {
          stillFailed.push(pIdx);
          if (res.errorReason) lastErr = res.errorReason;
        }
        updatedBoxes = [...updatedBoxes, ...res.boxes];
      }

      updatedBoxes.sort((a, b) =>
        a.pageIndex !== b.pageIndex ? a.pageIndex - b.pageIndex : a.questionNumber - b.questionNumber
      );

      setDetectedBoxes(updatedBoxes);
      setFallbackPageIndices(stillFailed);
      if (stillFailed.length === 0) {
        setSlicerStatus({
          type: 'success',
          text: `همه صفحات با موفقیت توسط هوش مصنوعی برش خوردند! (${toFarsiDigits(updatedBoxes.length)} سوال)`,
        });
      } else {
        setSlicerStatus({
          type: 'error',
          text: `هنوز ${toFarsiDigits(stillFailed.length)} صفحه با خطا مواجه شد (${lastErr || 'خطای موقت'}).`,
        });
      }
    } finally {
      setIsSlicingQuestions(false);
    }
  };

  // تست سریع برش هوشمند با برگه نمونه ۵ سوالی استاندارد
  const handleGenerateAndSliceSampleSheet = async () => {
    setIsSlicingQuestions(true);
    if (!title.trim()) {
      setTitle('آزمون زیست‌شناسی دوازدهم');
      if (sections.length === 1) setSections([{ ...newSection('زیست‌شناسی', 5, 10), topic: 'فصل ۱: مولکول‌های اطلاعاتی و تنظیم عصبی' }]);
    }
    setAnswerKey((prev) => ({
      ...prev,
      1: 1,
      2: 2,
      3: 2,
      4: 2,
      5: 2,
    }));

    setSlicerStatus({
      type: 'info',
      text: 'در حال تولید برگه نمونه زیست‌شناسی و برش خودکار سوالات با بینایی ماشین...',
    });

    try {
      const samplePage = generateSampleTestSheetPage();
      setRenderedPages([samplePage]);

      const rawBoxes = await detectQuestionBandsVisualFallback(samplePage.dataUrl, 0, 1);
      const numbered: BoundingBoxQuestion[] = [];
      for (let i = 0; i < rawBoxes.length; i++) {
        const b = { ...rawBoxes[i], questionNumber: i + 1 };
        b.croppedDataUrl = await cropImageFromBoundingBox(samplePage.dataUrl, b);
        numbered.push(b);
      }

      setDetectedBoxes(numbered);
      if (numbered.length > 0) {
        setSelectedBoxId(numbered[0].id);
        setQuestionCountStr(toFarsiDigits(numbered.length));
      }

      setSlicerStatus({
        type: 'success',
        text: `برگه نمونه ساخته شد و ${toFarsiDigits(numbered.length)} سوال آن به همراه کلید به صورت خودکار برش خورد!`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'خطا در برش برگه نمونه';
      setSlicerStatus({ type: 'error', text: msg });
    } finally {
      setIsSlicingQuestions(false);
    }
  };

  // تغییر ابعاد باکس برش یک سوال توسط کاربر
  const handleUpdateBoxBounds = (
    boxId: string,
    field: 'ymin' | 'ymax' | 'xmin' | 'xmax',
    newValue: number
  ) => {
    const target = detectedBoxes.find((b) => b.id === boxId);
    if (!target) return;
    editCropBox(boxId, setBound(target, field, newValue));
  };

  const editCropBox = (boxId: string, bounds: Bounds, wholePage = false) => {
    const target = detectedBoxes.find(b => b.id === boxId);
    if (!target) return;
    setCropHistory(history => [...history.slice(-29), detectedBoxes]);
    const dx = bounds.xmin - target.xmin, dy = bounds.ymin - target.ymin;
    setDetectedBoxes(previous => previous.map(box => {
      if (box.id !== boxId && !(wholePage && box.pageIndex === target.pageIndex)) return box;
      if (!originalBoxes.current.has(box.id)) originalBoxes.current.set(box.id, { xmin: box.xmin, xmax: box.xmax, ymin: box.ymin, ymax: box.ymax });
      return { ...box, ...(wholePage ? moveBox(box, dx, dy) : bounds), croppedDataUrl: undefined, reviewed: false };
    }));
  };

  const handleUpdateBoxQuestionNumber = (boxId: string, qNum: number) => {
    setCropHistory(history => [...history.slice(-29), detectedBoxes]);
    const safeNum = Math.max(1, Math.min(500, qNum));
    setDetectedBoxes((prev) =>
      prev.map((b) => (b.id === boxId ? { ...b, questionNumber: safeNum } : b))
    );
  };

  const handleAddManualCropBox = async () => {
    if (renderedPages.length === 0) return;
    const pageIndex = Math.min(manualPageIndex, renderedPages.length - 1);
    const newQNum = Math.max(0, ...detectedBoxes.map(b => b.questionNumber)) + 1;
    const newBox: BoundingBoxQuestion = {
      id: `manual-${Date.now()}`,
      pageIndex,
      questionNumber: newQNum,
      ymin: 150,
      xmin: 30,
      ymax: 400,
      xmax: 970,
      detectionSource: 'manual',
    };
    newBox.croppedDataUrl = await cropImageFromBoundingBox(renderedPages[pageIndex].dataUrl, newBox);
    setCropHistory(history => [...history.slice(-29), detectedBoxes]);
    setDetectedBoxes((prev) => [...prev, newBox]);
    setSelectedBoxId(newBox.id);
  };

  const handleDeleteCropBox = (boxId: string) => {
    setCropHistory(history => [...history.slice(-29), detectedBoxes]);
    setDetectedBoxes((prev) => {
      const filtered = prev.filter((b) => b.id !== boxId);
      return filtered;
    });
  };

  const handleSaveCurrentKeyAsTemplate = () => {
    const keyCount = Object.keys(answerKey).length;
    if (keyCount === 0) {
      setKeyStatusMessage({
        type: 'error',
        text: 'ابتدا حداقل کلید یک سوال را وارد یا استخراج کنید.',
      });
      return;
    }
    onSaveAnswerKeyTemplate({
      title: title.trim() || `کلید ${subject} (${toFarsiDigits(questionCount)} سوالی)`,
      subject,
      questionCount,
      sections,
      answers: answerKey,
      explanations,
    });
    setKeyStatusMessage({
      type: 'success',
      text: 'این کلید پاسخنامه در بخش «پاسخنامه‌ها» ذخیره شد.',
    });
  };

  const handleSubmitCreateExam = (e: React.FormEvent) => {
    e.preventDefault();
    if (isAnalyzingDifficulty || isSlicingQuestions || detectedBoxes.some(b => !b.croppedDataUrl)) { setFormError('صبر کن پردازش سؤال‌ها تمام شود.'); return; }
    if (new Set(detectedBoxes.map(b => b.questionNumber)).size !== detectedBoxes.length || detectedBoxes.some(b => b.questionNumber > questionCount)) {
      setFormError('شمارهٔ کادرها باید یکتا و در محدودهٔ تعداد سؤال آزمون باشد؛ شماره‌ها یا تعداد سؤال را اصلاح کن.'); return;
    }
    if (isAutoDifficulty && !difficultyEstimate.complete) { setFormError('برای سختی خودکار، تحلیل محتوای همهٔ سؤال‌ها لازم است. تحلیل را اجرا کن یا سطح را دستی انتخاب کن.'); return; }
    const sectionError = validateSections(sections);
    if (sectionError) { setFormError(sectionError); return; }
    if (sections.some(s => !SUBJECTS.includes(s.subject)) || new Set(sections.map(s => s.subject)).size !== sections.length) {
      setFormError('فقط درس‌های تجربی را، هر درس یک بار، انتخاب کن.'); return;
    }
    const finalTitle = title.trim();
    if (!finalTitle) {
      setFormError('لطفاً عنوان آزمون را وارد کنید (مثلاً: آزمون زیست‌شناسی دوازدهم).');
      return;
    }
    setFormError(null);

    const croppedImagesByQuestion: Record<number, string> = {};
    for (const box of detectedBoxes) {
      if (box.croppedDataUrl && box.questionNumber >= 1) {
        croppedImagesByQuestion[box.questionNumber] = box.croppedDataUrl;
      }
    }

    onCreateExam({
      title: finalTitle,
      subject,
      sections: sections.map(s => ({ ...s, subject: s.subject.trim(), topic: s.topic.trim() })),
      topic: topic.trim(),
      questionCount,
      durationMinutes,
      difficulty: isAutoDifficulty ? difficultyEstimate.level! : difficulty,
      difficultyScore: isAutoDifficulty ? difficultyEstimate.score : undefined,
      difficultyAnalysis: isAutoDifficulty ? difficultyEstimate.questions : undefined,
      difficultyAuto: isAutoDifficulty,
      hasNegativeMarking,
      showScoreImmediately,
      answerKey,
      explanations,
      croppedImagesByQuestion,
    });
  };

  const enteredKeysCount = Object.keys(answerKey).length;

  return (
    <div className="space-y-6 create-exam-page">
      <div className="page-intro"><span className="eyebrow">یک قدم نزدیک‌تر</span><h1>آزمون تو، با ترکیب تو</h1><p>درس‌ها را انتخاب کن، پاسخنامه را بچین و با خیال راحت شروع کن.</p></div>
      {/* نوار بازگشت */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-[#6338F9] transition-colors cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>بازگشت به داشبورد</span>
        </button>
      </div>

      {/* چیدمان دو ستونی منطبق با بخش میانی تصویر مرجع ۲ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* ستون راست: فرم ایجاد آزمون جدید */}
        <form
          onSubmit={handleSubmitCreateExam}
          className="lg:col-span-5 bg-white rounded-2xl border border-indigo-100/80 p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h2 className="text-lg font-bold text-slate-900">آزمون جدید</h2>
            <span className="text-xs text-slate-400 tabular-farsi">
              تنظیمات پاسخبرگ
            </span>
          </div>

          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* عنوان آزمون */}
          <div className="space-y-1.5">
            <label htmlFor="exam-title" className="block text-xs font-semibold text-slate-700">
              عنوان آزمون
            </label>
            <input
              id="exam-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="آزمون زیست شناسی دوازدهم"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:border-[#6338F9] focus:outline-none text-sm text-slate-900 transition-colors"
            />
          </div>

          <ExamSectionsEditor sections={sections} onChange={next => { setSections(next); setFormError(null); }} />

          {/* سطح سختی */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="exam-difficulty" className="block text-xs font-semibold text-slate-700">
                سطح سختی
              </label>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                <span>تشخیص خودکار</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isAutoDifficulty}
                  aria-label="تشخیص خودکار سطح سختی"
                  onClick={() => setIsAutoDifficulty((value) => !value)}
                  className={`w-9 h-5 rounded-full transition-colors p-0.5 flex items-center cursor-pointer ${
                    isAutoDifficulty ? 'bg-[#6338F9] justify-start' : 'bg-slate-300 justify-end'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full bg-white shadow-xs block" />
                </button>
              </label>
            </div>

            {isAutoDifficulty ? (
              <div className="rounded-xl border border-[#6338F9]/25 bg-[#F8F6FF] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[#6338F9]">{difficultyEstimate.level || 'هنوز تحلیل نشده'}{difficultyEstimate.level && !difficultyEstimate.complete ? ' (بخشی از سؤال‌ها)' : ''}</span>
                  <span className="text-[10px] text-slate-500 tabular-farsi">
                    {difficultyEstimate.score === undefined ? 'نیازمند محتوای سؤال' : `امتیاز: ${toFarsiDigits(difficultyEstimate.score)} از ۱۰۰`}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-l from-[#6338F9] to-[#9B7BFF] transition-all"
                    style={{ width: `${difficultyEstimate.score ?? 0}%` }}
                  />
                </div>
                <p className="text-[10.5px] text-slate-500 leading-relaxed">
                  بر اساس خود سؤال‌ها: میزان استدلال، ترکیب مفاهیم، محاسبات و دام گزینه‌ها.
                  هر درخواست تا ۵ سؤال را بررسی می‌کند (برای Groq تا ۳ سؤال). زمان و تعداد سؤال‌ها در امتیاز نقشی ندارند.
                </p>
                <button type="button" onClick={handleAnalyzeDifficulty} disabled={isAnalyzingDifficulty || isSlicingQuestions || detectedBoxes.length === 0}
                  className="rounded-lg bg-[#6338F9] px-3 py-2 text-xs text-white disabled:opacity-50 hover:bg-[#5027D5] focus-visible:outline-2 focus-visible:outline-violet-600">
                  {isAnalyzingDifficulty ? 'در حال تحلیل دسته‌ای…' : difficultyEstimate.questions.length && !difficultyEstimate.complete ? 'ادامهٔ تحلیل سؤال‌های باقی‌مانده' : 'تحلیل نوع و سختی سؤال‌ها با مدل'}
                </button>
                {difficultyMessage && <p role="status" className="text-xs text-slate-700">{difficultyMessage}</p>}
                {difficultyEstimate.questions.length > 0 && <details className="text-xs text-slate-700"><summary className="cursor-pointer">دلیل سختی هر سؤال ({toFarsiDigits(difficultyEstimate.questions.length)})</summary>
                  <ul className="max-h-60 overflow-auto space-y-2 mt-2">{difficultyEstimate.questions.map(q => <li key={q.questionNumber}>
                    <strong>سؤال {toFarsiDigits(q.questionNumber)} · {q.questionType} · {levelFromScore(q.score)}</strong><p>{q.reason}</p>
                  </li>)}</ul>
                </details>}
              </div>
            ) : (
              <select
                id="exam-difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:border-[#6338F9] focus:outline-none text-sm text-slate-900"
              >
                <option value="آسان">آسان</option>
                <option value="متوسط">متوسط</option>
                <option value="سخت">سخت</option>
              </select>
            )}
          </div>

          {/* سوییچ‌های تنظیمات تصحیح */}
          <div className="space-y-3 pt-1">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-xs font-semibold text-slate-700">
                نمایش نمره و درصد هنگام اتمام
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={showScoreImmediately}
                onClick={() => setShowScoreImmediately((v) => !v)}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 flex items-center cursor-pointer ${
                  showScoreImmediately ? 'bg-[#6338F9] justify-start' : 'bg-slate-300 justify-end'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
              </button>
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-xs font-semibold text-slate-700">
                محاسبه نمره منفی استاندارد (یک‌سوم) در کنار درصد خام
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={hasNegativeMarking}
                onClick={() => setHasNegativeMarking((v) => !v)}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 flex items-center cursor-pointer ${
                  hasNegativeMarking ? 'bg-[#6338F9] justify-start' : 'bg-slate-300 justify-end'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
              </button>
            </label>
          </div>

          {/* خلاصه وضعیت اتصال کلید و سوالات برش‌خورده */}
          <div className="p-3.5 rounded-xl bg-[#F8F6FF] border border-indigo-100 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600">کلید پاسخنامه متصل‌شده:</span>
              <span className="font-bold text-[#6338F9] tabular-farsi">
                {enteredKeysCount > 0
                  ? `${toFarsiDigits(enteredKeysCount)} از ${toFarsiDigits(questionCount)} سوال`
                  : 'می‌توانید الان یا پایان آزمون وارد کنید'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">سوالات برش‌خورده تصویری:</span>
              <span className="font-bold text-emerald-700 tabular-farsi">
                {detectedBoxes.length > 0
                  ? `${toFarsiDigits(detectedBoxes.length)} باکس سوال آماده نمایش`
                  : 'پاسخبرگ استاندارد (بدون تصویر سوال)'}
              </span>
            </div>
          </div>

          {/* دکمه ساخت و شروع آزمون */}
          <button
            type="submit"
            className="w-full py-3.5 px-5 rounded-xl bg-[#6338F9] hover:bg-[#5228E8] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm shadow-[#6338F9]/25 transition-all cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>ساخت آزمون</span>
          </button>
        </form>

        {/* ستون چپ: استودیو هوش مصنوعی (استخراج پاسخنامه + برش سوالات از PDF/عکس) */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-indigo-100/80 p-6 space-y-5">
          {/* سوییچر بین استخراج پاسخنامه و برش خودکار سوالات */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#6338F9]" />
              <h2 className="text-base font-bold text-slate-900">
                دستیار هوشمند پاسخنامه و برش سوالات
              </h2>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setStudioMode('answer_key')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                  studioMode === 'answer_key'
                    ? 'bg-[#6338F9] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>استخراج پاسخنامه</span>
              </button>
              <button
                type="button"
                onClick={() => setStudioMode('question_slicer')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                  studioMode === 'question_slicer'
                    ? 'bg-[#6338F9] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>برش سوالات از PDF / عکس</span>
              </button>
            </div>
          </div>

          <AIProviderSettings />
          {!hasAnyAIKey && getAIProvider() === 'gemini' && (
            <div className="p-3.5 rounded-xl bg-amber-50/90 border border-amber-200 space-y-2.5">
              <div className="flex items-start gap-2 text-xs text-amber-900">
                <KeyRound className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">کلید Gemini API تنظیم نشده است: </span>
                  <span>
                    برای عملکرد دقیق موتور بینایی برش سوالات و استخراج هوشمند پاسخنامه، کلید API خود را اینجا وارد و تست کنید.
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  type="password"
                  dir="ltr"
                  value={inlineApiKey}
                  onChange={(e) => setInlineApiKey(e.target.value)}
                  placeholder="AIzaSy..."
                  className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs font-mono focus:outline-none focus:border-[#6338F9]"
                />
                <button
                  type="button"
                  disabled={isTestingInlineKey}
                  onClick={handleQuickSaveAndTestKey}
                  className="px-3.5 py-2 rounded-lg bg-[#6338F9] hover:bg-[#5228E8] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {isTestingInlineKey ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wifi className="w-3.5 h-3.5" />
                  )}
                  <span>ذخیره و تست اتصال</span>
                </button>
              </div>
              {inlineKeyMsg && (
                <p
                  className={`text-[11px] font-semibold ${
                    inlineKeyMsg.type === 'success' ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {inlineKeyMsg.text}
                </p>
              )}
            </div>
          )}

          {studioMode === 'answer_key' ? (
            <div className="space-y-5">
              {/* تب‌های سه گانه منطبق با تصویر مرجع ۲: از فایل | از تصویر | از متن */}
              <div className="grid grid-cols-3 gap-1.5 p-1.5 bg-[#F6F5FC] rounded-xl border border-indigo-100/60">
                <button
                  type="button"
                  onClick={() => setKeySourceTab('file')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    keySourceTab === 'file'
                      ? 'bg-[#6338F9] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  از فایل
                </button>
                <button
                  type="button"
                  onClick={() => setKeySourceTab('image')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    keySourceTab === 'image'
                      ? 'bg-[#6338F9] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  از تصویر
                </button>
                <button
                  type="button"
                  onClick={() => setKeySourceTab('text')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    keySourceTab === 'text'
                      ? 'bg-[#6338F9] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  از متن
                </button>
              </div>

              {/* پیام وضعیت استخراج */}
              {keyStatusMessage && (
                <div
                  className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 ${
                    keyStatusMessage.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : keyStatusMessage.type === 'error'
                      ? 'bg-rose-50 text-rose-800 border border-rose-200'
                      : 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                  }`}
                >
                  {isExtractingKey ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : keyStatusMessage.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{keyStatusMessage.text}</span>
                </div>
              )}

              {/* سوییچ استخراج توضیح (پیش‌فرض خاموش برای صرفه‌جویی در توکن) */}
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-slate-800">
                    استخراج توضیح برای هر سوال
                  </p>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    خاموش بماند تا فقط گزینه صحیح استخراج شود و توکن کمتری مصرف گردد.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={keyIncludeExplanations}
                  onClick={() => setKeyIncludeExplanations((v) => !v)}
                  className={`shrink-0 w-11 h-6 rounded-full transition-colors p-0.5 flex items-center cursor-pointer ${
                    keyIncludeExplanations ? 'bg-[#6338F9] justify-start' : 'bg-slate-300 justify-end'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
                </button>
              </div>

              {/* محتوای هر تب */}
              {keySourceTab === 'file' && (
                <div className="space-y-4">
                  <div className="border-2 border-dashed border-[#D5C8FF] bg-[#FAF8FF] rounded-2xl p-8 text-center space-y-4">
                    <input
                      ref={keyFileInputRef}
                      type="file"
                      accept=".pdf,application/pdf,image/*"
                      onChange={handleKeyFileUpload}
                      className="hidden"
                    />
                    <div className="w-14 h-14 rounded-2xl bg-[#EDE7FF] text-[#6338F9] flex items-center justify-center mx-auto">
                      <FileText className="w-7 h-7" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-slate-800">
                        فایل پاسخنامه (PDF یا تصویر) خود را انتخاب کنید
                      </p>
                      <p className="text-xs text-slate-500">
                        بعد از انتخاب PDF، پیش‌نمایش همه صفحات نمایش داده می‌شود تا فقط محدوده همان درس را انتخاب کنید.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isExtractingKey}
                      onClick={() => keyFileInputRef.current?.click()}
                      className="px-6 py-2.5 rounded-xl bg-[#6338F9] hover:bg-[#5228E8] disabled:opacity-60 text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
                    >
                      {isExtractingKey ? 'در حال استخراج با هوش مصنوعی...' : 'انتخاب فایل'}
                    </button>
                    <p className="text-[11px] text-slate-400">
                      پشتیبانی از PDF، JPG، PNG
                    </p>
                  </div>

                  {keyPdfFile && (
                    <>
                      <PdfPagePicker
                        file={keyPdfFile}
                        hint="مثلاً اگر فایل هر ۴ درس تخصصی را دارد و فقط پاسخنامه زیست را می‌خواهید، از روی تامبنیل‌ها محدوده صفحات زیست را پیدا و انتخاب کنید. فقط همین صفحات برای هوش مصنوعی ارسال می‌شود."
                        onSelectionChange={setKeySelectedPages}
                      />
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <span className="text-[11px] text-slate-600 tabular-farsi">
                          {toFarsiDigits(keySelectedPages.length)} صفحه آماده ارسال به هوش مصنوعی
                        </span>
                        <button
                          type="button"
                          disabled={isExtractingKey || isPreparingKey || keySelectedPages.length === 0}
                          onClick={handleExtractKeyFromSelectedPages}
                          className="px-4 py-2.5 rounded-xl bg-[#6338F9] hover:bg-[#5228E8] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
                        >
                          {isExtractingKey ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Sparkles className="w-4 h-4" />
                          )}
                          <span>استخراج کلید از صفحات انتخاب‌شده</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {keySourceTab === 'image' && (
                <div className="border-2 border-dashed border-[#D5C8FF] bg-[#FAF8FF] rounded-2xl p-8 text-center space-y-4">
                  <input
                    ref={keyImageInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleKeyFileUpload}
                    className="hidden"
                  />
                  <div className="w-14 h-14 rounded-2xl bg-[#EDE7FF] text-[#6338F9] flex items-center justify-center mx-auto">
                    <FileText className="w-7 h-7" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-slate-800">
                      عکس کلید یا پاسخنامه تشریحی را بارگذاری کنید
                    </p>
                    <p className="text-xs text-slate-500">
                      هوش مصنوعی شماره هر سوال و گزینه صحیح آن را از روی عکس تشخیص می‌دهد
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isExtractingKey}
                    onClick={() => keyImageInputRef.current?.click()}
                    className="px-6 py-2.5 rounded-xl bg-[#6338F9] hover:bg-[#5228E8] disabled:opacity-60 text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
                  >
                    {isExtractingKey ? 'در حال خواندن تصویر...' : 'انتخاب تصویر پاسخنامه'}
                  </button>
                </div>
              )}

              {keySourceTab === 'text' && (
                <div className="space-y-3">
                  <label htmlFor="raw-key-textarea" className="block text-xs font-semibold text-slate-700">
                    متن پاسخنامه را تایپ یا جای‌گذاری (Paste) کنید:
                  </label>
                  <textarea
                    id="raw-key-textarea"
                    rows={4}
                    value={rawKeyText}
                    onChange={(e) => setRawKeyText(e.target.value)}
                    placeholder="مثال ۱: ۱-۳، ۲-۱، ۳-۴، ۴-۲&#10;مثال ۲: ۱: الف، ۲: ج، ۳: د&#10;یا متن کامل پاسخنامه تشریحی را کپی کنید..."
                    className="w-full p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:border-[#6338F9] focus:outline-none text-xs text-slate-800 leading-relaxed"
                  />
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleExtractKeyFromText(false)}
                      className="px-4 py-2 rounded-xl bg-[#6338F9] hover:bg-[#5228E8] text-white text-xs font-semibold transition-all cursor-pointer"
                    >
                      ثبت سریع کلید از متن
                    </button>
                    <button
                      type="button"
                      disabled={isExtractingKey}
                      onClick={() => handleExtractKeyFromText(true)}
                      className="px-4 py-2 rounded-xl bg-[#F3EEFF] hover:bg-[#E5DCFF] text-[#6338F9] text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>استخراج هوشمند از متن تشریحی با AI</span>
                    </button>
                  </div>
                </div>
              )}

              {/* بارگذاری از پاسخنامه‌های ذخیره‌شده یا ویرایش دستی کلید */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowManualKeyGrid((v) => !v)}
                    className="text-xs font-semibold text-[#6338F9] hover:underline cursor-pointer"
                  >
                    {showManualKeyGrid
                      ? 'بستن جدول ویرایش دستی کلید'
                      : `مشاهده و ورود دستی کلید (${toFarsiDigits(enteredKeysCount)} ثبت‌شده)`}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {savedAnswerKeys.length > 0 && (
                    <select
                      aria-label="بارگذاری از پاسخنامه‌های ذخیره‌شده"
                      onChange={(e) => {
                        const found = savedAnswerKeys.find((k) => k.id === e.target.value);
                        if (found) {
                          setAnswerKey(found.answers);
                          setExplanations(found.explanations || {});
                          setQuestionCountStr(toFarsiDigits(found.questionCount));
                          setSections(found.sections?.length ? found.sections.map(s => ({ ...s, id: crypto.randomUUID() })) : [newSection(found.subject, found.questionCount)]);
                          setShowManualKeyGrid(true);
                        }
                      }}
                      defaultValue=""
                      className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700"
                    >
                      <option value="" disabled>
                        انتخاب از پاسخنامه‌های ذخیره‌شده...
                      </option>
                      {savedAnswerKeys.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.title} ({toFarsiDigits(k.questionCount)} سوال)
                        </option>
                      ))}
                    </select>
                  )}

                  {enteredKeysCount > 0 && (
                    <button
                      type="button"
                      onClick={handleSaveCurrentKeyAsTemplate}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>ذخیره کلید</span>
                    </button>
                  )}
                </div>
              </div>

              {/* شبکه ورود و ویرایش کلید سوالات */}
              {showManualKeyGrid && (
                <div className="bg-slate-50 rounded-xl border border-slate-200/80 p-4 space-y-3 max-h-72 overflow-y-auto">
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span className="font-bold">جدول کلید صحیح سوالات:</span>
                    <button
                      type="button"
                      onClick={() => setAnswerKey({})}
                      className="text-rose-600 hover:underline text-[11px] cursor-pointer"
                    >
                      پاک کردن همه کلیدها
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                    {Array.from({ length: questionCount }, (_, idx) => idx + 1).map((qNum) => {
                      const currentOpt = answerKey[qNum] ?? null;
                      return (
                        <div
                          key={qNum}
                          className="bg-white rounded-lg border border-slate-200 p-2 flex items-center justify-between gap-1"
                        >
                          <span className="text-xs font-bold text-slate-700 tabular-farsi w-6">
                            {toFarsiDigits(qNum)}.
                          </span>
                          <div className="flex items-center gap-1">
                            {([1, 2, 3, 4] as OptionChoice[]).map((opt) => {
                              const active = currentOpt === opt;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() =>
                                    setAnswerKey((prev) => {
                                      const next = { ...prev };
                                      if (next[qNum] === opt) delete next[qNum];
                                      else next[qNum] = opt;
                                      return next;
                                    })
                                  }
                                  className={`w-6 h-6 rounded-md text-[11px] font-bold tabular-farsi transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-[#6338F9] text-white'
                                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                  }`}
                                >
                                  {getOptionLabel(opt, optionLabelStyle)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* بخش برش خودکار سوالات از PDF یا تصویر با بینایی ماشین */
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#F8F6FF] border border-[#E2D9FF] space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Scissors className="w-4 h-4 text-[#6338F9]" />
                      <span>برش خودکار هر سوال از فایل PDF یا تصویر دفترچه آزمون</span>
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      فایل PDF یا عکس برگه سوالات خود را آپلود کنید تا سیستم بینایی ماشین، هر سوال را به صورت مجزا برش بزند و در باکس مخصوص کنار پاسخبرگ قرار دهد.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 flex-wrap">
                  <input
                    ref={slicerFileInputRef}
                    type="file"
                    accept=".pdf,application/pdf,image/*"
                    multiple
                    onChange={handleQuestionSlicerUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isSlicingQuestions}
                    onClick={() => slicerFileInputRef.current?.click()}
                    className="px-4 py-2.5 rounded-xl bg-[#6338F9] hover:bg-[#5228E8] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-2 transition-all cursor-pointer"
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span>آپلود PDF یا عکس سوالات برای برش خودکار</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSlicingQuestions}
                    onClick={handleGenerateAndSliceSampleSheet}
                    className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-[#6338F9] border border-[#6338F9]/30 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Wand2 className="w-4 h-4" />
                    <span>تست برش هوشمند با برگه نمونه ۵ سوالی</span>
                  </button>
                </div>

                {slicerPdfFile && (
                  <div className="space-y-3 pt-1">
                    <PdfPagePicker
                      file={slicerPdfFile}
                      hint="از روی تامبنیل‌ها محدوده صفحات همان درس را پیدا کنید (مثلاً زیست‌شناسی)، انتخاب کنید و سپس دکمه برش را بزنید. فقط همین صفحات پردازش می‌شوند."
                      onSelectionChange={setSlicerSelectedPages}
                    />
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <span className="text-[11px] text-slate-600 tabular-farsi">
                        {toFarsiDigits(slicerSelectedPages.length)} صفحه انتخاب شده
                      </span>
                      <button
                        type="button"
                        disabled={isSlicingQuestions || slicerSelectedPages.length === 0}
                        onClick={handleSliceSelectedPages}
                        className="px-4 py-2.5 rounded-xl bg-[#6338F9] hover:bg-[#5228E8] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
                      >
                        {isSlicingQuestions ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Scissors className="w-4 h-4" />
                        )}
                        <span>برش صفحات انتخاب‌شده</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {slicerStatus && (
                <div
                  className={`p-3 rounded-xl text-xs font-medium flex flex-col gap-2 ${
                    slicerStatus.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : slicerStatus.type === 'error'
                      ? 'bg-rose-50 text-rose-800 border border-rose-200'
                      : 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {isSlicingQuestions ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : slicerStatus.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{slicerStatus.text}</span>
                  </div>
                  {fallbackPageIndices.length > 0 && !isSlicingQuestions && (
                    <div>
                      <button
                        type="button"
                        onClick={handleRetryFailedPages}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        تلاش مجدد با هوش مصنوعی برای صفحات خطادار
                      </button>
                    </div>
                  )}
                </div>
              )}

              {renderedPages.length > 0 && <div className="flex flex-wrap gap-2 items-center text-xs">
                <label>صفحهٔ افزودن کادر <select aria-label="صفحه برای کادر دستی" value={manualPageIndex} onChange={e => setManualPageIndex(Number(e.target.value))} className="rounded border border-slate-300 bg-white p-2">
                  {renderedPages.map((p, i) => <option key={i} value={i}>صفحه {toFarsiDigits(p.pageNumber)}</option>)}
                </select></label>
                <button type="button" onClick={handleAddManualCropBox} className="rounded-lg border border-slate-300 bg-white p-2 hover:bg-slate-100">افزودن کادر دستی</button>
                <button type="button" disabled={!cropHistory.length} onClick={() => {
                  const last = cropHistory[cropHistory.length - 1];
                  if (last) { setDetectedBoxes(last); setCropHistory(h => h.slice(0, -1)); }
                }} className="rounded-lg border border-slate-300 bg-white p-2 hover:bg-slate-100 disabled:opacity-40">واگرد آخرین ویرایش</button>
                <button type="button" onClick={() => {
                  setCropHistory(h => [...h.slice(-29), detectedBoxes]);
                  setDetectedBoxes(previous => previous.map((b, i) => ({ ...b, questionNumber: i + 1 })));
                }} className="rounded-lg border border-slate-300 bg-white p-2 hover:bg-slate-100">شماره‌گذاری مجدد از ۱ به ترتیب فهرست</button>
                <span>نیازمند بازبینی: {toFarsiDigits(detectedBoxes.filter(b => !b.reviewed || (cropWarnings.get(b.id)?.length ?? 0) > 0).length)}</span>
              </div>}

              {/* نمایش باکس‌های برش‌خورده و امکان تنظیم دقیق کادر هر سوال */}
              {detectedBoxes.length > 0 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      پیش‌نمایش سوالات برش‌خورده ({toFarsiDigits(detectedBoxes.length)} سوال):
                    </span>
                    <button
                      type="button"
                      onClick={handleAddManualCropBox}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>افزودن باکس سوال جدید</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    {/* لیست کارت‌های سوالات برش‌خورده */}
                    <div className="md:col-span-4 space-y-2.5 max-h-80 overflow-y-auto pl-1">
                      {detectedBoxes.map((box) => {
                        const isSelected = box.id === selectedBoxId;
                        return (
                          <div
                            key={box.id}
                            onClick={() => setSelectedBoxId(box.id)}
                            className={`p-3 rounded-xl border transition-all cursor-pointer ${
                              isSelected
                                ? 'border-[#6338F9] bg-[#F9F7FF]'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-xs font-bold text-[#6338F9] tabular-farsi">
                                باکس سوال {toFarsiDigits(box.questionNumber)} (صفحه{' '}
                                {toFarsiDigits(renderedPages[box.pageIndex]?.pageNumber ?? box.pageIndex + 1)})
                              </span>
                              <span className="text-[10px] text-amber-800">{box.reviewed ? 'بازبینی شد' : 'پیشنهادی'}{(cropWarnings.get(box.id)?.length ?? 0) > 0 ? ' · هشدار' : ''}</span>
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  handleDeleteCropBox(box.id);
                                }}
                                aria-label={`حذف باکس سوال ${toFarsiDigits(box.questionNumber)}`}
                                className="p-1 text-slate-400 hover:text-rose-600 rounded"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {box.croppedDataUrl && (
                              <img
                                src={box.croppedDataUrl}
                                alt={`برش سوال ${toFarsiDigits(box.questionNumber)}`}
                                referrerPolicy="no-referrer"
                                className="w-full rounded-lg border border-slate-200 object-contain max-h-36 bg-white"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* کنترلر تنظیم کادر برش سوال انتخاب‌شده */}
                    <div className="md:col-span-8 min-w-0 bg-slate-50 rounded-xl border border-slate-200 p-3.5 space-y-3">
                      {(() => {
                        const activeBox =
                          detectedBoxes.find((b) => b.id === selectedBoxId) || detectedBoxes[0];
                        if (!activeBox) return null;
                        return (
                          <>
                            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                              <span className="text-xs font-bold text-slate-800">
                                تنظیم کادر سوال {toFarsiDigits(activeBox.questionNumber)}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <label
                                  htmlFor="box-qnum-input"
                                  className="text-[11px] text-slate-500"
                                >
                                  شماره:
                                </label>
                                <input
                                  id="box-qnum-input"
                                  type="number"
                                  min={1}
                                  max={500}
                                  value={activeBox.questionNumber}
                                  onChange={(e) =>
                                    handleUpdateBoxQuestionNumber(
                                      activeBox.id,
                                      Number(e.target.value) || 1
                                    )
                                  }
                                  className="w-14 px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold text-center"
                                />
                              </div>
                            </div>

                            {renderedPages[activeBox.pageIndex] && <CropEditor key={activeBox.id} box={activeBox} page={renderedPages[activeBox.pageIndex]}
                              warnings={cropWarnings.get(activeBox.id) || []}
                              onChange={(bounds, wholePage) => editCropBox(activeBox.id, bounds, wholePage)}
                              onUndo={() => { const last = cropHistory[cropHistory.length - 1]; if (last) { setDetectedBoxes(last); setCropHistory(h => h.slice(0, -1)); } }}
                              canUndo={cropHistory.length > 0}
                              onReset={() => { const original = originalBoxes.current.get(activeBox.id); if (original) editCropBox(activeBox.id, original); }}
                              onConfirm={() => setDetectedBoxes(previous => previous.map(b => b.id === activeBox.id ? { ...b, reviewed: true, reviewReasons: [] } : b))}
                            />}

                            <details><summary className="text-xs cursor-pointer">اسلایدرهای تنظیم کادر</summary>
                            <div className="space-y-1.5">
                              <label className="block text-[11px] text-slate-600">
                                مرز بالای سوال: {toFarsiDigits(activeBox.ymin)}
                              </label>
                              <input
                                type="range"
                                min={0}
                                max={950}
                                value={activeBox.ymin}
                                onChange={(e) =>
                                  handleUpdateBoxBounds(
                                    activeBox.id,
                                    'ymin',
                                    Number(e.target.value)
                                  )
                                }
                                className="w-full accent-[#6338F9]"
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-[11px] text-slate-600">
                                مرز پایین سوال: {toFarsiDigits(activeBox.ymax)}
                              </label>
                              <input
                                type="range"
                                min={50}
                                max={1000}
                                value={activeBox.ymax}
                                onChange={(e) =>
                                  handleUpdateBoxBounds(
                                    activeBox.id,
                                    'ymax',
                                    Number(e.target.value)
                                  )
                                }
                                className="w-full accent-[#6338F9]"
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-[11px] text-slate-600">
                                مرز چپ سوال (ستون چپ/راست): {toFarsiDigits(activeBox.xmin)}
                              </label>
                              <input
                                type="range"
                                min={0}
                                max={950}
                                value={activeBox.xmin}
                                onChange={(e) =>
                                  handleUpdateBoxBounds(
                                    activeBox.id,
                                    'xmin',
                                    Number(e.target.value)
                                  )
                                }
                                className="w-full accent-[#6338F9]"
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-[11px] text-slate-600">
                                مرز راست سوال: {toFarsiDigits(activeBox.xmax)}
                              </label>
                              <input
                                type="range"
                                min={50}
                                max={1000}
                                value={activeBox.xmax}
                                onChange={(e) =>
                                  handleUpdateBoxBounds(
                                    activeBox.id,
                                    'xmax',
                                    Number(e.target.value)
                                  )
                                }
                                className="w-full accent-[#6338F9]"
                              />
                            </div>

                            <p className="text-[11px] text-slate-500 leading-relaxed">
                              با تغییر اسلایدرهای بالا و پایین، تصویر برش‌خورده سوال{' '}
                              {toFarsiDigits(activeBox.questionNumber)} در لحظه به‌روزرسانی می‌شود.
                            </p>
                            </details>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
