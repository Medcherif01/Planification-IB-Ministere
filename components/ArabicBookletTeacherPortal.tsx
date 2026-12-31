import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { StudentBooklet, ClassStudent, ATLLevel, StudentSubjectReport, StudentATLSkillRatings } from '../types';
import { ALL_GRADES, isDPGrade } from '../constants';
import {
  CURRENT_BOOKLET_SCHOOL_YEAR,
  calculateIBFinalGrade,
  createDefaultBooklet,
  fetchBooklets,
  saveBooklet,
  generateBookletObservationWithAI,
  getArabicBookletSubjectForGrade,
} from '../services/studentBookletService';
import { fetchAllStudents, normalizeGradeLabel, normalizeStudentSection, sortStudentsBySectionAndName } from '../services/studentRosterService';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Loader2,
  Save,
  Search,
  Sparkles,
  User,
  Users,
  Wand2,
  ArrowRight,
  Check,
  AlertCircle,
} from 'lucide-react';

interface ArabicBookletTeacherPortalProps {
  initialGrade?: string;
  initialTerm?: string;
  lockGrade?: boolean;
  onExit?: () => void;
}

const ARABIC_CRITERIA_META: Record<'A' | 'B' | 'C' | 'D', string> = {
  A: 'الاستماع',
  B: 'القراءة',
  C: 'التحدث',
  D: 'الكتابة',
};

const ARABIC_ATL_SKILLS: { key: keyof StudentATLSkillRatings; arLabel: string; frLabel: string }[] = [
  { key: 'communication', arLabel: 'التواصل', frLabel: 'Communication' },
  { key: 'collaboration', arLabel: 'التعاون', frLabel: 'Collaboration' },
  { key: 'autogestion', arLabel: 'الإدارة الذاتية', frLabel: 'Autogestion' },
  { key: 'recherche', arLabel: 'البحث', frLabel: 'Recherche' },
  { key: 'reflexion', arLabel: 'التفكير', frLabel: 'Réflexion' },
];

const ARABIC_ATL_OPTIONS: { code: ATLLevel; arLabel: string; color: string }[] = [
  { code: 'E', arLabel: 'ممتاز', color: 'bg-emerald-600 text-white border-emerald-600' },
  { code: 'A', arLabel: 'مكتسب', color: 'bg-blue-600 text-white border-blue-600' },
  { code: 'PA', arLabel: 'مكتسب جزئياً', color: 'bg-amber-500 text-white border-amber-500' },
  { code: 'I', arLabel: 'غير كافٍ', color: 'bg-rose-600 text-white border-rose-600' },
];

const TEACHER_NAME_STORAGE_KEY = 'alkawthar_arabic_portal_teacher_name';

function normalizeTermParam(raw?: string): 'Semestre 1' | 'Semestre 2' {
  const s = String(raw || '').trim().toLowerCase();
  return s.includes('2') || s.includes('3') ? 'Semestre 2' : 'Semestre 1';
}

export const ArabicBookletTeacherPortal: React.FC<ArabicBookletTeacherPortalProps> = ({
  initialGrade = 'PEI 1',
  initialTerm = 'Semestre 1',
  lockGrade = false,
  onExit,
}) => {
  const resolvedInitialGrade = useMemo(() => {
    const norm = normalizeGradeLabel(initialGrade || 'PEI 1');
    return ALL_GRADES.includes(norm) ? norm : 'PEI 1';
  }, [initialGrade]);

  const [selectedGrade, setSelectedGrade] = useState<string>(resolvedInitialGrade);
  const [term, setTerm] = useState<'Semestre 1' | 'Semestre 2'>(() => normalizeTermParam(initialTerm));
  const schoolYear = CURRENT_BOOKLET_SCHOOL_YEAR;

  const arabicSubjectKey = useMemo(
    () => getArabicBookletSubjectForGrade(selectedGrade),
    [selectedGrade]
  );

  const [defaultTeacherName, setDefaultTeacherName] = useState<string>(() => {
    try {
      return localStorage.getItem(TEACHER_NAME_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const [students, setStudents] = useState<ClassStudent[]>([]);
  const [booklets, setBooklets] = useState<Record<string, StudentBooklet>>({});
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [sectionFilter, setSectionFilter] = useState<'all' | 'filles' | 'garcons' | 'unassigned'>('all');
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    setSectionFilter('all');
  }, [selectedGrade]);
  const [saving, setSaving] = useState<boolean>(false);
  const [isGeneratingAI, setIsGeneratingAI] = useState<boolean>(false);
  const [customGuidance, setCustomGuidance] = useState<string>('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [dirtyStudentIds, setDirtyStudentIds] = useState<Record<string, boolean>>({});

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast(prev => (prev?.message === message ? null : prev));
    }, 4000);
  }, []);

  // Synchroniser le nom de l'enseignant dans localStorage
  const handleDefaultTeacherChange = (val: string) => {
    setDefaultTeacherName(val);
    try {
      localStorage.setItem(TEACHER_NAME_STORAGE_KEY, val);
    } catch {}
  };

  // Charger les élèves et livrets pour la classe et le semestre sélectionnés
  useEffect(() => {
    let active = true;
    const loadData = async () => {
      setLoading(true);
      try {
        const [stuList, loadedBooklets] = await Promise.all([
          fetchAllStudents(selectedGrade),
          fetchBooklets(selectedGrade, schoolYear, term),
        ]);

        if (!active) return;

        setStudents(stuList);

        const bMap: Record<string, StudentBooklet> = {};
        loadedBooklets.forEach(b => {
          bMap[b.studentId] = b;
        });

        stuList.forEach(s => {
          if (!bMap[s.id]) {
            bMap[s.id] = createDefaultBooklet(s, selectedGrade, schoolYear, term);
          }
        });

        setBooklets(bMap);
        setDirtyStudentIds({});
        setSelectedStudentId(stuList.length > 0 ? stuList[0].id : null);
      } catch (err) {
        console.error('Erreur chargement portail Arabe:', err);
        if (active) {
          showToast('error', 'تعذر تحميل قائمة التلاميذ. يرجى المحاولة مرة أخرى.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadData();
    return () => {
      active = false;
    };
  }, [selectedGrade, schoolYear, term, showToast]);

  const sectionCounts = useMemo(() => {
    const filles = students.filter(s => normalizeStudentSection(s.section) === 'filles').length;
    const garcons = students.filter(s => normalizeStudentSection(s.section) === 'garcons').length;
    const unassigned = students.length - filles - garcons;
    return { filles, garcons, unassigned, hasAny: filles > 0 || garcons > 0 };
  }, [students]);

  const filteredStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = students.filter(s => {
      const matchesQuery =
        !q || s.name.toLowerCase().includes(q) || (s.studentNumber || '').toLowerCase().includes(q);
      if (!matchesQuery) return false;
      const sec = normalizeStudentSection(s.section);
      if (sectionFilter === 'filles') return sec === 'filles';
      if (sectionFilter === 'garcons') return sec === 'garcons';
      if (sectionFilter === 'unassigned') return sec === '';
      return true;
    });
    return sectionCounts.hasAny ? sortStudentsBySectionAndName(list) : list;
  }, [students, searchTerm, sectionFilter, sectionCounts.hasAny]);

  const currentStudent = useMemo(
    () => students.find(s => s.id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  const currentStudentIdx = useMemo(
    () => students.findIndex(s => s.id === selectedStudentId),
    [students, selectedStudentId]
  );

  const currentBooklet = useMemo(() => {
    if (!currentStudent) return null;
    return (
      booklets[currentStudent.id] ||
      createDefaultBooklet(currentStudent, selectedGrade, schoolYear, term)
    );
  }, [currentStudent, booklets, selectedGrade, schoolYear, term]);

  const getArabicReportFromBooklet = useCallback(
    (b: StudentBooklet | null): StudentSubjectReport => {
      const existing =
        b?.subjects?.[arabicSubjectKey] ||
        b?.subjects?.['Acquisition de langue (اللغة العربية)'] ||
        b?.subjects?.['Acquisition de langues – Arabe'];

      return {
        subject: arabicSubjectKey,
        teacherName: existing?.teacherName || defaultTeacherName || '',
        criteria: {
          A: {
            name: ARABIC_CRITERIA_META.A,
            t1: existing?.criteria?.A?.t1 ?? null,
            t2: existing?.criteria?.A?.t2 ?? null,
            final: existing?.criteria?.A?.final ?? null,
            manualT1: existing?.criteria?.A?.manualT1,
            manualT2: existing?.criteria?.A?.manualT2,
            manualFinal: existing?.criteria?.A?.manualFinal,
          },
          B: {
            name: ARABIC_CRITERIA_META.B,
            t1: existing?.criteria?.B?.t1 ?? null,
            t2: existing?.criteria?.B?.t2 ?? null,
            final: existing?.criteria?.B?.final ?? null,
            manualT1: existing?.criteria?.B?.manualT1,
            manualT2: existing?.criteria?.B?.manualT2,
            manualFinal: existing?.criteria?.B?.manualFinal,
          },
          C: {
            name: ARABIC_CRITERIA_META.C,
            t1: existing?.criteria?.C?.t1 ?? null,
            t2: existing?.criteria?.C?.t2 ?? null,
            final: existing?.criteria?.C?.final ?? null,
            manualT1: existing?.criteria?.C?.manualT1,
            manualT2: existing?.criteria?.C?.manualT2,
            manualFinal: existing?.criteria?.C?.manualFinal,
          },
          D: {
            name: ARABIC_CRITERIA_META.D,
            t1: existing?.criteria?.D?.t1 ?? null,
            t2: existing?.criteria?.D?.t2 ?? null,
            final: existing?.criteria?.D?.final ?? null,
            manualT1: existing?.criteria?.D?.manualT1,
            manualT2: existing?.criteria?.D?.manualT2,
            manualFinal: existing?.criteria?.D?.manualFinal,
          },
        },
        seuil32: existing?.seuil32 ?? null,
        finalGrade: existing?.finalGrade ?? null,
        observations: existing?.observations || '',
      };
    },
    [arabicSubjectKey, defaultTeacherName]
  );

  const currentArabicReport = useMemo(
    () => getArabicReportFromBooklet(currentBooklet),
    [currentBooklet, getArabicReportFromBooklet]
  );

  const currentArabicATL: StudentATLSkillRatings = useMemo(() => {
    const existing =
      currentBooklet?.atlBySubject?.[arabicSubjectKey] ||
      currentBooklet?.atlBySubject?.['Acquisition de langue (اللغة العربية)'] ||
      currentBooklet?.atlBySubject?.['Acquisition de langues – Arabe'];
    return {
      communication: existing?.communication || 'A',
      collaboration: existing?.collaboration || 'A',
      autogestion: existing?.autogestion || 'A',
      recherche: existing?.recherche || 'A',
      reflexion: existing?.reflexion || 'A',
    };
  }, [currentBooklet, arabicSubjectKey]);

  const getStudentCompletionStatus = useCallback(
    (stuId: string): 'complete' | 'partial' | 'empty' => {
      const b = booklets[stuId];
      if (!b) return 'empty';
      const rep = getArabicReportFromBooklet(b);
      const hasScore = (['A', 'B', 'C', 'D'] as const).some(
        c => typeof rep.criteria[c]?.final === 'number' && (rep.criteria[c]?.final ?? 0) > 0
      );
      const hasObs = Boolean((rep.observations || '').trim());
      if (hasScore && hasObs) return 'complete';
      if (hasScore || hasObs) return 'partial';
      return 'empty';
    },
    [booklets, getArabicReportFromBooklet]
  );

  const completionSummary = useMemo(() => {
    let complete = 0;
    let partial = 0;
    students.forEach(s => {
      const st = getStudentCompletionStatus(s.id);
      if (st === 'complete') complete++;
      else if (st === 'partial') partial++;
    });
    return { complete, partial, total: students.length };
  }, [students, getStudentCompletionStatus]);

  const updateCurrentBooklet = (updater: (b: StudentBooklet) => StudentBooklet) => {
    if (!currentStudent || !currentBooklet) return;
    const next = updater(currentBooklet);
    setBooklets(prev => ({
      ...prev,
      [currentStudent.id]: next,
    }));
    setDirtyStudentIds(prev => ({ ...prev, [currentStudent.id]: true }));
  };

  const handleUpdateATL = (skill: keyof StudentATLSkillRatings, level: ATLLevel) => {
    updateCurrentBooklet(b => ({
      ...b,
      atlBySubject: {
        ...(b.atlBySubject || {}),
        [arabicSubjectKey]: {
          ...currentArabicATL,
          [skill]: level,
        },
      },
    }));
  };

  const handleUpdateTeacherName = (val: string) => {
    handleDefaultTeacherChange(val);
    updateCurrentBooklet(b => ({
      ...b,
      subjects: {
        ...(b.subjects || {}),
        [arabicSubjectKey]: {
          ...currentArabicReport,
          teacherName: val,
        },
      },
    }));
  };

  const handleUpdateCriterionScore = (
    crit: 'A' | 'B' | 'C' | 'D',
    field: 't1' | 't2' | 'final',
    rawVal: string
  ) => {
    const numVal = rawVal === '' ? null : Math.min(8, Math.max(0, Number(rawVal)));
    const nextCriteria = { ...currentArabicReport.criteria };
    const existing = nextCriteria[crit] || {
      name: ARABIC_CRITERIA_META[crit],
      t1: null,
      t2: null,
      final: null,
    };

    const isManualEntry = rawVal !== '';
    const manualKey = field === 't1' ? 'manualT1' : field === 't2' ? 'manualT2' : 'manualFinal';
    const nextCritEntry = { ...existing, [field]: numVal, [manualKey]: isManualEntry };

    if (field === 't1' && nextCritEntry.t2 === null && !existing.manualFinal) {
      nextCritEntry.final = numVal;
      nextCritEntry.manualFinal = isManualEntry;
    } else if (field === 't2' && numVal !== null && !existing.manualFinal) {
      nextCritEntry.final = numVal;
      nextCritEntry.manualFinal = isManualEntry;
    } else if (field === 't1' && nextCritEntry.t2 !== null && term === 'Semestre 1' && !existing.manualFinal) {
      nextCritEntry.final = numVal;
      nextCritEntry.manualFinal = isManualEntry;
    }

    nextCriteria[crit] = nextCritEntry;

    const scores = (['A', 'B', 'C', 'D'] as const)
      .map(c => nextCriteria[c]?.final)
      .filter((v): v is number => typeof v === 'number' && !isNaN(v));

    const total = scores.reduce((acc, v) => acc + v, 0);
    const hasAny = scores.some(v => v > 0);
    const finalGrade = hasAny ? calculateIBFinalGrade(total) : null;

    updateCurrentBooklet(b => ({
      ...b,
      subjects: {
        ...(b.subjects || {}),
        [arabicSubjectKey]: {
          ...currentArabicReport,
          teacherName: currentArabicReport.teacherName || defaultTeacherName,
          criteria: nextCriteria,
          seuil32: hasAny ? total : null,
          finalGrade,
        },
      },
    }));
  };

  const handleUpdateObservation = (text: string) => {
    updateCurrentBooklet(b => ({
      ...b,
      subjects: {
        ...(b.subjects || {}),
        [arabicSubjectKey]: {
          ...currentArabicReport,
          teacherName: currentArabicReport.teacherName || defaultTeacherName,
          observations: text,
        },
      },
    }));
  };

  const handleSaveCurrent = async (goToNext = false) => {
    if (!currentBooklet || !currentStudent) return;
    setSaving(true);
    try {
      const toSave: StudentBooklet = {
        ...currentBooklet,
        atlBySubject: {
          ...(currentBooklet.atlBySubject || {}),
          [arabicSubjectKey]: currentArabicATL,
        },
        subjects: {
          ...(currentBooklet.subjects || {}),
          [arabicSubjectKey]: {
            ...currentArabicReport,
            subject: arabicSubjectKey,
            teacherName: (currentArabicReport.teacherName || defaultTeacherName || '').trim(),
            lastUpdated: new Date().toISOString(),
            updatedBy: (currentArabicReport.teacherName || defaultTeacherName || 'Professeur Arabe').trim(),
          },
        },
        lastUpdatedBy: (currentArabicReport.teacherName || defaultTeacherName || 'Professeur Arabe').trim(),
      };

      const saved = await saveBooklet(toSave);
      setBooklets(prev => ({ ...prev, [currentStudent.id]: saved }));
      setDirtyStudentIds(prev => ({ ...prev, [currentStudent.id]: false }));
      showToast('success', `تم حفظ دفتر التلميذ "${currentStudent.name}" بنجاح!`);

      if (goToNext && currentStudentIdx >= 0 && currentStudentIdx < students.length - 1) {
        setSelectedStudentId(students[currentStudentIdx + 1].id);
      }
    } catch (err: any) {
      showToast('error', `خطأ أثناء الحفظ: ${err?.message || 'تعذر الاتصال بالخادم'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateArabicCommentAI = async () => {
    if (!currentStudent) return;
    setIsGeneratingAI(true);
    try {
      const generated = await generateBookletObservationWithAI({
        studentName: currentStudent.name,
        grade: selectedGrade,
        subject: arabicSubjectKey,
        teacherName: currentArabicReport.teacherName || defaultTeacherName,
        criteriaScores: {
          A: currentArabicReport.criteria.A?.final ?? currentArabicReport.criteria.A?.t1 ?? null,
          B: currentArabicReport.criteria.B?.final ?? currentArabicReport.criteria.B?.t1 ?? null,
          C: currentArabicReport.criteria.C?.final ?? currentArabicReport.criteria.C?.t1 ?? null,
          D: currentArabicReport.criteria.D?.final ?? currentArabicReport.criteria.D?.t1 ?? null,
        },
        criteriaDetails: currentArabicReport.criteria,
        seuil32: currentArabicReport.seuil32,
        finalGrade: currentArabicReport.finalGrade,
        atlRatings: currentArabicATL,
        term,
        customGuidance,
      });

      handleUpdateObservation(generated);
      showToast('success', 'تم توليد الملاحظة التربوية باللغة العربية بناءً على الجدولين بنجاح!');
    } catch (err: any) {
      showToast('error', `خطأ في توليد التعليق بالذكاء الاصطناعي: ${err?.message || err}`);
    } finally {
      setIsGeneratingAI(false);
    }
  };

  const isDp = isDPGrade(selectedGrade);

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-slate-100 flex flex-col text-slate-900"
      style={{ fontFamily: "'Cairo', 'Segoe UI', Tahoma, sans-serif" }}
    >
      {/* ── En-tête officiel arabe ── */}
      <header className="bg-gradient-to-l from-[#0b2f5c] via-[#13427a] to-[#0b3b70] text-white shadow-lg sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white p-1 shadow-inner flex items-center justify-center flex-shrink-0">
              <img src="/logo-alkawtar.png" alt="Al-Kawthar" className="w-full h-full object-contain" />
            </div>
            <div>
              <h1 className="font-extrabold text-base sm:text-lg leading-snug flex items-center gap-2">
                <BookOpen size={19} className="text-sky-300 flex-shrink-0" />
                <span>بوابة أستاذ اللغة العربية — الدفاتر المدرسية</span>
              </h1>
              <p className="text-xs text-sky-200 mt-0.5">
                مدارس الكوثر العالمية · اكتساب اللغة (اللغة العربية) ·{' '}
                <span className="font-bold text-white" dir="ltr">
                  {selectedGrade} ({isDp ? 'Programme du Diplôme' : 'PEI'})
                </span>{' '}
                · {schoolYear}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Sélecteur de classe */}
            <div className="flex items-center gap-1.5 bg-white/15 border border-white/20 px-3 py-1.5 rounded-xl text-xs">
              <span className="text-sky-100 font-semibold">الصف :</span>
              {lockGrade ? (
                <span className="font-extrabold text-white px-1.5" dir="ltr">
                  {selectedGrade}
                </span>
              ) : (
                <select
                  value={selectedGrade}
                  onChange={e => setSelectedGrade(e.target.value)}
                  dir="ltr"
                  className="bg-[#0b2f5c] text-white rounded-lg px-2 py-0.5 font-bold outline-none border border-white/25"
                >
                  <optgroup label="Cycle PEI">
                    {ALL_GRADES.filter(g => !isDPGrade(g)).map(g => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Programme du Diplôme (DP)">
                    {ALL_GRADES.filter(g => isDPGrade(g)).map(g => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </optgroup>
                </select>
              )}
            </div>

            {/* Sélecteur de semestre */}
            <div className="flex items-center gap-1.5 bg-white/15 border border-white/20 px-3 py-1.5 rounded-xl text-xs">
              <span className="text-sky-100 font-semibold">الفصل :</span>
              <select
                value={term}
                onChange={e => setTerm(e.target.value as 'Semestre 1' | 'Semestre 2')}
                className="bg-[#0b2f5c] text-white rounded-lg px-2 py-0.5 font-bold outline-none border border-white/25"
              >
                <option value="Semestre 1">الفصل الدراسي الأول (S1)</option>
                <option value="Semestre 2">الفصل الدراسي الثاني (S2)</option>
              </select>
            </div>

            {/* Avancement de la classe */}
            <div className="flex items-center gap-1.5 bg-emerald-500/20 border border-emerald-300/40 px-3 py-1.5 rounded-xl text-xs font-bold text-emerald-100">
              <CheckCircle2 size={14} className="text-emerald-300" />
              <span>
                مكتمل : {completionSummary.complete} / {completionSummary.total}
              </span>
            </div>

            {onExit && (
              <button
                onClick={onExit}
                className="flex items-center gap-1 px-3 py-1.5 bg-white/10 hover:bg-white/20 rounded-xl text-xs font-semibold transition border border-white/15"
              >
                <ArrowRight size={14} />
                <span>الموقع الرئيسي</span>
              </button>
            )}
          </div>
        </div>

        {/* Barre rapide de sélection de toutes les classes (PEI 1 à PEI 5 + DP 1 & DP 2) */}
        {!lockGrade && (
          <div className="bg-[#082447]/95 border-t border-white/10">
            <div className="max-w-7xl mx-auto px-4 py-2 flex items-center gap-2 overflow-x-auto">
              <span className="text-[11px] font-bold text-sky-200 flex-shrink-0 ml-1">
                اختر الصف مباشرة :
              </span>
              <div className="flex items-center gap-1.5 flex-shrink-0" dir="ltr">
                {ALL_GRADES.filter(g => !isDPGrade(g)).map(g => {
                  const active = selectedGrade === g;
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setSelectedGrade(g)}
                      className={`px-3 py-1 rounded-lg text-xs font-extrabold transition ${
                        active
                          ? 'bg-white text-[#0b2f5c] shadow-sm'
                          : 'bg-white/10 text-sky-100 hover:bg-white/20'
                      }`}
                    >
                      {g}
                    </button>
                  );
                })}
                <span className="w-px h-5 bg-white/25 mx-1" />
                {ALL_GRADES.filter(g => isDPGrade(g)).map(g => {
                  const active = selectedGrade === g;
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setSelectedGrade(g)}
                      className={`px-3 py-1 rounded-lg text-xs font-extrabold transition ${
                        active
                          ? 'bg-amber-400 text-[#082447] shadow-sm'
                          : 'bg-indigo-500/35 text-amber-200 hover:bg-indigo-500/55 border border-amber-300/30'
                      }`}
                    >
                      {g}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Notification Toast */}
      {toast && (
        <div className="fixed bottom-5 left-5 z-50 animate-in fade-in slide-in-from-bottom-3">
          <div
            className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-xl border text-sm font-bold ${
              toast.type === 'success'
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-rose-600 text-white border-rose-500'
            }`}
          >
            {toast.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* ── Contenu principal : Sidebar Élèves + Formulaire Arabe ── */}
      <div className="max-w-7xl mx-auto w-full flex-1 flex flex-col lg:flex-row gap-5 p-4 sm:p-5">
        {/* Liste des élèves de la classe */}
        <aside className="w-full lg:w-72 flex-shrink-0 bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden lg:max-h-[calc(100vh-110px)] lg:sticky lg:top-[84px]">
          <div className="p-3.5 bg-slate-50 border-b border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-extrabold text-sm text-[#0b2f5c] flex items-center gap-1.5">
                <Users size={16} className="text-blue-600" />
                <span>تلاميذ الصف ({students.length})</span>
              </h2>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800" dir="ltr">
                {selectedGrade}
              </span>
            </div>

            <div className="relative">
              <Search size={14} className="absolute right-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="ابحث عن تلميذ أو رقم القيد..."
                className="w-full pr-9 pl-3 py-1.5 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-blue-400"
              />
            </div>

            {sectionCounts.hasAny && (
              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => setSectionFilter('all')}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                    sectionFilter === 'all'
                      ? 'bg-[#0b2f5c] border-[#0b2f5c] text-white'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  الكل ({students.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSectionFilter('filles')}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                    sectionFilter === 'filles'
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100'
                  }`}
                >
                  قسم البنات ({sectionCounts.filles})
                </button>
                <button
                  type="button"
                  onClick={() => setSectionFilter('garcons')}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                    sectionFilter === 'garcons'
                      ? 'bg-sky-600 border-sky-600 text-white'
                      : 'bg-sky-50 border-sky-200 text-sky-800 hover:bg-sky-100'
                  }`}
                >
                  قسم الأولاد ({sectionCounts.garcons})
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-64 lg:max-h-none">
            {loading ? (
              <div className="p-8 text-center text-slate-400 flex flex-col items-center gap-2">
                <Loader2 size={22} className="animate-spin text-blue-500" />
                <span className="text-xs">جاري تحميل قائمة التلاميذ...</span>
              </div>
            ) : filteredStudents.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                لا يوجد تلاميذ مسجلون في هذا الصف حالياً.
              </div>
            ) : (() => {
              const renderArabicStudentBtn = (stu: ClassStudent, displayIdx: number) => {
                const isSelected = stu.id === selectedStudentId;
                const status = getStudentCompletionStatus(stu.id);
                const isDirty = Boolean(dirtyStudentIds[stu.id]);

                return (
                  <button
                    key={stu.id}
                    type="button"
                    onClick={() => setSelectedStudentId(stu.id)}
                    className={`w-full text-right px-3.5 py-3 flex items-center justify-between gap-2 transition ${
                      isSelected
                        ? 'bg-blue-50 border-r-4 border-[#0b2f5c]'
                        : 'hover:bg-slate-50 border-r-4 border-transparent'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span
                        className={`w-6 h-6 rounded-lg text-[11px] font-extrabold flex items-center justify-center flex-shrink-0 ${
                          isSelected ? 'bg-[#0b2f5c] text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {displayIdx + 1}
                      </span>
                      <div className="min-w-0">
                        <p
                          className={`text-xs font-bold truncate ${
                            isSelected ? 'text-[#0b2f5c]' : 'text-slate-800'
                          }`}
                        >
                          {stu.name}
                        </p>
                        {stu.studentNumber && (
                          <span className="block text-[10px] font-mono text-slate-500" dir="ltr">
                            {stu.studentNumber}
                          </span>
                        )}
                        {isDirty && (
                          <span className="text-[10px] font-bold text-amber-600">• تعديل غير محفوظ</span>
                        )}
                      </div>
                    </div>

                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full flex-shrink-0 ${
                        status === 'complete'
                          ? 'bg-emerald-100 text-emerald-700'
                          : status === 'partial'
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-slate-100 text-slate-400'
                      }`}
                    >
                      {status === 'complete' ? 'مكتمل ✓' : status === 'partial' ? 'جزئي' : 'فارغ'}
                    </span>
                  </button>
                );
              };

              if (!sectionCounts.hasAny || sectionFilter !== 'all') {
                return filteredStudents.map((stu, idx) => renderArabicStudentBtn(stu, idx));
              }

              const groups = [
                {
                  key: 'filles',
                  label: 'قسم البنات',
                  cls: 'bg-rose-50 text-rose-800 border-y border-rose-200',
                  items: filteredStudents.filter(s => normalizeStudentSection(s.section) === 'filles'),
                },
                {
                  key: 'garcons',
                  label: 'قسم الأولاد',
                  cls: 'bg-sky-50 text-sky-800 border-y border-sky-200',
                  items: filteredStudents.filter(s => normalizeStudentSection(s.section) === 'garcons'),
                },
                {
                  key: 'unassigned',
                  label: 'غير مصنف',
                  cls: 'bg-slate-100 text-slate-600 border-y border-slate-200',
                  items: filteredStudents.filter(s => normalizeStudentSection(s.section) === ''),
                },
              ].filter(g => g.items.length > 0);

              return groups.map(group => (
                <div key={group.key}>
                  <div className={`px-3.5 py-1.5 text-[11px] font-extrabold flex items-center justify-between ${group.cls}`}>
                    <span>{group.label}</span>
                    <span>{group.items.length}</span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {group.items.map((stu, idx) => renderArabicStudentBtn(stu, idx))}
                  </div>
                </div>
              ));
            })()}
          </div>
        </aside>

        {/* Zone principale de saisie pour l'élève sélectionné */}
        <main className="flex-1 min-w-0 space-y-5">
          {loading ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-16 text-center flex flex-col items-center gap-3">
              <Loader2 size={32} className="animate-spin text-blue-600" />
              <p className="text-sm font-bold text-slate-600">جاري تحميل بيانات الدفاتر المدرسية...</p>
            </div>
          ) : !currentStudent || !currentBooklet ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-14 text-center space-y-2">
              <User size={40} className="mx-auto text-slate-300" />
              <p className="font-bold text-slate-700">لا يوجد تلاميذ في الصف {selectedGrade}</p>
              <p className="text-xs text-slate-500">
                يرجى التواصل مع إدارة المدرسة لإضافة قائمة التلاميذ لهذا الصف.
              </p>
            </div>
          ) : (
            <>
              {/* Barre d'identité de l'élève + navigation + boutons d'enregistrement */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#0b2f5c] to-blue-600 text-white flex items-center justify-center font-extrabold text-lg shadow-sm">
                    {currentStudent.name.charAt(0)}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-lg font-extrabold text-[#0b2f5c]">{currentStudent.name}</h2>
                      <span
                        className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-sky-100 text-[#0b2f5c]"
                        dir="ltr"
                      >
                        {selectedGrade}
                      </span>
                      {normalizeStudentSection(currentStudent.section) && (
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                            normalizeStudentSection(currentStudent.section) === 'filles'
                              ? 'bg-rose-50 text-rose-800 border-rose-200'
                              : 'bg-sky-50 text-sky-800 border-sky-200'
                          }`}
                        >
                          {normalizeStudentSection(currentStudent.section) === 'filles' ? 'قسم البنات' : 'قسم الأولاد'}
                        </span>
                      )}
                      {dirtyStudentIds[currentStudent.id] && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                          تعديلات بانتظار الحفظ
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      التلميذ {currentStudentIdx + 1} من {students.length} ·{' '}
                      {term === 'Semestre 1' ? 'الفصل الدراسي الأول' : 'الفصل الدراسي الثاني'} · {schoolYear}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Navigation précédent / suivant */}
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                    <button
                      type="button"
                      disabled={currentStudentIdx <= 0}
                      onClick={() => setSelectedStudentId(students[currentStudentIdx - 1].id)}
                      className="p-1.5 rounded-lg hover:bg-white disabled:opacity-35 transition text-slate-700"
                      title="التلميذ السابق"
                    >
                      <ChevronRight size={18} />
                    </button>
                    <button
                      type="button"
                      disabled={currentStudentIdx < 0 || currentStudentIdx >= students.length - 1}
                      onClick={() => setSelectedStudentId(students[currentStudentIdx + 1].id)}
                      className="p-1.5 rounded-lg hover:bg-white disabled:opacity-35 transition text-slate-700"
                      title="التلميذ التالي"
                    >
                      <ChevronLeft size={18} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSaveCurrent(false)}
                    disabled={saving}
                    className="flex items-center gap-2 px-4 py-2.5 bg-[#0b2f5c] hover:bg-[#13427a] text-white text-xs font-extrabold rounded-xl shadow-sm transition disabled:opacity-60"
                  >
                    {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                    <span>حفظ</span>
                  </button>

                  {currentStudentIdx >= 0 && currentStudentIdx < students.length - 1 && (
                    <button
                      type="button"
                      onClick={() => handleSaveCurrent(true)}
                      disabled={saving}
                      className="flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold rounded-xl shadow-sm transition disabled:opacity-60"
                    >
                      <Check size={15} />
                      <span>حفظ والتالي</span>
                    </button>
                  )}
                </div>
              </div>

              {/* ── القسم 1 : مهارات أساليب التعلم (ATL) ── */}
              <section className="bg-white rounded-2xl border border-sky-200 shadow-sm p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-extrabold text-sm text-[#0b2f5c] flex items-center gap-2">
                      <GraduationCap size={18} className="text-sky-600" />
                      <span>مهارات أساليب التعلم (ATL) — اللغة العربية</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      حدّد مستوى إتقان التلميذ لكل مهارة (E ممتاز · A مكتسب · PA مكتسب جزئياً · I غير كافٍ).
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  {ARABIC_ATL_SKILLS.map(skill => {
                    const currentVal = currentArabicATL[skill.key] || 'A';
                    return (
                      <div
                        key={skill.key}
                        className="bg-sky-50/60 border border-sky-200 rounded-xl p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-extrabold text-[#0b2f5c]">{skill.arLabel}</span>
                          <span className="text-[10px] font-semibold text-slate-400" dir="ltr">
                            {skill.frLabel}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {ARABIC_ATL_OPTIONS.map(opt => {
                            const active = currentVal === opt.code;
                            return (
                              <button
                                key={opt.code}
                                type="button"
                                onClick={() => handleUpdateATL(skill.key, opt.code)}
                                className={`px-2 py-1.5 rounded-lg text-[11px] font-extrabold border transition text-center ${
                                  active
                                    ? opt.color + ' shadow-xs'
                                    : 'bg-white text-slate-600 border-slate-200 hover:border-sky-400'
                                }`}
                              >
                                <span dir="ltr">{opt.code}</span> · {opt.arLabel}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* ── القسم 2 : جدول معايير التقييم بالضبط كما يظهر في الدفتر الرسمي ── */}
              <section className="bg-white rounded-2xl border-2 border-[#0b2f5c] shadow-sm overflow-hidden">
                {/* En-tête bleu foncé identique au livret arabe */}
                <div className="bg-[#0b2f5c] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <span className="font-extrabold text-base">اكتساب اللغة (اللغة العربية)</span>
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-bold text-sky-200">الأستاذ :</label>
                    <input
                      type="text"
                      value={currentArabicReport.teacherName || defaultTeacherName}
                      onChange={e => handleUpdateTeacherName(e.target.value)}
                      placeholder="اكتب اسم الأستاذ هنا..."
                      className="bg-white/15 border border-white/30 text-white placeholder-sky-200/70 rounded-lg px-3 py-1 text-xs font-bold outline-none focus:bg-white focus:text-slate-900 transition w-52"
                    />
                  </div>
                </div>

                {/* Tableau RTL des 4 critères */}
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-center">
                    <thead>
                      <tr className="bg-[#cce2fb] text-[#082447] text-xs font-extrabold border-b border-[#1c4b82]">
                        <th className="py-2.5 px-2 border-l border-[#1c4b82] w-16">المعيار</th>
                        <th className="py-2.5 px-3 border-l border-[#1c4b82] min-w-[140px]">
                          معايير التقييم
                          <br />— الأهداف المحددة لـ IB
                        </th>
                        <th className="py-2.5 px-2 border-l border-[#1c4b82] w-28">
                          الفصل الدراسي الأول
                          <br />/ 8
                        </th>
                        <th className="py-2.5 px-2 border-l border-[#1c4b82] w-28">
                          الفصل الدراسي الثاني
                          <br />/ 8
                        </th>
                        <th className="py-2.5 px-2 border-l border-[#1c4b82] w-28">
                          المستوى النهائي
                          <br />/ 8
                        </th>
                        <th className="py-2.5 px-2 border-l border-[#1c4b82] w-28">
                          حدّ الإسناد
                          <br />/ 32
                        </th>
                        <th className="py-2.5 px-2 w-28">
                          الدرجة النهائية
                          <br />/ 8
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(['A', 'B', 'C', 'D'] as const).map((crit, idx) => {
                        const row = currentArabicReport.criteria[crit];
                        return (
                          <tr key={crit} className="border-b border-[#1c4b82]">
                            <td
                              className="bg-[#cce2fb] font-extrabold text-base text-[#082447] py-2.5 border-l border-[#1c4b82]"
                              dir="ltr"
                            >
                              {crit}
                            </td>
                            <td className="font-extrabold text-sm text-[#082447] py-2.5 px-3 border-l border-[#1c4b82]">
                              {ARABIC_CRITERIA_META[crit]}
                            </td>
                            <td className="p-2 border-l border-[#1c4b82]">
                              <input
                                type="number"
                                min={0}
                                max={8}
                                value={row?.t1 ?? ''}
                                onChange={e => handleUpdateCriterionScore(crit, 't1', e.target.value)}
                                placeholder="—"
                                dir="ltr"
                                className="w-16 text-center font-extrabold text-sm py-1.5 rounded-lg border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none bg-slate-50 focus:bg-white"
                              />
                            </td>
                            <td className="p-2 border-l border-[#1c4b82]">
                              <input
                                type="number"
                                min={0}
                                max={8}
                                value={row?.t2 ?? ''}
                                onChange={e => handleUpdateCriterionScore(crit, 't2', e.target.value)}
                                placeholder="—"
                                dir="ltr"
                                className="w-16 text-center font-extrabold text-sm py-1.5 rounded-lg border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none bg-slate-50 focus:bg-white"
                              />
                            </td>
                            <td className="p-2 border-l border-[#1c4b82] bg-blue-50/40">
                              <input
                                type="number"
                                min={0}
                                max={8}
                                value={row?.final ?? ''}
                                onChange={e => handleUpdateCriterionScore(crit, 'final', e.target.value)}
                                placeholder="—"
                                dir="ltr"
                                className="w-16 text-center font-extrabold text-sm py-1.5 rounded-lg border border-blue-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-200 outline-none bg-white text-[#0b2f5c]"
                              />
                            </td>
                            {idx === 0 && (
                              <>
                                <td
                                  rowSpan={4}
                                  className="border-l border-[#1c4b82] bg-slate-50/70 align-middle"
                                >
                                  <div className="text-2xl font-black text-[#0b2f5c]" dir="ltr">
                                    {currentArabicReport.seuil32 ?? '—'}
                                  </div>
                                  <div className="text-[11px] font-bold text-slate-400">من 32</div>
                                </td>
                                <td rowSpan={4} className="bg-sky-50/60 align-middle">
                                  <div className="text-3xl font-black text-[#0b2f5c]" dir="ltr">
                                    {currentArabicReport.finalGrade ?? '—'}
                                  </div>
                                  <div className="text-[11px] font-bold text-slate-500">مستوى IB (1-7)</div>
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* ── القسم 3 : الملاحظات التربوية + التوليد التلقائي بالذكاء الاصطناعي ── */}
                <div className="bg-[#cce2fb] px-4 py-2.5 border-b border-[#1c4b82] flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-sm text-[#082447]">الملاحظات التربوية</span>
                  <button
                    type="button"
                    onClick={handleGenerateArabicCommentAI}
                    disabled={isGeneratingAI}
                    className="flex items-center gap-2 px-4 py-1.5 bg-gradient-to-l from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white rounded-xl text-xs font-extrabold shadow-sm transition disabled:opacity-60"
                  >
                    {isGeneratingAI ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Wand2 size={14} />
                    )}
                    <span>
                      {isGeneratingAI
                        ? 'جاري صياغة التعليق بالعربية...'
                        : 'توليد التعليق بالذكاء الاصطناعي (العربية)'}
                    </span>
                  </button>
                </div>

                <div className="p-4 space-y-3 bg-white">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 flex-shrink-0">
                      <Sparkles size={14} className="text-indigo-500" />
                      <span>توجيه إضافي (اختياري) :</span>
                    </div>
                    <input
                      type="text"
                      value={customGuidance}
                      onChange={e => setCustomGuidance(e.target.value)}
                      placeholder="مثال: تلميذ مجتهد ومشارك بفعالية، يحتاج إلى مزيد من التركيز في الإملاء..."
                      className="flex-1 text-xs px-3 py-2 rounded-xl border border-slate-200 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 outline-none bg-slate-50 focus:bg-white"
                    />
                  </div>

                  <textarea
                    rows={4}
                    dir="rtl"
                    value={currentArabicReport.observations || ''}
                    onChange={e => handleUpdateObservation(e.target.value)}
                    placeholder="اكتب الملاحظة التربوية باللغة العربية هنا، أو اضغط على زر «توليد التعليق بالذكاء الاصطناعي» لصياغة تعليق احترافي بناءً على الدرجات ومهارات ATL..."
                    className="w-full text-sm leading-relaxed p-3.5 rounded-xl border border-slate-300 focus:border-[#0b2f5c] focus:ring-2 focus:ring-blue-100 outline-none resize-y text-slate-800"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <p className="text-[11px] text-slate-500">
                      تُحفظ الدرجات والملاحظات مباشرة في الدفتر المدرسي الرسمي للتلميذ دون الحاجة لأي إجراء إضافي.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveCurrent(false)}
                        disabled={saving}
                        className="flex items-center gap-2 px-5 py-2.5 bg-[#0b2f5c] hover:bg-[#13427a] text-white text-xs font-extrabold rounded-xl shadow-sm transition disabled:opacity-60"
                      >
                        {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                        <span>حفظ بيانات التلميذ</span>
                      </button>
                      {currentStudentIdx >= 0 && currentStudentIdx < students.length - 1 && (
                        <button
                          type="button"
                          onClick={() => handleSaveCurrent(true)}
                          disabled={saving}
                          className="flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold rounded-xl shadow-sm transition disabled:opacity-60"
                        >
                          <Check size={15} />
                          <span>حفظ والانتقال للتلميذ التالي</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
};

export default ArabicBookletTeacherPortal;
