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
  getEnglishBookletSubjectForGrade,
} from '../services/studentBookletService';
import {
  fetchAllStudents,
  normalizeGradeLabel,
  normalizeStudentSection,
  sortStudentsBySectionAndName,
} from '../services/studentRosterService';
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
  Check,
  AlertCircle,
  Lock,
} from 'lucide-react';

interface EnglishBookletTeacherPortalProps {
  initialGrade?: string;
  initialTerm?: string;
  lockGrade?: boolean;
}

const ENGLISH_CRITERIA_META: Record<'A' | 'B' | 'C' | 'D', string> = {
  A: 'Listening',
  B: 'Reading',
  C: 'Speaking',
  D: 'Writing',
};

const ENGLISH_ATL_SKILLS: { key: keyof StudentATLSkillRatings; label: string; subtitle: string }[] = [
  { key: 'communication', label: 'Communication', subtitle: 'Language & expression' },
  { key: 'collaboration', label: 'Collaboration', subtitle: 'Teamwork & social' },
  { key: 'autogestion', label: 'Self-management', subtitle: 'Organization & focus' },
  { key: 'recherche', label: 'Research', subtitle: 'Information literacy' },
  { key: 'reflexion', label: 'Thinking', subtitle: 'Critical & creative' },
];

const ENGLISH_ATL_OPTIONS: { code: ATLLevel; label: string; color: string }[] = [
  { code: 'E', label: 'Exemplary', color: 'bg-emerald-600 text-white border-emerald-600' },
  { code: 'A', label: 'Achieved', color: 'bg-teal-600 text-white border-teal-600' },
  { code: 'PA', label: 'Partially', color: 'bg-amber-500 text-white border-amber-500' },
  { code: 'I', label: 'Insufficient', color: 'bg-rose-600 text-white border-rose-600' },
];

const TEACHER_NAME_STORAGE_KEY = 'alkawthar_english_portal_teacher_name';

function normalizeTermParam(raw?: string): 'Semestre 1' | 'Semestre 2' {
  const s = String(raw || '').trim().toLowerCase();
  return s.includes('2') || s.includes('3') ? 'Semestre 2' : 'Semestre 1';
}

export const EnglishBookletTeacherPortal: React.FC<EnglishBookletTeacherPortalProps> = ({
  initialGrade = 'PEI 1',
  initialTerm = 'Semestre 1',
  lockGrade = false,
}) => {
  const resolvedInitialGrade = useMemo(() => {
    const norm = normalizeGradeLabel(initialGrade || 'PEI 1');
    return ALL_GRADES.includes(norm) ? norm : 'PEI 1';
  }, [initialGrade]);

  const [selectedGrade, setSelectedGrade] = useState<string>(resolvedInitialGrade);
  const [term, setTerm] = useState<'Semestre 1' | 'Semestre 2'>(() => normalizeTermParam(initialTerm));
  const schoolYear = CURRENT_BOOKLET_SCHOOL_YEAR;

  const englishSubjectKey = useMemo(
    () => getEnglishBookletSubjectForGrade(selectedGrade),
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
  const [saving, setSaving] = useState<boolean>(false);
  const [isGeneratingAI, setIsGeneratingAI] = useState<boolean>(false);
  const [customGuidance, setCustomGuidance] = useState<string>('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [dirtyStudentIds, setDirtyStudentIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setSectionFilter('all');
  }, [selectedGrade]);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast(prev => (prev?.message === message ? null : prev));
    }, 4000);
  }, []);

  const handleDefaultTeacherChange = (val: string) => {
    setDefaultTeacherName(val);
    try {
      localStorage.setItem(TEACHER_NAME_STORAGE_KEY, val);
    } catch {}
  };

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
        const ordered = sortStudentsBySectionAndName(stuList);
        setSelectedStudentId(ordered.length > 0 ? ordered[0].id : null);
      } catch (err) {
        console.error('Error loading English booklet portal:', err);
        if (active) {
          showToast('error', 'Unable to load the student roster. Please try again.');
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

  const currentFilteredIdx = useMemo(
    () => filteredStudents.findIndex(s => s.id === selectedStudentId),
    [filteredStudents, selectedStudentId]
  );

  const currentBooklet = useMemo(() => {
    if (!currentStudent) return null;
    return (
      booklets[currentStudent.id] ||
      createDefaultBooklet(currentStudent, selectedGrade, schoolYear, term)
    );
  }, [currentStudent, booklets, selectedGrade, schoolYear, term]);

  const getEnglishReportFromBooklet = useCallback(
    (b: StudentBooklet | null): StudentSubjectReport => {
      const existing =
        b?.subjects?.[englishSubjectKey] ||
        b?.subjects?.['Acquisition de langues (Anglais)'] ||
        b?.subjects?.['Acquisition de langues – Anglais'] ||
        b?.subjects?.['Acquisition de langues'];

      return {
        subject: englishSubjectKey,
        teacherName: existing?.teacherName || defaultTeacherName || '',
        criteria: {
          A: {
            name: ENGLISH_CRITERIA_META.A,
            t1: existing?.criteria?.A?.t1 ?? null,
            t2: existing?.criteria?.A?.t2 ?? null,
            final: existing?.criteria?.A?.final ?? null,
            manualT1: existing?.criteria?.A?.manualT1,
            manualT2: existing?.criteria?.A?.manualT2,
            manualFinal: existing?.criteria?.A?.manualFinal,
          },
          B: {
            name: ENGLISH_CRITERIA_META.B,
            t1: existing?.criteria?.B?.t1 ?? null,
            t2: existing?.criteria?.B?.t2 ?? null,
            final: existing?.criteria?.B?.final ?? null,
            manualT1: existing?.criteria?.B?.manualT1,
            manualT2: existing?.criteria?.B?.manualT2,
            manualFinal: existing?.criteria?.B?.manualFinal,
          },
          C: {
            name: ENGLISH_CRITERIA_META.C,
            t1: existing?.criteria?.C?.t1 ?? null,
            t2: existing?.criteria?.C?.t2 ?? null,
            final: existing?.criteria?.C?.final ?? null,
            manualT1: existing?.criteria?.C?.manualT1,
            manualT2: existing?.criteria?.C?.manualT2,
            manualFinal: existing?.criteria?.C?.manualFinal,
          },
          D: {
            name: ENGLISH_CRITERIA_META.D,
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
    [englishSubjectKey, defaultTeacherName]
  );

  const currentEnglishReport = useMemo(
    () => getEnglishReportFromBooklet(currentBooklet),
    [currentBooklet, getEnglishReportFromBooklet]
  );

  const currentEnglishATL: StudentATLSkillRatings = useMemo(() => {
    const existing =
      currentBooklet?.atlBySubject?.[englishSubjectKey] ||
      currentBooklet?.atlBySubject?.['Acquisition de langues (Anglais)'] ||
      currentBooklet?.atlBySubject?.['Acquisition de langues – Anglais'] ||
      currentBooklet?.atlBySubject?.['Acquisition de langues'];
    return {
      communication: existing?.communication || 'A',
      collaboration: existing?.collaboration || 'A',
      autogestion: existing?.autogestion || 'A',
      recherche: existing?.recherche || 'A',
      reflexion: existing?.reflexion || 'A',
    };
  }, [currentBooklet, englishSubjectKey]);

  const getStudentCompletionStatus = useCallback(
    (stuId: string): 'complete' | 'partial' | 'empty' => {
      const b = booklets[stuId];
      if (!b) return 'empty';
      const rep = getEnglishReportFromBooklet(b);
      const hasScore = (['A', 'B', 'C', 'D'] as const).some(
        c => typeof rep.criteria[c]?.final === 'number' && (rep.criteria[c]?.final ?? 0) > 0
      );
      const hasObs = Boolean((rep.observations || '').trim());
      if (hasScore && hasObs) return 'complete';
      if (hasScore || hasObs) return 'partial';
      return 'empty';
    },
    [booklets, getEnglishReportFromBooklet]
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
        [englishSubjectKey]: {
          ...currentEnglishATL,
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
        [englishSubjectKey]: {
          ...currentEnglishReport,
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
    const nextCriteria = { ...currentEnglishReport.criteria };
    const existing = nextCriteria[crit] || {
      name: ENGLISH_CRITERIA_META[crit],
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
        [englishSubjectKey]: {
          ...currentEnglishReport,
          teacherName: currentEnglishReport.teacherName || defaultTeacherName,
          criteria: nextCriteria,
          seuil32: hasAny ? total : null,
          finalGrade,
        },
      },
    }));
  };

  const handleUnlockManualCriterion = (
    crit: 'A' | 'B' | 'C' | 'D',
    field: 't1' | 't2' | 'final'
  ) => {
    const manualKey = field === 't1' ? 'manualT1' : field === 't2' ? 'manualT2' : 'manualFinal';
    const nextCriteria = {
      ...currentEnglishReport.criteria,
      [crit]: {
        ...currentEnglishReport.criteria[crit],
        [manualKey]: false,
      },
    };
    updateCurrentBooklet(b => ({
      ...b,
      subjects: {
        ...(b.subjects || {}),
        [englishSubjectKey]: {
          ...currentEnglishReport,
          criteria: nextCriteria,
        },
      },
    }));
    showToast('success', `Criterion ${crit} unlocked — automatic sync from evaluations is re-enabled.`);
  };

  const handleUpdateObservation = (text: string) => {
    updateCurrentBooklet(b => ({
      ...b,
      subjects: {
        ...(b.subjects || {}),
        [englishSubjectKey]: {
          ...currentEnglishReport,
          teacherName: currentEnglishReport.teacherName || defaultTeacherName,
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
          [englishSubjectKey]: currentEnglishATL,
        },
        subjects: {
          ...(currentBooklet.subjects || {}),
          [englishSubjectKey]: {
            ...currentEnglishReport,
            subject: englishSubjectKey,
            teacherName: (currentEnglishReport.teacherName || defaultTeacherName || '').trim(),
            lastUpdated: new Date().toISOString(),
            updatedBy: (currentEnglishReport.teacherName || defaultTeacherName || 'English Teacher').trim(),
          },
        },
        lastUpdatedBy: (currentEnglishReport.teacherName || defaultTeacherName || 'English Teacher').trim(),
      };

      const saved = await saveBooklet(toSave);
      setBooklets(prev => ({ ...prev, [currentStudent.id]: saved }));
      setDirtyStudentIds(prev => ({ ...prev, [currentStudent.id]: false }));
      showToast('success', `Report card saved for "${currentStudent.name}"!`);

      if (goToNext && currentFilteredIdx >= 0 && currentFilteredIdx < filteredStudents.length - 1) {
        setSelectedStudentId(filteredStudents[currentFilteredIdx + 1].id);
      }
    } catch (err: any) {
      showToast('error', `Save error: ${err?.message || 'Unable to reach server'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateEnglishCommentAI = async () => {
    if (!currentStudent) return;
    setIsGeneratingAI(true);
    try {
      const generated = await generateBookletObservationWithAI({
        studentName: currentStudent.name,
        grade: selectedGrade,
        subject: englishSubjectKey,
        teacherName: currentEnglishReport.teacherName || defaultTeacherName,
        criteriaScores: {
          A: currentEnglishReport.criteria.A?.final ?? currentEnglishReport.criteria.A?.t1 ?? null,
          B: currentEnglishReport.criteria.B?.final ?? currentEnglishReport.criteria.B?.t1 ?? null,
          C: currentEnglishReport.criteria.C?.final ?? currentEnglishReport.criteria.C?.t1 ?? null,
          D: currentEnglishReport.criteria.D?.final ?? currentEnglishReport.criteria.D?.t1 ?? null,
        },
        criteriaDetails: currentEnglishReport.criteria,
        seuil32: currentEnglishReport.seuil32,
        finalGrade: currentEnglishReport.finalGrade,
        atlRatings: currentEnglishATL,
        term,
        customGuidance,
      });

      handleUpdateObservation(generated);
      showToast('success', 'Professional English report comment generated successfully!');
    } catch (err: any) {
      showToast('error', `AI comment generation failed: ${err?.message || err}`);
    } finally {
      setIsGeneratingAI(false);
    }
  };

  const isDp = isDPGrade(selectedGrade);
  const peiGrades = ALL_GRADES.filter(g => !isDPGrade(g));
  const dpGrades = ALL_GRADES.filter(g => isDPGrade(g));

  return (
    <div dir="ltr" className="min-h-screen bg-slate-100 flex flex-col text-slate-900">
      {/* ── Header: Direct English Teachers Booklet Portal (no login, booklets only) ── */}
      <header className="bg-gradient-to-r from-[#0a3c4a] via-[#0f5868] to-[#0b4355] text-white shadow-lg sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shadow-inner">
              <BookOpen size={20} className="text-teal-200" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight flex items-center gap-2 flex-wrap">
                <span>Student Booklets — Language Acquisition (English)</span>
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-teal-300/20 border border-teal-200/40 text-teal-100">
                  {isDp ? 'IB DP' : 'IB MYP'}
                </span>
              </h1>
              <p className="text-xs text-teal-100/85">
                Al-Kawthar International Schools · {selectedGrade} · {term === 'Semestre 1' ? 'Semester 1' : 'Semester 2'} · {schoolYear}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Completion badge */}
            <div className="flex items-center gap-1.5 bg-white/10 border border-white/20 rounded-xl px-3 py-1.5 text-xs font-bold">
              <CheckCircle2 size={14} className="text-emerald-300" />
              <span>
                {completionSummary.complete}/{completionSummary.total} completed
              </span>
            </div>

            {/* Semester switcher */}
            <div className="flex items-center gap-1 bg-white/15 px-2.5 py-1 rounded-xl text-xs font-bold border border-white/20">
              <select
                value={term}
                onChange={e => setTerm(e.target.value as 'Semestre 1' | 'Semestre 2')}
                className="bg-transparent text-white outline-none cursor-pointer font-bold"
              >
                <option value="Semestre 1" className="bg-slate-900 text-white">Semester 1</option>
                <option value="Semestre 2" className="bg-slate-900 text-white">Semester 2</option>
              </select>
            </div>
          </div>
        </div>

        {/* Grade selector ribbon */}
        {!lockGrade && (
          <div className="bg-black/15 border-t border-white/10">
            <div className="max-w-7xl mx-auto px-4 py-2 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-teal-100/80 uppercase tracking-wide mr-1">
                Classes:
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {peiGrades.map(g => {
                  const active = g === selectedGrade;
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setSelectedGrade(g)}
                      className={`px-3 py-1 rounded-lg text-xs font-extrabold transition ${
                        active
                          ? 'bg-white text-[#0a3c4a] shadow-sm'
                          : 'bg-white/10 text-white hover:bg-white/20 border border-white/15'
                      }`}
                    >
                      {g}
                    </button>
                  );
                })}
                {dpGrades.map(g => {
                  const active = g === selectedGrade;
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setSelectedGrade(g)}
                      className={`px-3 py-1 rounded-lg text-xs font-extrabold transition ${
                        active
                          ? 'bg-amber-400 text-[#0a3c4a] shadow-sm'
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
        <div className="fixed bottom-5 right-5 z-50 animate-in fade-in slide-in-from-bottom-3">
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

      {/* ── Main Layout: Sidebar Student Roster + English Booklet Editor ── */}
      <div className="max-w-7xl mx-auto w-full flex-1 flex flex-col lg:flex-row gap-5 p-4 sm:p-5">
        {/* Student list sidebar */}
        <aside className="w-full lg:w-72 flex-shrink-0 bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden lg:max-h-[calc(100vh-110px)] lg:sticky lg:top-[84px]">
          <div className="p-3.5 bg-slate-50 border-b border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-extrabold text-sm text-[#0a3c4a] flex items-center gap-1.5">
                <Users size={16} className="text-teal-600" />
                <span>Students ({students.length})</span>
              </h2>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-teal-100 text-teal-800">
                {selectedGrade}
              </span>
            </div>

            <div className="relative">
              <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Search name or student ID..."
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-teal-400"
              />
            </div>

            {sectionCounts.hasAny && (
              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => setSectionFilter('all')}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                    sectionFilter === 'all'
                      ? 'bg-[#0a3c4a] border-[#0a3c4a] text-white'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  All ({students.length})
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
                  Girls ({sectionCounts.filles})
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
                  Boys ({sectionCounts.garcons})
                </button>
                {sectionCounts.unassigned > 0 && (
                  <button
                    type="button"
                    onClick={() => setSectionFilter('unassigned')}
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                      sectionFilter === 'unassigned'
                        ? 'bg-amber-600 border-amber-600 text-white'
                        : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                    }`}
                  >
                    Other ({sectionCounts.unassigned})
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-64 lg:max-h-none">
            {loading ? (
              <div className="p-8 text-center text-slate-400 flex flex-col items-center gap-2">
                <Loader2 size={22} className="animate-spin text-teal-600" />
                <span className="text-xs">Loading students...</span>
              </div>
            ) : filteredStudents.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No students found in {selectedGrade}.
              </div>
            ) : (() => {
              const renderStudentBtn = (stu: ClassStudent, displayIdx: number) => {
                const isSelected = stu.id === selectedStudentId;
                const status = getStudentCompletionStatus(stu.id);
                const isDirty = Boolean(dirtyStudentIds[stu.id]);

                return (
                  <button
                    key={stu.id}
                    type="button"
                    onClick={() => setSelectedStudentId(stu.id)}
                    className={`w-full text-left px-3.5 py-3 flex items-center justify-between gap-2 transition ${
                      isSelected
                        ? 'bg-teal-50 border-l-4 border-[#0a3c4a]'
                        : 'hover:bg-slate-50 border-l-4 border-transparent'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span
                        className={`w-6 h-6 rounded-lg text-[11px] font-extrabold flex items-center justify-center flex-shrink-0 ${
                          isSelected ? 'bg-[#0a3c4a] text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {displayIdx + 1}
                      </span>
                      <div className="min-w-0">
                        <p
                          className={`text-xs font-bold truncate ${
                            isSelected ? 'text-[#0a3c4a]' : 'text-slate-800'
                          }`}
                        >
                          {stu.name}
                        </p>
                        {stu.studentNumber && (
                          <span className="block text-[10px] font-mono text-slate-500">
                            {stu.studentNumber}
                          </span>
                        )}
                        {isDirty && (
                          <span className="text-[10px] font-bold text-amber-600">• Unsaved changes</span>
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
                      {status === 'complete' ? 'Done ✓' : status === 'partial' ? 'Partial' : 'Empty'}
                    </span>
                  </button>
                );
              };

              if (!sectionCounts.hasAny || sectionFilter !== 'all') {
                return filteredStudents.map((stu, idx) => renderStudentBtn(stu, idx));
              }

              const groups = [
                {
                  key: 'filles',
                  label: "Girls' Section",
                  cls: 'bg-rose-50 text-rose-800 border-y border-rose-200',
                  items: filteredStudents.filter(s => normalizeStudentSection(s.section) === 'filles'),
                },
                {
                  key: 'garcons',
                  label: "Boys' Section",
                  cls: 'bg-sky-50 text-sky-800 border-y border-sky-200',
                  items: filteredStudents.filter(s => normalizeStudentSection(s.section) === 'garcons'),
                },
                {
                  key: 'unassigned',
                  label: 'Unassigned',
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
                    {group.items.map((stu, idx) => renderStudentBtn(stu, idx))}
                  </div>
                </div>
              ));
            })()}
          </div>
        </aside>

        {/* Main form area for selected student */}
        <main className="flex-1 min-w-0 space-y-5">
          {loading ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-16 text-center flex flex-col items-center gap-3">
              <Loader2 size={32} className="animate-spin text-teal-600" />
              <p className="text-sm font-bold text-slate-600">Loading student booklets...</p>
            </div>
          ) : !currentStudent || !currentBooklet ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-14 text-center space-y-2">
              <User size={40} className="mx-auto text-slate-300" />
              <p className="font-bold text-slate-700">No students registered in {selectedGrade}</p>
              <p className="text-xs text-slate-500">
                Please contact the school administrator to add the student roster for this class.
              </p>
            </div>
          ) : (
            <>
              {/* Student identity + navigation + save */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#0a3c4a] to-teal-600 text-white flex items-center justify-center font-extrabold text-lg shadow-sm">
                    {currentStudent.name.charAt(0)}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-lg font-extrabold text-[#0a3c4a]">{currentStudent.name}</h2>
                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-teal-100 text-[#0a3c4a]">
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
                          {normalizeStudentSection(currentStudent.section) === 'filles' ? "Girls' Section" : "Boys' Section"}
                        </span>
                      )}
                      {dirtyStudentIds[currentStudent.id] && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                          Unsaved changes
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {currentStudent.studentNumber && (
                        <span className="font-mono font-bold text-slate-700 mr-2">
                          ID: {currentStudent.studentNumber}
                        </span>
                      )}
                      Student {currentFilteredIdx >= 0 ? currentFilteredIdx + 1 : 1} of {filteredStudents.length} ·{' '}
                      {term === 'Semestre 1' ? 'Semester 1' : 'Semester 2'} · {schoolYear}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                    <button
                      type="button"
                      disabled={currentFilteredIdx <= 0}
                      onClick={() => setSelectedStudentId(filteredStudents[currentFilteredIdx - 1].id)}
                      className="p-1.5 rounded-lg hover:bg-white disabled:opacity-35 transition text-slate-700"
                      title="Previous student"
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <button
                      type="button"
                      disabled={currentFilteredIdx < 0 || currentFilteredIdx >= filteredStudents.length - 1}
                      onClick={() => setSelectedStudentId(filteredStudents[currentFilteredIdx + 1].id)}
                      className="p-1.5 rounded-lg hover:bg-white disabled:opacity-35 transition text-slate-700"
                      title="Next student"
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSaveCurrent(false)}
                    disabled={saving}
                    className="flex items-center gap-2 px-4 py-2.5 bg-[#0a3c4a] hover:bg-[#0f5868] text-white text-xs font-extrabold rounded-xl shadow-sm transition disabled:opacity-60"
                  >
                    {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                    <span>Save</span>
                  </button>

                  {currentFilteredIdx >= 0 && currentFilteredIdx < filteredStudents.length - 1 && (
                    <button
                      type="button"
                      onClick={() => handleSaveCurrent(true)}
                      disabled={saving}
                      className="flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold rounded-xl shadow-sm transition disabled:opacity-60"
                    >
                      <Check size={15} />
                      <span>Save & Next</span>
                    </button>
                  )}
                </div>
              </div>

              {/* ── Section 1: ATL Skills ── */}
              <section className="bg-white rounded-2xl border border-teal-200 shadow-sm p-5 space-y-4">
                <div>
                  <h3 className="font-extrabold text-sm text-[#0a3c4a] flex items-center gap-2">
                    <GraduationCap size={18} className="text-teal-600" />
                    <span>Approaches to Learning (ATL) Skills — English</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Select the student's mastery level for each skill (E Exemplary · A Achieved · PA Partially · I Insufficient).
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  {ENGLISH_ATL_SKILLS.map(skill => {
                    const currentVal = currentEnglishATL[skill.key] || 'A';
                    return (
                      <div
                        key={skill.key}
                        className="bg-teal-50/50 border border-teal-200 rounded-xl p-3 space-y-2"
                      >
                        <div>
                          <span className="text-xs font-extrabold text-[#0a3c4a] block">{skill.label}</span>
                          <span className="text-[10px] font-medium text-slate-500">{skill.subtitle}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {ENGLISH_ATL_OPTIONS.map(opt => {
                            const active = currentVal === opt.code;
                            return (
                              <button
                                key={opt.code}
                                type="button"
                                onClick={() => handleUpdateATL(skill.key, opt.code)}
                                className={`px-2 py-1.5 rounded-lg text-[10px] font-extrabold border transition text-center ${
                                  active
                                    ? opt.color + ' shadow-xs'
                                    : 'bg-white text-slate-600 border-slate-200 hover:border-teal-400'
                                }`}
                              >
                                {opt.code} · {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* ── Section 2: Criteria Assessment Table ── */}
              <section className="bg-white rounded-2xl border-2 border-[#0a3c4a] shadow-sm overflow-hidden">
                <div className="bg-[#0a3c4a] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <span className="font-extrabold text-base">Language Acquisition (English)</span>
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-bold text-teal-200">Teacher:</label>
                    <input
                      type="text"
                      value={currentEnglishReport.teacherName || defaultTeacherName}
                      onChange={e => handleUpdateTeacherName(e.target.value)}
                      placeholder="Enter your name..."
                      className="bg-white/15 border border-white/30 text-white placeholder-teal-100/70 rounded-lg px-3 py-1 text-xs font-bold outline-none focus:bg-white focus:text-slate-900 transition w-52"
                    />
                  </div>
                </div>

                <div className="px-4 py-2 bg-teal-50/70 border-b border-teal-200 text-[11px] text-teal-900 flex items-center gap-1.5">
                  <Lock size={12} className="text-teal-700 flex-shrink-0" />
                  <span>
                    Scores from graded online evaluations sync automatically. If you edit a score manually, it is locked and takes priority over evaluation sync. Click the badge to unlock.
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-center">
                    <thead>
                      <tr className="bg-[#d2eef2] text-[#0a3c4a] text-xs font-extrabold border-b border-[#0f5868]">
                        <th className="py-2.5 px-2 border-r border-[#0f5868] w-16">Criterion</th>
                        <th className="py-2.5 px-3 border-r border-[#0f5868] min-w-[140px]">
                          IB Assessment Criteria
                          <br />— Objectives
                        </th>
                        <th className="py-2.5 px-2 border-r border-[#0f5868] w-28">
                          Semester 1
                          <br />/ 8
                        </th>
                        <th className="py-2.5 px-2 border-r border-[#0f5868] w-28">
                          Semester 2
                          <br />/ 8
                        </th>
                        <th className="py-2.5 px-2 border-r border-[#0f5868] w-28">
                          Final Level
                          <br />/ 8
                        </th>
                        <th className="py-2.5 px-2 border-r border-[#0f5868] w-28">
                          Boundary Total
                          <br />/ 32
                        </th>
                        <th className="py-2.5 px-2 w-28">
                          Final Grade
                          <br />/ 7
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(['A', 'B', 'C', 'D'] as const).map((crit, idx) => {
                        const row = currentEnglishReport.criteria[crit];
                        return (
                          <tr key={crit} className="border-b border-[#0f5868]/40">
                            <td className="bg-[#d2eef2] font-extrabold text-base text-[#0a3c4a] py-2.5 border-r border-[#0f5868]/40">
                              {crit}
                            </td>
                            <td className="font-extrabold text-sm text-[#0a3c4a] py-2.5 px-3 border-r border-[#0f5868]/40">
                              {ENGLISH_CRITERIA_META[crit]}
                            </td>
                            <td className="p-2 border-r border-[#0f5868]/40">
                              <div className="flex flex-col items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={8}
                                  value={row?.t1 ?? ''}
                                  onChange={e => handleUpdateCriterionScore(crit, 't1', e.target.value)}
                                  placeholder="—"
                                  className="w-16 text-center font-extrabold text-sm py-1.5 rounded-lg border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-200 outline-none bg-slate-50 focus:bg-white"
                                />
                                {row?.manualT1 && (
                                  <button
                                    type="button"
                                    onClick={() => handleUnlockManualCriterion(crit, 't1')}
                                    className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200 transition"
                                    title="Manual override active — click to allow auto-sync again"
                                  >
                                    🔒 Manual
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="p-2 border-r border-[#0f5868]/40">
                              <div className="flex flex-col items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={8}
                                  value={row?.t2 ?? ''}
                                  onChange={e => handleUpdateCriterionScore(crit, 't2', e.target.value)}
                                  placeholder="—"
                                  className="w-16 text-center font-extrabold text-sm py-1.5 rounded-lg border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-200 outline-none bg-slate-50 focus:bg-white"
                                />
                                {row?.manualT2 && (
                                  <button
                                    type="button"
                                    onClick={() => handleUnlockManualCriterion(crit, 't2')}
                                    className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200 transition"
                                    title="Manual override active — click to allow auto-sync again"
                                  >
                                    🔒 Manual
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="p-2 border-r border-[#0f5868]/40 bg-teal-50/40">
                              <div className="flex flex-col items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={8}
                                  value={row?.final ?? ''}
                                  onChange={e => handleUpdateCriterionScore(crit, 'final', e.target.value)}
                                  placeholder="—"
                                  className="w-16 text-center font-extrabold text-sm py-1.5 rounded-lg border border-teal-300 focus:border-teal-600 focus:ring-2 focus:ring-teal-200 outline-none bg-white text-[#0a3c4a]"
                                />
                                {row?.manualFinal && (
                                  <button
                                    type="button"
                                    onClick={() => handleUnlockManualCriterion(crit, 'final')}
                                    className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200 transition"
                                    title="Manual override active — click to allow auto-sync again"
                                  >
                                    🔒 Manual
                                  </button>
                                )}
                              </div>
                            </td>
                            {idx === 0 && (
                              <>
                                <td
                                  rowSpan={4}
                                  className="border-r border-[#0f5868]/40 bg-slate-50/70 align-middle"
                                >
                                  <div className="text-2xl font-black text-[#0a3c4a]">
                                    {currentEnglishReport.seuil32 ?? '—'}
                                  </div>
                                  <div className="text-[11px] font-bold text-slate-400">out of 32</div>
                                </td>
                                <td rowSpan={4} className="bg-teal-50/60 align-middle">
                                  <div className="text-3xl font-black text-[#0a3c4a]">
                                    {currentEnglishReport.finalGrade ?? '—'}
                                  </div>
                                  <div className="text-[11px] font-bold text-slate-500">IB Level (1–7)</div>
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* ── Section 3: Teacher Observations + AI Generator ── */}
                <div className="bg-[#d2eef2] px-4 py-2.5 border-y border-[#0f5868]/40 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-sm text-[#0a3c4a]">Teacher Observations & Feedback</span>
                  <button
                    type="button"
                    onClick={handleGenerateEnglishCommentAI}
                    disabled={isGeneratingAI}
                    className="flex items-center gap-2 px-4 py-1.5 bg-gradient-to-r from-indigo-600 to-teal-600 hover:from-indigo-500 hover:to-teal-500 text-white rounded-xl text-xs font-extrabold shadow-sm transition disabled:opacity-60"
                  >
                    {isGeneratingAI ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Wand2 size={14} />
                    )}
                    <span>
                      {isGeneratingAI
                        ? 'Generating English comment...'
                        : 'Generate AI Comment (English)'}
                    </span>
                  </button>
                </div>

                <div className="p-4 space-y-3 bg-white">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 flex-shrink-0">
                      <Sparkles size={14} className="text-indigo-500" />
                      <span>Optional teacher guidance:</span>
                    </div>
                    <input
                      type="text"
                      value={customGuidance}
                      onChange={e => setCustomGuidance(e.target.value)}
                      placeholder="e.g., Motivated participant, needs to expand academic vocabulary in writing..."
                      className="flex-1 text-xs px-3 py-2 rounded-xl border border-slate-200 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 outline-none bg-slate-50 focus:bg-white"
                    />
                  </div>

                  <textarea
                    rows={4}
                    value={currentEnglishReport.observations || ''}
                    onChange={e => handleUpdateObservation(e.target.value)}
                    placeholder="Write your report card observation in English here, or click 'Generate AI Comment (English)' to create a formal comment based on the student's criterion scores and ATL skills..."
                    className="w-full text-sm leading-relaxed p-3.5 rounded-xl border border-slate-300 focus:border-[#0a3c4a] focus:ring-2 focus:ring-teal-100 outline-none resize-y text-slate-800"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <p className="text-[11px] text-slate-500">
                      Scores, ATL levels, and comments are saved directly to the student's official report card.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveCurrent(false)}
                        disabled={saving}
                        className="flex items-center gap-2 px-5 py-2.5 bg-[#0a3c4a] hover:bg-[#0f5868] text-white text-xs font-extrabold rounded-xl shadow-sm transition disabled:opacity-60"
                      >
                        {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                        <span>Save Student</span>
                      </button>
                      {currentFilteredIdx >= 0 && currentFilteredIdx < filteredStudents.length - 1 && (
                        <button
                          type="button"
                          onClick={() => handleSaveCurrent(true)}
                          disabled={saving}
                          className="flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold rounded-xl shadow-sm transition disabled:opacity-60"
                        >
                          <Check size={15} />
                          <span>Save & Next Student</span>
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

export default EnglishBookletTeacherPortal;
