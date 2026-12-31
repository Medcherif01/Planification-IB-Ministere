import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Award, CheckCircle, Copy, Eye, FileText, Filter, Loader2, LogOut, Plus, Printer, RefreshCw, Search, Sparkles, Trash2, User, X, ExternalLink, AlertTriangle, AlertCircle, ShieldCheck, ChevronRight, Check, Edit3, Download, Image as ImageIcon, Key, Lock, Unlock, Users, Sliders, Calculator, Layers, BookOpen, Calendar, Clock } from 'lucide-react';
import { OnlineEvaluation, StudentSubmission, StudentAnswer, UnitPlan, AssessmentData, AssessmentExercise, AssessmentSubQuestion, IndividualAccessCode, CriterionRubricAssessment, StudentSection } from '../types';
import {
  getEvaluations,
  createOrUpdateEvaluation,
  deleteEvaluation,
  getSubmissionsForEvaluation,
  getLocalSubmissions,
  gradeSubmission,
  generateAIGradingWithGemini,
  generateGradingCommentsWithAI,
  deleteStudentSubmission,
  resolveStudentAnswerForExercise,
  resolveMainExerciseResponseText,
  resolveSubQuestionResponse,
  isDesignSubject,
  formatDesignDossierTitle,
  getEvaluationDisplayTypeLabel,
  getEffectiveRubricRowsForCriterion,
  findRubricRowForScore,
  scoreToRubricBand,
  parseRubricBandRange,
  computeBestFitCriterionLevel,
} from '../services/onlineEvaluationService';
import {
  generateCleanStudentCodesForEvaluation,
  fetchAllStudents,
  convertGoogleDriveUrl,
  replaceStudentMatricules,
  normalizeMatricule,
  normalizeStudentSection,
} from '../services/studentRosterService';
import { GenerateQuestionOptions, isEnglishSubject, generateCriterialQuestion } from '../services/criterialQuestionGeneratorService';
import { getCriteriaSync } from '../services/ibCriteriaService';
import { SUBJECTS, PEI_GRADES } from '../constants';
import GradedEvaluationsRecapModal from './GradedEvaluationsRecapModal';
import EvaluationPrintView from './EvaluationPrintView';
import GenerateCriterialQuestionModal from './GenerateCriterialQuestionModal';
import StudentViewLayoutEditorModal from './StudentViewLayoutEditorModal';
import {
  optimizeEvaluationWithAI,
  formatProfessionalHtml,
  ensureFourQcmOptions,
  isLabelingExercise,
  getNormalizedLegendPrompts,
  getNormalizedWordBank,
  adaptExerciseFormatAndDifficultyWithAI,
  generateSubQuestionProposalsWithAI,
  generateInteractiveTableForExerciseWithAI,
  generateProgressiveDesignDossierAssessments,
  EXERCISE_DIFFICULTY_META,
  ExerciseQuestionNature,
  ExerciseDifficultyLevel,
} from '../services/evaluationAiOptimizerService';
import { syncEvaluationGradeToStudentBooklet, autoGradeSubmissionAndSyncBooklet } from '../services/studentBookletService';
import RichExerciseContent, { InlineMathText } from './RichExerciseContent';
import InteractiveExerciseWidgets from './InteractiveExerciseWidgets';
import DesignWorkUploader from './DesignWorkUploader';
import {
  EDUCATIONAL_DIAGRAMS,
  detectAndAttachEducationalDiagram,
  generateDynamicFunctionCurve,
  generateDynamicRightTriangle,
  generateDynamicSolid,
  generateDynamicPlantCell,
  generateDiagramOrMapWithGeminiAI,
  generateNanoBananaPhotosForAssessments,
  NANO_BANANA_VISUAL_STYLES,
  NanoBananaVisualStyle,
  shouldExerciseHaveVisual,
  sanitizeExerciseVisualsForDisplay,
  AI_IMAGE_GENERATION_MODEL,
  stripHtmlTags,
} from '../services/educationalDiagramService';
import {
  FAMOUS_ARTWORKS,
  resolveArtworkOrImage,
  findMatchingArtwork,
  generateDynamicMuseumArtCard,
  getSafeArtworkImageUrl,
} from '../services/artworkService';

interface TeacherEvaluationsManagerProps {
  currentSubject?: string;
  currentGrade?: string;
  currentUnitPlan?: UnitPlan | null;
  allUnitPlans?: UnitPlan[];
  currentUser?: any;
  onClose: () => void;
  onOpenStudentPortal?: (accessCode: string) => void;
}

const CRITERION_COLORS: Record<string, { bg: string; border: string; text: string; badge: string; light: string }> = {
  A: { bg: 'bg-blue-50',    border: 'border-blue-300',   text: 'text-blue-800',    badge: 'bg-blue-600',    light: 'bg-blue-100' },
  B: { bg: 'bg-emerald-50', border: 'border-emerald-300', text: 'text-emerald-800', badge: 'bg-emerald-600', light: 'bg-emerald-100' },
  C: { bg: 'bg-amber-50',   border: 'border-amber-300',  text: 'text-amber-800',   badge: 'bg-amber-600',   light: 'bg-amber-100' },
  D: { bg: 'bg-rose-50',    border: 'border-rose-300',   text: 'text-rose-800',    badge: 'bg-rose-600',    light: 'bg-rose-100' },
};

const TeacherEvaluationsManager: React.FC<TeacherEvaluationsManagerProps> = ({
  currentSubject,
  currentGrade,
  currentUnitPlan,
  allUnitPlans = [],
  currentUser,
  onClose,
  onOpenStudentPortal,
}) => {
  const [evaluations, setEvaluations] = useState<OnlineEvaluation[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const isCurrentSubjectEn = isEnglishSubject(currentUnitPlan?.subject || currentSubject || '');

  // New evaluation modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedPlanForCreate, setSelectedPlanForCreate] = useState<UnitPlan | null>(currentUnitPlan || null);
  const [selectedCriteriaForCreate, setSelectedCriteriaForCreate] = useState<string[]>([]);
  const [customTitle, setCustomTitle] = useState('');
  const [customDuration, setCustomDuration] = useState('45');
  const [customInstructions, setCustomInstructions] = useState(
    isCurrentSubjectEn
      ? 'Read each task carefully and answer in complete, well-structured sentences.'
      : 'Répondez de manière structurée et détaillée à chaque question.'
  );
  const [customSemester, setCustomSemester] = useState<'Semestre 1' | 'Semestre 2'>('Semestre 1');
  const [showRecapModal, setShowRecapModal] = useState(false);

  // Navigation & Filtres : organisation par unité (Exigence 9) et par statut
  const [viewGroupedByUnit, setViewGroupedByUnit] = useState<boolean>(true);
  const [managerTab, setManagerTab] = useState<'units' | 'evaluations'>('evaluations');
  const [evalCompletionFilter, setEvalCompletionFilter] = useState<'all' | 'completed' | 'waiting'>('all');
  const [allSubmissionsMap, setAllSubmissionsMap] = useState<Record<string, StudentSubmission[]>>({});
  const [unitSubjectFilter, setUnitSubjectFilter] = useState<string>(currentSubject || '');
  const [unitGradeFilter, setUnitGradeFilter] = useState<string>(currentGrade || '');
  const [unitSemesterFilter, setUnitSemesterFilter] = useState<string>('');
  const [evalUnitFilter, setEvalUnitFilter] = useState<string>('');
  const [evalSemesterFilter, setEvalSemesterFilter] = useState<string>('');
  const [unitEvalStatusFilter, setUnitEvalStatusFilter] = useState<'all' | 'generated' | 'pending'>('all');
  const [evalSortOrder, setEvalSortOrder] = useState<'newest' | 'oldest'>('newest');

  // Variables de classe et d'enseignant sécurisées pour éviter tout ReferenceError
  const selectedGrade = currentGrade || unitGradeFilter || '';
  const currentUserName = currentUser?.displayName || currentUser?.username || 'Enseignant';

  // État pour la génération de photos/illustrations contextuelles via Nano Banana (Gemini AI) dans l'éditeur de questions
  const [geminiDiagramPromptMap, setGeminiDiagramPromptMap] = useState<Record<string, string>>({});
  const [isGeneratingDiagramKey, setIsGeneratingDiagramKey] = useState<string | null>(null);
  const [nanoVisualStyle, setNanoVisualStyle] = useState<NanoBananaVisualStyle>('auto');
  const [batchNanoEvalId, setBatchNanoEvalId] = useState<string | null>(null);
  const [batchNanoProgressText, setBatchNanoProgressText] = useState<string | null>(null);

  // Formattage soigné de la date de génération
  const formatEvaluationDate = (dateStr?: string): string => {
    if (!dateStr) return 'Date non renseignée';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return new Intl.DateTimeFormat('fr-FR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(d);
    } catch {
      return dateStr;
    }
  };

  // Question editing modal
  const [editingEvaluation, setEditingEvaluation] = useState<OnlineEvaluation | null>(null);
  const [editingCriterionIdx, setEditingCriterionIdx] = useState(0);
  const [isSavingEvalChanges, setIsSavingEvalChanges] = useState(false);
  const [showAiGenModal, setShowAiGenModal] = useState(false);
  const [aiTargetQuestionIdx, setAiTargetQuestionIdx] = useState<number | null>(null);
  const [aiInitialStrand, setAiInitialStrand] = useState<string>('i');
  const [aiInitialType, setAiInitialType] = useState<GenerateQuestionOptions['questionType']>('multiple_choice');
  const [classRosterCountForCreate, setClassRosterCountForCreate] = useState<number>(0);
  const [optimizeWithAiOnCreate, setOptimizeWithAiOnCreate] = useState(true);
  const [useProgressiveDesignDossier, setUseProgressiveDesignDossier] = useState(true);
  const [insertVisualDiagramsOnCreate, setInsertVisualDiagramsOnCreate] = useState(true);
  const [allowCalculatorOnCreate, setAllowCalculatorOnCreate] = useState(true);
  const [isOptimizingEvalWithAi, setIsOptimizingEvalWithAi] = useState(false);
  const [adaptingExerciseKey, setAdaptingExerciseKey] = useState<string | null>(null);
  const [quickAddingQuestionType, setQuickAddingQuestionType] = useState<string | null>(null);
  const [adaptingSubKey, setAdaptingSubKey] = useState<string | null>(null);
  const [generatingTableKey, setGeneratingTableKey] = useState<string | null>(null);
  const [previewHtmlExerciseMap, setPreviewHtmlExerciseMap] = useState<Record<number, boolean>>({});

  // Submissions view & correction
  const [selectedEvaluation, setSelectedEvaluation] = useState<OnlineEvaluation | null>(null);
  const [submissions, setSubmissions] = useState<StudentSubmission[]>([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [activeSubmission, setActiveSubmission] = useState<StudentSubmission | null>(null);

  // Correction state
  const [editedCriteriaScores, setEditedCriteriaScores] = useState<Record<string, number>>({});
  const [editedQuestionScores, setEditedQuestionScores] = useState<Record<string, number>>({}); // key: `${criterion}_${exerciseIndex}` (0-8)
  const [expandedRubricCriteria, setExpandedRubricCriteria] = useState<Record<string, boolean>>({});
  const [editedOverallFeedback, setEditedOverallFeedback] = useState('');
  const [editedComments, setEditedComments] = useState<Record<string, string>>({}); // key: `${criterion}_${exerciseIndex}`
  const [isAiGrading, setIsAiGrading] = useState(false);
  const [isBatchAiGrading, setIsBatchAiGrading] = useState(false);
  const [batchGradingProgress, setBatchGradingProgress] = useState<{
    current: number;
    total: number;
    currentStudentName: string;
    succeeded: number;
    failed: number;
    mode: 'ungraded' | 'all';
  } | null>(null);
  const [batchGradingSummary, setBatchGradingSummary] = useState<{
    succeeded: number;
    failed: number;
    total: number;
    stopped: boolean;
    errors: string[];
  } | null>(null);
  const batchGradingCancelRef = useRef(false);
  const [isAdminAllUnitsGrading, setIsAdminAllUnitsGrading] = useState(false);
  const [adminAllUnitsProgress, setAdminAllUnitsProgress] = useState<{
    current: number;
    total: number;
    unitLabel: string;
    studentName: string;
    succeeded: number;
    failed: number;
  } | null>(null);
  const adminAllUnitsCancelRef = useRef(false);
  const [isGeneratingAllComments, setIsGeneratingAllComments] = useState(false);
  const [generatingCommentKey, setGeneratingCommentKey] = useState<string | null>(null);
  const [isSavingGrade, setIsSavingGrade] = useState(false);
  const [saveGradeSuccess, setSaveGradeSuccess] = useState(false);

  // Print view
  const [printEvaluation, setPrintEvaluation] = useState<OnlineEvaluation | null>(null);
  const [printSubmission, setPrintSubmission] = useState<StudentSubmission | null>(null);

  // Version Élève & Mise en Page / Organisation (aperçu interactif enseignant)
  const [studentPreviewEvaluation, setStudentPreviewEvaluation] = useState<OnlineEvaluation | null>(null);

  // Validation Administrateur pour suppression d'une copie d'élève (Admin uniquement)
  const isAdmin = currentUser?.role === 'admin' || currentUser?.username === 'admin';
  const [submissionToDelete, setSubmissionToDelete] = useState<StudentSubmission | null>(null);
  const [adminDeleteValidated, setAdminDeleteValidated] = useState(false);
  const [adminResetMatriculeOnDelete, setAdminResetMatriculeOnDelete] = useState(true);
  const [isDeletingSubmission, setIsDeletingSubmission] = useState(false);

  // Gestion des codes d'accès individuels des élèves
  const [studentCodesCountToCreate, setStudentCodesCountToCreate] = useState('25');
  const [managingCodesEval, setManagingCodesEval] = useState<OnlineEvaluation | null>(null);
  const [newCustomCode, setNewCustomCode] = useState('');
  const [newCustomStudentName, setNewCustomStudentName] = useState('');
  const [newCustomStudentNumber, setNewCustomStudentNumber] = useState('');
  const [showPrintCodesModal, setShowPrintCodesModal] = useState(false);
  const [isSavingCodes, setIsSavingCodes] = useState(false);
  const [codesSectionFilter, setCodesSectionFilter] = useState<'all' | 'filles' | 'garcons' | 'unassigned'>('all');
  const [rosterSectionLookup, setRosterSectionLookup] = useState<{ byMat: Record<string, StudentSection | ''>; byName: Record<string, StudentSection | ''> }>({ byMat: {}, byName: {} });

  // Charger les évaluations déjà lancées en garantissant l'indépendance STRICTE par classe et matière (Exigence 4)
  const loadEvaluationsList = async () => {
    setLoading(true);
    try {
      const rawList = await getEvaluations({
        subject: currentSubject,
        grade: currentGrade,
      });

      // Filtrage strict par classe et matière pour ne jamais mélanger les évaluations d'une classe à l'autre
      const list = rawList.filter(ev => {
        if (currentSubject && ev.subject && ev.subject.trim().toLowerCase() !== currentSubject.trim().toLowerCase()) {
          return false;
        }
        if (currentGrade && ev.grade && ev.grade.trim().toLowerCase() !== currentGrade.trim().toLowerCase()) {
          return false;
        }
        return true;
      });

      setEvaluations(list);

      // Charger en parallèle les copies soumises pour chaque évaluation lancée afin d'afficher un résumé immédiat
      const entries = await Promise.all(
        list.map(async (ev) => {
          try {
            const subs = await getSubmissionsForEvaluation(ev.id);
            return [ev.id, subs] as const;
          } catch {
            return [ev.id, [] as StudentSubmission[]] as const;
          }
        })
      );
      const map: Record<string, StudentSubmission[]> = {};
      entries.forEach(([id, subs]) => {
        map[id] = subs;
      });
      setAllSubmissionsMap(map);
    } catch (err) {
      console.error('Erreur chargement évaluations:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setUnitSubjectFilter(currentSubject || '');
    setUnitGradeFilter(currentGrade || '');
    loadEvaluationsList();
  }, [currentSubject, currentGrade]);

  // Lancer l'évaluation pour une unité spécifique (garantie d'indépendance + anglais si Acquisition de langues + Dossier de conception si Design)
  const handleLaunchForUnit = (unit: UnitPlan) => {
    const subj = unit.subject || currentSubject || '';
    const isEnUnit = isEnglishSubject(subj);
    const isDesUnit = isDesignSubject(subj);
    setSelectedPlanForCreate(unit);
    setCustomTitle(
      isDesUnit
        ? formatDesignDossierTitle(unit.title, (unit as any).unitNumber)
        : isEnUnit
        ? `Summative Assessment: ${unit.title}`
        : `Évaluation : ${unit.title}`
    );
    setCustomInstructions(
      isDesUnit
        ? 'Suivez la démarche progressive du Dossier de conception à travers les critères A, B, C et D. Vous pouvez reprendre votre travail à tout moment et importer vos fichiers depuis votre ordinateur.'
        : isEnUnit
        ? 'Read each task carefully and answer in complete, well-structured sentences.'
        : 'Répondez de manière structurée et détaillée à chaque question.'
    );
    setCustomSemester(((unit.semester as any) === 'Semestre 2') ? 'Semestre 2' : 'Semestre 1');
    if (isDesUnit) {
      setSelectedCriteriaForCreate(['A', 'B', 'C', 'D']);
    } else if (unit.assessments && unit.assessments.length > 0) {
      setSelectedCriteriaForCreate(unit.assessments.map(a => a.criterion));
    } else {
      setSelectedCriteriaForCreate(['A', 'B', 'C', 'D']);
    }
    setShowCreateModal(true);
  };

  // Si une unité cible a été passée à l'ouverture (depuis une carte unité du Dashboard), filtrer dessus
  useEffect(() => {
    if (currentUnitPlan) {
      setSelectedPlanForCreate(currentUnitPlan);
      const subj = currentUnitPlan.subject || currentSubject || '';
      const isEnUnit = isEnglishSubject(subj);
      const isDesUnit = isDesignSubject(subj);
      setCustomTitle(
        isDesUnit
          ? formatDesignDossierTitle(currentUnitPlan.title, (currentUnitPlan as any).unitNumber)
          : isEnUnit
          ? `Summative Assessment: ${currentUnitPlan.title}`
          : `Évaluation : ${currentUnitPlan.title}`
      );
      setCustomInstructions(
        isDesUnit
          ? 'Suivez la démarche progressive du Dossier de conception à travers les critères A, B, C et D. Vous pouvez reprendre votre travail à tout moment et importer vos fichiers depuis votre ordinateur.'
          : isEnUnit
          ? 'Read each task carefully and answer in complete, well-structured sentences.'
          : 'Répondez de manière structurée et détaillée à chaque question.'
      );
      if (isDesUnit) {
        setSelectedCriteriaForCreate(['A', 'B', 'C', 'D']);
      }
    }
  }, [currentUnitPlan]);

  // Liste des matières uniques disponibles
  const availableSubjects = useMemo(() => {
    const set = new Set<string>();
    if (currentSubject) set.add(currentSubject);
    allUnitPlans.forEach(p => { if (p.subject) set.add(p.subject); });
    evaluations.forEach(e => { if (e.subject) set.add(e.subject); });
    SUBJECTS.forEach(s => set.add(s));
    return Array.from(set).filter(Boolean);
  }, [currentSubject, allUnitPlans, evaluations]);

  // Unités filtrées strictement pour la classe et matière sélectionnées (Exigence 4 : indépendance stricte des classes)
  const unitsForSelectedSubject = useMemo(() => {
    const effectiveSubj = currentSubject || unitSubjectFilter;
    const effectiveGrade = currentGrade || unitGradeFilter;
    return allUnitPlans.filter(p => {
      if (effectiveSubj && p.subject && p.subject.trim().toLowerCase() !== effectiveSubj.trim().toLowerCase()) return false;
      if (effectiveGrade && p.gradeLevel && p.gradeLevel.trim().toLowerCase() !== effectiveGrade.trim().toLowerCase()) return false;
      if (unitSemesterFilter && p.semester !== unitSemesterFilter) return false;
      return true;
    });
  }, [allUnitPlans, currentSubject, currentGrade, unitSubjectFilter, unitGradeFilter, unitSemesterFilter]);

  // Statistiques des évaluations générées vs non encore générées
  const unitsStats = useMemo(() => {
    let withEvals = 0;
    let withoutEvals = 0;
    unitsForSelectedSubject.forEach(unit => {
      const uTitle = (unit.title || '').toLowerCase();
      const hasEvals = evaluations.some(e => e.unitId === unit.id || (e.unitTitle && uTitle && e.unitTitle.toLowerCase() === uTitle));
      if (hasEvals) withEvals++;
      else withoutEvals++;
    });
    return { withEvals, withoutEvals };
  }, [unitsForSelectedSubject, evaluations]);

  // Unités filtrées selon le filtre de statut (toutes, déjà générées, non encore générées)
  const displayedUnits = useMemo(() => {
    return unitsForSelectedSubject.filter(unit => {
      const uTitle = (unit.title || '').toLowerCase();
      const hasEvals = evaluations.some(e => e.unitId === unit.id || (e.unitTitle && uTitle && e.unitTitle.toLowerCase() === uTitle));
      if (unitEvalStatusFilter === 'generated') return hasEvals;
      if (unitEvalStatusFilter === 'pending') return !hasEvals;
      return true;
    });
  }, [unitsForSelectedSubject, evaluations, unitEvalStatusFilter]);

  // Mettre à jour les critères sélectionnés par défaut dès que l'unité change
  useEffect(() => {
    if (selectedPlanForCreate?.assessments && selectedPlanForCreate.assessments.length > 0) {
      setSelectedCriteriaForCreate(selectedPlanForCreate.assessments.map(a => a.criterion));
    } else {
      setSelectedCriteriaForCreate([]);
    }
    const targetGrade = selectedPlanForCreate?.gradeLevel || currentGrade || 'PEI 1';
    fetchAllStudents(targetGrade).then(list => {
      setClassRosterCountForCreate(list.length);
      if (list.length > 0) {
        setStudentCodesCountToCreate(String(list.length));
      }
    }).catch(() => {});
  }, [selectedPlanForCreate, currentGrade]);

  // Charger les soumissions pour l'évaluation sélectionnée
  const handleOpenSubmissions = async (evaluation: OnlineEvaluation) => {
    setSelectedEvaluation(evaluation);
    setLoadingSubmissions(true);
    try {
      const subs = await getSubmissionsForEvaluation(evaluation.id);
      setSubmissions(subs);
      setAllSubmissionsMap(prev => ({ ...prev, [evaluation.id]: subs }));
    } catch (err) {
      console.error('Erreur chargement soumissions:', err);
    } finally {
      setLoadingSubmissions(false);
    }
  };

  // Ouvrir la correction d'une copie (avec récupération résiliente des réponses de l'élève)
  const handleOpenGrading = (sub: StudentSubmission) => {
    let enrichedSub: StudentSubmission = JSON.parse(JSON.stringify(sub));

    // 1. Vérifier s'il existe une copie locale ou un brouillon local contenant des réponses plus complètes
    try {
      const localSubs = getLocalSubmissions();
      const localMatch = localSubs.find(
        ls => ls && (ls.id === sub.id || (ls.evaluationId === sub.evaluationId && ls.studentNumber?.trim().toLowerCase() === sub.studentNumber?.trim().toLowerCase()))
      );
      let lockedBackup: StudentSubmission | null = null;
      const cleanCode = (sub.accessCode || selectedEvaluation?.accessCode || '').trim().toUpperCase();
      const cleanNum = (sub.studentNumber || '').trim();
      if (cleanCode && cleanNum) {
        const rawLocked = localStorage.getItem(`ib_locked_${cleanCode}_${cleanNum}`);
        if (rawLocked) {
          lockedBackup = JSON.parse(rawLocked);
        }
      }

      const candidateBackups = [localMatch, lockedBackup].filter(Boolean) as StudentSubmission[];
      for (const backup of candidateBackups) {
        if (Array.isArray(backup.answers) && backup.answers.length > 0) {
          if (!Array.isArray(enrichedSub.answers) || enrichedSub.answers.length === 0) {
            enrichedSub.answers = backup.answers;
          } else {
            enrichedSub.answers = enrichedSub.answers.map((ans, idx) => {
              const bAns = resolveStudentAnswerForExercise(backup, ans.criterion, ans.exerciseIndex, ans.exerciseTitle, idx);
              if (!bAns) return ans;
              const curText = resolveMainExerciseResponseText(ans);
              const bText = resolveMainExerciseResponseText(bAns);
              return {
                ...bAns,
                ...ans,
                studentResponse: curText ? (ans.studentResponse || curText) : (bAns.studentResponse || bText || ''),
                drawingDataUrl: ans.drawingDataUrl || bAns.drawingDataUrl,
                subAnswers: (ans.subAnswers && Object.values(ans.subAnswers).some(v => Boolean(v?.response?.trim() || v?.drawingDataUrl)))
                  ? ans.subAnswers
                  : (bAns.subAnswers || ans.subAnswers),
              };
            });
          }
        }
      }
    } catch {}

    // 2. Si l'évaluation sélectionnée comporte des exercices qui ne figurent pas dans enrichedSub.answers, les aligner
    if (selectedEvaluation && Array.isArray(selectedEvaluation.assessments)) {
      const alignedAnswers: StudentAnswer[] = [];
      let flatIdx = 0;
      selectedEvaluation.assessments.forEach(crit => {
        (crit.exercises || []).forEach((ex, exIdx) => {
          const matchedAns = resolveStudentAnswerForExercise(enrichedSub, crit.criterion, exIdx, ex.title, flatIdx);
          const fullResp = resolveMainExerciseResponseText(matchedAns, ex);
          alignedAnswers.push({
            criterion: crit.criterion,
            exerciseIndex: exIdx,
            exerciseTitle: ex.title || matchedAns?.exerciseTitle || `Exercice ${flatIdx + 1}`,
            criterionReference: ex.criterionReference || matchedAns?.criterionReference,
            strandIndex: ex.strandIndex || matchedAns?.strandIndex,
            strandText: ex.strandText || matchedAns?.strandText,
            questionType: ex.type || matchedAns?.questionType,
            questionContent: ex.content || matchedAns?.questionContent || '',
            studentResponse: fullResp || matchedAns?.studentResponse || '',
            drawingDataUrl: matchedAns?.drawingDataUrl,
            subAnswers: matchedAns?.subAnswers,
            score: matchedAns?.score !== undefined ? matchedAns.score : enrichedSub.criteriaScores?.[crit.criterion],
            levelBand: matchedAns?.levelBand,
            matchedDescriptor: matchedAns?.matchedDescriptor,
            teacherComment: matchedAns?.teacherComment,
            aiFeedback: matchedAns?.aiFeedback,
          });
          flatIdx++;
        });
      });

      if (alignedAnswers.length > 0) {
        enrichedSub.answers = alignedAnswers;
      }
    }

    setActiveSubmission(enrichedSub);
    setEditedCriteriaScores(enrichedSub.criteriaScores || {});
    setEditedOverallFeedback(enrichedSub.overallFeedback || '');
    const comments: Record<string, string> = {};
    const qScores: Record<string, number> = {};
    (enrichedSub.answers || []).forEach(a => {
      const key = `${a.criterion}_${a.exerciseIndex}`;
      comments[key] = a.teacherComment || a.aiFeedback || '';
      if (a.score !== undefined && a.score !== null && !Number.isNaN(Number(a.score))) {
        qScores[key] = Math.max(0, Math.min(8, Math.round(Number(a.score))));
      }
    });
    setEditedComments(comments);
    setEditedQuestionScores(qScores);
    setExpandedRubricCriteria({});
    setSaveGradeSuccess(false);
  };

  // Copier le code d'accès
  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2500);
  };

  // Copier le lien direct pour les élèves (Tablettes / Ordinateurs / Classroom)
  const handleCopyStudentLink = (code: string) => {
    const url = `${window.location.origin}?mode=student&code=${encodeURIComponent(code)}`;
    navigator.clipboard.writeText(url);
    setCopiedCode(`link_${code}`);
    setTimeout(() => setCopiedCode(null), 2500);
  };

  // Copier le message prêt à publier sur Google Classroom
  const handleCopyClassroomPost = (ev: OnlineEvaluation) => {
    const url = `${window.location.origin}?mode=student&code=${encodeURIComponent(ev.accessCode)}`;
    const text = `📝 ÉVALUATION CRITÉRÉE EN LIGNE : ${ev.title} (${ev.subject} - ${ev.grade})\n\n🔗 Lien direct à ouvrir sur votre tablette ou ordinateur :\n${url}\n\n🔑 Code d'accès unique de la classe : ${ev.accessCode}\n🔒 Important : Saisissez obligatoirement votre N° de Matricule personnel fourni par votre enseignant pour déverrouiller l'accès à l'évaluation.`;
    navigator.clipboard.writeText(text);
    setCopiedCode(`classroom_${ev.accessCode}`);
    setTimeout(() => setCopiedCode(null), 3500);
  };

  // Lien direct qui emmène l'enseignant vers Google Classroom avec le lien et le message prêts à coller/publier
  const getGoogleClassroomShareUrl = (ev: OnlineEvaluation): string => {
    const url = `${window.location.origin}?mode=student&code=${encodeURIComponent(ev.accessCode)}`;
    const text = `📝 ÉVALUATION CRITÉRÉE EN LIGNE : ${ev.title} (${ev.subject} - ${ev.grade})\n\n🔗 Lien direct à ouvrir sur votre tablette ou ordinateur :\n${url}\n\n🔑 Code d'accès unique de la classe : ${ev.accessCode}\n🔒 Important : Saisissez obligatoirement votre N° de Matricule personnel fourni par votre enseignant pour déverrouiller l'accès à l'évaluation.`;
    return `https://classroom.google.com/share?url=${encodeURIComponent(url)}&title=${encodeURIComponent(`${ev.title} (${ev.subject} - ${ev.grade})`)}&body=${encodeURIComponent(text)}`;
  };

  // Supprimer une évaluation
  const handleDeleteEvaluation = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('Êtes-vous sûr de vouloir supprimer cette évaluation en ligne et toutes les copies associées ?')) {
      return;
    }
    await deleteEvaluation(id);
    setEvaluations(prev => prev.filter(item => item.id !== id));
    if (selectedEvaluation?.id === id) {
      setSelectedEvaluation(null);
      setSubmissions([]);
    }
  };

  // Enregistrer les modifications de questions de l'évaluation
  const handleSaveEditedEvaluation = async () => {
    if (!editingEvaluation) return;
    setIsSavingEvalChanges(true);
    try {
      const updated = await createOrUpdateEvaluation(editingEvaluation);
      setEvaluations(prev => prev.map(e => e.id === updated.id ? updated : e));
      if (selectedEvaluation?.id === updated.id) {
        setSelectedEvaluation(updated);
      }
      setEditingEvaluation(null);
      alert('✅ Évaluation et questions mises à jour avec succès !');
    } catch (err: any) {
      alert(`Erreur : ${err.message || 'Impossible d\'enregistrer'}`);
    } finally {
      setIsSavingEvalChanges(false);
    }
  };

  // Ajouter une nouvelle question selon la manière choisie par l'enseignant
  const handleAddQuestionWithType = async (
    critIndex: number,
    questionKind: 'open' | 'multiple_choice' | 'subquestions' | 'true_false' | 'fill_blanks' | 'table' | 'drawing' | 'geometry' | 'art'
  ) => {
    if (!editingEvaluation) return;
    const evalSnapshot = JSON.parse(JSON.stringify(editingEvaluation)) as OnlineEvaluation;
    const targetCrit = evalSnapshot.assessments[critIndex];
    if (!targetCrit) return;

    const isEn = isEnglishSubject(editingEvaluation.subject);
    const savedCriteria = getCriteriaSync(editingEvaluation.subject, editingEvaluation.grade);
    const savedCritObj = savedCriteria?.criteria?.find(c => c.criterion === targetCrit.criterion);
    if (savedCritObj && (!targetCrit.strands || targetCrit.strands.length === 0)) {
      targetCrit.strands = [...savedCritObj.strands];
    }

    const count = (targetCrit.exercises || []).length + 1;
    const romanNumerals = ['i', 'ii', 'iii', 'iv', 'v'];
    const roman = romanNumerals[(count - 1) % romanNumerals.length];
    const defaultStrandText =
      targetCrit.strands?.find(s => s.toLowerCase().startsWith(`${roman}.`))?.replace(/^[ivx]+[\.\)]\s*/i, '') ||
      savedCritObj?.strands?.find(s => s.toLowerCase().startsWith(`${roman}.`))?.replace(/^[ivx]+[\.\)]\s*/i, '') ||
      (isEn ? `Objective ${targetCrit.criterion} (${roman})` : `Compétence ${targetCrit.criterion}`);

    // Génération automatique des propositions contextuelles pour QCM, Vrai/Faux, Mots à glisser et Tableau
    if (
      questionKind === 'multiple_choice' ||
      questionKind === 'true_false' ||
      questionKind === 'fill_blanks' ||
      questionKind === 'table'
    ) {
      setQuickAddingQuestionType(questionKind);
      try {
        const aiQuestion = await generateCriterialQuestion({
          subject: editingEvaluation.subject,
          gradeLevel: editingEvaluation.grade,
          unitTitle: editingEvaluation.unitTitle || editingEvaluation.title,
          statementOfInquiry: editingEvaluation.statementOfInquiry,
          keyConcept: editingEvaluation.keyConcept,
          relatedConcepts: editingEvaluation.relatedConcepts,
          criterion: targetCrit.criterion,
          criterionName: targetCrit.criterionName,
          strandIndex: roman,
          strandText: defaultStrandText,
          availableStrands: targetCrit.strands || [],
          questionType: questionKind === 'fill_blanks' ? 'fill_in_blanks' : questionKind,
          difficulty: 'moyen',
          taskNumber: count,
          generateNanoBananaPhoto: false,
        });
        setEditingEvaluation(prev => {
          if (!prev) return prev;
          const next = JSON.parse(JSON.stringify(prev)) as OnlineEvaluation;
          const crit = next.assessments[critIndex];
          if (!crit) return prev;
          if (!crit.exercises) crit.exercises = [];
          crit.exercises.push(aiQuestion);
          return next;
        });
        return;
      } catch (err) {
        console.warn('Fallback modèle local pour ajout rapide de question:', err);
      } finally {
        setQuickAddingQuestionType(null);
      }
    }

    let newExercise: AssessmentExercise;

    if (questionKind === 'multiple_choice') {
      newExercise = {
        title: isEn
          ? `Task ${count}: Multiple Choice Question (MCQ)`
          : `Tâche ${count} : Question QCM (4 choix multiples)`,
        content: isEn
          ? 'Read the prompt carefully and select the best answer from the 4 options below:'
          : "Lisez attentivement l'énoncé et cochez la bonne réponse parmi les 4 propositions ci-dessous :",
        criterionReference: isEn ? `Criterion ${targetCrit.criterion}: ${roman}.` : `Critère ${targetCrit.criterion} : ${roman}.`,
        strandIndex: roman,
        strandText: defaultStrandText,
        type: 'multiple_choice',
        options: isEn
          ? ['Option A', 'Option B', 'Option C', 'Option D']
          : ['Proposition A', 'Proposition B', 'Proposition C', 'Proposition D'],
        correctAnswer: isEn ? 'Option A' : 'Proposition A',
      };
    } else if (questionKind === 'table') {
      newExercise = {
        title: isEn
          ? `Task ${count}: Interactive Fillable Table`
          : `Tâche ${count} : Tableau interactif à compléter`,
        content: isEn
          ? '<p>Complete the table below based on the concepts studied in this unit.</p>'
          : "<p>Complétez le tableau ci-dessous en vous appuyant sur les notions étudiées dans l'unité.</p>",
        criterionReference: isEn ? `Criterion ${targetCrit.criterion}: ${roman}.` : `Critère ${targetCrit.criterion} : ${roman}.`,
        strandIndex: roman,
        strandText: defaultStrandText,
        type: 'open',
        interactiveModule: {
          type: 'table',
          title: isEn ? 'Interactive Table to Complete' : 'Tableau à compléter',
          instructions: isEn
            ? 'Complete the empty cells [...] in the table below.'
            : 'Complétez les cases vides [...] dans le tableau ci-dessous.',
          tableHeaders: isEn
            ? ['Element / Case', 'Observation / Principle', 'Conclusion / Justification']
            : ['Élément / Cas', 'Observation / Principe', 'Conclusion / Justification'],
          tableRows: [
            [isEn ? 'Item 1' : 'Élément 1', '[...]', '[...]'],
            [isEn ? 'Item 2' : 'Élément 2', '[...]', '[...]'],
            [isEn ? 'Item 3' : 'Élément 3', '[...]', '[...]'],
          ],
        },
      };
    } else if (questionKind === 'subquestions') {
      const sub1Strand =
        targetCrit.strands?.find(s => s.toLowerCase().startsWith('i.'))?.replace(/^[ivx]+[\.\)]\s*/i, '') ||
        (isEn ? 'Identify explicit and implicit information' : 'Sélectionner et appliquer la méthode');
      const sub2Strand =
        targetCrit.strands?.find(s => s.toLowerCase().startsWith('ii.'))?.replace(/^[ivx]+[\.\)]\s*/i, '') ||
        (isEn ? 'Analyze conventions and connections' : 'Résoudre le problème avec démarche');
      const sub3Strand =
        targetCrit.strands?.find(s => s.toLowerCase().startsWith('iii.'))?.replace(/^[ivx]+[\.\)]\s*/i, '') ||
        (isEn ? 'Justify and evaluate with evidence' : 'Justifier et vérifier la solution');

      newExercise = {
        title: isEn
          ? `Task ${count}: Multi-part Structured Task`
          : `Tâche ${count} : Exercice à sous-questions multiples`,
        content: isEn
          ? 'Read the context / text carefully and answer the following sub-questions:'
          : 'Mise en situation globale / Énoncé principal du problème...',
        criterionReference: isEn ? `Criterion ${targetCrit.criterion}: ${roman}.` : `Critère ${targetCrit.criterion} : ${roman}.`,
        strandIndex: roman,
        strandText: defaultStrandText,
        type: 'open',
        subQuestions: [
          {
            id: 'sub_1',
            label: '1)',
            content: isEn ? 'First sub-question: identify and state key details...' : 'Première sous-question : identifier et énoncer...',
            strandIndex: 'i',
            strandText: sub1Strand,
            type: 'open',
          },
          {
            id: 'sub_2',
            label: '2)',
            content: isEn ? 'Second sub-question: analyze and explain in detail...' : 'Deuxième sous-question : calculer et résoudre avec démarche...',
            strandIndex: 'ii',
            strandText: sub2Strand,
            type: 'open',
          },
          {
            id: 'sub_3',
            label: '3)',
            content: isEn ? 'Third sub-question: select the best conclusion (4-choice MCQ)...' : 'Troisième sous-question : vérifier la réponse (QCM à 4 choix)...',
            strandIndex: 'iii',
            strandText: sub3Strand,
            type: 'multiple_choice',
            options: isEn
              ? ['Option A (accurate)', 'Option B (inaccurate)', 'Option C (incomplete)', 'Option D (off-topic)']
              : ['Solution A (conforme)', 'Solution B (incorrecte)', 'Solution C (partielle)', 'Solution D (hors sujet)'],
            correctAnswer: isEn ? 'Option A (accurate)' : 'Solution A (conforme)',
          },
        ],
      };
    } else if (questionKind === 'fill_blanks') {
      newExercise = {
        title: isEn
          ? `Task ${count}: Fill in the Blanks (Word Bank)`
          : `Tâche ${count} : Compléter le texte avec des étiquettes`,
        content: isEn
          ? '<p>Complete the statement using the given words: A successful design starts with the <strong>___</strong>, defines clear <strong>___</strong>, develops a <strong>___</strong>, and checks the final <strong>___</strong>.</p>'
          : '<p>Complétez le texte à l’aide des étiquettes : Une démarche réussie commence par l’analyse du <strong>___</strong>, définit les <strong>___</strong>, réalise un <strong>___</strong> et évalue la <strong>___</strong> finale.</p>',
        criterionReference: isEn ? `Criterion ${targetCrit.criterion}: ${roman}.` : `Critère ${targetCrit.criterion} : ${roman}.`,
        strandIndex: roman,
        strandText: defaultStrandText,
        type: 'fill_blanks',
        wordBank: isEn
          ? ['need', 'specifications', 'prototype', 'solution']
          : ['besoin', 'critères', 'prototype', 'solution'],
      };
    } else if (questionKind === 'drawing') {
      newExercise = {
        title: isEn
          ? `Task ${count}: Design Sketch / Drawing`
          : `Tâche ${count} : Dessin / Croquis de conception annoté`,
        content: isEn
          ? '<p><strong>Design Sketch:</strong> Use the drawing studio below to draw your concept with clear labels, dimensions, and chosen materials.</p>'
          : '<p><strong>Croquis de conception :</strong> Utilisez l’atelier de dessin ci-dessous pour dessiner votre idée de conception en indiquant les dimensions, les matériaux et le fonctionnement.</p>',
        criterionReference: isEn ? `Criterion ${targetCrit.criterion}: ${roman}.` : `Critère ${targetCrit.criterion} : ${roman}.`,
        strandIndex: roman,
        strandText: defaultStrandText,
        type: 'drawing',
        workspaceNeeded: true,
      };
    } else if (questionKind === 'geometry') {
      newExercise = {
        title: isEn
          ? `Task ${count}: Visual / Diagram Construction`
          : `Tâche ${count} : Construction Géométrique (Équerre, Compas)`,
        content: isEn
          ? 'Using the drawing tools, complete the requested construction and explain your steps:'
          : "À l'aide des outils de géométrie (équerre, compas, rapporteur, règle graduée), réalisez la construction demandée et justifiez votre démarche :",
        criterionReference: isEn ? `Criterion ${targetCrit.criterion}: ${roman}.` : `Critère ${targetCrit.criterion} : ${roman}.`,
        strandIndex: roman,
        strandText: defaultStrandText,
        type: 'open',
        workspaceNeeded: true,
      };
    } else if (questionKind === 'art') {
      const art = FAMOUS_ARTWORKS[0];
      newExercise = {
        title: isEn
          ? `Task ${count}: Visual Analysis & Creative Expression`
          : `Tâche ${count} : Analyse Visuelle & Création Artistique`,
        content: isEn
          ? `Observe the visual stimulus '${art.name}' (${art.artist}, ${art.year}) below. Analyze the visual message, composition and conventions, then write your response:`
          : `Observez l'oeuvre '${art.name}' (${art.artist}, ${art.year}) ci-dessous. Analysez les contrastes de couleurs, la composition et les textures, puis réalisez votre proposition plastique dans le studio d'art :`,
        criterionReference: isEn ? `Criterion ${targetCrit.criterion}: ${roman}.` : `Critère ${targetCrit.criterion} : ${roman}.`,
        strandIndex: roman,
        strandText: defaultStrandText,
        type: 'open',
        imageUrl: art.svgDataUri || art.url,
        imageCaption: art.caption,
        workspaceNeeded: true,
      };
    } else if (questionKind === 'true_false') {
      newExercise = {
        title: isEn
          ? `Task ${count}: True or False Statement`
          : `Tâche ${count} : Affirmation Vrai ou Faux`,
        content: isEn
          ? 'Indicate whether the following statement is True or False and justify briefly with evidence:'
          : "Indiquez si l'affirmation suivante est Vraie ou Fausse et justifiez brièvement :",
        criterionReference: isEn ? `Criterion ${targetCrit.criterion}: ${roman}.` : `Critère ${targetCrit.criterion} : ${roman}.`,
        strandIndex: roman,
        strandText: defaultStrandText,
        type: 'true_false',
        correctAnswer: isEn ? 'True' : 'Vrai',
      };
    } else {
      newExercise = {
        title: isEn ? `Task ${count}: Assessment Question` : `Tâche ${count} : Question d'évaluation`,
        content: isEn ? 'Write your detailed answer to the following prompt...' : 'Consigne détaillée de la question...',
        criterionReference: isEn ? `Criterion ${targetCrit.criterion}: ${roman}.` : `Critère ${targetCrit.criterion} : ${roman}.`,
        strandIndex: roman,
        strandText: defaultStrandText,
        type: 'open',
      };
    }

    if (!targetCrit.exercises) targetCrit.exercises = [];
    targetCrit.exercises.push(newExercise);
    setEditingEvaluation(evalSnapshot);
  };

  // Génération automatique des propositions (QCM, Vrai/Faux, Étiquettes à glisser) selon l'exercice
  const handleAutoGenerateExerciseProposals = async (
    critIdx: number,
    exIdx: number,
    exSnapshot: AssessmentExercise,
    targetType: 'multiple_choice' | 'true_false' | 'fill_blanks'
  ) => {
    if (!editingEvaluation) return;
    const crit = editingEvaluation.assessments[critIdx];
    if (!crit) return;
    const key = `${critIdx}_${exIdx}`;
    setAdaptingExerciseKey(key);
    try {
      const adapted = await adaptExerciseFormatAndDifficultyWithAI({
        exercise: exSnapshot,
        targetType,
        targetDifficulty: (exSnapshot.difficulty || 'moyen') as ExerciseDifficultyLevel,
        subject: editingEvaluation.subject,
        grade: editingEvaluation.grade,
        criterion: crit.criterion,
        criterionName: crit.criterionName,
        strands: crit.strands || [],
        preserveSubQuestions: false,
      });
      handleUpdateEditingExercise(critIdx, exIdx, {
        ...adapted,
        subQuestions: undefined,
      });
    } catch (err) {
      console.error('Erreur génération auto propositions exercice:', err);
    } finally {
      setAdaptingExerciseKey(prev => (prev === key ? null : prev));
    }
  };

  // Génération automatique des propositions d'une sous-question (QCM, Vrai/Faux, Étiquettes à glisser)
  const handleAutoGenerateSubProposals = async (
    critIdx: number,
    exIdx: number,
    subIdx: number,
    parentEx: AssessmentExercise,
    subSnapshot: AssessmentSubQuestion,
    targetType: 'multiple_choice' | 'true_false' | 'fill_blanks'
  ) => {
    if (!editingEvaluation) return;
    const crit = editingEvaluation.assessments[critIdx];
    if (!crit) return;
    const key = `${critIdx}_${exIdx}_${subIdx}`;
    setAdaptingSubKey(key);
    try {
      const generated = await generateSubQuestionProposalsWithAI({
        parentExercise: parentEx,
        subQuestion: subSnapshot,
        targetType,
        subject: editingEvaluation.subject,
        grade: editingEvaluation.grade,
        criterion: crit.criterion,
        criterionName: crit.criterionName,
      });
      handleUpdateSubQuestion(critIdx, exIdx, subIdx, generated);
    } catch (err) {
      console.error('Erreur génération auto propositions sous-question:', err);
    } finally {
      setAdaptingSubKey(prev => (prev === key ? null : prev));
    }
  };

  // Génération automatique d'un tableau interactif à remplir selon l'exercice
  const handleAutoGenerateExerciseTable = async (
    critIdx: number,
    exIdx: number,
    exSnapshot: AssessmentExercise
  ) => {
    if (!editingEvaluation) return;
    const crit = editingEvaluation.assessments[critIdx];
    if (!crit) return;
    const key = `${critIdx}_${exIdx}`;
    setGeneratingTableKey(key);
    try {
      const generated = await generateInteractiveTableForExerciseWithAI({
        exercise: exSnapshot,
        subject: editingEvaluation.subject,
        grade: editingEvaluation.grade,
        unitTitle: editingEvaluation.unitTitle || editingEvaluation.title,
        criterion: crit.criterion,
        criterionName: crit.criterionName,
      });
      const updates: Partial<AssessmentExercise> = {
        interactiveModule: generated.interactiveModule,
      };
      if (generated.answer && !exSnapshot.answer?.trim()) {
        updates.answer = generated.answer;
      }
      handleUpdateEditingExercise(critIdx, exIdx, updates);
    } catch (err) {
      console.error('Erreur génération auto tableau exercice:', err);
    } finally {
      setGeneratingTableKey(prev => (prev === key ? null : prev));
    }
  };

  // Ajouter une question générée par l'IA selon le type et le sous-aspect
  const handleAddAiGeneratedQuestion = (generatedQuestion: AssessmentExercise) => {
    if (!editingEvaluation) return;
    const newEval = JSON.parse(JSON.stringify(editingEvaluation)) as OnlineEvaluation;
    const targetCrit = newEval.assessments[editingCriterionIdx];
    if (!targetCrit) return;

    if (!targetCrit.exercises) targetCrit.exercises = [];
    targetCrit.exercises.push(generatedQuestion);
    setEditingEvaluation(newEval);
  };

  // Remplacer une question existante par une question générée par l'IA
  const handleReplaceAiGeneratedQuestion = (targetIdx: number, generatedQuestion: AssessmentExercise) => {
    if (!editingEvaluation) return;
    const newEval = JSON.parse(JSON.stringify(editingEvaluation)) as OnlineEvaluation;
    const targetCrit = newEval.assessments[editingCriterionIdx];
    if (!targetCrit || !targetCrit.exercises) return;

    targetCrit.exercises[targetIdx] = generatedQuestion;
    setEditingEvaluation(newEval);
  };

  // Ouvrir le générateur IA pour une question existante (exIdx) ou pour une nouvelle question (null)
  const openAiModalForQuestion = (exIdx: number | null) => {
    if (!editingEvaluation) return;
    const activeCrit = editingEvaluation.assessments[editingCriterionIdx];
    if (!activeCrit) return;

    if (exIdx !== null && activeCrit.exercises?.[exIdx]) {
      const ex = activeCrit.exercises[exIdx];
      const hasSub = Boolean(ex.subQuestions && ex.subQuestions.length > 0);
      const qType: GenerateQuestionOptions['questionType'] = hasSub
        ? 'subquestions'
        : ex.interactiveModule?.type === 'table'
        ? 'table'
        : ex.type === 'multiple_choice'
        ? 'multiple_choice'
        : ex.type === 'true_false'
        ? 'true_false'
        : ex.type === 'fill_blanks'
        ? 'fill_in_blanks'
        : ex.type === 'drawing'
        ? 'drawing'
        : ex.type === 'labeling'
        ? 'labeling'
        : 'open';
      setAiTargetQuestionIdx(exIdx);
      setAiInitialStrand(ex.strandIndex || 'i');
      setAiInitialType(qType);
    } else {
      const count = activeCrit.exercises?.length || 0;
      const romans = ['i', 'ii', 'iii', 'iv'];
      setAiTargetQuestionIdx(null);
      setAiInitialStrand(romans[count % romans.length]);
      setAiInitialType('multiple_choice');
    }
    setShowAiGenModal(true);
  };

  // Mettre à jour une question
  const handleUpdateEditingExercise = (
    critIdx: number,
    exIdx: number,
    updates: Partial<AssessmentExercise>
  ) => {
    if (!editingEvaluation) return;
    const newEval = JSON.parse(JSON.stringify(editingEvaluation)) as OnlineEvaluation;
    const targetCrit = newEval.assessments[critIdx];
    if (!targetCrit || !targetCrit.exercises[exIdx]) return;

    targetCrit.exercises[exIdx] = {
      ...targetCrit.exercises[exIdx],
      ...updates,
    };
    setEditingEvaluation(newEval);
  };

  // Ajouter une sous-question à un exercice
  const handleAddSubQuestionToExercise = (critIdx: number, exIdx: number) => {
    if (!editingEvaluation) return;
    const newEval = JSON.parse(JSON.stringify(editingEvaluation)) as OnlineEvaluation;
    const targetCrit = newEval.assessments[critIdx];
    if (!targetCrit || !targetCrit.exercises[exIdx]) return;

    const ex = targetCrit.exercises[exIdx];
    if (!ex.subQuestions) ex.subQuestions = [];

    const isEn = isEnglishSubject(editingEvaluation.subject);
    const subCount = ex.subQuestions.length + 1;
    const romanNumerals = ['i', 'ii', 'iii', 'iv', 'v'];
    const roman = romanNumerals[(subCount - 1) % romanNumerals.length];
    const defaultStrand = targetCrit.strands?.find(s => s.toLowerCase().startsWith(`${roman}.`))?.replace(/^[ivx]+[\.\)]\s*/i, '') || (isEn ? `Strand (${roman})` : `Aspect (${roman})`);

    ex.subQuestions.push({
      id: `sub_${Date.now()}_${subCount}`,
      label: `${subCount})`,
      content: isEn ? `Sub-question ${subCount} prompt...` : `Consigne de la sous-question ${subCount}...`,
      strandIndex: roman,
      strandText: defaultStrand,
      type: 'open',
    });

    setEditingEvaluation(newEval);
  };

  // Mettre à jour une sous-question
  const handleUpdateSubQuestion = (
    critIdx: number,
    exIdx: number,
    subIdx: number,
    updates: Partial<AssessmentSubQuestion>
  ) => {
    if (!editingEvaluation) return;
    const newEval = JSON.parse(JSON.stringify(editingEvaluation)) as OnlineEvaluation;
    const targetCrit = newEval.assessments[critIdx];
    if (!targetCrit || !targetCrit.exercises[exIdx] || !targetCrit.exercises[exIdx].subQuestions) return;

    targetCrit.exercises[exIdx].subQuestions![subIdx] = {
      ...targetCrit.exercises[exIdx].subQuestions![subIdx],
      ...updates,
    };
    setEditingEvaluation(newEval);
  };

  // Supprimer une sous-question
  const handleDeleteSubQuestion = (critIdx: number, exIdx: number, subIdx: number) => {
    if (!editingEvaluation) return;
    const newEval = JSON.parse(JSON.stringify(editingEvaluation)) as OnlineEvaluation;
    const targetCrit = newEval.assessments[critIdx];
    if (!targetCrit || !targetCrit.exercises[exIdx] || !targetCrit.exercises[exIdx].subQuestions) return;

    targetCrit.exercises[exIdx].subQuestions!.splice(subIdx, 1);
    // Si plus de sous-questions, on peut remettre à undefined
    if (targetCrit.exercises[exIdx].subQuestions!.length === 0) {
      delete targetCrit.exercises[exIdx].subQuestions;
    }
    setEditingEvaluation(newEval);
  };

  // Retirer un critère complet de l'évaluation
  const handleRemoveCriterionFromEvaluation = (critIdx: number) => {
    if (!editingEvaluation) return;
    if (editingEvaluation.assessments.length <= 1) {
      alert('Une évaluation doit comporter au moins un critère.');
      return;
    }
    const targetCrit = editingEvaluation.assessments[critIdx];
    if (!confirm(`Voulez-vous retirer le Critère ${targetCrit.criterion} (${targetCrit.criterionName}) de cette évaluation ?`)) {
      return;
    }

    const newEval = JSON.parse(JSON.stringify(editingEvaluation)) as OnlineEvaluation;
    newEval.assessments.splice(critIdx, 1);
    setEditingEvaluation(newEval);
    setEditingCriterionIdx(0);
  };

  // Ajouter un critère à l'évaluation (depuis l'unité source ou les objectifs IB enregistrés par l'enseignant)
  const handleAddCriterionToEvaluation = (criterionLetter: string) => {
    if (!editingEvaluation) return;
    const parentUnit = allUnitPlans.find(p => p.id === editingEvaluation.unitId);
    const existingInParent = parentUnit?.assessments?.find(a => a.criterion === criterionLetter);
    const isEn = isEnglishSubject(editingEvaluation.subject);
    const savedCriteria = getCriteriaSync(editingEvaluation.subject, editingEvaluation.grade);
    const savedCritObj = savedCriteria?.criteria?.find(c => c.criterion === criterionLetter);

    const newEval = JSON.parse(JSON.stringify(editingEvaluation)) as OnlineEvaluation;

    if (existingInParent) {
      const cloned = JSON.parse(JSON.stringify(existingInParent));
      if (savedCritObj) {
        cloned.criterionName = savedCritObj.criterionName || cloned.criterionName;
        if (savedCritObj.strands?.length) {
          cloned.strands = [...savedCritObj.strands];
        }
      }
      newEval.assessments.push(cloned);
    } else {
      const criterionNames: Record<string, string> = isEn
        ? {
            A: 'Listening',
            B: 'Reading',
            C: 'Speaking',
            D: 'Writing',
          }
        : {
            A: 'Connaissances et compréhension',
            B: 'Recherche de régularités / Conception',
            C: 'Communication',
            D: 'Application dans des contextes réels',
          };
      const officialStrands = savedCritObj?.strands?.length
        ? [...savedCritObj.strands]
        : isEn
        ? [
            'i. Identify explicit and implicit information (facts, opinions, messages and supporting details)',
            'ii. Analyze conventions in the text',
            'iii. Analyze connections between items of information',
          ]
        : [
            'i. Sélectionner les concepts et techniques appropriés',
            'ii. Appliquer les méthodes pour résoudre des problèmes',
            'iii. Justifier et expliquer la démarche de résolution',
          ];
      const firstStrandDesc = officialStrands[0]?.replace(/^[ivx]+[\.\)]\s*/i, '') || '';

      newEval.assessments.push({
        criterion: criterionLetter as 'A' | 'B' | 'C' | 'D',
        criterionName: savedCritObj?.criterionName || criterionNames[criterionLetter] || (isEn ? `Criterion ${criterionLetter}` : `Critère ${criterionLetter}`),
        maxPoints: savedCritObj?.maxPoints || 8,
        strands: officialStrands,
        rubricRows: isEn
          ? [
              { level: '0', descriptor: 'The student does not reach a standard described by any of the descriptors below.' },
              { level: '1-2', descriptor: `1-2 (i, ii, iii): Limited achievement in ${savedCritObj?.criterionName || criterionLetter}.` },
              { level: '3-4', descriptor: `3-4 (i, ii, iii): Adequate achievement in ${savedCritObj?.criterionName || criterionLetter}.` },
              { level: '5-6', descriptor: `5-6 (i, ii, iii): Substantial achievement in ${savedCritObj?.criterionName || criterionLetter}.` },
              { level: '7-8', descriptor: `7-8 (i, ii, iii): Excellent achievement in ${savedCritObj?.criterionName || criterionLetter}.` },
            ]
          : [
              { level: '0', descriptor: 'L\'élève n\'atteint aucun des niveaux décrits ci-dessous.' },
              { level: '1-2', descriptor: 'L\'élève démontre des connaissances très élémentaires.' },
              { level: '3-4', descriptor: 'L\'élève démontre une compréhension satisfaisante des concepts.' },
              { level: '5-6', descriptor: 'L\'élève démontre une bonne compréhension et applique les méthodes avec assurance.' },
              { level: '7-8', descriptor: 'L\'élève démontre une excellente maîtrise et justifie de manière rigoureuse.' },
            ],
        exercises: [
          {
            title: isEn ? `Task 1: Criterion ${criterionLetter} Assessment` : `Tâche 1 : Évaluation ${criterionLetter}`,
            content: isEn ? 'Read the instructions carefully and complete the task below...' : 'Consigne de la tâche à réaliser...',
            criterionReference: isEn ? `Criterion ${criterionLetter}: i.` : `Critère ${criterionLetter} : i.`,
            strandIndex: 'i',
            strandText: firstStrandDesc,
            type: 'open',
          }
        ],
      });
    }

    setEditingEvaluation(newEval);
    setEditingCriterionIdx(newEval.assessments.length - 1);
  };

  // Supprimer une question
  const handleDeleteEditingExercise = (critIdx: number, exIdx: number) => {
    if (!editingEvaluation) return;
    const newEval = JSON.parse(JSON.stringify(editingEvaluation)) as OnlineEvaluation;
    const targetCrit = newEval.assessments[critIdx];
    if (!targetCrit) return;

    targetCrit.exercises.splice(exIdx, 1);
    setEditingEvaluation(newEval);
  };

  // Sauvegarder depuis la modale Version Élève & Mise en Page / Organisation
  const handleSaveStudentViewLayout = async (updatedEval: OnlineEvaluation) => {
    const saved = await createOrUpdateEvaluation(updatedEval);
    setEvaluations(prev => prev.map(e => (e.id === saved.id ? saved : e)));
    if (selectedEvaluation?.id === saved.id) setSelectedEvaluation(saved);
    if (editingEvaluation?.id === saved.id) setEditingEvaluation(JSON.parse(JSON.stringify(saved)));
    setStudentPreviewEvaluation(saved);
  };

  // Suppression définitive d'une copie d'élève (Enseignant ou Administrateur après validation explicite)
  // Une fois supprimée, l'élève peut immédiatement refaire l'évaluation
  const handleConfirmAdminDeleteSubmission = async () => {
    if (!submissionToDelete || !adminDeleteValidated) return;
    setIsDeletingSubmission(true);
    try {
      const targetEvalId = selectedEvaluation?.id || submissionToDelete.evaluationId;
      const targetAccessCode = selectedEvaluation?.accessCode || submissionToDelete.accessCode;
      await deleteStudentSubmission(
        submissionToDelete.id,
        targetAccessCode,
        submissionToDelete.studentNumber,
        targetEvalId
      );

      // Réouvrir systématiquement le matricule de l'élève pour qu'il puisse refaire cette évaluation
      if (selectedEvaluation && selectedEvaluation.studentAccessCodes) {
        const normMat = (v: any) => String(v || '').trim().toUpperCase().replace(/[\s\-_]/g, '');
        const cleanNum = normMat(submissionToDelete.studentNumber);
        const updatedCodes = selectedEvaluation.studentAccessCodes.map(sc => {
          const scNum = normMat(sc.studentNumber);
          if (sc.submissionId === submissionToDelete.id || (cleanNum && scNum === cleanNum)) {
            return {
              ...sc,
              isUsed: false,
              usedAt: undefined,
              submissionId: undefined,
              allowedRetake: true,
            };
          }
          return sc;
        });
        const updatedEval = await createOrUpdateEvaluation({
          ...selectedEvaluation,
          studentAccessCodes: updatedCodes,
        });
        setSelectedEvaluation(updatedEval);
        setEvaluations(prev => prev.map(e => (e.id === updatedEval.id ? updatedEval : e)));
      }

      setSubmissions(prev => {
        const next = prev.filter(s => s.id !== submissionToDelete.id);
        if (targetEvalId) {
          setAllSubmissionsMap(m => ({ ...m, [targetEvalId]: next }));
        }
        return next;
      });
      if (activeSubmission?.id === submissionToDelete.id) {
        setActiveSubmission(null);
      }
      setSubmissionToDelete(null);
      setAdminDeleteValidated(false);
    } catch (err: any) {
      alert(`Erreur lors de la suppression de la copie : ${err.message || 'Accès refusé'}`);
    } finally {
      setIsDeletingSubmission(false);
    }
  };

  // Optimiser et restructurer avec l'IA une évaluation ou un critère en cours d'édition
  const handleOptimizeCurrentEvaluationWithAi = async (allCriteria: boolean = false) => {
    if (!editingEvaluation) return;
    const activeCrit = editingEvaluation.assessments[editingCriterionIdx];
    const critLetter = activeCrit?.criterion || 'A';
    const targetCriteria = allCriteria
      ? editingEvaluation.assessments.map(a => a.criterion)
      : [critLetter];

    const confirmMsg = allCriteria
      ? `Voulez-vous restructurer et optimiser TOUTE l'évaluation (${targetCriteria.join(', ')}) avec l'IA ?\n\n• Élimination des questions répétées ou redondantes\n• Correction des questions illogiques ou incomplètes\n• Organisation claire et progressive par sous-aspect\n• Mise en forme HTML professionnelle et aérée\n\nVous pourrez toujours modifier chaque question ensuite.`
      : `Voulez-vous restructurer et optimiser le Critère ${critLetter} avec l'IA ?\n\n• Élimination des questions répétées ou redondantes\n• Correction des questions illogiques ou incomplètes\n• Organisation claire et progressive par sous-aspect\n• Mise en forme HTML professionnelle et aérée\n\nVous pourrez toujours modifier chaque question ensuite.`;

    if (!confirm(confirmMsg)) {
      return;
    }

    setIsOptimizingEvalWithAi(true);
    try {
      const parentUnit = allUnitPlans.find(p => p.id === editingEvaluation.unitId);
      const optimized = await optimizeEvaluationWithAI({
        subject: editingEvaluation.subject,
        gradeLevel: editingEvaluation.grade,
        unitTitle: editingEvaluation.unitTitle || editingEvaluation.title,
        statementOfInquiry: editingEvaluation.statementOfInquiry,
        keyConcept: editingEvaluation.keyConcept,
        relatedConcepts: editingEvaluation.relatedConcepts,
        globalContext: editingEvaluation.globalContext,
        chapters: parentUnit?.chapters,
        existingAssessments: editingEvaluation.assessments,
        targetCriteria: targetCriteria,
      });

      const updatedEval: OnlineEvaluation = {
        ...editingEvaluation,
        assessments: editingEvaluation.assessments.map(a => {
          const opt = optimized.find(o => o.criterion === a.criterion);
          return opt || a;
        }),
      };

      setEditingEvaluation(updatedEval);
      alert(allCriteria
        ? `✅ Toute l'évaluation (${targetCriteria.join(', ')}) a été restructurée et optimisée avec succès par l'IA !\n\nToutes les questions sont ordonnées, sans répétitions, au format HTML pro et 100% modifiables ci-dessous.`
        : `✅ Critère ${critLetter} restructuré et optimisé avec succès par l'IA !\n\nToutes les questions sont bien ordonnées, sans répétitions, au format HTML pro et 100% modifiables ci-dessous.`
      );
    } catch (err: any) {
      alert(`Erreur d'optimisation IA : ${err.message || 'Impossible de restructurer avec l\'IA'}`);
    } finally {
      setIsOptimizingEvalWithAi(false);
    }
  };

  // Créer une nouvelle évaluation en ligne depuis une unité (avec option de restructuration IA)
  const handleCreateEvaluation = async () => {
    if (!selectedPlanForCreate) {
      alert('Veuillez sélectionner une unité de référence.');
      return;
    }

    const effectiveSubjectForCreate = selectedPlanForCreate.subject || currentSubject || 'Matière';
    const isDesignCreate = isDesignSubject(effectiveSubjectForCreate);

    if (!isDesignCreate && (!selectedPlanForCreate.assessments || selectedPlanForCreate.assessments.length === 0)) {
      alert('Cette unité n\'a pas encore d\'évaluations critériées générées. Ouvrez d\'abord l\'unité et cliquez sur "Mise à jour Évals".');
      return;
    }

    // Filtrer les critères selon le choix de l'enseignant (pour Design en mode Dossier de conception, tous les critères A, B, C, D sont générés)
    const chosenAssessments = (selectedPlanForCreate.assessments || []).filter(a =>
      selectedCriteriaForCreate.includes(a.criterion)
    );

    if (!isDesignCreate && chosenAssessments.length === 0) {
      alert('Veuillez sélectionner au moins un critère (ex: Critère A seul, ou A et B) pour composer cette évaluation.');
      return;
    }

    const title =
      customTitle.trim() ||
      (isDesignCreate
        ? formatDesignDossierTitle(selectedPlanForCreate.title, (selectedPlanForCreate as any).unitNumber)
        : `Évaluation : ${selectedPlanForCreate.title}`);
    const code = isDesignCreate
      ? `DESIGN-${Math.floor(1000 + Math.random() * 9000)}`
      : `EVAL-${Math.floor(1000 + Math.random() * 9000)}`;
    const targetGrade = selectedPlanForCreate.gradeLevel || currentGrade || 'PEI 1';

    setIsOptimizingEvalWithAi(true);
    try {
      // 🔑 Génération automatique des codes d'accès propres pour chaque élève de la classe (depuis la liste Admin)
      const count = Math.max(1, parseInt(studentCodesCountToCreate) || 25);
      const { codes: initialStudentCodes, fromClassRoster, rosterCount } = await generateCleanStudentCodesForEvaluation(
        code,
        targetGrade,
        count
      );

      // Pour Design avec Dossier de conception progressif : générer toute la démarche A → B → C → D multi-formats
      let finalAssessments = chosenAssessments;
      if (isDesignCreate && useProgressiveDesignDossier) {
        finalAssessments = await generateProgressiveDesignDossierAssessments({
          subject: effectiveSubjectForCreate,
          gradeLevel: targetGrade,
          unitTitle: selectedPlanForCreate.title,
          unitNumber: (selectedPlanForCreate as any).unitNumber,
          statementOfInquiry: selectedPlanForCreate.statementOfInquiry,
          keyConcept: selectedPlanForCreate.keyConcept,
          relatedConcepts: selectedPlanForCreate.relatedConcepts,
          globalContext: selectedPlanForCreate.globalContext,
          chapters: selectedPlanForCreate.chapters,
        });
      } else if (optimizeWithAiOnCreate) {
        finalAssessments = await optimizeEvaluationWithAI({
          subject: effectiveSubjectForCreate,
          gradeLevel: targetGrade,
          unitTitle: selectedPlanForCreate.title,
          semester: customSemester || (selectedPlanForCreate as any).semester || 'Semestre 1',
          statementOfInquiry: selectedPlanForCreate.statementOfInquiry,
          keyConcept: selectedPlanForCreate.keyConcept,
          relatedConcepts: selectedPlanForCreate.relatedConcepts,
          globalContext: selectedPlanForCreate.globalContext,
          chapters: selectedPlanForCreate.chapters,
          existingAssessments: chosenAssessments,
          targetCriteria: selectedCriteriaForCreate,
          customInstructions: customInstructions,
          insertVisualDiagrams: insertVisualDiagramsOnCreate,
        });
      }

      // Nettoyage et formatage HTML professionnel + Génération automatique des photos/diagrammes IA (Nano Banana / AI_IMAGE_GENERATION_MODEL)
      finalAssessments = await Promise.all(
        finalAssessments.map(async crit => ({
          ...crit,
          exercises: await Promise.all(
            (crit.exercises || []).map(async ex => {
              const cleanTitle = stripHtmlTags(ex.title);
              const cleanContent = formatProfessionalHtml(ex.content);
              const effectiveSubject = selectedPlanForCreate.subject || currentSubject || '';
              const unitTitle = selectedPlanForCreate.title || '';

              let imageUrl = '';
              let imageCaption = '';

              if (insertVisualDiagramsOnCreate) {
                const subQuestionsText = (ex.subQuestions || [])
                  .map(sq => stripHtmlTags(sq.content || ''))
                  .join(' ');
                const needsVisual = shouldExerciseHaveVisual(
                  effectiveSubject,
                  cleanTitle,
                  `${stripHtmlTags(cleanContent)} ${subQuestionsText}`,
                  ex.imageCaption
                );

                if (needsVisual) {
                  // Purger toute ancienne photo décorative et générer la courbe/figure/œuvre exacte liée à l'exercice
                  const sanitized = sanitizeExerciseVisualsForDisplay({
                    subject: effectiveSubject,
                    unitTitle,
                    exerciseTitle: cleanTitle,
                    exerciseContent: cleanContent,
                    subQuestionsText,
                    imageUrl: ex.imageUrl,
                    imageCaption: ex.imageCaption,
                  });
                  imageUrl = sanitized.imageUrl || '';
                  imageCaption = sanitized.imageCaption || '';

                  if (!imageUrl) {
                    try {
                      const aiVisual = await generateDiagramOrMapWithGeminiAI({
                        subject: effectiveSubject,
                        gradeLevel: targetGrade,
                        unitTitle,
                        exerciseTitle: cleanTitle,
                        exerciseContent: `${stripHtmlTags(cleanContent)} ${subQuestionsText}`.trim(),
                        customPrompt: imageCaption || undefined,
                        imageModel: AI_IMAGE_GENERATION_MODEL,
                      });
                      if (aiVisual?.imageUrl) {
                        imageUrl = aiVisual.imageUrl;
                        imageCaption = aiVisual.imageCaption;
                      }
                    } catch {
                      // Repli vectoriel déjà pris en charge par sanitizeExerciseVisualsForDisplay
                    }
                  }
                }
              }

              return {
                ...ex,
                title: cleanTitle,
                content: cleanContent,
                imageUrl: imageUrl || undefined,
                imageCaption: imageCaption ? stripHtmlTags(imageCaption) : undefined,
                answer: ex.answer ? formatProfessionalHtml(ex.answer) : undefined,
                options: ex.options ? ex.options.map(o => stripHtmlTags(o)) : undefined,
                subQuestions: ex.subQuestions?.map(sq => ({
                  ...sq,
                  content: formatProfessionalHtml(sq.content),
                  options: sq.options ? sq.options.map(o => stripHtmlTags(o)) : undefined,
                })),
              };
            })
          ),
        }))
      );

      const newEval = await createOrUpdateEvaluation({
        accessCode: code,
        title,
        subject: selectedPlanForCreate.subject || currentSubject || 'Matière',
        grade: targetGrade,
        unitId: selectedPlanForCreate.id,
        unitTitle: selectedPlanForCreate.title,
        semester: customSemester || (selectedPlanForCreate as any)?.semester || 'Semestre 1',
        teacherName: currentUser?.displayName || selectedPlanForCreate.teacherName || 'Enseignant',
        teacherUsername: currentUser?.username || '',
        statementOfInquiry: selectedPlanForCreate.statementOfInquiry,
        globalContext: selectedPlanForCreate.globalContext,
        keyConcept: selectedPlanForCreate.keyConcept,
        relatedConcepts: selectedPlanForCreate.relatedConcepts,
        assessments: finalAssessments,
        durationMinutes: parseInt(customDuration) || 0,
        instructions: customInstructions,
        status: 'active',
        studentAccessCodes: initialStudentCodes,
        allowCalculator: allowCalculatorOnCreate,
        layoutConfig: {
          showCalculator: allowCalculatorOnCreate,
        },
      });

      setEvaluations(prev => [newEval, ...prev]);
      setShowCreateModal(false);
      // Ouvrir directement la Copie Vierge (Studio 3 colonnes) pour que l'enseignant visualise, organise et ajoute documents/audios/photos/vidéos
      setStudentPreviewEvaluation(JSON.parse(JSON.stringify(newEval)));
      setEditingCriterionIdx(0);
    } catch (err: any) {
      alert(`Erreur création : ${err.message || 'Impossible de créer l\'évaluation'}`);
    } finally {
      setIsOptimizingEvalWithAi(false);
    }
  };

  // Synchroniser / Charger les élèves et leurs matricules depuis la liste de classe Admin
  const handleSyncCodesWithClassRoster = async () => {
    if (!managingCodesEval) return;
    setIsSavingCodes(true);
    try {
      const { codes, fromClassRoster, rosterCount } = await generateCleanStudentCodesForEvaluation(
        managingCodesEval.accessCode,
        managingCodesEval.grade || currentGrade || 'PEI 1',
        managingCodesEval.studentAccessCodes?.length || 25,
        managingCodesEval.studentAccessCodes || []
      );
      if (!fromClassRoster || rosterCount === 0) {
        alert(`Aucun élève n'est encore enregistré dans la classe ${managingCodesEval.grade} par l'Administrateur.\n\nVous pouvez saisir directement les noms et matricules de vos élèves ci-dessous.`);
        return;
      }
      const updatedEval: OnlineEvaluation = {
        ...managingCodesEval,
        studentAccessCodes: codes,
      };
      const saved = await createOrUpdateEvaluation(updatedEval);
      setManagingCodesEval(saved);
      setEvaluations(prev => prev.map(e => e.id === saved.id ? saved : e));
      if (selectedEvaluation?.id === saved.id) setSelectedEvaluation(saved);
    } catch (err: any) {
      alert(`Erreur : ${err.message || 'Impossible de synchroniser les matricules avec la classe'}`);
    } finally {
      setIsSavingCodes(false);
    }
  };

  // ── GESTION DES MATRICULES D'ACCÈS PAR ÉLÈVE (AVEC UN SEUL CODE D'ÉVALUATION UNIQUE) ──
  // Mettre à jour en direct le nom ou le matricule d'un élève dans la liste
  const handleUpdateStudentRowField = (rowIndex: number, field: 'studentName' | 'studentNumber', value: string) => {
    if (!managingCodesEval) return;
    const currentCodes = [...(managingCodesEval.studentAccessCodes || [])];
    if (!currentCodes[rowIndex]) return;
    currentCodes[rowIndex] = {
      ...currentCodes[rowIndex],
      [field]: value,
    };
    setManagingCodesEval({
      ...managingCodesEval,
      studentAccessCodes: currentCodes,
    });
  };

  // Mémoriser les anciens matricules avant édition afin de remplacer l'ancien par le nouveau partout
  const originalMatriculesSnapshotRef = useRef<{ evalId: string; rows: { studentNumber: string; studentName: string }[] }>({
    evalId: '',
    rows: [],
  });

  useEffect(() => {
    if (managingCodesEval && managingCodesEval.id !== originalMatriculesSnapshotRef.current.evalId) {
      originalMatriculesSnapshotRef.current = {
        evalId: managingCodesEval.id,
        rows: (managingCodesEval.studentAccessCodes || []).map(c => ({
          studentNumber: normalizeMatricule(c.studentNumber),
          studentName: (c.studentName || '').trim(),
        })),
      };
      setCodesSectionFilter('all');
    } else if (!managingCodesEval) {
      originalMatriculesSnapshotRef.current = { evalId: '', rows: [] };
      setRosterSectionLookup({ byMat: {}, byName: {} });
      setCodesSectionFilter('all');
    }
  }, [managingCodesEval?.id]);

  // Charger les sections (Filles / Garçons) depuis la liste officielle de la classe pour faciliter la lecture des matricules
  useEffect(() => {
    if (!managingCodesEval) return;
    let active = true;
    const normKey = (v?: string) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const matKey = (v?: string) => String(v || '').trim().toUpperCase().replace(/[\s\-_]/g, '');
    fetchAllStudents(managingCodesEval.grade || currentGrade || 'PEI 1')
      .then(list => {
        if (!active) return;
        const byMat: Record<string, StudentSection | ''> = {};
        const byName: Record<string, StudentSection | ''> = {};
        list.forEach(st => {
          const sec = normalizeStudentSection(st.section);
          if (!sec) return;
          if (st.studentNumber) byMat[matKey(st.studentNumber)] = sec;
          if (st.name) byName[normKey(st.name)] = sec;
        });
        setRosterSectionLookup({ byMat, byName });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [managingCodesEval?.id, managingCodesEval?.grade, currentGrade]);

  const resolveCodeSection = (codeObj: IndividualAccessCode): StudentSection | '' => {
    const direct = normalizeStudentSection(codeObj.section);
    if (direct) return direct;
    const mk = String(codeObj.studentNumber || '').trim().toUpperCase().replace(/[\s\-_]/g, '');
    if (mk && rosterSectionLookup.byMat[mk]) return rosterSectionLookup.byMat[mk];
    const nk = String(codeObj.studentName || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (nk && rosterSectionLookup.byName[nk]) return rosterSectionLookup.byName[nk];
    return '';
  };

  // Sauvegarder toutes les modifications de noms et matricules des élèves (et remplacer les anciens matricules partout)
  const handleSaveAllStudentMatricules = async (evalToSave?: OnlineEvaluation) => {
    const target = evalToSave || managingCodesEval;
    if (!target) return;
    setIsSavingCodes(true);
    try {
      const gradeDigit = (target.grade || '').replace(/[^1-5]/g, '') || '1';
      const normalizedCodes = (target.studentAccessCodes || []).map((c, idx) => ({
        ...c,
        code: target.accessCode,
        studentName: (c.studentName || '').trim(),
        studentNumber: normalizeMatricule(c.studentNumber) || `PEI${gradeDigit}-${String(idx + 1).padStart(3, '0')}`,
      }));

      // Détecter tous les matricules modifiés (ancien -> nouveau) par ligne
      const snapshotRows =
        originalMatriculesSnapshotRef.current.evalId === target.id
          ? originalMatriculesSnapshotRef.current.rows
          : [];
      const replacements: { oldMatricule: string; newMatricule: string; studentName?: string; grade?: string }[] = [];
      normalizedCodes.forEach((c, idx) => {
        const oldRow = snapshotRows[idx];
        const oldMat = normalizeMatricule(oldRow?.studentNumber);
        const newMat = normalizeMatricule(c.studentNumber);
        if (oldMat && newMat && oldMat !== newMat) {
          replacements.push({
            oldMatricule: oldMat,
            newMatricule: newMat,
            studentName: c.studentName || oldRow?.studentName,
            grade: target.grade,
          });
        }
      });

      const updatedEval: OnlineEvaluation = {
        ...target,
        studentAccessCodes: normalizedCodes,
      };
      const saved = await createOrUpdateEvaluation(updatedEval);

      // Si un ou plusieurs matricules ont été modifiés, remplacer les anciens matricules partout
      // (registre de classe, autres évaluations de la classe, copies déjà soumises et livrets scolaires)
      if (replacements.length > 0) {
        await replaceStudentMatricules(replacements);
        // Mettre à jour les copies actuellement affichées si on consulte cette évaluation
        setSubmissions(prev =>
          prev.map(sub => {
            const matchedRep = replacements.find(
              r => normalizeMatricule(r.oldMatricule) === normalizeMatricule(sub.studentNumber)
            );
            if (!matchedRep) return sub;
            return {
              ...sub,
              studentNumber: matchedRep.newMatricule,
              studentName: matchedRep.studentName || sub.studentName,
            };
          })
        );
      }

      // Actualiser le snapshot avec les nouveaux matricules enregistrés
      originalMatriculesSnapshotRef.current = {
        evalId: saved.id,
        rows: (saved.studentAccessCodes || []).map(c => ({
          studentNumber: normalizeMatricule(c.studentNumber),
          studentName: (c.studentName || '').trim(),
        })),
      };

      setManagingCodesEval(saved);
      setEvaluations(prev => prev.map(e => e.id === saved.id ? saved : e));
      if (selectedEvaluation?.id === saved.id) setSelectedEvaluation(saved);
    } catch (err: any) {
      alert(`Erreur : ${err.message || 'Impossible d\'enregistrer les matricules'}`);
    } finally {
      setIsSavingCodes(false);
    }
  };

  // Réouvrir l'accès pour un deuxième essai (ou reverrouiller) pour un élève (par index)
  const handleToggleCodeRetake = async (rowIndex: number) => {
    if (!managingCodesEval) return;
    setIsSavingCodes(true);
    try {
      const currentCodes = managingCodesEval.studentAccessCodes || [];
      const updatedCodes = currentCodes.map((c, idx) => {
        if (idx === rowIndex) {
          return {
            ...c,
            allowedRetake: !c.allowedRetake,
          };
        }
        return c;
      });

      const updatedEval: OnlineEvaluation = {
        ...managingCodesEval,
        studentAccessCodes: updatedCodes,
      };

      const saved = await createOrUpdateEvaluation(updatedEval);
      setManagingCodesEval(saved);
      setEvaluations(prev => prev.map(e => e.id === saved.id ? saved : e));
      if (selectedEvaluation?.id === saved.id) setSelectedEvaluation(saved);
    } catch (err: any) {
      alert(`Erreur : ${err.message || 'Impossible de modifier le statut d\'accès de l\'élève'}`);
    } finally {
      setIsSavingCodes(false);
    }
  };

  // Réinitialiser l'accès d'un élève (conserve son nom et son matricule mais remet son statut à Disponible)
  const handleResetCodeUsage = async (rowIndex: number) => {
    if (!managingCodesEval) return;
    const targetStudent = managingCodesEval.studentAccessCodes?.[rowIndex];
    if (!targetStudent) return;
    if (!window.confirm(`Voulez-vous réinitialiser l'accès pour le matricule "${targetStudent.studentNumber}" ${targetStudent.studentName ? `(${targetStudent.studentName})` : ''} ?\n\nL'élève pourra à nouveau accéder à l'évaluation avec son matricule.`)) return;

    setIsSavingCodes(true);
    try {
      const currentCodes = managingCodesEval.studentAccessCodes || [];
      const updatedCodes = currentCodes.map((c, idx) => {
        if (idx === rowIndex) {
          return {
            ...c,
            isUsed: false,
            usedAt: undefined,
            allowedRetake: false,
          };
        }
        return c;
      });

      const updatedEval: OnlineEvaluation = {
        ...managingCodesEval,
        studentAccessCodes: updatedCodes,
      };

      const saved = await createOrUpdateEvaluation(updatedEval);
      setManagingCodesEval(saved);
      setEvaluations(prev => prev.map(e => e.id === saved.id ? saved : e));
      if (selectedEvaluation?.id === saved.id) setSelectedEvaluation(saved);
    } catch (err: any) {
      alert(`Erreur : ${err.message || 'Impossible de réinitialiser l\'accès'}`);
    } finally {
      setIsSavingCodes(false);
    }
  };

  // Supprimer un élève / matricule de la liste
  const handleDeleteCode = async (rowIndex: number) => {
    if (!managingCodesEval) return;
    const targetStudent = managingCodesEval.studentAccessCodes?.[rowIndex];
    if (!targetStudent) return;
    if (!window.confirm(`Supprimer le matricule "${targetStudent.studentNumber}" ${targetStudent.studentName ? `(${targetStudent.studentName})` : ''} de la liste d'accès ?`)) return;

    setIsSavingCodes(true);
    try {
      const currentCodes = managingCodesEval.studentAccessCodes || [];
      const updatedCodes = currentCodes.filter((_, idx) => idx !== rowIndex);

      const updatedEval: OnlineEvaluation = {
        ...managingCodesEval,
        studentAccessCodes: updatedCodes,
      };

      const saved = await createOrUpdateEvaluation(updatedEval);
      setManagingCodesEval(saved);
      setEvaluations(prev => prev.map(e => e.id === saved.id ? saved : e));
      if (selectedEvaluation?.id === saved.id) setSelectedEvaluation(saved);
    } catch (err: any) {
      alert(`Erreur : ${err.message || 'Impossible de supprimer ce matricule'}`);
    } finally {
      setIsSavingCodes(false);
    }
  };

  // Ajouter un élève avec son Matricule obligatoire
  const handleAddCustomCode = async () => {
    if (!managingCodesEval) return;
    const currentCodes = managingCodesEval.studentAccessCodes || [];
    const gradeDigit = (managingCodesEval.grade || '').replace(/[^1-5]/g, '') || '1';
    const defaultMat = `PEI${gradeDigit}-${String(currentCodes.length + 1).padStart(3, '0')}`;
    const cleanMat = (newCustomStudentNumber.trim() || defaultMat).toUpperCase();

    if (currentCodes.some(c => (c.studentNumber || '').trim().toUpperCase() === cleanMat)) {
      alert(`Le matricule "${cleanMat}" existe déjà dans la liste des élèves de cette évaluation.`);
      return;
    }

    setIsSavingCodes(true);
    try {
      const newCodeObj: IndividualAccessCode = {
        code: managingCodesEval.accessCode,
        studentName: newCustomStudentName.trim(),
        studentNumber: cleanMat,
        isUsed: false,
        allowedRetake: false,
        createdAt: new Date().toISOString(),
      };

      const updatedCodes = [...currentCodes, newCodeObj];
      const updatedEval: OnlineEvaluation = {
        ...managingCodesEval,
        studentAccessCodes: updatedCodes,
      };

      const saved = await createOrUpdateEvaluation(updatedEval);
      setManagingCodesEval(saved);
      setEvaluations(prev => prev.map(e => e.id === saved.id ? saved : e));
      if (selectedEvaluation?.id === saved.id) setSelectedEvaluation(saved);

      setNewCustomCode('');
      setNewCustomStudentName('');
      setNewCustomStudentNumber('');
    } catch (err: any) {
      alert(`Erreur : ${err.message || 'Impossible d\'ajouter le matricule élève'}`);
    } finally {
      setIsSavingCodes(false);
    }
  };

  // Générer un lot de N matricules élèves supplémentaires
  const handleGenerateBatchCodes = async (qty: number) => {
    if (!managingCodesEval) return;
    setIsSavingCodes(true);
    try {
      const currentCodes = managingCodesEval.studentAccessCodes || [];
      const nextNum = currentCodes.length + 1;
      const gradeDigit = (managingCodesEval.grade || '').replace(/[^1-5]/g, '') || '1';
      const newCodes: IndividualAccessCode[] = [];
      for (let i = 0; i < qty; i++) {
        const seq = nextNum + i;
        newCodes.push({
          code: managingCodesEval.accessCode,
          studentName: '',
          studentNumber: `PEI${gradeDigit}-${String(seq).padStart(3, '0')}`,
          isUsed: false,
          allowedRetake: false,
          createdAt: new Date().toISOString(),
        });
      }

      const updatedCodes = [...currentCodes, ...newCodes];
      const updatedEval: OnlineEvaluation = {
        ...managingCodesEval,
        studentAccessCodes: updatedCodes,
      };

      const saved = await createOrUpdateEvaluation(updatedEval);
      setManagingCodesEval(saved);
      setEvaluations(prev => prev.map(e => e.id === saved.id ? saved : e));
      if (selectedEvaluation?.id === saved.id) setSelectedEvaluation(saved);
    } catch (err: any) {
      alert(`Erreur : ${err.message || 'Impossible d\'ajouter les lignes de matricules'}`);
    } finally {
      setIsSavingCodes(false);
    }
  };

  // Copier la liste des matricules élèves avec le code et lien unique de la classe
  const handleCopyAllCodes = () => {
    if (!managingCodesEval) return;
    const codes = managingCodesEval.studentAccessCodes || [];
    const directUrl = `${window.location.origin}?mode=student&code=${encodeURIComponent(managingCodesEval.accessCode)}`;
    const header = `ÉVALUATION : ${managingCodesEval.title} (${managingCodesEval.subject} - ${managingCodesEval.grade})\nCODE D'ACCÈS UNIQUE DE LA CLASSE : ${managingCodesEval.accessCode}\nLIEN DIRECT (Classroom / Tablettes / PC) : ${directUrl}\n\nLISTE DES MATRICULES ÉLÈVES AUTORISÉS :\n`;
    const formatLine = (c: IndividualAccessCode, num: number) => {
      const statusText = c.isUsed ? (c.allowedRetake ? 'Accès réouvert (2e essai)' : 'A déjà composé (Verrouillé)') : 'Autorisé / Disponible';
      return `${num}. Élève: ${c.studentName || '(À compléter)'} | Matricule obligatoire: ${c.studentNumber || '—'} | Statut: ${statusText}`;
    };
    const filles = codes.filter(c => resolveCodeSection(c) === 'filles');
    const garcons = codes.filter(c => resolveCodeSection(c) === 'garcons');
    const unassigned = codes.filter(c => resolveCodeSection(c) === '');
    const hasSections = filles.length > 0 || garcons.length > 0;

    let body = '';
    if (hasSections) {
      const blocks: string[] = [];
      if (filles.length > 0) {
        blocks.push(`--- SECTION FILLES (${filles.length}) ---\n${filles.map((c, i) => formatLine(c, i + 1)).join('\n')}`);
      }
      if (garcons.length > 0) {
        blocks.push(`--- SECTION GARÇONS (${garcons.length}) ---\n${garcons.map((c, i) => formatLine(c, i + 1)).join('\n')}`);
      }
      if (unassigned.length > 0) {
        blocks.push(`--- NON ASSIGNÉS (${unassigned.length}) ---\n${unassigned.map((c, i) => formatLine(c, i + 1)).join('\n')}`);
      }
      body = blocks.join('\n\n');
    } else {
      body = codes.map((c, i) => formatLine(c, i + 1)).join('\n');
    }

    navigator.clipboard.writeText(header + body);
    setCopiedCode('all_codes');
    setTimeout(() => setCopiedCode(null), 3000);
    alert(`📋 Le Code d'Accès Unique (${managingCodesEval.accessCode}), le lien direct et la liste des ${codes.length} matricules élèves ont été copiés !`);
  };

  // ── CORRECTION AUTOMATIQUE PAR IA (GEMINI) + ENREGISTREMENT & TRANSMISSION AUTOMATIQUE VERS LES LIVRETS ──
  const handleAiAutoGrading = async () => {
    if (!selectedEvaluation || !activeSubmission) return;

    setIsAiGrading(true);
    try {
      const aiResult = await generateAIGradingWithGemini(selectedEvaluation, activeSubmission);

      // Appliquer les notes indépendantes par critère (1–8 chacun, note minimale = 1, jamais 0 ni divisées)
      const clampedCriteriaScores: Record<string, number> = {};
      Object.entries(aiResult.criteriaScores || {}).forEach(([crit, sc]) => {
        const critObj = (selectedEvaluation.assessments || []).find(a => a.criterion === crit);
        clampedCriteriaScores[crit] = Math.max(1, Math.min(critObj?.maxPoints || 8, Math.round(Number(sc) || 1)));
      });
      setEditedCriteriaScores(clampedCriteriaScores);

      // Appliquer l'appréciation globale et les conseils
      let feedbackText = aiResult.overallFeedback;
      if (aiResult.strengths?.length > 0) {
        feedbackText += `\n\nPoints forts : ${aiResult.strengths.join(' ; ')}`;
      }
      if (aiResult.areasForImprovement?.length > 0) {
        feedbackText += `\n\nAxes d'amélioration : ${aiResult.areasForImprovement.join(' ; ')}`;
      }
      setEditedOverallFeedback(feedbackText);

      // Appliquer les niveaux individuels (1–8, note minimale = 1), descripteurs de réalisation et commentaires par question
      const newComments: Record<string, string> = {};
      const newQuestionScores: Record<string, number> = {};
      const gradingByKey = new Map<string, typeof aiResult.answersGrading[number]>();
      aiResult.answersGrading.forEach(g => {
        const key = `${g.criterion}_${g.exerciseIndex}`;
        gradingByKey.set(key, g);
        if (g.comment && g.comment.trim()) {
          newComments[key] = g.comment.trim();
        }
        if (g.suggestedScore !== undefined && !Number.isNaN(Number(g.suggestedScore))) {
          newQuestionScores[key] = Math.max(1, Math.min(8, Math.round(Number(g.suggestedScore))));
        }
      });
      setEditedComments(newComments);
      setEditedQuestionScores(newQuestionScores);

      const isEnEval = isEnglishSubject(selectedEvaluation.subject);

      // Enregistrement automatique immédiat de la copie corrigée avec le niveau + descripteur propre à chaque question
      const updatedAnswers = activeSubmission.answers.map(ans => {
        const key = `${ans.criterion}_${ans.exerciseIndex}`;
        const matchedGrading = gradingByKey.get(key);
        const comment = newComments[key] || ans.teacherComment || '';
        const critObj = (selectedEvaluation.assessments || []).find(a => a.criterion === ans.criterion);
        const maxPts = critObj?.maxPoints || 8;
        const rawQScore =
          matchedGrading?.suggestedScore !== undefined
            ? matchedGrading.suggestedScore
            : clampedCriteriaScores[ans.criterion] ?? ans.score ?? 1;
        const qScore = Math.max(1, Math.min(maxPts, Math.round(Number(rawQScore) || 1)));
        const rubricRows = getEffectiveRubricRowsForCriterion(critObj, selectedEvaluation.subject, selectedEvaluation.grade);
        const rubricMatch = findRubricRowForScore(rubricRows, qScore, isEnEval);
        return {
          ...ans,
          teacherComment: comment,
          aiFeedback: comment || ans.aiFeedback,
          score: qScore,
          aiSuggestedScore: qScore,
          levelBand: rubricMatch.levelBand,
          matchedDescriptor: matchedGrading?.matchedDescriptor || rubricMatch.descriptor,
        };
      });

      const total = Object.values(clampedCriteriaScores).reduce((sum, v) => sum + (Number(v) || 0), 0);

      const graded = await gradeSubmission(activeSubmission.id, {
        criteriaScores: clampedCriteriaScores,
        criteriaDescriptors: aiResult.criteriaDescriptors,
        totalScore: total,
        overallFeedback: feedbackText,
        answers: updatedAnswers,
        gradedBy: currentUser?.displayName || selectedEvaluation.teacherName || 'Enseignant (IA)',
      });

      setActiveSubmission(graded);
      setSubmissions(prev => {
        const next = prev.map(s => (s.id === graded.id ? graded : s));
        if (selectedEvaluation?.id) {
          setAllSubmissionsMap(m => ({ ...m, [selectedEvaluation.id]: next }));
        }
        return next;
      });

      // Transmission automatique de la note et de l'appréciation vers le Livret Scolaire de l'élève
      await syncEvaluationGradeToStudentBooklet(
        selectedEvaluation,
        graded,
        currentUser?.displayName || selectedEvaluation.teacherName || 'Enseignant'
      );

      setSaveGradeSuccess(true);
      setTimeout(() => setSaveGradeSuccess(false), 6000);
    } catch (err: any) {
      alert(`Erreur correction IA : ${err.message || 'Impossible de joindre le service d\'IA'}`);
    } finally {
      setIsAiGrading(false);
    }
  };

  // ── CORRECTION AUTOMATIQUE PAR LOT (TOUS LES ÉLÈVES ENSEMBLE) + TRANSFERT AUTO VERS LES LIVRETS ──
  const handleBatchAiAutoGrading = async (mode: 'ungraded' | 'all') => {
    if (!selectedEvaluation || isBatchAiGrading) return;

    const targetSubmissions =
      mode === 'all'
        ? submissions
        : submissions.filter(s => s.status !== 'graded');

    if (targetSubmissions.length === 0) {
      alert('Toutes les copies de cette évaluation sont déjà corrigées ! Utilisez « Recorriger tout (IA) » si vous souhaitez tout relancer.');
      return;
    }

    batchGradingCancelRef.current = false;
    setIsBatchAiGrading(true);
    setBatchGradingSummary(null);
    setBatchGradingProgress({
      current: 0,
      total: targetSubmissions.length,
      currentStudentName: targetSubmissions[0].studentName || targetSubmissions[0].studentNumber || 'Élève',
      succeeded: 0,
      failed: 0,
      mode,
    });

    const isEnEval = isEnglishSubject(selectedEvaluation.subject);
    const teacherLabel = currentUser?.displayName || selectedEvaluation.teacherName || 'Enseignant (IA)';
    let succeeded = 0;
    let failed = 0;
    const errors: string[] = [];

    for (let i = 0; i < targetSubmissions.length; i++) {
      if (batchGradingCancelRef.current) break;

      const sub = targetSubmissions[i];
      const studentLabel = sub.studentName || sub.studentNumber || `Élève ${i + 1}`;
      setBatchGradingProgress({
        current: i + 1,
        total: targetSubmissions.length,
        currentStudentName: studentLabel,
        succeeded,
        failed,
        mode,
      });

      try {
        const graded = await autoGradeSubmissionAndSyncBooklet(
          selectedEvaluation,
          sub,
          teacherLabel
        );

        setSubmissions(prev => {
          const next = prev.map(s => (s.id === graded.id ? graded : s));
          if (selectedEvaluation?.id) {
            setAllSubmissionsMap(m => ({ ...m, [selectedEvaluation.id]: next }));
          }
          return next;
        });
        setActiveSubmission(prev => (prev?.id === graded.id ? graded : prev));

        succeeded++;
      } catch (err: any) {
        failed++;
        errors.push(`${studentLabel} : ${err?.message || 'Erreur inconnue'}`);
      }

      setBatchGradingProgress({
        current: i + 1,
        total: targetSubmissions.length,
        currentStudentName: studentLabel,
        succeeded,
        failed,
        mode,
      });

      if (i < targetSubmissions.length - 1 && !batchGradingCancelRef.current) {
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    }

    const stopped = batchGradingCancelRef.current;
    setIsBatchAiGrading(false);
    setBatchGradingProgress(null);
    setBatchGradingSummary({
      succeeded,
      failed,
      total: targetSubmissions.length,
      stopped,
      errors,
    });
  };

  // ── ADMIN : CORRIGER TOUTES LES UNITÉS D'UNE MATIÈRE ENSEMBLE ──
  const handleAdminBatchGradeAllUnits = async () => {
    if (!isAdmin || isAdminAllUnitsGrading) return;

    const queue: { ev: OnlineEvaluation; sub: StudentSubmission }[] = [];
    evaluations.forEach(ev => {
      const subs = allSubmissionsMap[ev.id] || [];
      subs.forEach(sub => {
        if (sub.status !== 'graded') {
          queue.push({ ev, sub });
        }
      });
    });

    if (queue.length === 0) {
      alert('Toutes les copies de toutes les unités affichées sont déjà corrigées ! Pour tout relancer par matière, ouvrez le Panneau Admin → Copies d\'élèves.');
      return;
    }

    adminAllUnitsCancelRef.current = false;
    setIsAdminAllUnitsGrading(true);

    const teacherLabel = currentUser?.displayName || 'Administrateur (IA)';
    let succeeded = 0;
    let failed = 0;

    for (let i = 0; i < queue.length; i++) {
      if (adminAllUnitsCancelRef.current) break;
      const { ev, sub } = queue[i];
      const studentLabel = sub.studentName || sub.studentNumber || `Élève ${i + 1}`;
      setAdminAllUnitsProgress({
        current: i + 1,
        total: queue.length,
        unitLabel: ev.unitTitle || ev.title,
        studentName: studentLabel,
        succeeded,
        failed,
      });

      try {
        const graded = await autoGradeSubmissionAndSyncBooklet(ev, sub, teacherLabel);
        setAllSubmissionsMap(prev => ({
          ...prev,
          [ev.id]: (prev[ev.id] || []).map(item => (item.id === graded.id ? graded : item)),
        }));
        if (selectedEvaluation?.id === ev.id) {
          setSubmissions(prev => prev.map(item => (item.id === graded.id ? graded : item)));
        }
        setActiveSubmission(prev => (prev?.id === graded.id ? graded : prev));
        succeeded++;
      } catch {
        failed++;
      }

      if (i < queue.length - 1 && !adminAllUnitsCancelRef.current) {
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    }

    setIsAdminAllUnitsGrading(false);
    setAdminAllUnitsProgress(null);
    alert(`✅ Correction admin terminée : ${succeeded} / ${queue.length} copie(s) corrigée(s) et transférées vers les livrets${failed > 0 ? ` (${failed} échec(s))` : ''}. Les notes manuelles des livrets ont été conservées.`);
  };

  // ── GÉNÉRER TOUS LES COMMENTAIRES (QUESTION PAR QUESTION + APPRÉCIATION GÉNÉRALE) SANS TOUCHER AUX NOTES ──
  const handleGenerateAllComments = async () => {
    if (!selectedEvaluation || !activeSubmission) return;
    setIsGeneratingAllComments(true);
    try {
      const result = await generateGradingCommentsWithAI(
        selectedEvaluation,
        activeSubmission,
        editedCriteriaScores,
        { existingComments: editedComments }
      );
      setEditedComments(prev => ({ ...prev, ...result.questionComments }));

      let fullOverall = result.overallFeedback;
      if (result.strengths?.length > 0 && !fullOverall.includes('Points forts')) {
        fullOverall += `\n\nPoints forts : ${result.strengths.join(' ; ')}`;
      }
      if (result.areasForImprovement?.length > 0 && !fullOverall.includes("Axes d'amélioration")) {
        fullOverall += `\n\nAxes d'amélioration : ${result.areasForImprovement.join(' ; ')}`;
      }
      setEditedOverallFeedback(fullOverall);
    } catch (err: any) {
      alert(`Erreur génération des commentaires : ${err?.message || 'Veuillez réessayer'}`);
    } finally {
      setIsGeneratingAllComments(false);
    }
  };

  // ── GÉNÉRER LE COMMENTAIRE D'UNE QUESTION PRÉCISE ──
  const handleGenerateSingleQuestionComment = async (commentKey: string) => {
    if (!selectedEvaluation || !activeSubmission) return;
    setGeneratingCommentKey(commentKey);
    try {
      const submissionWithEditedScores: StudentSubmission = {
        ...activeSubmission,
        answers: (activeSubmission.answers || []).map(a => {
          const k = `${a.criterion}_${a.exerciseIndex}`;
          return editedQuestionScores[k] !== undefined ? { ...a, score: editedQuestionScores[k] } : a;
        }),
      };
      const result = await generateGradingCommentsWithAI(
        selectedEvaluation,
        submissionWithEditedScores,
        editedCriteriaScores,
        { targetQuestionKey: commentKey, existingComments: editedComments }
      );
      const generated = result.questionComments[commentKey];
      if (generated) {
        setEditedComments(prev => ({ ...prev, [commentKey]: generated }));
      }
    } catch (err: any) {
      alert(`Erreur génération commentaire : ${err?.message || 'Veuillez réessayer'}`);
    } finally {
      setGeneratingCommentKey(null);
    }
  };

  // ── GÉNÉRER L'APPRÉCIATION GÉNÉRALE SEULE ──
  const handleGenerateOverallFeedback = async () => {
    if (!selectedEvaluation || !activeSubmission) return;
    setGeneratingCommentKey('__overall__');
    try {
      const result = await generateGradingCommentsWithAI(
        selectedEvaluation,
        activeSubmission,
        editedCriteriaScores,
        { onlyOverall: true, existingComments: editedComments }
      );
      let fullOverall = result.overallFeedback;
      if (result.strengths?.length > 0 && !fullOverall.includes('Points forts')) {
        fullOverall += `\n\nPoints forts : ${result.strengths.join(' ; ')}`;
      }
      if (result.areasForImprovement?.length > 0 && !fullOverall.includes("Axes d'amélioration")) {
        fullOverall += `\n\nAxes d'amélioration : ${result.areasForImprovement.join(' ; ')}`;
      }
      setEditedOverallFeedback(fullOverall);
    } catch (err: any) {
      alert(`Erreur génération appréciation : ${err?.message || 'Veuillez réessayer'}`);
    } finally {
      setGeneratingCommentKey(null);
    }
  };

  // ── ENREGISTRER LA CORRECTION (MANUELLE OU VALIDÉE) + GÉNÉRATION AUTO DES COMMENTAIRES MANQUANTS + LIVRET ──
  const handleSaveGrading = async () => {
    if (!activeSubmission) return;

    setIsSavingGrade(true);
    try {
      let finalCommentsMap: Record<string, string> = { ...editedComments };
      let finalOverallFeedback = editedOverallFeedback.trim();

      // Si des commentaires par question ou l'appréciation générale sont encore vides lors de l'enregistrement,
      // les générer automatiquement selon les notes choisies par l'enseignant et les réponses de l'élève
      // (sans jamais écraser les commentaires déjà saisis manuellement par l'enseignant).
      const hasMissingQuestionComments = (activeSubmission.answers || []).some(
        ans => !String(finalCommentsMap[`${ans.criterion}_${ans.exerciseIndex}`] || '').trim()
      );
      const isMissingOverall = !finalOverallFeedback;

      if (selectedEvaluation && (hasMissingQuestionComments || isMissingOverall)) {
        try {
          const generated = await generateGradingCommentsWithAI(
            selectedEvaluation,
            activeSubmission,
            editedCriteriaScores,
            {
              onlyOverall: !hasMissingQuestionComments && isMissingOverall,
              existingComments: finalCommentsMap,
            }
          );
          if (hasMissingQuestionComments) {
            (activeSubmission.answers || []).forEach(ans => {
              const key = `${ans.criterion}_${ans.exerciseIndex}`;
              if (!String(finalCommentsMap[key] || '').trim() && generated.questionComments[key]) {
                finalCommentsMap[key] = generated.questionComments[key];
              }
            });
            setEditedComments(finalCommentsMap);
          }
          if (isMissingOverall && generated.overallFeedback) {
            let fullOverall = generated.overallFeedback;
            if (generated.strengths?.length > 0 && !fullOverall.includes('Points forts')) {
              fullOverall += `\n\nPoints forts : ${generated.strengths.join(' ; ')}`;
            }
            if (generated.areasForImprovement?.length > 0 && !fullOverall.includes("Axes d'amélioration")) {
              fullOverall += `\n\nAxes d'amélioration : ${generated.areasForImprovement.join(' ; ')}`;
            }
            finalOverallFeedback = fullOverall;
            setEditedOverallFeedback(finalOverallFeedback);
          }
        } catch (commentErr) {
          console.warn('[Save Grading] Génération auto des commentaires manquants ignorée:', commentErr);
        }
      }

      // Mettre à jour les réponses avec leur niveau individuel (0–8), descripteur de réalisation et commentaire
      const isEnEval = isEnglishSubject(selectedEvaluation?.subject || '');
      const updatedAnswers = activeSubmission.answers.map(ans => {
        const key = `${ans.criterion}_${ans.exerciseIndex}`;
        const comment = finalCommentsMap[key] || '';
        const qScore =
          editedQuestionScores[key] !== undefined
            ? editedQuestionScores[key]
            : ans.score !== undefined
            ? ans.score
            : editedCriteriaScores[ans.criterion];
        const critObj = (selectedEvaluation?.assessments || []).find(a => a.criterion === ans.criterion);
        const rubricRows = getEffectiveRubricRowsForCriterion(
          critObj,
          selectedEvaluation?.subject,
          selectedEvaluation?.grade
        );
        const rubricMatch =
          qScore !== undefined && !Number.isNaN(Number(qScore))
            ? findRubricRowForScore(rubricRows, Number(qScore), isEnEval)
            : undefined;
        return {
          ...ans,
          teacherComment: comment,
          score: qScore,
          levelBand: rubricMatch?.levelBand || ans.levelBand,
          matchedDescriptor: rubricMatch?.descriptor || ans.matchedDescriptor,
        };
      });

      // Construire les descripteurs de réalisation par critère selon les niveaux choisis (0–8 séparément)
      const criteriaDescriptors: Record<string, CriterionRubricAssessment> = {};
      (selectedEvaluation?.assessments || []).forEach(crit => {
        const sc = editedCriteriaScores[crit.criterion];
        if (sc !== undefined && !Number.isNaN(Number(sc))) {
          const rubricRows = getEffectiveRubricRowsForCriterion(
            crit,
            selectedEvaluation?.subject,
            selectedEvaluation?.grade
          );
          const matchedRow = findRubricRowForScore(rubricRows, Number(sc), isEnEval);
          criteriaDescriptors[crit.criterion] = {
            levelBand: matchedRow.levelBand,
            descriptor: matchedRow.descriptor,
          };
        }
      });

      // Calculer le total interne (jamais affiché comme somme cumulée)
      const total = Object.values(editedCriteriaScores).reduce((sum, v) => sum + (Number(v) || 0), 0);

      const graded = await gradeSubmission(activeSubmission.id, {
        criteriaScores: editedCriteriaScores,
        criteriaDescriptors,
        totalScore: total,
        overallFeedback: finalOverallFeedback,
        answers: updatedAnswers,
        gradedBy: currentUser?.displayName || 'Enseignant',
      });

      setActiveSubmission(graded);
      setSubmissions(prev => {
        const next = prev.map(s => s.id === graded.id ? graded : s);
        if (selectedEvaluation?.id) {
          setAllSubmissionsMap(m => ({ ...m, [selectedEvaluation.id]: next }));
        }
        return next;
      });

      // Transmission automatique vers le Livret Scolaire de l'élève
      if (selectedEvaluation) {
        await syncEvaluationGradeToStudentBooklet(
          selectedEvaluation,
          graded,
          currentUser?.displayName || selectedEvaluation.teacherName || 'Enseignant'
        );
      }

      setSaveGradeSuccess(true);
      setTimeout(() => setSaveGradeSuccess(false), 5000);
    } catch (err: any) {
      alert(`Erreur enregistrement note : ${err.message || 'Veuillez réessayer'}`);
    } finally {
      setIsSavingGrade(false);
    }
  };

  // Déterminer si une évaluation a déjà été faite par au moins un élève (copies remises ou matricules utilisés)
  const isEvaluationDoneByStudents = (ev: OnlineEvaluation): boolean => {
    const subsCount = (allSubmissionsMap[ev.id] || []).length;
    const usedCodesCount = (ev.studentAccessCodes || []).filter(c => c.isUsed).length;
    return subsCount > 0 || usedCodesCount > 0;
  };

  // Statistiques globales sur les évaluations lancées et les copies d'élèves
  const globalEvalStats = useMemo(() => {
    let completedEvalsCount = 0;
    let waitingEvalsCount = 0;
    let totalCopiesCount = 0;
    let gradedCopiesCount = 0;
    let pendingCopiesCount = 0;
    let inProgressCopiesCount = 0;

    evaluations.forEach(ev => {
      const subs = allSubmissionsMap[ev.id] || [];
      const usedCodesCount = (ev.studentAccessCodes || []).filter(c => c.isUsed).length;
      const isDone = subs.length > 0 || usedCodesCount > 0;
      if (isDone) completedEvalsCount++;
      else waitingEvalsCount++;

      totalCopiesCount += subs.length;
      subs.forEach(s => {
        if (s.status === 'graded') gradedCopiesCount++;
        else if (s.status === 'in_progress') inProgressCopiesCount++;
        else pendingCopiesCount++;
      });
    });

    return {
      totalLaunched: evaluations.length,
      completedEvalsCount,
      waitingEvalsCount,
      totalCopiesCount,
      gradedCopiesCount,
      pendingCopiesCount,
      inProgressCopiesCount,
    };
  }, [evaluations, allSubmissionsMap]);

  // Filtrer et trier les évaluations déjà lancées
  const filteredEvaluations = useMemo(() => {
    const list = evaluations.filter(e => {
      const q = searchQuery.toLowerCase().trim();
      if (q && !(
        (e.title || '').toLowerCase().includes(q) ||
        (e.accessCode || '').toLowerCase().includes(q) ||
        (e.subject || '').toLowerCase().includes(q) ||
        (e.grade || '').toLowerCase().includes(q) ||
        (e.unitTitle && e.unitTitle.toLowerCase().includes(q))
      )) {
        return false;
      }
      if (evalUnitFilter && e.unitId !== evalUnitFilter && e.unitTitle !== evalUnitFilter) {
        return false;
      }
      if (evalSemesterFilter && (e as any).semester !== evalSemesterFilter) {
        return false;
      }
      const isDone = isEvaluationDoneByStudents(e);
      if (evalCompletionFilter === 'completed' && !isDone) return false;
      if (evalCompletionFilter === 'waiting' && isDone) return false;
      return true;
    });

    return list.sort((a, b) => {
      // Mettre en premier les évaluations ayant des copies d'élèves quand on affiche tout
      const subsA = (allSubmissionsMap[a.id] || []).length;
      const subsB = (allSubmissionsMap[b.id] || []).length;
      const doneA = isEvaluationDoneByStudents(a) ? 1 : 0;
      const doneB = isEvaluationDoneByStudents(b) ? 1 : 0;
      if (doneA !== doneB) return doneB - doneA;
      if (subsA !== subsB) return subsB - subsA;

      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return evalSortOrder === 'oldest' ? timeA - timeB : timeB - timeA;
    });
  }, [evaluations, searchQuery, evalUnitFilter, evalSemesterFilter, evalCompletionFilter, evalSortOrder, allSubmissionsMap]);

  // Générer en 1 clic les visuels pédagogiques UNIQUEMENT pour les exercices qui en ont besoin (Art, Légende, Doc, Diagramme, Figure, Courbe) et retirer les images décoratives
  const handleBatchGenerateNanoPhotosForEval = async (targetEval: OnlineEvaluation, isInsideEditor = false) => {
    if (!targetEval || !targetEval.assessments || targetEval.assessments.length === 0) return;
    setBatchNanoEvalId(targetEval.id);
    setBatchNanoProgressText('📐 Analyse des exercices (Art, Légende, Doc, Figure, Courbe)…');
    try {
      const { updatedAssessments, generatedCount, removedDecorativeCount } = await generateNanoBananaPhotosForAssessments({
        assessments: targetEval.assessments,
        subject: targetEval.subject || currentSubject || '',
        gradeLevel: targetEval.grade || currentGrade || 'PEI',
        unitTitle: targetEval.unitTitle || targetEval.title,
        visualStyle: nanoVisualStyle,
        overwriteExisting: true,
        onlyContextualExercises: true,
        removeDecorativeVisuals: true,
        onProgress: (curr, tot, title) => {
          setBatchNanoProgressText(`📐 Support visuel (${curr}/${tot}) : ${title.slice(0, 26)}…`);
        },
      });

      const updatedEvalObj: OnlineEvaluation = {
        ...targetEval,
        assessments: updatedAssessments,
      };

      if (isInsideEditor) {
        setEditingEvaluation(updatedEvalObj);
      }

      const saved = await createOrUpdateEvaluation(updatedEvalObj);
      setEvaluations(prev => prev.map(item => (item.id === saved.id ? saved : item)));
      if (selectedEvaluation?.id === saved.id) {
        setSelectedEvaluation(saved);
      }
      if (isInsideEditor) {
        setEditingEvaluation(saved);
      }
      console.log(`✅ ${generatedCount} support(s) visuel(s) généré(s), ${removedDecorativeCount || 0} image(s) décorative(s) retirée(s) pour ${saved.title}`);
    } catch (err) {
      console.error('Erreur génération Nano Banana par lot:', err);
    } finally {
      setBatchNanoEvalId(null);
      setBatchNanoProgressText(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden my-auto border border-slate-200">

        {/* ── TOP HEADER ── */}
        <header className="bg-gradient-to-r from-purple-800 via-indigo-800 to-emerald-800 text-white p-5 flex items-center justify-between gap-4 flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 bg-white/20 rounded-2xl flex items-center justify-center font-black text-xl shadow-inner">
              💻
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black tracking-tight">
                  Évaluations Électroniques & Copies des Élèves
                </h2>
                {selectedGrade && (
                  <span className="px-2.5 py-0.5 bg-white/20 border border-white/30 rounded-full text-xs font-black tracking-wide">
                    🔒 Classe : {selectedGrade}
                  </span>
                )}
                <span className="px-2.5 py-0.5 bg-amber-400/20 border border-amber-300/40 text-amber-200 rounded-full text-[11px] font-black">
                  🍌 Photos IA Nano Banana intégrées
                </span>
              </div>
              <p className="text-purple-100 text-xs">
                Interface simplifiée Enseignant & Élève · Photos IA en lien direct avec chaque exercice · Correction IA IB · Impression A4
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setShowCreateModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black rounded-xl shadow-lg transition"
              title="Lancer une nouvelle évaluation électronique pour une unité de cette classe"
            >
              <Plus size={15} />
              <span>Lancer une évaluation</span>
            </button>
            <button
              onClick={loadEvaluationsList}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-2 bg-white/15 hover:bg-white/25 text-white text-xs font-bold rounded-xl transition border border-white/20"
              title="Actualiser la liste des évaluations lancées et des copies reçues"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
            <button
              onClick={() => setShowRecapModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-black rounded-xl shadow-lg transition"
              title="Afficher le tableau récapitulatif des notes corrigées par élève, matière, critères et semestre"
            >
              📊 Tableau Récap des Notes
            </button>
            <button
              onClick={onClose}
              className="p-2 text-white/70 hover:text-white rounded-xl hover:bg-white/10 transition"
            >
              <X size={20} />
            </button>
          </div>
        </header>

        {/* ── BARRE DE PARCOURS SIMPLIFIÉ EN 4 ÉTAPES POUR L'ENSEIGNANT ── */}
        <div className="bg-gradient-to-r from-indigo-50 via-purple-50 to-amber-50 border-b border-indigo-100 px-5 py-2.5 grid grid-cols-2 lg:grid-cols-4 gap-2 text-[11px] flex-shrink-0">
          <div className="flex items-center gap-2 bg-white/90 px-3 py-1.5 rounded-xl border border-indigo-200/80 shadow-2xs">
            <span className="w-5 h-5 rounded-full bg-indigo-600 text-white font-black text-[10px] flex items-center justify-center flex-shrink-0">1</span>
            <span className="font-bold text-slate-800 truncate"><strong>Préparer & Illustrer :</strong> Questions + Photos IA 🍌 Nano Banana</span>
          </div>
          <div className="flex items-center gap-2 bg-white/90 px-3 py-1.5 rounded-xl border border-teal-200/80 shadow-2xs">
            <span className="w-5 h-5 rounded-full bg-teal-600 text-white font-black text-[10px] flex items-center justify-center flex-shrink-0">2</span>
            <span className="font-bold text-slate-800 truncate"><strong>Vérifier :</strong> Aperçu de la Feuille Élève & Sujet A4</span>
          </div>
          <div className="flex items-center gap-2 bg-white/90 px-3 py-1.5 rounded-xl border border-amber-200/80 shadow-2xs">
            <span className="w-5 h-5 rounded-full bg-amber-500 text-white font-black text-[10px] flex items-center justify-center flex-shrink-0">3</span>
            <span className="font-bold text-slate-800 truncate"><strong>Diffuser :</strong> Lien Google Classroom & Matricules élèves</span>
          </div>
          <div className="flex items-center gap-2 bg-white/90 px-3 py-1.5 rounded-xl border border-emerald-200/80 shadow-2xs">
            <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-black text-[10px] flex items-center justify-center flex-shrink-0">4</span>
            <span className="font-bold text-slate-800 truncate"><strong>Corriger :</strong> Réception en direct & Correction IA IB</span>
          </div>
        </div>

        {/* ── BARRE D'ONGLETS RAPIDES : TOUTES LES LANCÉES VS DÉJÀ FAITES PAR LES ÉLÈVES ── */}
        <div className="bg-slate-100 border-b border-slate-200 px-5 py-3 flex items-center justify-between gap-3 flex-wrap flex-shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setEvalCompletionFilter('all')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition ${
                evalCompletionFilter === 'all'
                  ? 'bg-indigo-700 text-white shadow-md'
                  : 'bg-white text-slate-700 hover:bg-slate-200/80 border border-slate-300'
              }`}
            >
              <FileText size={15} />
              <span>Toutes les évaluations</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                evalCompletionFilter === 'all' ? 'bg-indigo-900 text-indigo-100' : 'bg-slate-100 text-slate-700'
              }`}>
                {globalEvalStats.totalLaunched}
              </span>
            </button>

            <button
              onClick={() => setEvalCompletionFilter('completed')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition ${
                evalCompletionFilter === 'completed'
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-300'
              }`}
            >
              <CheckCircle size={15} />
              <span>✅ Copies reçues</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                evalCompletionFilter === 'completed' ? 'bg-emerald-800 text-white' : 'bg-emerald-200 text-emerald-900'
              }`}>
                {globalEvalStats.completedEvalsCount}
              </span>
            </button>

            <button
              onClick={() => setEvalCompletionFilter('waiting')}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                evalCompletionFilter === 'waiting'
                  ? 'bg-amber-600 text-white shadow-md'
                  : 'bg-white text-slate-600 hover:bg-slate-200/80 border border-slate-300'
              }`}
            >
              <Clock size={14} />
              <span>En attente</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                evalCompletionFilter === 'waiting' ? 'bg-amber-800 text-white' : 'bg-slate-100 text-slate-600'
              }`}>
                {globalEvalStats.waitingEvalsCount}
              </span>
            </button>

            {/* Bascule d'organisation par Unité vs Liste */}
            <div className="h-5 w-px bg-slate-300 mx-1 hidden sm:block" />
            <div className="inline-flex bg-white p-1 rounded-xl border border-slate-300 shadow-2xs">
              <button
                onClick={() => setViewGroupedByUnit(true)}
                className={`px-3 py-1 rounded-lg text-xs font-black transition ${
                  viewGroupedByUnit ? 'bg-purple-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Afficher les évaluations regroupées par unité pédagogique"
              >
                📚 Par Unité
              </button>
              <button
                onClick={() => setViewGroupedByUnit(false)}
                className={`px-3 py-1 rounded-lg text-xs font-black transition ${
                  !viewGroupedByUnit ? 'bg-purple-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Afficher toutes les évaluations en grille continue"
              >
                📋 En Grille
              </button>
            </div>
          </div>

          {/* Résumé synthétique des copies */}
          <div className="flex items-center gap-2 text-xs font-bold flex-wrap">
            {isAdmin && (globalEvalStats.pendingCopiesCount + globalEvalStats.inProgressCopiesCount) > 0 && (
              <button
                onClick={handleAdminBatchGradeAllUnits}
                disabled={isAdminAllUnitsGrading || isBatchAiGrading}
                className="px-3 py-1.5 rounded-xl bg-purple-700 hover:bg-purple-800 disabled:opacity-50 text-white font-black text-xs flex items-center gap-1.5 shadow-sm transition"
                title="Admin : corriger automatiquement toutes les copies restantes de toutes les unités de cette matière et transférer les notes vers les livrets (notes manuelles conservées)"
              >
                {isAdminAllUnitsGrading ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Sparkles size={13} />
                )}
                <span>
                  {isAdminAllUnitsGrading && adminAllUnitsProgress
                    ? `Admin : ${adminAllUnitsProgress.current}/${adminAllUnitsProgress.total}…`
                    : `Corriger toutes les unités (${globalEvalStats.pendingCopiesCount + globalEvalStats.inProgressCopiesCount})`}
                </span>
              </button>
            )}
            {isAdmin && isAdminAllUnitsGrading && (
              <button
                onClick={() => { adminAllUnitsCancelRef.current = true; }}
                className="px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] transition"
              >
                Arrêter
              </button>
            )}
            <span className="px-3 py-1 rounded-xl bg-emerald-100 text-emerald-900 border border-emerald-300">
              📥 {globalEvalStats.totalCopiesCount} copie(s) remise(s)
            </span>
            {globalEvalStats.pendingCopiesCount > 0 && (
              <span className="px-3 py-1 rounded-xl bg-amber-100 text-amber-900 border border-amber-300">
                ⏳ {globalEvalStats.pendingCopiesCount} à corriger
              </span>
            )}
            {globalEvalStats.inProgressCopiesCount > 0 && (
              <span className="px-3 py-1 rounded-xl bg-blue-100 text-blue-900 border border-blue-300">
                💾 {globalEvalStats.inProgressCopiesCount} en cours (auto-sauvée{globalEvalStats.inProgressCopiesCount > 1 ? 's' : ''})
              </span>
            )}
            <span className="px-3 py-1 rounded-xl bg-purple-100 text-purple-900 border border-purple-300">
              ✓ {globalEvalStats.gradedCopiesCount} corrigée(s)
            </span>
          </div>
        </div>

        {/* Barre de progression Admin toutes les unités */}
        {isAdmin && isAdminAllUnitsGrading && adminAllUnitsProgress && (
          <div className="bg-purple-50 border-b border-purple-200 px-5 py-2.5 space-y-1.5 flex-shrink-0">
            <div className="flex items-center justify-between gap-2 text-xs font-black text-purple-900">
              <span className="flex items-center gap-2">
                <Loader2 size={14} className="animate-spin text-purple-600" />
                Correction globale Admin ({adminAllUnitsProgress.current}/{adminAllUnitsProgress.total}) :{' '}
                <span className="text-indigo-700">{adminAllUnitsProgress.unitLabel}</span> — {adminAllUnitsProgress.studentName}
              </span>
              <span className="text-[11px] font-bold text-emerald-700">
                ✓ {adminAllUnitsProgress.succeeded}
                {adminAllUnitsProgress.failed > 0 ? ` · ✕ ${adminAllUnitsProgress.failed}` : ''}
              </span>
            </div>
            <div className="w-full h-2 bg-purple-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-purple-600 transition-all duration-300"
                style={{
                  width: `${Math.round((adminAllUnitsProgress.current / Math.max(1, adminAllUnitsProgress.total)) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* ── BODY DE GESTION ── */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-slate-50/60">

          {/* ═════════════════════════════════════════════════════════════════
              SECTION PRIORITAIRE : COPIES D'ÉLÈVES POUR L'ÉVALUATION OUVERTE
              ═════════════════════════════════════════════════════════════════ */}
          {selectedEvaluation && (
            <div className="bg-white rounded-3xl p-5 border-2 border-emerald-500 shadow-lg space-y-4 animate-fadeIn">
              <div className="flex items-center justify-between gap-3 flex-wrap border-b border-slate-200 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-black text-lg shadow-sm">
                    📝
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full border border-emerald-300">
                        Copies des élèves — Code {selectedEvaluation.accessCode}
                      </span>
                      <span className="text-xs font-bold text-slate-500">
                        {selectedEvaluation.subject} · {selectedEvaluation.grade}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500">
                        · 👨‍🏫 {selectedEvaluation.teacherName || currentUserName || 'Enseignant'} · 📅 {formatEvaluationDate(selectedEvaluation.createdAt)}
                      </span>
                    </div>
                    <h3 className="text-base font-black text-slate-900 mt-0.5">
                      {selectedEvaluation.title} ({submissions.length} copie{submissions.length > 1 ? 's' : ''} remise{submissions.length > 1 ? 's' : ''})
                    </h3>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {(() => {
                    const ungradedCount = submissions.filter(s => s.status !== 'graded').length;
                    if (submissions.length === 0) return null;
                    return (
                      <>
                        {ungradedCount > 0 && (
                          <button
                            onClick={() => handleBatchAiAutoGrading('ungraded')}
                            disabled={isBatchAiGrading || loadingSubmissions}
                            className="px-3.5 py-1.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition"
                            title="Corriger automatiquement toutes les copies non encore corrigées et transférer les notes vers les livrets (notes manuelles conservées)"
                          >
                            {isBatchAiGrading && batchGradingProgress?.mode === 'ungraded' ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Sparkles size={13} />
                            )}
                            <span>
                              {ungradedCount === submissions.length
                                ? `Corriger tout (${ungradedCount})`
                                : `Corriger les ${ungradedCount} restantes`}
                            </span>
                          </button>
                        )}
                        {ungradedCount < submissions.length && (
                          <button
                            onClick={() => handleBatchAiAutoGrading('all')}
                            disabled={isBatchAiGrading || loadingSubmissions}
                            className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
                            title="Relancer la correction automatique IA pour l'ensemble des copies remises"
                          >
                            {isBatchAiGrading && batchGradingProgress?.mode === 'all' ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Sparkles size={13} />
                            )}
                            <span>Recorriger tout ({submissions.length})</span>
                          </button>
                        )}
                      </>
                    );
                  })()}
                  <button
                    onClick={() => handleOpenSubmissions(selectedEvaluation)}
                    disabled={isBatchAiGrading}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
                  >
                    <RefreshCw size={13} className={loadingSubmissions ? 'animate-spin' : ''} />
                    Actualiser les copies
                  </button>
                  <button
                    onClick={() => {
                      if (isBatchAiGrading) {
                        batchGradingCancelRef.current = true;
                      }
                      setSelectedEvaluation(null);
                    }}
                    className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition"
                  >
                    ✕ Fermer le panneau des copies
                  </button>
                </div>
              </div>

              {/* Progression de la correction automatique groupée */}
              {isBatchAiGrading && batchGradingProgress && (
                <div className="p-4 rounded-2xl bg-purple-50 border border-purple-200 space-y-2.5 animate-fadeIn">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2 text-xs font-black text-purple-900">
                      <Loader2 size={15} className="animate-spin text-purple-600" />
                      <span>
                        Correction automatique en cours : {batchGradingProgress.current} / {batchGradingProgress.total} —{' '}
                        <span className="text-purple-700">{batchGradingProgress.currentStudentName}</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-emerald-700">
                        ✓ {batchGradingProgress.succeeded}
                      </span>
                      {batchGradingProgress.failed > 0 && (
                        <span className="text-[11px] font-bold text-rose-700">
                          ✕ {batchGradingProgress.failed}
                        </span>
                      )}
                      <button
                        onClick={() => {
                          batchGradingCancelRef.current = true;
                        }}
                        className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold transition"
                      >
                        Arrêter
                      </button>
                    </div>
                  </div>
                  <div className="w-full h-2.5 bg-purple-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-purple-600 transition-all duration-300"
                      style={{
                        width: `${Math.round((batchGradingProgress.current / Math.max(1, batchGradingProgress.total)) * 100)}%`,
                      }}
                    />
                  </div>
                  <p className="text-[11px] text-purple-800/80">
                    Les notes corrigées sont transférées automatiquement vers les livrets scolaires (les notes saisies manuellement dans les livrets sont conservées).
                  </p>
                </div>
              )}

              {/* Résumé de la correction automatique groupée */}
              {!isBatchAiGrading && batchGradingSummary && (
                <div className={`p-3.5 rounded-2xl border flex items-start justify-between gap-3 text-xs animate-fadeIn ${
                  batchGradingSummary.failed > 0
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}>
                  <div className="space-y-1">
                    <p className="font-black">
                      {batchGradingSummary.stopped ? '⏹️ Correction interrompue : ' : '✅ Correction automatique terminée : '}
                      {batchGradingSummary.succeeded} / {batchGradingSummary.total} copie(s) corrigée(s) et transférées vers les livrets
                      {batchGradingSummary.failed > 0 ? ` (${batchGradingSummary.failed} échec(s))` : ''}.
                    </p>
                    <p className="text-[11px] opacity-80">
                      Les notes déjà saisies manuellement dans les livrets scolaires ont été conservées intactes.
                    </p>
                    {batchGradingSummary.errors.length > 0 && (
                      <ul className="list-disc list-inside text-[11px] text-rose-700 mt-1">
                        {batchGradingSummary.errors.slice(0, 5).map((e, idx) => (
                          <li key={idx}>{e}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <button
                    onClick={() => setBatchGradingSummary(null)}
                    className="p-1 rounded-lg hover:bg-black/5 transition shrink-0"
                    title="Fermer"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {loadingSubmissions ? (
                <div className="p-8 text-center text-slate-400">
                  <Loader2 size={24} className="animate-spin mx-auto mb-2 text-emerald-600" />
                  <p className="text-xs font-semibold">Chargement des copies remises par les élèves…</p>
                </div>
              ) : submissions.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200 text-xs text-slate-500">
                  <User size={30} className="mx-auto mb-2 text-slate-300" />
                  <p className="font-bold text-slate-700">Aucune copie soumise pour cette évaluation pour l'instant.</p>
                  <p className="text-[11px] mt-1">
                    Les élèves peuvent rejoindre avec le code <strong>{selectedEvaluation.accessCode}</strong>.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-emerald-50/80 text-emerald-950 font-black border-b border-emerald-200">
                      <tr>
                        <th className="px-4 py-3">Élève</th>
                        <th className="px-4 py-3">Matricule</th>
                        <th className="px-4 py-3">Date de remise</th>
                        <th className="px-4 py-3">Statut de correction</th>
                        <th className="px-4 py-3">Notes par critère (/8)</th>
                        <th className="px-4 py-3 text-right">Actions rapides</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(() => {
                        const studentBestScores = new Map<string, number>();
                        submissions.forEach(s => {
                          if (s.status === 'graded' && typeof s.totalScore === 'number') {
                            const key = (s.studentName || s.studentNumber || '').trim().toLowerCase();
                            const current = studentBestScores.get(key) ?? -1;
                            if (s.totalScore > current) {
                              studentBestScores.set(key, s.totalScore);
                            }
                          }
                        });

                        return submissions.map(sub => {
                          const isGraded = sub.status === 'graded';
                          const isInProgress = sub.status === 'in_progress';
                          const isAutoClosed = Boolean(sub.autoClosed);
                          const displayDate = sub.lastAutoSavedAt || sub.submittedAt;
                          const studentKey = (sub.studentName || sub.studentNumber || '').trim().toLowerCase();
                          const bestScore = studentBestScores.get(studentKey);
                          const isBest = isGraded && bestScore !== undefined && sub.totalScore === bestScore;
                          const critScoresList = (selectedEvaluation.assessments || []).map(a => ({
                            letter: a.criterion,
                            max: a.maxPoints || 8,
                            score: sub.criteriaScores?.[a.criterion],
                          }));

                          return (
                            <tr key={sub.id} className="hover:bg-emerald-50/40 transition">
                              <td className="px-4 py-3 font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                                <span>{sub.studentName}</span>
                                {isBest && (
                                  <span className="px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded text-[9px] font-black uppercase tracking-wider" title="Note la plus élevée retenue">
                                    ⭐ Meilleure note
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 font-mono font-bold text-purple-800">{sub.studentNumber}</td>
                              <td className="px-4 py-3 text-slate-500">
                                {displayDate
                                  ? new Date(displayDate).toLocaleString('fr-FR', {
                                      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
                                    })
                                  : '—'}
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className={`px-2.5 py-1 rounded-full text-[10px] font-black ${
                                    isGraded
                                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                      : isInProgress
                                      ? 'bg-blue-100 text-blue-800 border border-blue-300'
                                      : 'bg-amber-100 text-amber-800 border border-amber-300'
                                  }`}>
                                    {isGraded
                                      ? '✓ Corrigée'
                                      : isInProgress
                                      ? '💾 En cours (auto-sauvé)'
                                      : '⏳ À corriger'}
                                  </span>
                                  {isAutoClosed && !isInProgress && (
                                    <span
                                      className="px-2 py-0.5 rounded-full text-[9px] font-black bg-rose-100 text-rose-800 border border-rose-200"
                                      title={sub.submissionReason || 'Copie clôturée et sauvegardée automatiquement'}
                                    >
                                      🔒 Clôturée auto
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3 font-black text-slate-900 text-xs">
                                {isGraded ? (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {critScoresList.map(cs => {
                                      const cColors = CRITERION_COLORS[cs.letter] || CRITERION_COLORS.A;
                                      return (
                                        <span
                                          key={cs.letter}
                                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-black ${cColors.bg} ${cColors.border} ${cColors.text}`}
                                        >
                                          {cs.letter} : {cs.score !== undefined ? `${cs.score}/${cs.max}` : '—'}
                                        </span>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                                <button
                                  onClick={() => handleOpenGrading(sub)}
                                  className={`px-3.5 py-1.5 rounded-xl font-black text-xs shadow-xs transition ${
                                    isGraded
                                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                      : isInProgress
                                      ? 'bg-blue-600 hover:bg-blue-700 text-white'
                                      : 'bg-purple-600 hover:bg-purple-700 text-white'
                                  }`}
                                >
                                  {isGraded
                                    ? '👁️ Voir / Modifier correction'
                                    : isInProgress
                                    ? '👁️ Voir / Corriger (auto)'
                                    : '✍️ Corriger la copie (IA)'}
                                </button>
                                <button
                                  onClick={() => {
                                    setPrintEvaluation(selectedEvaluation);
                                    setPrintSubmission(sub);
                                  }}
                                  className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition inline-flex items-center gap-1"
                                  title="Imprimer la copie de l'élève (A4, 1 cm)"
                                >
                                  <Printer size={14} />
                                  <span>Imprimer</span>
                                </button>
                                <button
                                  onClick={() => {
                                    if (!isAdmin) {
                                      alert("🔒 Seul l'administrateur (Mohamed2020) est autorisé à supprimer définitivement la copie d'un élève.\n\nEn tant qu'enseignant, vous pouvez donner un autre essai à l'élève (en activant le 2e essai ou en lui assignant un autre matricule). La note la plus élevée sera automatiquement prise en compte.");
                                      return;
                                    }
                                    setSubmissionToDelete(sub);
                                    setAdminDeleteValidated(false);
                                    setAdminResetMatriculeOnDelete(true);
                                  }}
                                  className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 rounded-xl font-bold text-[11px] transition inline-flex items-center gap-1"
                                  title="Supprimer cette copie d'élève (réservé à l'administrateur)"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </td>
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════
              BARRE DE RECHERCHE & FILTRES DES ÉVALUATIONS DÉJÀ LANCÉES
              ═══════════════════════════════════════════════════════════════════ */}
          <div className="space-y-5">
            <div className="flex flex-col md:flex-row items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="relative w-full md:w-80">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Rechercher par titre, code, unité ou enseignant…"
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-purple-400 font-medium"
                />
                <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
              </div>

              <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
                {/* Filtre par Unité */}
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="font-bold text-slate-600">Unité :</span>
                  <select
                    value={evalUnitFilter}
                    onChange={e => setEvalUnitFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-purple-400 max-w-[220px]"
                  >
                    <option value="">Toutes les unités ({unitsForSelectedSubject.length})</option>
                    {unitsForSelectedSubject.map((u, idx) => (
                      <option key={u.id} value={u.id}>
                        Unité {idx + 1} : {u.title}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Filtre par Semestre */}
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="font-bold text-slate-600">Semestre :</span>
                  <select
                    value={evalSemesterFilter}
                    onChange={e => setEvalSemesterFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-purple-400"
                  >
                    <option value="">Tous les semestres</option>
                    <option value="Semestre 1">Semestre 1</option>
                    <option value="Semestre 2">Semestre 2</option>
                  </select>
                </div>

                {/* Tri chronologique */}
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="font-bold text-slate-600">Tri :</span>
                  <select
                    value={evalSortOrder}
                    onChange={e => setEvalSortOrder(e.target.value as 'newest' | 'oldest')}
                    className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-purple-400"
                  >
                    <option value="newest">Copies & Plus récentes</option>
                    <option value="oldest">Plus anciennes</option>
                  </select>
                </div>

                <div className="text-xs text-slate-500 font-semibold ml-auto">
                  <span className="font-black text-purple-700">{filteredEvaluations.length}</span> évaluation(s)
                </div>
              </div>
            </div>

            {/* Fonction de rendu d'une carte d'évaluation électronique bien organisée */}
            {(() => {
              const renderEvaluationCard = (ev: OnlineEvaluation) => {
                const totalPoints = (ev.assessments || []).reduce((acc, a) => acc + (a.maxPoints || 8), 0);
                const totalExercises = (ev.assessments || []).reduce((acc, a) => acc + (a.exercises?.length || 0), 0);
                const totalIllustrated = (ev.assessments || []).reduce(
                  (acc, a) => acc + (a.exercises || []).filter(ex => Boolean(ex.imageUrl)).length,
                  0
                );
                const isLinkCopied = copiedCode === `link_${ev.accessCode}`;
                const subsForEv = allSubmissionsMap[ev.id] || [];
                const gradedCount = subsForEv.filter(s => s.status === 'graded').length;
                const inProgressCount = subsForEv.filter(s => s.status === 'in_progress').length;
                const pendingCount = subsForEv.filter(s => s.status !== 'graded' && s.status !== 'in_progress').length;
                const codes = ev.studentAccessCodes || [];
                const totalCodes = codes.length;
                const usedCodes = codes.filter(c => c.isUsed).length;
                const isCompletedByStudents = subsForEv.length > 0 || usedCodes > 0;
                const isCurrentlySelected = selectedEvaluation?.id === ev.id;
                const matchedUnit = allUnitPlans.find(u => u.id === ev.unitId);
                const isBatchGeneratingThis = batchNanoEvalId === ev.id;

                return (
                  <div
                    key={ev.id}
                    className={`rounded-3xl overflow-hidden border transition flex flex-col justify-between ${
                      isCurrentlySelected
                        ? 'bg-emerald-50/90 border-2 border-emerald-600 ring-4 ring-emerald-500/20 shadow-lg'
                        : isCompletedByStudents
                        ? 'bg-white border-2 border-emerald-400 shadow-md hover:shadow-lg'
                        : 'bg-white border border-slate-200 shadow-xs hover:shadow-md'
                    }`}
                  >
                    {/* Bandeau supérieur de statut très lisible */}
                    <div className={`px-4 py-2.5 flex items-center justify-between gap-2 border-b ${
                      isCompletedByStudents
                        ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white border-emerald-600'
                        : 'bg-slate-900 text-white border-slate-800'
                    }`}>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-black px-2.5 py-0.5 rounded-lg tracking-wider bg-white text-slate-950 shadow-2xs">
                          {ev.accessCode}
                        </span>
                        {isCompletedByStudents ? (
                          <span className="text-[11px] font-black flex items-center gap-1 bg-white/20 px-2 py-0.5 rounded-full">
                            ✅ {Math.max(subsForEv.length, usedCodes)} copie{Math.max(subsForEv.length, usedCodes) > 1 ? 's' : ''}
                          </span>
                        ) : (
                          <span className="text-[11px] font-bold text-slate-300">
                            ⏳ Prête pour les élèves
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-400/20 text-amber-200 border border-amber-300/30">
                          🖼️ {totalIllustrated}/{totalExercises} illustré(s)
                        </span>
                        <button
                          onClick={(e) => handleDeleteEvaluation(ev.id, e)}
                          className="p-1 rounded-lg text-white/70 hover:text-white hover:bg-white/15 transition"
                          title="Supprimer cette évaluation"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="p-5 space-y-3.5 flex-1 flex flex-col justify-between">
                      <div className="space-y-3">
                        <div>
                          {matchedUnit && !viewGroupedByUnit && (
                            <span className="inline-block text-[10px] font-black uppercase tracking-wider bg-indigo-50 text-indigo-800 border border-indigo-200 px-2 py-0.5 rounded-md mb-1">
                              📚 Unité : {matchedUnit.title}
                            </span>
                          )}
                          <h3 className="font-black text-sm text-slate-900 line-clamp-2 leading-snug">{ev.title}</h3>
                          <p className="text-xs text-slate-500 mt-1 font-medium">
                            {ev.subject} · <strong className="text-slate-700">{ev.grade}</strong> · {ev.assessments?.length || 0} critère(s) · {totalExercises} Q (/{totalPoints} pts)
                          </p>

                          {/* Mention obligatoire : Date de génération & Enseignant créateur */}
                          <div className="mt-2 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-600 flex items-center justify-between gap-2 flex-wrap">
                            <span>👨‍🏫 <strong className="text-slate-800">{ev.teacherName || currentUserName || 'Enseignant'}</strong></span>
                            <span>📅 {formatEvaluationDate(ev.createdAt)}</span>
                          </div>
                        </div>

                        {/* Critères badges */}
                        <div className="flex gap-1.5 flex-wrap">
                          {ev.assessments.map(a => {
                            const col = CRITERION_COLORS[a.criterion] || CRITERION_COLORS.A;
                            return (
                              <span
                                key={a.criterion}
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${col.light} ${col.text}`}
                              >
                                Critère {a.criterion} ({a.exercises?.length || 0} Q · /{a.maxPoints || 8})
                              </span>
                            );
                          })}
                        </div>

                        {/* ── RÉSUMÉ DES COPIES D'ÉLÈVES ── */}
                        {isCompletedByStudents ? (
                          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 space-y-2">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-black text-emerald-950 flex items-center gap-1.5">
                                📥 Copies reçues : {subsForEv.length}
                              </span>
                              <div className="flex items-center gap-1.5 flex-wrap justify-end">
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-200 text-emerald-900">
                                  ✓ {gradedCount} corrigée{gradedCount > 1 ? 's' : ''}
                                </span>
                                {pendingCount > 0 && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-200 text-amber-900">
                                    ⏳ {pendingCount} à corriger
                                  </span>
                                )}
                                {inProgressCount > 0 && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-200 text-blue-900">
                                    💾 {inProgressCount} en cours
                                  </span>
                                )}
                              </div>
                            </div>

                            {subsForEv.length > 0 && (
                              <div className="space-y-1 max-h-24 overflow-y-auto pr-1 pt-1 border-t border-emerald-200/70">
                                {subsForEv.map(sub => {
                                  const isGraded = sub.status === 'graded';
                                  const isInProgress = sub.status === 'in_progress';
                                  return (
                                    <div
                                      key={sub.id}
                                      onClick={() => {
                                        setSelectedEvaluation(ev);
                                        setSubmissions(subsForEv);
                                        handleOpenGrading(sub);
                                      }}
                                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white hover:bg-emerald-100/80 border border-emerald-200/80 cursor-pointer transition text-[11px]"
                                      title="Cliquer pour ouvrir et corriger directement la copie de cet élève"
                                    >
                                      <span className="font-bold text-slate-800 truncate">
                                        👤 {sub.studentName} <span className="text-slate-400 font-mono text-[10px]">({sub.studentNumber})</span>
                                      </span>
                                      <span className={`font-black px-2 py-0.5 rounded-md flex-shrink-0 text-[10px] ${
                                        isGraded
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : isInProgress
                                          ? 'bg-blue-100 text-blue-800'
                                          : 'bg-amber-100 text-amber-800'
                                      }`}>
                                        {isGraded
                                          ? (ev.assessments || [])
                                              .map(a => `${a.criterion}:${sub.criteriaScores?.[a.criterion] ?? '—'}/${a.maxPoints || 8}`)
                                              .join(' · ')
                                          : isInProgress
                                          ? '💾 En cours'
                                          : sub.autoClosed
                                          ? '🔒 Corriger →'
                                          : 'Corriger →'}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-500 flex items-center justify-between">
                            <span>Aucune copie remise pour l'instant</span>
                            <span className="font-mono font-bold text-slate-600">{totalCodes} matricules prêts</span>
                          </div>
                        )}
                      </div>

                      {/* ── ACTIONS ORGANISÉES CLAIREMENT PAR GROUPES LOGIQUES ── */}
                      <div className="pt-3 border-t border-slate-100 space-y-2">
                        {/* GROUPE 1 : SUJET, PHOTOS IA NANO BANANA & APERÇU ÉLÈVE */}
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            onClick={() => setStudentPreviewEvaluation(JSON.parse(JSON.stringify(ev)))}
                            className="flex items-center justify-center gap-1.5 py-2 px-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-[11px] font-black transition shadow-2xs"
                            title="Visualiser et modifier la feuille telle que l'élève la voit"
                          >
                            <Eye size={13} />
                            <span>👁️ Vue Élève</span>
                          </button>

                          <button
                            onClick={() => {
                              setEditingEvaluation(JSON.parse(JSON.stringify(ev)));
                              setEditingCriterionIdx(0);
                            }}
                            className="flex items-center justify-center gap-1.5 py-2 px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-black transition shadow-2xs"
                            title="Modifier les questions et générer les photos IA Nano Banana"
                          >
                            <Edit3 size={13} />
                            <span>✏️ Questions & IA</span>
                          </button>
                        </div>

                        {/* BOUTON 1-CLIC : GÉNÉRER LES PHOTOS IA CONTEXTUELLES (NANO BANANA) */}
                        <button
                          type="button"
                          onClick={() => handleBatchGenerateNanoPhotosForEval(ev, false)}
                          disabled={isBatchGeneratingThis}
                          className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white rounded-xl text-[11px] font-black transition shadow-2xs disabled:opacity-60"
                          title="Générer avec Nano Banana IA des photos et illustrations en relation directe avec chaque exercice de cette évaluation"
                        >
                          {isBatchGeneratingThis ? (
                            <>
                              <Loader2 size={13} className="animate-spin" />
                              <span className="truncate">{batchNanoProgressText || 'Nano Banana IA…'}</span>
                            </>
                          ) : (
                            <>
                              <ImageIcon size={13} />
                              <span>🍌 Générer Photos IA liées aux exercices (Nano Banana)</span>
                            </>
                          )}
                        </button>

                        {/* GROUPE 2 : DIFFUSION ÉLÈVES & GOOGLE CLASSROOM */}
                        <div className="grid grid-cols-2 gap-1.5">
                          <a
                            href={getGoogleClassroomShareUrl(ev)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => handleCopyClassroomPost(ev)}
                            className="flex items-center justify-center gap-1 py-2 px-2 bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 rounded-xl text-[11px] font-extrabold transition"
                            title="Copie automatiquement le message + lien élève et ouvre Google Classroom"
                          >
                            <ExternalLink size={12} />
                            <span className="truncate">
                              {copiedCode === `classroom_${ev.accessCode}` ? '✓ Copié !' : '🎓 Classroom'}
                            </span>
                          </a>

                          <button
                            onClick={() => handleCopyStudentLink(ev.accessCode)}
                            className="flex items-center justify-center gap-1 py-2 px-2 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xl font-bold transition text-[11px]"
                            title="Copier le lien direct à envoyer aux élèves"
                          >
                            {isLinkCopied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                            <span className="truncate">{isLinkCopied ? 'Lien copié !' : '🔗 Copier Lien'}</span>
                          </button>
                        </div>

                        {/* GROUPE 3 : COPIES, MATRICULES & IMPRESSION A4 */}
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            onClick={() => handleOpenSubmissions(ev)}
                            className={`flex items-center justify-center gap-1 py-2 px-2 rounded-xl text-[11px] font-black transition shadow-2xs ${
                              isCompletedByStudents
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                : 'bg-purple-600 hover:bg-purple-700 text-white'
                            }`}
                            title="Ouvrir et corriger les copies des élèves"
                          >
                            <CheckCircle size={12} />
                            <span className="truncate">Copies ({subsForEv.length})</span>
                          </button>

                          <button
                            onClick={() => setManagingCodesEval(ev)}
                            className="flex items-center justify-center gap-1 py-2 px-2 bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-200 rounded-xl text-[11px] font-bold transition"
                            title="Gérer les matricules des élèves et réouvrir un 2e essai"
                          >
                            <Users size={12} className="text-purple-700 flex-shrink-0" />
                            <span className="truncate">
                              Matricules ({usedCodes}/{totalCodes})
                            </span>
                          </button>

                          <button
                            onClick={() => {
                              setPrintEvaluation(ev);
                              setPrintSubmission(null);
                            }}
                            className="flex items-center justify-center gap-1 py-2 px-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-[11px] font-bold transition"
                            title="Imprimer le sujet vierge en format A4"
                          >
                            <Printer size={12} />
                            <span>Sujet A4</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              };

              if (loading) {
                return (
                  <div className="p-12 text-center text-slate-400 bg-white rounded-2xl border border-slate-200">
                    <Loader2 size={32} className="animate-spin mx-auto mb-2 text-purple-600" />
                    <p className="text-sm font-semibold">Chargement des évaluations lancées et des copies d'élèves…</p>
                  </div>
                );
              }

              if (!viewGroupedByUnit) {
                return filteredEvaluations.length === 0 ? (
                  <div className="p-12 text-center border-2 border-dashed border-slate-200 rounded-2xl bg-white">
                    <FileText size={40} className="mx-auto text-slate-300 mb-2" />
                    <h4 className="font-bold text-slate-700 text-sm">Aucune évaluation électronique trouvée</h4>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {filteredEvaluations.map(ev => renderEvaluationCard(ev))}
                  </div>
                );
              }

              // ── AFFICHAGE ORGANISÉ PAR UNITÉ ──
              const unitsToDisplay = evalUnitFilter
                ? unitsForSelectedSubject.filter(u => u.id === evalUnitFilter)
                : unitsForSelectedSubject;

              const knownUnitIds = new Set(unitsForSelectedSubject.map(u => u.id));
              const unlinkedEvaluations = filteredEvaluations.filter(ev => !ev.unitId || !knownUnitIds.has(ev.unitId));

              return (
                <div className="space-y-6">
                  {unitsToDisplay.map((unit, unitIndex) => {
                    const evalsForThisUnit = filteredEvaluations.filter(ev => ev.unitId === unit.id);
                    return (
                      <div
                        key={unit.id}
                        className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden"
                      >
                        {/* En-tête de l'Unité */}
                        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-purple-950 text-white px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="px-2.5 py-0.5 rounded-lg bg-indigo-500/30 border border-indigo-400/40 text-indigo-100 text-[11px] font-black uppercase tracking-wider">
                                Unité {unitIndex + 1}
                              </span>
                              <span className="text-xs font-bold text-purple-200">
                                {unit.subject} · {unit.gradeLevel}
                              </span>
                              {unit.semester && (
                                <span className="px-2 py-0.5 rounded-md bg-white/10 text-white/90 text-[10px] font-bold">
                                  {unit.semester}
                                </span>
                              )}
                              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-black">
                                {evalsForThisUnit.length} évaluation{evalsForThisUnit.length > 1 ? 's' : ''}
                              </span>
                            </div>
                            <h3 className="text-base font-black text-white leading-snug">
                              {unit.title}
                            </h3>
                          </div>

                          <div className="flex items-center gap-2 flex-shrink-0">
                            <button
                              onClick={() => handleLaunchForUnit(unit)}
                              className="px-3.5 py-2 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-xl text-xs font-black transition shadow flex items-center gap-1.5"
                            >
                              <Plus size={14} />
                              <span>Lancer une évaluation pour cette unité</span>
                            </button>
                          </div>
                        </div>

                        {/* Grille des évaluations de cette unité */}
                        <div className="p-5 bg-slate-50/50">
                          {evalsForThisUnit.length === 0 ? (
                            <div className="p-6 text-center bg-white rounded-2xl border border-dashed border-slate-300 flex flex-col sm:flex-row items-center justify-between gap-3">
                              <div className="text-left">
                                <p className="text-xs font-bold text-slate-700">
                                  Aucune évaluation électronique lancée pour cette unité ({unit.title}).
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  Cliquez sur « Lancer une évaluation pour cette unité » pour générer automatiquement les questions alignées sur les critères IB de l'unité.
                                </p>
                              </div>
                              <button
                                onClick={() => handleLaunchForUnit(unit)}
                                className="px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition flex-shrink-0"
                              >
                                + Créer l'évaluation de l'unité
                              </button>
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                              {evalsForThisUnit.map(ev => renderEvaluationCard(ev))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Évaluations non rattachées ou générales */}
                  {unlinkedEvaluations.length > 0 && !evalUnitFilter && (
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
                      <div className="bg-slate-800 text-white px-5 py-3.5 flex items-center justify-between">
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-300">
                            Autres évaluations de la classe {selectedGrade || ''}
                          </span>
                          <h3 className="text-sm font-black text-white">
                            Évaluations transversales / hors unité ({unlinkedEvaluations.length})
                          </h3>
                        </div>
                      </div>
                      <div className="p-5 bg-slate-50/50 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {unlinkedEvaluations.map(ev => renderEvaluationCard(ev))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

        </div>

        {/* ── MODALE CRÉATION D'ÉVALUATION ── */}
        {showCreateModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden animate-fadeIn">
              <div className="bg-gradient-to-r from-purple-700 to-indigo-700 p-6 text-white flex justify-between items-start">
                <div>
                  <h3 className="text-lg font-black">Lancer une évaluation électronique</h3>
                  <p className="text-purple-200 text-xs mt-0.5">
                    Génère un code que vos élèves utiliseront pour composer en ligne
                  </p>
                </div>
                <button onClick={() => setShowCreateModal(false)} className="text-white/70 hover:text-white">
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                {/* Information d'indépendance de l'unité */}
                {selectedPlanForCreate && (
                  <div className="bg-gradient-to-r from-indigo-50 to-purple-50 border border-indigo-200 rounded-2xl p-3 flex items-start gap-2.5">
                    <span className="text-base flex-shrink-0">🔒</span>
                    <div className="text-xs">
                      <div className="font-black text-indigo-950">
                        Unité autonome : {selectedPlanForCreate.title}
                      </div>
                      <div className="text-indigo-800 font-medium text-[11px] mt-0.5 leading-relaxed">
                        Cette évaluation est 100% indépendante : énoncé de recherche, critères et questions générées porteront exclusivement sur cette unité.
                      </div>
                    </div>
                  </div>
                )}

                {/* Choix de l'unité source */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                    Unité de cours de référence (Indépendante) *
                  </label>
                  <select
                    value={selectedPlanForCreate?.id || ''}
                    onChange={e => {
                      const found = allUnitPlans.find(p => p.id === e.target.value) || null;
                      setSelectedPlanForCreate(found);
                      if (found) {
                        const isDes = isDesignSubject(found.subject || currentSubject || '');
                        setCustomTitle(
                          isDes
                            ? formatDesignDossierTitle(found.title, (found as any).unitNumber)
                            : `Évaluation : ${found.title}`
                        );
                        if (found.semester) {
                          setCustomSemester(((found.semester as any) === 'Semestre 2') ? 'Semestre 2' : 'Semestre 1');
                        }
                        if (isDes) {
                          setSelectedCriteriaForCreate(['A', 'B', 'C', 'D']);
                        } else if (found.assessments && found.assessments.length > 0) {
                          setSelectedCriteriaForCreate(found.assessments.map(a => a.criterion));
                        }
                      }
                    }}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-purple-400 outline-none"
                  >
                    {unitsForSelectedSubject.length > 0 ? (
                      unitsForSelectedSubject.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.title} ({p.subject} - {p.gradeLevel}) {p.semester ? `[${p.semester}]` : ''}
                        </option>
                      ))
                    ) : (
                      allUnitPlans.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.title} ({p.subject} - {p.gradeLevel}) {p.semester ? `[${p.semester}]` : ''}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {/* Titre */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                    Titre de l'évaluation pour les élèves *
                  </label>
                  <input
                    type="text"
                    value={customTitle}
                    onChange={e => setCustomTitle(e.target.value)}
                    placeholder="Ex: Évaluation sommative — Unité 2"
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-purple-400 outline-none"
                  />
                </div>

                {/* Semestre */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                    Semestre d'évaluation *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCustomSemester('Semestre 1')}
                      className={`py-2 px-3 rounded-xl text-xs font-bold transition border ${
                        customSemester === 'Semestre 1'
                          ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-purple-50'
                      }`}
                    >
                      Semestre 1
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomSemester('Semestre 2')}
                      className={`py-2 px-3 rounded-xl text-xs font-bold transition border ${
                        customSemester === 'Semestre 2'
                          ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-purple-50'
                      }`}
                    >
                      Semestre 2
                    </button>
                  </div>
                </div>

                {/* Durée */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                    Durée conseillée (minutes)
                  </label>
                  <input
                    type="number"
                    value={customDuration}
                    onChange={e => setCustomDuration(e.target.value)}
                    placeholder="45"
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-purple-400 outline-none"
                  />
                </div>

                {/* Consignes */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                    Consignes générales
                  </label>
                  <textarea
                    value={customInstructions}
                    onChange={e => setCustomInstructions(e.target.value)}
                    rows={3}
                    className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-purple-400 outline-none resize-none"
                  />
                </div>

                {/* Choix des critères à inclure (Exigence: un seul ou plusieurs critères selon l'unité) */}
                {selectedPlanForCreate?.assessments && selectedPlanForCreate.assessments.length > 0 ? (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <label className="block text-xs font-bold text-slate-800 uppercase tracking-wide">
                        Critères à évaluer dans cette épreuve <span className="text-rose-500">*</span>
                      </label>
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedPlanForCreate?.assessments) {
                              setSelectedCriteriaForCreate(selectedPlanForCreate.assessments.map(a => a.criterion));
                            }
                          }}
                          className="text-[11px] text-purple-700 hover:text-purple-900 font-bold"
                        >
                          Tous
                        </button>
                        <span className="text-slate-300">·</span>
                        {selectedPlanForCreate.assessments.map(a => (
                          <button
                            key={a.criterion}
                            type="button"
                            onClick={() => setSelectedCriteriaForCreate([a.criterion])}
                            className="text-[11px] text-slate-600 hover:text-purple-700 font-semibold"
                            title={`Évaluer uniquement le Critère ${a.criterion}`}
                          >
                            Seul {a.criterion}
                          </button>
                        ))}
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500">
                      Cochez le ou les critères souhaités pour cette évaluation (ex: <strong>Critère A seul</strong>, ou <strong>A et B</strong>, etc.) :
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {selectedPlanForCreate.assessments.map(a => {
                        const colors = CRITERION_COLORS[a.criterion] || CRITERION_COLORS.A;
                        const isSelected = selectedCriteriaForCreate.includes(a.criterion);

                        return (
                          <div
                            key={a.criterion}
                            onClick={() => {
                              setSelectedCriteriaForCreate(prev =>
                                prev.includes(a.criterion)
                                  ? prev.filter(c => c !== a.criterion)
                                  : [...prev, a.criterion]
                              );
                            }}
                            className={`p-3 rounded-2xl border-2 cursor-pointer transition flex items-center justify-between gap-3 ${
                              isSelected
                                ? `border-purple-600 bg-purple-50/70 shadow-xs`
                                : 'border-slate-200 bg-white hover:border-slate-300 opacity-60'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className={`w-5 h-5 rounded-md border-2 flex items-center justify-center flex-shrink-0 transition ${
                                  isSelected ? 'border-purple-600 bg-purple-600 text-white' : 'border-slate-300 bg-white'
                                }`}
                              >
                                {isSelected && <Check size={13} strokeWidth={3} />}
                              </div>
                              <span
                                className={`w-6 h-6 rounded-lg ${colors.badge} text-white font-black text-xs flex items-center justify-center flex-shrink-0`}
                              >
                                {a.criterion}
                              </span>
                              <div className="min-w-0">
                                <h5 className="font-bold text-xs text-slate-900 truncate">
                                  Critère {a.criterion}
                                </h5>
                                <p className="text-[10px] text-slate-500 truncate">{a.criterionName}</p>
                              </div>
                            </div>

                            <span className="text-[10px] font-bold text-slate-600 bg-white px-2 py-0.5 rounded-lg border border-slate-200 flex-shrink-0">
                              {a.exercises?.length || 0} tâche(s)
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {selectedCriteriaForCreate.length === 0 && (
                      <p className="text-[11px] text-rose-600 font-bold bg-rose-50 p-2 rounded-xl border border-rose-200 flex items-center gap-1.5">
                        <AlertCircle size={14} /> Veuillez cocher au moins un critère pour composer cette évaluation.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
                    Cette unité n'a pas encore de critères générés. Vous pourrez ajouter les questions manuellement ensuite.
                  </div>
                )}

                 {/* 🔑 Code d'Accès Unique de la classe + Matricules par élève */}
                <div className="bg-purple-50/70 border border-purple-200 rounded-2xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-purple-950 uppercase tracking-wide flex items-center gap-1.5">
                      <Key size={14} className="text-purple-700" />
                      1 Code d'Accès Unique + Matricule par élève ({selectedPlanForCreate?.gradeLevel || currentGrade || 'PEI'})
                    </label>
                    <span className="text-[10px] font-bold text-purple-700 bg-white px-2 py-0.5 rounded-lg border border-purple-200">
                      {classRosterCountForCreate > 0
                        ? `🎓 ${classRosterCountForCreate} élèves inscrits`
                        : 'Classroom / Tablettes / PC'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-700 leading-relaxed">
                    Un <strong>seul Code d'Accès Unique</strong> et un <strong>seul lien</strong> seront générés pour toute la classe (à publier sur <strong>Google Classroom</strong> ou coller dans les <strong>tablettes / ordinateurs</strong>). Chaque élève devra saisir son <strong>Matricule</strong> défini par vous pour avoir accès.
                  </p>
                  <div className="flex items-center gap-3">
                    <div className="flex-1">
                      <label className="text-[10px] text-slate-500 font-bold block uppercase mb-1">
                        Nombre d'élèves (matricules à préparer) :
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={studentCodesCountToCreate}
                        onChange={e => setStudentCodesCountToCreate(e.target.value)}
                        className="w-full p-2 bg-white border border-purple-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-purple-400"
                      />
                    </div>
                    <div className="flex gap-1.5 pt-4">
                      {['15', '25', '30', '35'].map(n => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setStudentCodesCountToCreate(n)}
                          className={`px-2.5 py-1 text-xs font-bold rounded-lg border transition ${
                            studentCodesCountToCreate === n
                              ? 'bg-purple-600 text-white border-purple-600'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-purple-50'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 📐 Option Dossier de conception progressif A → B → C → D (Matière Design uniquement) */}
                {isDesignSubject(selectedPlanForCreate?.subject || currentSubject) && (
                  <div className="bg-gradient-to-r from-teal-50 via-cyan-50 to-indigo-50 border-2 border-teal-300 rounded-2xl p-3.5 space-y-1.5 shadow-2xs">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useProgressiveDesignDossier}
                        onChange={e => setUseProgressiveDesignDossier(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-teal-600 rounded"
                      />
                      <div>
                        <span className="text-xs font-black text-teal-950 flex items-center gap-1.5">
                          <span>📐</span>
                          <span>Dossier de conception progressif complet par unité (Critères A, B, C et D)</span>
                        </span>
                        <p className="text-[11px] text-teal-900/85 leading-relaxed mt-0.5">
                          Structure automatiquement le projet de conception de l’idée jusqu’à l’évaluation sur les <strong>4 critères A, B, C et D</strong> avec formats variés (QCM 4 choix, Vrai/Faux, Compléter les vides par mots donnés, Dessin/Croquis, Tableaux à remplir et Rédaction), sans clôture automatique et avec classement Drive Admin par élève.
                        </p>
                      </div>
                    </label>
                  </div>
                )}

                {/* ✨ Option de Restructuration & Optimisation IA */}
                <div className="bg-indigo-50/90 border-2 border-indigo-200 rounded-2xl p-3.5 space-y-1.5 shadow-2xs">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={optimizeWithAiOnCreate}
                      onChange={e => setOptimizeWithAiOnCreate(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-indigo-600 rounded"
                    />
                    <div>
                      <span className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                        <Sparkles size={14} className="text-indigo-600" />
                        Restructurer & Optimiser avec l'IA (Texte soigné, 0 doublon, sans balises HTML)
                      </span>
                      <p className="text-[11px] text-indigo-900/80 leading-relaxed mt-0.5">
                        L'IA analyse l'évaluation, <strong>supprime les questions répétées ou illogiques</strong>, ordonne les tâches et rédige en <strong>texte pur, clair et directement lisible</strong> (aucune balise HTML polluante).
                      </p>
                    </div>
                  </label>
                </div>

                {/* 🖼️ Option Schémas & Diagrammes à légender */}
                <div className="bg-purple-50/90 border-2 border-purple-200 rounded-2xl p-3.5 space-y-1.5 shadow-2xs">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={insertVisualDiagramsOnCreate}
                      onChange={e => setInsertVisualDiagramsOnCreate(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-purple-600 rounded"
                    />
                    <div>
                      <span className="text-xs font-black text-purple-950 flex items-center gap-1.5">
                        <ImageIcon size={14} className="text-purple-600" />
                        Courbes, figures & schémas intelligents sur-mesure (100% compatibles)
                      </span>
                      <p className="text-[11px] text-purple-900/80 leading-relaxed mt-0.5">
                        Génère des <strong>figures géométriques cotées (triangles, Thalès, solides), courbes de fonctions réelles et schémas scientifiques</strong> qui complètent rigoureusement l'exercice et respectent fidèlement les lettres, valeurs et équations de l'énoncé (sans figure superflue ni contradictoire).
                      </p>
                    </div>
                  </label>
                </div>

                {/* 🧮 Option Calculatrice Scientifique */}
                <div className="bg-emerald-50/80 border-2 border-emerald-200 rounded-2xl p-3.5 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Calculator size={16} className="text-emerald-700" />
                      <span className="text-xs font-black text-emerald-950">
                        Calculatrice scientifique pour cette évaluation
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAllowCalculatorOnCreate(!allowCalculatorOnCreate)}
                      className={`px-3 py-1 rounded-full text-xs font-bold transition flex items-center gap-1.5 ${
                        allowCalculatorOnCreate
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                          : 'bg-slate-300 text-slate-700 hover:bg-slate-400'
                      }`}
                    >
                      {allowCalculatorOnCreate ? '✓ Autorisée' : '✕ Interdite'}
                    </button>
                  </div>
                  <p className="text-[11px] text-emerald-900/80 leading-relaxed">
                    {allowCalculatorOnCreate
                      ? "L'élève aura accès à la calculatrice scientifique complète pendant l'épreuve."
                      : "La calculatrice sera totalement masquée et interdite aux élèves pour cette épreuve."}
                  </p>
                </div>

                <div className="flex items-center gap-3 pt-2">
                  <button
                    onClick={() => setShowCreateModal(false)}
                    disabled={isOptimizingEvalWithAi}
                    className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition disabled:opacity-50"
                  >
                    Annuler
                  </button>
                  <button
                    onClick={handleCreateEvaluation}
                    disabled={isOptimizingEvalWithAi}
                    className="flex-1 py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-bold rounded-xl text-xs shadow transition flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {isOptimizingEvalWithAi ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        <span>Optimisation IA en cours…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles size={14} />
                        <span>Créer & Optimiser l'évaluation</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ═════════════════════════════════════════════════════════════════
            MODALE DE CORRECTION D'UNE COPIE ÉLÈVE (AVEC ASSISTANCE IA)
            ═════════════════════════════════════════════════════════════════ */}
        {activeSubmission && selectedEvaluation && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-fadeIn">
              
              {/* Header correction */}
              <div className="bg-gradient-to-r from-purple-800 to-indigo-900 p-5 text-white flex items-center justify-between gap-4 flex-shrink-0">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-purple-300 bg-purple-700/60 px-2 py-0.5 rounded">
                    Correction de la copie
                  </span>
                  <h3 className="text-base font-black mt-0.5">
                    Élève : {activeSubmission.studentName} (N° {activeSubmission.studentNumber})
                  </h3>
                  <p className="text-xs text-purple-200">
                    {selectedEvaluation.title} · Remise le {new Date(activeSubmission.submittedAt).toLocaleString('fr-FR')}
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap justify-end">
                  {/* Bouton Générer uniquement les commentaires (conserve vos notes manuelles) */}
                  <button
                    onClick={handleGenerateAllComments}
                    disabled={isGeneratingAllComments || isAiGrading}
                    className="flex items-center gap-1.5 px-3 py-2 bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-black text-xs rounded-xl shadow-lg transition disabled:opacity-60"
                    title="Générer tous les commentaires (question par question + appréciation générale) en conservant vos notes"
                  >
                    {isGeneratingAllComments ? (
                      <><Loader2 size={14} className="animate-spin" /> Génération commentaires…</>
                    ) : (
                      <><Sparkles size={14} /> Générer commentaires</>
                    )}
                  </button>
                  {/* Bouton IA Auto-Grading */}
                  <button
                    onClick={handleAiAutoGrading}
                    disabled={isAiGrading || isGeneratingAllComments}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-yellow-400 hover:bg-yellow-300 text-yellow-950 font-black text-xs rounded-xl shadow-lg transition disabled:opacity-60"
                    title="Générer une proposition de note et des commentaires détaillés avec Gemini"
                  >
                    {isAiGrading ? (
                      <><Loader2 size={14} className="animate-spin" /> Correction IA en cours…</>
                    ) : (
                      <><Sparkles size={14} /> Correction automatique via AI</>
                    )}
                  </button>
                  <button
                    onClick={() => setActiveSubmission(null)}
                    className="p-2 text-white/70 hover:text-white rounded-xl hover:bg-white/10 transition"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              {/* Corps de correction scrollable */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6">

                {/* Grille de saisie des notes par critère — Niveau & Descripteur de réalisation (0-8 séparément, jamais divisé) */}
                <div className="bg-purple-50/60 border border-purple-200 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-black uppercase text-purple-900 tracking-wide">
                        🎯 Niveaux de réalisation séparés par critère (Grille officielle 0–8 PEI — jamais divisée entre critères)
                      </h4>
                      <p className="text-[11px] text-purple-800/80 mt-0.5">
                        Chaque critère est évalué indépendamment de 0 à 8 selon sa table « Niveau | Descripteur de réalisation ».
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(selectedEvaluation.assessments || []).map(a => {
                        const cColors = CRITERION_COLORS[a.criterion] || CRITERION_COLORS.A;
                        const sc = editedCriteriaScores[a.criterion];
                        const hasScore = sc !== undefined && !Number.isNaN(Number(sc));
                        return (
                          <span
                            key={a.criterion}
                            className={`text-[11px] font-black px-2.5 py-1 rounded-md border ${cColors.bg} ${cColors.border} ${cColors.text}`}
                          >
                            Critère {a.criterion} : {hasScore ? `${sc}/${a.maxPoints || 8} (${scoreToRubricBand(sc)})` : '—'}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                    {selectedEvaluation.assessments.map(crit => {
                      const colors = CRITERION_COLORS[crit.criterion] || CRITERION_COLORS.A;
                      const rawScore = editedCriteriaScores[crit.criterion];
                      const hasScore = rawScore !== undefined && !Number.isNaN(Number(rawScore));
                      const isEnEval = isEnglishSubject(selectedEvaluation.subject);
                      const rubricRows = getEffectiveRubricRowsForCriterion(
                        crit,
                        selectedEvaluation.subject,
                        selectedEvaluation.grade
                      );
                      const matchedRow = hasScore ? findRubricRowForScore(rubricRows, Number(rawScore), isEnEval) : null;
                      const isRubricExpanded = Boolean(expandedRubricCriteria[crit.criterion]);

                      // Scores individuels des questions de CE critère uniquement
                      const critQuestionEntries = (activeSubmission.answers || [])
                        .filter(a => a.criterion === crit.criterion)
                        .map((a, qIdx) => {
                          const k = `${a.criterion}_${a.exerciseIndex}`;
                          const qs = editedQuestionScores[k];
                          return { label: `Q${qIdx + 1}`, score: qs };
                        })
                        .filter(item => item.score !== undefined && !Number.isNaN(Number(item.score)));

                      return (
                        <div key={crit.criterion} className="bg-white p-3.5 rounded-xl border border-purple-200 shadow-2xs space-y-2.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`w-6 h-6 rounded-md ${colors.badge} text-white font-black text-xs flex items-center justify-center flex-shrink-0`}>
                                {crit.criterion}
                              </span>
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold text-slate-900 truncate">
                                  Critère {crit.criterion} — {crit.criterionName}
                                </div>
                                {critQuestionEntries.length > 0 && (
                                  <div className="text-[10px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                                    <span>Questions : {critQuestionEntries.map(q => `${q.label}=${q.score}/8`).join(' · ')}</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const bestFit = computeBestFitCriterionLevel(
                                          critQuestionEntries.map(q => Number(q.score)),
                                          crit.maxPoints || 8
                                        );
                                        setEditedCriteriaScores(prev => ({ ...prev, [crit.criterion]: bestFit }));
                                      }}
                                      className="text-purple-700 hover:text-purple-900 font-bold underline"
                                      title="Appliquer le meilleur ajustement (0-8) calculé uniquement sur les questions de ce critère"
                                    >
                                      Meilleur ajustement
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>

                            <select
                              value={hasScore ? String(rawScore) : ''}
                              onChange={e => {
                                const valStr = e.target.value;
                                if (valStr === '') {
                                  setEditedCriteriaScores(prev => {
                                    const next = { ...prev };
                                    delete next[crit.criterion];
                                    return next;
                                  });
                                } else {
                                  setEditedCriteriaScores(prev => ({ ...prev, [crit.criterion]: parseInt(valStr, 10) }));
                                }
                              }}
                              className="p-1.5 px-2.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-black text-slate-800 focus:ring-2 focus:ring-purple-400 outline-none"
                            >
                              <option value="">Niveau (0–8)</option>
                              {[0, 1, 2, 3, 4, 5, 6, 7, 8].map(lvl => (
                                <option key={lvl} value={lvl}>
                                  Niveau {lvl} / 8 ({scoreToRubricBand(lvl)})
                                </option>
                              ))}
                            </select>
                          </div>

                          {/* Descripteur de réalisation atteint pour le niveau sélectionné */}
                          {matchedRow && (
                            <div className={`p-2.5 rounded-lg border text-[11px] leading-relaxed ${colors.bg} ${colors.border}`}>
                              <div className={`font-black text-[10px] uppercase tracking-wide mb-0.5 ${colors.text}`}>
                                ✓ Niveau {rawScore}/8 (Bande {matchedRow.levelBand}) — Descripteur de réalisation :
                              </div>
                              <p className="text-slate-800">{matchedRow.descriptor}</p>
                            </div>
                          )}

                          {/* Bouton d'affichage de la grille complète Niveau | Descripteur de réalisation */}
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedRubricCriteria(prev => ({ ...prev, [crit.criterion]: !prev[crit.criterion] }))
                              }
                              className="text-[11px] font-bold text-purple-700 hover:text-purple-900 flex items-center gap-1"
                            >
                              <span>{isRubricExpanded ? '▾ Masquer' : '▸ Afficher'} la grille Niveau / Descripteur de réalisation ({rubricRows.length} niveaux)</span>
                            </button>

                            {isRubricExpanded && (
                              <div className="mt-2 overflow-hidden rounded-lg border border-slate-200">
                                <table className="w-full text-[11px] border-collapse">
                                  <thead>
                                    <tr className="bg-slate-100 text-slate-700">
                                      <th className="border-b border-r border-slate-200 px-2 py-1 text-center w-20 font-black">Niveau</th>
                                      <th className="border-b border-slate-200 px-2 py-1 text-left font-black">Descripteur de réalisation</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {rubricRows.map((row, rIdx) => {
                                      const [bMin, bMax] = parseRubricBandRange(row.level);
                                      const isSelectedBand = hasScore && Number(rawScore) >= bMin && Number(rawScore) <= bMax;
                                      const bandNums = bMin === bMax ? [bMin] : [bMin, bMax];
                                      return (
                                        <tr
                                          key={rIdx}
                                          className={isSelectedBand ? 'bg-emerald-50/90 font-semibold' : 'bg-white hover:bg-slate-50'}
                                        >
                                          <td className="border-t border-r border-slate-200 px-1.5 py-1.5 text-center align-top">
                                            <div className="font-black text-slate-800">{row.level}</div>
                                            <div className="flex items-center justify-center gap-1 mt-1">
                                              {bandNums.map(n => (
                                                <button
                                                  key={n}
                                                  type="button"
                                                  onClick={() =>
                                                    setEditedCriteriaScores(prev => ({ ...prev, [crit.criterion]: n }))
                                                  }
                                                  className={`w-5 h-5 rounded text-[10px] font-black transition ${
                                                    hasScore && Number(rawScore) === n
                                                      ? 'bg-purple-700 text-white shadow-xs'
                                                      : 'bg-slate-100 hover:bg-purple-100 text-slate-700 border border-slate-300'
                                                  }`}
                                                  title={`Attribuer le niveau ${n}/8 au Critère ${crit.criterion}`}
                                                >
                                                  {n}
                                                </button>
                                              ))}
                                            </div>
                                          </td>
                                          <td className="border-t border-slate-200 px-2 py-1.5 text-slate-700 leading-snug">
                                            {row.descriptor}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Réponses de l'élève par question et commentaires spécifiques */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <h4 className="text-xs font-black text-slate-700 uppercase tracking-wide flex items-center gap-2">
                      <span>📝</span>
                      <span>Correction détaillée — Commentaire question par question :</span>
                    </h4>
                    <span className="text-[11px] text-purple-700 font-semibold bg-purple-50 px-2.5 py-1 rounded-lg border border-purple-200">
                      Chaque question dispose de son commentaire individuel ci-dessous
                    </span>
                  </div>

                  {activeSubmission.answers.map((ans, idx) => {
                    const colors = CRITERION_COLORS[ans.criterion] || CRITERION_COLORS.A;
                    const commentKey = `${ans.criterion}_${ans.exerciseIndex}`;
                    const commentValue = editedComments[commentKey] || '';
                    const critObj = (selectedEvaluation.assessments || []).find(a => a.criterion === ans.criterion);
                    const exObj = critObj?.exercises?.[ans.exerciseIndex];
                    const fullResponseText = resolveMainExerciseResponseText(ans, exObj);
                    const isEnEval = isEnglishSubject(selectedEvaluation.subject);
                    const rubricRows = getEffectiveRubricRowsForCriterion(
                      critObj,
                      selectedEvaluation.subject,
                      selectedEvaluation.grade
                    );
                    const qScoreVal = editedQuestionScores[commentKey];
                    const hasQScore = qScoreVal !== undefined && !Number.isNaN(Number(qScoreVal));
                    const qMatchedRubric = hasQScore
                      ? findRubricRowForScore(rubricRows, Number(qScoreVal), isEnEval)
                      : null;
                    const hasNonEmptySubAnswers = Boolean(
                      ans.subAnswers &&
                      Object.keys(ans.subAnswers).length > 0 &&
                      Object.values(ans.subAnswers).some(sv => {
                        const r = typeof sv === 'string' ? sv : sv?.response;
                        return Boolean(String(r || '').trim() || sv?.drawingDataUrl);
                      })
                    );

                    return (
                      <div key={idx} className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-3.5 shadow-2xs">
                        <div className="flex items-center justify-between border-b border-slate-200 pb-2 flex-wrap gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`w-6 h-6 rounded-md ${colors.badge} text-white text-xs font-black flex items-center justify-center`}>
                              {ans.criterion}
                            </span>
                            <span className="font-bold text-sm text-slate-900">
                              <InlineMathText text={ans.exerciseTitle || exObj?.title || `Question ${idx + 1}`} />
                            </span>
                            {ans.criterionReference && (
                              <span className="text-xs text-slate-500 italic">({ans.criterionReference})</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            {ans.strandIndex && (
                              <span className="text-[11px] font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded border border-red-200">
                                ● Sous-aspect ({ans.strandIndex}) {ans.strandText ? `: ${ans.strandText}` : ''}
                              </span>
                            )}
                            {/* Sélecteur de Niveau individuel de CETTE question (0–8 selon le Descripteur de réalisation) */}
                            <select
                              value={hasQScore ? String(qScoreVal) : ''}
                              onChange={e => {
                                const v = e.target.value;
                                if (v === '') {
                                  setEditedQuestionScores(prev => {
                                    const next = { ...prev };
                                    delete next[commentKey];
                                    return next;
                                  });
                                } else {
                                  setEditedQuestionScores(prev => ({ ...prev, [commentKey]: parseInt(v, 10) }));
                                }
                              }}
                              className={`px-2 py-1 rounded-lg border text-[11px] font-black outline-none ${colors.bg} ${colors.border} ${colors.text}`}
                              title="Niveau atteint sur cette question selon la grille Niveau / Descripteur de réalisation du critère"
                            >
                              <option value="">Niveau question (0–8)</option>
                              {[0, 1, 2, 3, 4, 5, 6, 7, 8].map(lvl => (
                                <option key={lvl} value={lvl}>
                                  Niveau {lvl}/8 ({scoreToRubricBand(lvl)})
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Descripteur de réalisation correspondant précisément à cette question */}
                        {qMatchedRubric && (
                          <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl px-3.5 py-2.5 text-[11px] text-emerald-950">
                            <span className="font-black text-[10px] uppercase tracking-wide text-emerald-800 block mb-0.5">
                              📋 Descripteur de réalisation convenant à cette question — Critère {ans.criterion} · Niveau {qScoreVal}/8 (Bande {qMatchedRubric.levelBand}) :
                            </span>
                            <p className="leading-snug">{qMatchedRubric.descriptor}</p>
                          </div>
                        )}

                        {/* Énoncé de la question au format HTML soigné */}
                        <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide block mb-1">Énoncé / Tâche :</span>
                          <RichExerciseContent content={ans.questionContent || exObj?.content || ''} />
                        </div>

                        {/* Réponse de l'élève (résolution résiliente des sous-questions et de la réponse principale) */}
                        <div>
                          <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                            ✍️ Réponse soumise par l'élève :
                          </span>
                          {exObj?.subQuestions && exObj.subQuestions.length > 0 ? (
                            <div className="space-y-2">
                              {exObj.subQuestions.map((sub, sIdx) => {
                                const resolvedSub = resolveSubQuestionResponse(ans, sub, sIdx, exObj.subQuestions?.length || 1);
                                return (
                                  <div key={sub.id || sIdx} className="bg-white p-3 rounded-xl border border-slate-200 text-xs font-mono text-slate-800 space-y-1">
                                    <div className="font-sans text-[11px] font-bold text-purple-900 flex items-center justify-between gap-2">
                                      <span>Sous-question {sub.label || `${sIdx + 1})`} :</span>
                                      {sub.strandIndex && (
                                        <span className="text-[10px] text-red-600 bg-red-50 px-1.5 py-0.5 rounded">
                                          Aspect ({sub.strandIndex})
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] font-sans text-slate-500 mb-1">
                                      <RichExerciseContent content={sub.content} />
                                    </div>
                                    <div className="whitespace-pre-wrap leading-relaxed bg-purple-50/40 p-2.5 rounded-lg border border-purple-100 text-slate-900 font-semibold">
                                      {resolvedSub.response || <em className="text-slate-400 font-sans font-normal">Aucune réponse saisie pour cette sous-question</em>}
                                    </div>
                                    {resolvedSub.drawingDataUrl && (
                                      <div className="mt-2 text-center pt-2 border-t border-slate-100">
                                        <span className="text-[10px] font-sans font-bold text-slate-500 block mb-1">Tracé / Figure géométrique :</span>
                                        <img src={resolvedSub.drawingDataUrl} alt="Tracé élève" className="max-h-36 max-w-full mx-auto border rounded bg-white" />
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                              {fullResponseText && !exObj.subQuestions.some((sq, sIdx) => {
                                const r = resolveSubQuestionResponse(ans, sq, sIdx, exObj.subQuestions?.length || 1).response;
                                return r && fullResponseText.includes(r);
                              }) && (
                                <div className="bg-white p-3 rounded-xl border border-purple-200 text-xs font-mono text-slate-900 whitespace-pre-wrap leading-relaxed">
                                  <span className="font-bold text-purple-900 block font-sans text-[11px] mb-1">Réponse globale de l'élève :</span>
                                  {fullResponseText}
                                </div>
                              )}
                            </div>
                          ) : hasNonEmptySubAnswers && ans.subAnswers ? (
                            <div className="space-y-2">
                              {Object.entries(ans.subAnswers).map(([sKey, sVal], sIdx) => {
                                const respText = typeof sVal === 'string' ? sVal : sVal?.response;
                                const drawUrl = typeof sVal === 'object' ? sVal?.drawingDataUrl : undefined;
                                return (
                                  <div key={sKey} className="bg-white p-3 rounded-xl border border-slate-200 text-xs font-mono text-slate-800">
                                    <span className="font-bold text-purple-900 block font-sans text-[11px] mb-1">Sous-question {sIdx + 1}) :</span>
                                    <div className="whitespace-pre-wrap leading-relaxed bg-purple-50/40 p-2.5 rounded-lg border border-purple-100 text-slate-900 font-semibold">
                                      {respText || <em className="text-slate-400 font-sans font-normal">Aucune réponse</em>}
                                    </div>
                                    {drawUrl && (
                                      <div className="mt-2 text-center pt-2 border-t border-slate-100">
                                        <span className="text-[10px] font-sans font-bold text-slate-500 block mb-1">Tracé / Figure géométrique :</span>
                                        <img src={drawUrl} alt="Tracé élève" className="max-h-36 max-w-full mx-auto border rounded bg-white" />
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="bg-white p-3.5 rounded-xl border border-purple-200 text-xs font-mono text-slate-900 whitespace-pre-wrap leading-relaxed font-semibold">
                              {fullResponseText || <em className="text-slate-400 font-sans font-normal">Aucune réponse fournie</em>}
                            </div>
                          )}

                          {ans.drawingDataUrl && (
                            <div className="mt-2 text-center p-2 bg-white rounded-xl border border-slate-200">
                              <span className="text-[10px] font-bold text-slate-500 block mb-1">Figure géométrique / Tracé de l'élève :</span>
                              <img src={ans.drawingDataUrl} alt="Figure élève" className="max-h-40 max-w-full mx-auto border rounded bg-white" />
                            </div>
                          )}
                        </div>

                        {/* Commentaire individuel pour cette question */}
                        <div className="bg-purple-50/70 border border-purple-200 rounded-xl p-3 space-y-1.5">
                          <div className="text-[11px] font-black text-purple-950 uppercase flex items-center justify-between gap-2 flex-wrap">
                            <span>💬 Commentaire personnalisé pour cette question :</span>
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-normal text-purple-700 hidden sm:inline">
                                Expliquez les réussites et les points à corriger
                              </span>
                              <button
                                type="button"
                                onClick={() => handleGenerateSingleQuestionComment(commentKey)}
                                disabled={generatingCommentKey === commentKey || isGeneratingAllComments || isAiGrading}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[10px] font-bold normal-case shadow-2xs transition disabled:opacity-60"
                                title="Générer automatiquement un commentaire pédagogique adapté à la réponse de l'élève"
                              >
                                {generatingCommentKey === commentKey ? (
                                  <><Loader2 size={11} className="animate-spin" /> Génération…</>
                                ) : (
                                  <><Sparkles size={11} /> Générer</>
                                )}
                              </button>
                            </div>
                          </div>
                          <textarea
                            value={commentValue}
                            onChange={e => setEditedComments(prev => ({ ...prev, [commentKey]: e.target.value }))}
                            rows={2}
                            placeholder="Écrivez le commentaire spécifique pour cette question (ce qui est réussi, les erreurs, la justification du niveau)..."
                            className="w-full p-2.5 bg-white border border-purple-300 focus:border-purple-600 rounded-xl text-xs outline-none font-sans"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 📁 TRAVAUX DESIGN IMPORTÉS PAR L'ÉLÈVE (Fichiers ordinateur & Drive Admin) */}
                {(isDesignSubject(selectedEvaluation?.subject) || (activeSubmission.designAttachments && activeSubmission.designAttachments.length > 0)) && (
                  <DesignWorkUploader
                    attachments={activeSubmission.designAttachments || []}
                    studentName={activeSubmission.studentName}
                    unitNumber={selectedEvaluation?.unitNumber || 1}
                    unitTitle={selectedEvaluation?.unitTitle || selectedEvaluation?.title}
                    dossierTitle={selectedEvaluation?.title}
                    readOnly={true}
                  />
                )}

                {/* 💬 APPRÉCIATION GÉNÉRALE EN FIN DE CORRECTION (Bilan global de la copie) */}
                <div className="bg-gradient-to-r from-purple-50 via-indigo-50 to-violet-50 border-2 border-purple-300 rounded-2xl p-5 space-y-3 shadow-xs">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="block text-xs font-black text-purple-950 uppercase tracking-wide flex items-center gap-2">
                      <span className="text-base">🎓</span>
                      <span>Appréciation Générale & Bilan de l'Évaluation (à la fin de la copie) :</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleGenerateOverallFeedback}
                        disabled={generatingCommentKey === '__overall__' || isGeneratingAllComments || isAiGrading}
                        className="inline-flex items-center gap-1.5 px-3 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[11px] font-bold shadow-2xs transition disabled:opacity-60"
                        title="Générer automatiquement l'appréciation générale selon les notes et les réponses de l'élève"
                      >
                        {generatingCommentKey === '__overall__' ? (
                          <><Loader2 size={12} className="animate-spin" /> Génération…</>
                        ) : (
                          <><Sparkles size={12} /> Générer l'appréciation</>
                        )}
                      </button>
                      <span className="text-[10px] font-bold text-purple-800 bg-white px-2.5 py-1 rounded-lg border border-purple-200">
                        Bilan global élève
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Ce commentaire d'ensemble apparaîtra à la fin de la copie de l'élève et sur le bulletin officiel. Il synthétise l'acquisition globale des compétences, valorise les réussites et fixe les objectifs de progression.
                  </p>
                  <textarea
                    value={editedOverallFeedback}
                    onChange={e => setEditedOverallFeedback(e.target.value)}
                    rows={4}
                    placeholder="Rédigez l'appréciation générale globale de l'évaluation : valorisation du travail, points forts constatés, axes d'amélioration méthodologiques et bilan du niveau atteint..."
                    className="w-full p-3.5 bg-white border-2 border-purple-200 focus:border-purple-600 focus:ring-2 focus:ring-purple-200 rounded-xl text-xs outline-none transition font-sans leading-relaxed text-slate-800"
                  />
                </div>

              </div>

              {/* Footer correction */}
              <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                <div className="text-xs">
                  {saveGradeSuccess && (
                    <span className="flex items-center gap-1.5 text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl font-bold shadow-2xs">
                      <CheckCircle size={15} className="text-emerald-600" /> Correction enregistrée — Notes et commentaires transférés automatiquement au Livret Scolaire 2026/2027 !
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setSubmissionToDelete(activeSubmission);
                      setAdminDeleteValidated(false);
                      setAdminResetMatriculeOnDelete(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-xs font-bold rounded-xl transition"
                    title="Supprimer cette copie (réouvrira l'accès de l'élève pour recomposer)"
                  >
                    <Trash2 size={14} /> Supprimer la copie
                  </button>
                  <button
                    onClick={() => {
                      setPrintEvaluation(selectedEvaluation);
                      setPrintSubmission(activeSubmission);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold rounded-xl transition"
                  >
                    <Printer size={15} /> Imprimer Copie Corrigée (A4)
                  </button>
                  <button
                    onClick={handleSaveGrading}
                    disabled={isSavingGrade}
                    className="flex items-center gap-1.5 px-6 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl shadow transition disabled:opacity-60"
                  >
                    {isSavingGrade ? 'Enregistrement…' : 'Valider & Enregistrer'}
                  </button>
                </div>
              </div>

            </div>
          </div>
        )}

        {/* ── MODALE D'IMPRESSION A4 (AVEC MARGES 1 CM) ── */}
        {printEvaluation && (
          <EvaluationPrintView
            evaluation={printEvaluation}
            submission={printSubmission}
            defaultStudentName={printSubmission?.studentName}
            onClose={() => {
              setPrintEvaluation(null);
              setPrintSubmission(null);
            }}
          />
        )}

        {/* ── MODALE ÉDITION DES QUESTIONS & TYPES D'ÉVALUATION ── */}
        {editingEvaluation && (
          <div className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden animate-fadeIn my-auto border border-slate-200">
              
              {/* Header */}
              <div className="bg-gradient-to-r from-indigo-800 via-purple-800 to-indigo-900 p-5 text-white flex items-center justify-between gap-4 flex-shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center font-bold text-lg">
                    ✏️
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-purple-300 bg-purple-700/60 px-2 py-0.5 rounded">
                      Configuration des Questions & Types
                    </span>
                    <h3 className="text-base font-black mt-0.5">
                      {editingEvaluation.title} ({editingEvaluation.accessCode})
                    </h3>
                    <p className="text-xs text-purple-200">
                      Ajoutez des questions, changez le type (Vrai/Faux, QCM, Rédaction), associez des oeuvres d'art et assignez le sous-aspect précis (i, ii, iii...).
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap justify-end">
                  {/* Bouton IA pour restructurer TOUTE l'évaluation d'un coup */}
                  <button
                    type="button"
                    onClick={() => handleOptimizeCurrentEvaluationWithAi(true)}
                    disabled={isOptimizingEvalWithAi}
                    className="flex items-center gap-1.5 px-3 py-2 bg-gradient-to-r from-purple-500 to-indigo-500 hover:from-purple-600 hover:to-indigo-600 text-white rounded-xl text-xs font-black shadow-md transition disabled:opacity-60"
                    title="Restructurer toute l'évaluation avec l'IA (tous les critères) : élimine doublons et questions illogiques"
                  >
                    {isOptimizingEvalWithAi ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span>Optimisation…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles size={14} className="text-yellow-300" />
                        <span>✨ Restructurer toute l'éval (IA)</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStudentPreviewEvaluation(JSON.parse(JSON.stringify(editingEvaluation)));
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-black shadow-md transition"
                    title="Voir l'évaluation exactement comme chez l'élève et organiser la mise en page"
                  >
                    <Eye size={15} />
                    <span>Version Élève & Mise en Page</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPrintEvaluation(editingEvaluation);
                      setPrintSubmission(null);
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-black shadow-md transition"
                    title="Ouvrir et imprimer le sujet vierge officiel au format A4 avec lignes d'écriture"
                  >
                    <Printer size={15} />
                    <span>Imprimer Sujet Vierge (A4)</span>
                  </button>
                  <button
                    onClick={() => setEditingEvaluation(null)}
                    className="p-2 text-white/70 hover:text-white rounded-xl hover:bg-white/10 transition"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              {/* Paramètres généraux rapides */}
              <div className="bg-slate-50 border-b border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Titre de l'évaluation :
                  </label>
                  <input
                    type="text"
                    value={editingEvaluation.title}
                    onChange={e => setEditingEvaluation({ ...editingEvaluation, title: e.target.value })}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-purple-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Durée conseillée (minutes) :
                  </label>
                  <input
                    type="number"
                    value={editingEvaluation.durationMinutes || 45}
                    onChange={e => setEditingEvaluation({ ...editingEvaluation, durationMinutes: parseInt(e.target.value) || 45 })}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-purple-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Calculatrice scientifique :
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const nextVal = editingEvaluation.allowCalculator === false ? true : false;
                      setEditingEvaluation({
                        ...editingEvaluation,
                        allowCalculator: nextVal,
                        layoutConfig: {
                          ...(editingEvaluation.layoutConfig || {}),
                          showCalculator: nextVal,
                        },
                      });
                    }}
                    className={`w-full py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 border ${
                      editingEvaluation.allowCalculator !== false
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                        : 'bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100'
                    }`}
                    title="Cliquer pour autoriser ou interdire la calculatrice pour cette épreuve"
                  >
                    <Calculator size={14} />
                    <span>{editingEvaluation.allowCalculator !== false ? '✓ Autorisée' : '✕ Interdite'}</span>
                  </button>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Code d'accès élèves :
                  </label>
                  <span className="inline-block py-2 px-3 bg-purple-100 text-purple-900 font-mono font-bold rounded-lg text-xs">
                    {editingEvaluation.accessCode}
                  </span>
                </div>
              </div>

              {/* Navigation par critère avec possibilité d'ajouter ou retirer des critères */}
              <div className="flex border-b border-slate-200 bg-white px-4 pt-2 overflow-x-auto gap-2 items-center">
                {editingEvaluation.assessments.map((crit, idx) => {
                  const colors = CRITERION_COLORS[crit.criterion] || CRITERION_COLORS.A;
                  const isCurrent = editingCriterionIdx === idx;
                  return (
                    <button
                      key={crit.criterion}
                      onClick={() => setEditingCriterionIdx(idx)}
                      className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl font-bold text-xs border-b-2 transition ${
                        isCurrent
                          ? `border-purple-600 text-purple-900 bg-purple-50/70`
                          : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className={`w-5 h-5 rounded ${colors.badge} text-white font-black text-[10px] flex items-center justify-center`}>
                        {crit.criterion}
                      </span>
                      <span>Critère {crit.criterion}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-700">
                        {crit.exercises?.length || 0} tâche(s)
                      </span>
                    </button>
                  );
                })}

                {/* Bouton pour ajouter un critère manquant (ex: si l'enseignant a choisi A seul et veut maintenant ajouter B) */}
                {(() => {
                  const currentLetters = editingEvaluation.assessments.map(a => a.criterion);
                  const candidateLetters = ['A', 'B', 'C', 'D'].filter(l => !currentLetters.includes(l));
                  if (candidateLetters.length === 0) return null;

                  return (
                    <div className="flex items-center gap-1.5 ml-2">
                      {candidateLetters.map(letter => (
                        <button
                          key={letter}
                          type="button"
                          onClick={() => handleAddCriterionToEvaluation(letter)}
                          className="flex items-center gap-1 px-2.5 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-dashed border-purple-300 rounded-lg text-xs font-bold transition shadow-2xs"
                          title={`Ajouter le Critère ${letter} à cette évaluation`}
                        >
                          <Plus size={12} />
                          <span>+ Critère {letter}</span>
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* Contenu du critère actif */}
              {(() => {
                const activeCrit = editingEvaluation.assessments[editingCriterionIdx];
                if (!activeCrit) return null;
                const colors = CRITERION_COLORS[activeCrit.criterion] || CRITERION_COLORS.A;

                return (
                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    {/* Bannière du critère & Menu d'ajout multi-manières */}
                    <div className={`p-4 rounded-2xl border ${colors.border} ${colors.bg} space-y-3`}>
                      <div className="flex items-center justify-between gap-4 flex-wrap">
                        <div>
                          <h4 className="font-bold text-sm text-slate-900">
                            Critère {activeCrit.criterion} : {activeCrit.criterionName}
                          </h4>
                          <p className="text-xs text-slate-600 mt-0.5">
                            Échelle : 1-{activeCrit.maxPoints || 8} points · {activeCrit.exercises?.length || 0} tâche(s) enregistrée(s)
                          </p>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          {/* Bouton IA pour restructurer et optimiser le critère */}
                          <button
                            type="button"
                            onClick={() => handleOptimizeCurrentEvaluationWithAi(false)}
                            disabled={isOptimizingEvalWithAi}
                            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white rounded-xl text-xs font-black shadow-md transition disabled:opacity-60"
                            title="Restructurer ce critère avec l'IA : élimine les questions répétées ou illogiques et applique un format HTML pro"
                          >
                            {isOptimizingEvalWithAi ? (
                              <>
                                <Loader2 size={13} className="animate-spin" />
                                <span>Optimisation IA…</span>
                              </>
                            ) : (
                              <>
                                <Sparkles size={13} className="text-yellow-300" />
                                <span>✨ Restructurer avec l'IA (Format HTML Pro, 0 doublon)</span>
                              </>
                            )}
                          </button>

                          {/* Bouton pour retirer ce critère si plus d'un critère présent */}
                          {editingEvaluation.assessments.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveCriterionFromEvaluation(editingCriterionIdx)}
                              className="flex items-center gap-1.5 px-3 py-1 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-xl text-xs font-bold transition shadow-2xs"
                              title="Retirer ce critère de l'évaluation"
                            >
                              <Trash2 size={13} />
                              <span>Retirer le Critère {activeCrit.criterion}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Barres d'ajout rapide par type de question (Exigence du brief) */}
                      <div className="pt-2 border-t border-slate-200/60">
                        <span className="text-[10px] font-black uppercase text-purple-900 tracking-wider block mb-2">
                          ➕ Ajouter une question (choisissez la modalité) :
                        </span>
                        <div className="flex gap-2 flex-wrap items-center">
                           {/* BOUTON IA EN VEDETTE : Génération d'une nouvelle question selon la nature & sous-aspect */}
                          <button
                            type="button"
                            onClick={() => openAiModalForQuestion(null)}
                            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-gradient-to-r from-purple-600 via-indigo-600 to-purple-700 hover:from-purple-700 hover:to-indigo-800 text-white rounded-xl font-bold text-xs shadow-md transition transform active:scale-95"
                            title="Générer une nouvelle question ciblée avec l'IA en choisissant la nature (QCM, Vrai/Faux, etc.) et le sous-aspect"
                          >
                            <Sparkles size={14} className="text-yellow-300 animate-pulse" />
                            <span>+ Générer nouvelle question par IA</span>
                          </button>

                          <button
                            type="button"
                            disabled={quickAddingQuestionType !== null}
                            onClick={() => handleAddQuestionWithType(editingCriterionIdx, 'multiple_choice')}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold text-xs shadow-xs transition disabled:opacity-60"
                            title="Générer une question QCM avec 4 propositions adaptées à l'évaluation"
                          >
                            {quickAddingQuestionType === 'multiple_choice' ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <span>☑️</span>
                            )}
                            <span>
                              {quickAddingQuestionType === 'multiple_choice' ? 'Génération QCM...' : 'Question QCM'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleAddQuestionWithType(editingCriterionIdx, 'subquestions')}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs shadow-xs transition"
                            title="Ajouter un problème divisé en sous-questions 1), 2), 3)... avec un sous-aspect sous chaque sous-question"
                          >
                            <span>🔢</span> <span>Sous-questions 1), 2), 3)...</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleAddQuestionWithType(editingCriterionIdx, 'geometry')}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs shadow-xs transition"
                            title="Ajouter une question avec outils de géométrie (Équerre, Compas, Rapporteur)"
                          >
                            <span>📐</span> <span>Géométrie & Construction</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleAddQuestionWithType(editingCriterionIdx, 'art')}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-xs shadow-xs transition"
                            title="Ajouter une question d'art avec oeuvre célèbre et studio de dessin"
                          >
                            <span>🎨</span> <span>Arts & Dessin</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleAddQuestionWithType(editingCriterionIdx, 'open')}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl font-bold text-xs transition"
                            title="Ajouter une tâche de rédaction libre"
                          >
                            <span>📝</span> <span>Rédaction libre</span>
                          </button>

                          <button
                            type="button"
                            disabled={quickAddingQuestionType !== null}
                            onClick={() => handleAddQuestionWithType(editingCriterionIdx, 'true_false')}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl font-bold text-xs transition disabled:opacity-60"
                            title="Générer une question Vrai ou Faux avec affirmation contextuelle"
                          >
                            {quickAddingQuestionType === 'true_false' ? (
                              <Loader2 size={13} className="animate-spin text-purple-600" />
                            ) : (
                              <span>⚖️</span>
                            )}
                            <span>
                              {quickAddingQuestionType === 'true_false' ? 'Génération...' : 'Vrai / Faux'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={quickAddingQuestionType !== null}
                            onClick={() => handleAddQuestionWithType(editingCriterionIdx, 'fill_blanks')}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl font-bold text-xs shadow-xs transition disabled:opacity-60"
                            title="Générer un texte à trous avec étiquettes de mots à glisser-déposer"
                          >
                            {quickAddingQuestionType === 'fill_blanks' ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <span>🔤</span>
                            )}
                            <span>
                              {quickAddingQuestionType === 'fill_blanks' ? 'Génération...' : 'Mots à compléter'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={quickAddingQuestionType !== null}
                            onClick={() => handleAddQuestionWithType(editingCriterionIdx, 'table')}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs shadow-xs transition disabled:opacity-60"
                            title="Générer une question avec tableau interactif à remplir et propositions contextuelles"
                          >
                            {quickAddingQuestionType === 'table' ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <span>📊</span>
                            )}
                            <span>
                              {quickAddingQuestionType === 'table' ? 'Génération tableau...' : 'Tableau à remplir'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleAddQuestionWithType(editingCriterionIdx, 'drawing')}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-bold text-xs shadow-xs transition"
                            title="Ajouter un exercice de dessin ou croquis de conception"
                          >
                            <span>✏️</span> <span>Dessin / Croquis</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Liste des questions */}
                    <div className="space-y-6">
                      {(activeCrit.exercises || []).map((ex, exIdx) => {
                        const hasSubQuestions = Boolean(ex.subQuestions && ex.subQuestions.length > 0);
                        const qType = hasSubQuestions ? 'subquestions' : (ex.type || 'open');
                        const romanNumerals = ['i', 'ii', 'iii', 'iv', 'v'];

                        return (
                          <div
                            key={exIdx}
                            className="bg-white rounded-3xl p-5 sm:p-6 border-2 border-slate-300 shadow-sm space-y-5 hover:border-purple-300 transition"
                          >
                             {/* Titre, bouton Générer par IA pour cette question & suppression de la tâche */}
                            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3 flex-wrap">
                              <div className="flex items-center gap-3 flex-1 min-w-[220px]">
                                <span className={`px-2.5 py-1 rounded-xl text-xs font-black text-white flex-shrink-0 ${colors.badge}`}>
                                  Question {exIdx + 1}
                                </span>
                                <input
                                  type="text"
                                  value={ex.title}
                                  onChange={e => handleUpdateEditingExercise(editingCriterionIdx, exIdx, { title: e.target.value })}
                                  placeholder="Titre de la question..."
                                  className="font-bold text-sm text-slate-800 border-b border-dashed border-slate-300 focus:border-purple-600 focus:outline-none px-2 py-0.5 w-full"
                                />
                              </div>

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => openAiModalForQuestion(exIdx)}
                                  className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs shadow-xs transition"
                                  title="Générer ou remplacer cette question avec l'IA"
                                >
                                  <Sparkles size={13} className="text-yellow-300" />
                                  <span>Générer cette question par IA</span>
                                </button>

                                <button
                                  onClick={() => handleDeleteEditingExercise(editingCriterionIdx, exIdx)}
                                  className="text-slate-400 hover:text-rose-600 p-1.5 rounded-lg hover:bg-rose-50 transition"
                                  title="Supprimer cette question"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            </div>

                            {/* ⚙️ SÉLECTEUR DE NATURE DE QUESTION & DEGRÉ DE DIFFICULTÉ (CONSERVE LE MÊME EXERCICE ET LES ASPECTS) */}
                            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-3">
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                                <div>
                                  <label className="block text-[10px] font-black text-slate-600 uppercase mb-1">
                                    Nature / Format de la question :
                                  </label>
                                  <select
                                    value={qType}
                                    disabled={adaptingExerciseKey === `${editingCriterionIdx}_${exIdx}`}
                                    onChange={e => {
                                      const val = e.target.value;
                                      const isEnSub = isEnglishSubject(editingEvaluation.subject);
                                      if (val === 'subquestions') {
                                        if (!ex.subQuestions || ex.subQuestions.length === 0) {
                                          const sub1Desc = activeCrit.strands?.find(s => s.toLowerCase().startsWith('i.'))?.replace(/^[ivx]+[\.\)]\s*/i, '') || 'Sous-aspect (i)';
                                          const sub2Desc = activeCrit.strands?.find(s => s.toLowerCase().startsWith('ii.'))?.replace(/^[ivx]+[\.\)]\s*/i, '') || 'Sous-aspect (ii)';
                                          handleUpdateEditingExercise(editingCriterionIdx, exIdx, {
                                            type: 'open',
                                            subQuestions: [
                                              { id: 'sub_1', label: '1)', content: 'Sous-question 1 : énoncer...', strandIndex: 'i', strandText: sub1Desc, type: 'open' },
                                              { id: 'sub_2', label: '2)', content: 'Sous-question 2 : résoudre ou justifier...', strandIndex: 'ii', strandText: sub2Desc, type: 'open' },
                                            ],
                                          });
                                        }
                                      } else {
                                        // Passer au format cible en conservant le MÊME exercice, le visuel et les aspects IB
                                        const updates: Partial<AssessmentExercise> = {
                                          type: val as ExerciseQuestionNature,
                                          subQuestions: undefined,
                                        };
                                        if (val === 'multiple_choice') {
                                          const opts = ensureFourQcmOptions(ex.options, undefined, isEnSub);
                                          updates.options = opts;
                                          updates.correctAnswer = ex.correctAnswer && opts.includes(ex.correctAnswer) ? ex.correctAnswer : opts[0];
                                        } else if (val === 'true_false') {
                                          updates.correctAnswer = ex.correctAnswer || (isEnSub ? 'True' : 'Vrai');
                                        } else if (val === 'labeling') {
                                          updates.legendPrompts = getNormalizedLegendPrompts(ex, isEnSub);
                                        } else if (val === 'fill_blanks') {
                                          updates.wordBank = getNormalizedWordBank(ex.wordBank, ex.content);
                                        } else if (val === 'drawing') {
                                          updates.workspaceNeeded = true;
                                        }
                                        handleUpdateEditingExercise(editingCriterionIdx, exIdx, updates);
                                        if (
                                          val === 'multiple_choice' ||
                                          val === 'true_false' ||
                                          val === 'fill_blanks'
                                        ) {
                                          handleAutoGenerateExerciseProposals(
                                            editingCriterionIdx,
                                            exIdx,
                                            ex,
                                            val
                                          );
                                        }
                                      }
                                    }}
                                    className="w-full p-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-400 disabled:opacity-60"
                                  >
                                    <option value="open">📝 Rédaction libre (avec outils maths/géométrie)</option>
                                    <option value="multiple_choice">☑️ QCM — 4 choix multiples à cocher</option>
                                    <option value="true_false">⚖️ Vrai ou Faux</option>
                                    <option value="fill_blanks">🔤 Compléter le texte avec des étiquettes à glisser</option>
                                    <option value="drawing">✏️ Dessin / Croquis de conception</option>
                                    <option value="labeling">🏷️ Légender un schéma (emplacements pour écrire les légendes)</option>
                                    <option value="subquestions">🔢 Question à sous-questions multiples 1), 2), 3)...</option>
                                  </select>
                                  {adaptingExerciseKey === `${editingCriterionIdx}_${exIdx}` && (
                                    <div className="mt-1 flex items-center gap-1.5 text-[10px] font-bold text-purple-700">
                                      <Loader2 size={11} className="animate-spin" />
                                      <span>Génération automatique des propositions selon l'exercice...</span>
                                    </div>
                                  )}
                                </div>

                                {/* 🎯 DEGRÉ DE DIFFICULTÉ PAR EXERCICE (ASPECTS ET SOUS-ASPECTS CONSERVÉS) */}
                                <div>
                                  <label className="block text-[10px] font-black text-amber-800 uppercase mb-1">
                                    🎯 Degré de difficulté (aspects conservés) :
                                  </label>
                                  <div className="grid grid-cols-3 gap-1">
                                    {(['facile', 'moyen', 'difficile'] as ExerciseDifficultyLevel[]).map(lvl => {
                                      const meta = EXERCISE_DIFFICULTY_META[lvl];
                                      const isSelected = (ex.difficulty || 'moyen') === lvl;
                                      return (
                                        <button
                                          key={lvl}
                                          type="button"
                                          onClick={() => handleUpdateEditingExercise(editingCriterionIdx, exIdx, { difficulty: lvl })}
                                          className={`py-1.5 px-1.5 rounded-xl border text-[11px] font-black transition ${
                                            isSelected
                                              ? meta.activeBtnClass
                                              : 'bg-white text-slate-700 border-slate-300 hover:border-amber-400'
                                          }`}
                                          title={meta.guidanceFr}
                                        >
                                          {meta.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>

                                {/* ✨ ADAPTATION IA EN CONSERVANT LE MÊME EXERCICE, LES ASPECTS ET LE NOMBRE DE SOUS-QUESTIONS */}
                                <div>
                                  <button
                                    type="button"
                                    disabled={adaptingExerciseKey === `${editingCriterionIdx}_${exIdx}`}
                                    onClick={async () => {
                                      const key = `${editingCriterionIdx}_${exIdx}`;
                                      setAdaptingExerciseKey(key);
                                      try {
                                        const targetType = (qType === 'subquestions' ? 'open' : qType) as ExerciseQuestionNature;
                                        const targetDifficulty = (ex.difficulty || 'moyen') as ExerciseDifficultyLevel;
                                        const adapted = await adaptExerciseFormatAndDifficultyWithAI({
                                          exercise: ex,
                                          targetType,
                                          targetDifficulty,
                                          subject: editingEvaluation.subject,
                                          grade: editingEvaluation.grade,
                                          criterion: activeCrit.criterion,
                                          criterionName: activeCrit.criterionName,
                                          strands: activeCrit.strands || [],
                                          preserveSubQuestions: Boolean(ex.subQuestions && ex.subQuestions.length > 0),
                                        });
                                        handleUpdateEditingExercise(editingCriterionIdx, exIdx, adapted);
                                      } finally {
                                        setAdaptingExerciseKey(null);
                                      }
                                    }}
                                    className="w-full py-2 px-3 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-50 transition"
                                    title="Adapte l'énoncé au format et à la difficulté sélectionnés en conservant le même exercice, les aspects IB et le nombre exact de sous-questions"
                                  >
                                    {adaptingExerciseKey === `${editingCriterionIdx}_${exIdx}` ? (
                                      <Loader2 size={13} className="animate-spin" />
                                    ) : (
                                      <Sparkles size={13} className="text-amber-300" />
                                    )}
                                    <span>
                                      {adaptingExerciseKey === `${editingCriterionIdx}_${exIdx}`
                                        ? 'Adaptation IA...'
                                        : 'Adapter par IA (aspects & sous-questions conservés)'}
                                    </span>
                                  </button>
                                </div>
                              </div>

                              <div className="flex items-center justify-between text-xs text-slate-500 flex-wrap gap-2">
                                {qType === 'multiple_choice' && (
                                  <span className="text-purple-700 font-semibold bg-purple-50 px-2.5 py-1 rounded-lg border border-purple-200">
                                    💡 4 choix QCM garantis pour l'élève (modifiables ci-dessous).
                                  </span>
                                )}
                                {qType === 'labeling' && (
                                  <span className="text-indigo-700 font-semibold bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-200">
                                    🏷️ L'élève disposera de champs numérotés dédiés pour écrire chaque légende.
                                  </span>
                                )}
                                {qType === 'fill_blanks' && (
                                  <span className="text-cyan-800 font-semibold bg-cyan-50 px-2.5 py-1 rounded-lg border border-cyan-200">
                                    🔤 L'élève complétera les vides « ___ » à l'aide de la banque de mots donnés.
                                  </span>
                                )}
                                {qType === 'drawing' && (
                                  <span className="text-teal-800 font-semibold bg-teal-50 px-2.5 py-1 rounded-lg border border-teal-200">
                                    ✏️ L'élève disposera de l'atelier de dessin / croquis de conception avec annotations.
                                  </span>
                                )}
                                {qType === 'true_false' && (
                                  <span className="text-emerald-700 font-semibold bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                                    ⚖️ L'élève choisit Vrai ou Faux (avec espace de justification si souhaité).
                                  </span>
                                )}
                                {qType === 'subquestions' && (
                                  <span className="text-indigo-700 font-semibold bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-200">
                                    💡 Chaque sous-question dispose de sa propre nature (Rédaction, QCM 4 choix, Vrai/Faux, Mots à compléter, Dessin, Légendes) et de son sous-aspect en rouge.
                                  </span>
                                )}
                                {qType === 'open' && (
                                  <span className="text-slate-600 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
                                    💡 Outils Maths (Équerre, Compas, Rapporteur) ou Art/Design mis à disposition de l'élève.
                                  </span>
                                )}
                                {ex.difficulty && EXERCISE_DIFFICULTY_META[ex.difficulty] && (
                                  <span className={`text-[11px] font-black px-2.5 py-0.5 rounded-full border ${EXERCISE_DIFFICULTY_META[ex.difficulty].badgeClass}`}>
                                    🎯 {EXERCISE_DIFFICULTY_META[ex.difficulty].label} ({EXERCISE_DIFFICULTY_META[ex.difficulty].ibLevels})
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Consigne / Énoncé global */}
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                                {hasSubQuestions ? 'Contexte / Énoncé principal du problème :' : 'Consigne / Énoncé de la tâche :'}
                              </label>
                              <textarea
                                value={ex.content}
                                onChange={e => handleUpdateEditingExercise(editingCriterionIdx, exIdx, { content: e.target.value })}
                                rows={hasSubQuestions ? 2 : 3}
                                className="w-full p-3 bg-white border border-slate-300 rounded-xl text-xs font-normal focus:outline-none focus:ring-2 focus:ring-purple-400"
                                placeholder={hasSubQuestions ? 'Présentez la situation ou les données du problème...' : 'Formulez la question claire pour l\'élève...'}
                              />
                            </div>

                            {/* ═══════════════════════════════════════════════════════════
                                CAS A : GESTION DES SOUS-QUESTIONS 1), 2), 3)...
                                Avec configuration du sous-aspect sous chaque sous-question
                                ═══════════════════════════════════════════════════════════ */}
                            {hasSubQuestions && (
                              <div className="bg-indigo-50/40 border-2 border-indigo-200 rounded-2xl p-4 space-y-4">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-2">
                                    <span className="text-sm">🔢</span>
                                    <h5 className="font-black text-xs text-indigo-950 uppercase tracking-wide">
                                      Sous-questions de cette tâche ({ex.subQuestions?.length || 0}) :
                                    </h5>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => handleAddSubQuestionToExercise(editingCriterionIdx, exIdx)}
                                    className="flex items-center gap-1 px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-xs shadow-xs transition"
                                  >
                                    <Plus size={14} /> Ajouter une sous-question (ex: {(ex.subQuestions?.length || 0) + 1})
                                  </button>
                                </div>

                                <div className="space-y-4">
                                  {(ex.subQuestions || []).map((sub, subIdx) => {
                                    const subRoman = sub.strandIndex || romanNumerals[subIdx % romanNumerals.length];

                                    return (
                                      <div
                                        key={sub.id || subIdx}
                                        className="bg-white rounded-xl p-4 border border-indigo-200 shadow-2xs space-y-3"
                                      >
                                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                                          <div className="flex items-center gap-2">
                                            <input
                                              type="text"
                                              value={sub.label}
                                              onChange={e => handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, { label: e.target.value })}
                                              className="w-12 text-center p-1 bg-purple-50 border border-purple-200 rounded font-black text-xs text-purple-900"
                                              placeholder="1)"
                                            />
                                            <span className="font-bold text-xs text-slate-700">Sous-question {subIdx + 1}</span>
                                          </div>

                                          <div className="flex items-center gap-2">
                                            {/* Type de la sous-question */}
                                            <select
                                              value={sub.type || 'open'}
                                              disabled={adaptingSubKey === `${editingCriterionIdx}_${exIdx}_${subIdx}`}
                                              onChange={e => {
                                                const val = e.target.value as ExerciseQuestionNature;
                                                const isEnSub = isEnglishSubject(editingEvaluation.subject);
                                                const subUpdates: Partial<AssessmentSubQuestion> = { type: val };
                                                if (val === 'multiple_choice') {
                                                  const opts = ensureFourQcmOptions(sub.options, ex.options, isEnSub);
                                                  subUpdates.options = opts;
                                                  subUpdates.correctAnswer = sub.correctAnswer && opts.includes(sub.correctAnswer) ? sub.correctAnswer : opts[0];
                                                } else if (val === 'true_false') {
                                                  subUpdates.correctAnswer = sub.correctAnswer || (isEnSub ? 'True' : 'Vrai');
                                                } else if (val === 'labeling') {
                                                  subUpdates.legendPrompts = getNormalizedLegendPrompts(sub, isEnSub);
                                                } else if (val === 'fill_blanks') {
                                                  subUpdates.wordBank = getNormalizedWordBank(sub.wordBank || ex.wordBank, sub.content);
                                                }
                                                handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, subUpdates);
                                                if (
                                                  val === 'multiple_choice' ||
                                                  val === 'true_false' ||
                                                  val === 'fill_blanks'
                                                ) {
                                                  handleAutoGenerateSubProposals(
                                                    editingCriterionIdx,
                                                    exIdx,
                                                    subIdx,
                                                    ex,
                                                    sub,
                                                    val
                                                  );
                                                }
                                              }}
                                              className="p-1 bg-slate-50 border border-slate-200 rounded text-[11px] font-semibold text-slate-700 disabled:opacity-60"
                                            >
                                              <option value="open">📝 Rédaction</option>
                                              <option value="multiple_choice">☑️ QCM (4 choix)</option>
                                              <option value="true_false">⚖️ Vrai/Faux</option>
                                              <option value="fill_blanks">🔤 Étiquettes à glisser</option>
                                              <option value="drawing">✏️ Dessin / Croquis</option>
                                              <option value="labeling">🏷️ Légendes</option>
                                            </select>
                                            {adaptingSubKey === `${editingCriterionIdx}_${exIdx}_${subIdx}` && (
                                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-purple-700">
                                                <Loader2 size={11} className="animate-spin" />
                                                <span>Propositions IA...</span>
                                              </span>
                                            )}

                                            <button
                                              type="button"
                                              onClick={() => handleDeleteSubQuestion(editingCriterionIdx, exIdx, subIdx)}
                                              className="text-slate-400 hover:text-rose-600 p-1"
                                              title="Supprimer cette sous-question"
                                            >
                                              <Trash2 size={14} />
                                            </button>
                                          </div>
                                        </div>

                                        {/* 🔴 SÉLECTION DU SOUS-ASPECT CONVENABLE POUR CETTE SOUS-QUESTION */}
                                        <div className="bg-red-50/80 border border-red-200 rounded-xl p-2.5 space-y-1.5">
                                          <label className="text-[10px] font-black text-red-700 uppercase flex items-center gap-1">
                                            <span>●</span> Sous-aspect évalué pour cette sous-question (affiché en rouge) :
                                          </label>
                                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                                            <div>
                                              <select
                                                value={subRoman}
                                                onChange={e => {
                                                  const val = e.target.value;
                                                  const matchedDesc = activeCrit.strands?.find(s => s.toLowerCase().startsWith(`${val}.`))?.replace(/^[ivx]+[\.\)]\s*/i, '') || '';
                                                  handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, {
                                                    strandIndex: val,
                                                    strandText: matchedDesc || sub.strandText || '',
                                                  });
                                                }}
                                                className="w-full p-1.5 bg-white border border-red-300 rounded text-xs font-bold text-red-800"
                                              >
                                                {romanNumerals.map(r => (
                                                  <option key={r} value={r}>
                                                    Sous-aspect ({r})
                                                  </option>
                                                ))}
                                              </select>
                                            </div>
                                            <div className="sm:col-span-3">
                                              <input
                                                type="text"
                                                value={sub.strandText || ''}
                                                onChange={e => handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, { strandText: e.target.value })}
                                                placeholder="Description de la compétence (ex: calculer la surface, appliquer la formule...)"
                                                className="w-full p-1.5 bg-white border border-red-300 rounded text-xs font-medium text-red-900"
                                              />
                                            </div>
                                          </div>
                                        </div>

                                        {/* Énoncé de la sous-question */}
                                        <div>
                                          <input
                                            type="text"
                                            value={sub.content}
                                            onChange={e => handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, { content: e.target.value })}
                                            placeholder={`Consigne de la sous-question ${sub.label}...`}
                                            className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium focus:bg-white focus:border-indigo-400 outline-none"
                                          />
                                        </div>

                                        {/* Si la sous-question est un QCM (4 choix garantis) */}
                                        {sub.type === 'multiple_choice' && (() => {
                                          const isEnSub = isEnglishSubject(editingEvaluation.subject);
                                          const subOpts = ensureFourQcmOptions(sub.options, ex.options, isEnSub);
                                          const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
                                          return (
                                            <div className="p-3 bg-purple-50/60 border border-purple-200 rounded-xl space-y-2">
                                              <div className="flex items-center justify-between">
                                                <label className="text-[10px] font-bold text-purple-900 uppercase">
                                                  Options du QCM (4 choix visibles pour l'élève — cochez la bonne réponse) :
                                                </label>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    const nextOpt = `Proposition ${String.fromCharCode(65 + subOpts.length)}`;
                                                    handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, {
                                                      options: [...subOpts, nextOpt],
                                                    });
                                                  }}
                                                  className="text-[10px] font-bold text-purple-700 hover:text-purple-900"
                                                >
                                                  + Ajouter une option
                                                </button>
                                              </div>

                                              <div className="space-y-1.5">
                                                {subOpts.map((opt, oIdx) => (
                                                  <div key={oIdx} className="flex items-center gap-2">
                                                    <input
                                                      type="radio"
                                                      name={`sub_qcm_${exIdx}_${subIdx}`}
                                                      checked={sub.correctAnswer === opt}
                                                      onChange={() => handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, { options: subOpts, correctAnswer: opt })}
                                                      className="text-purple-600"
                                                      title="Marquer comme bonne réponse"
                                                    />
                                                    <span className="text-[11px] font-black text-purple-700 w-4">{letters[oIdx] || oIdx + 1}.</span>
                                                    <input
                                                      type="text"
                                                      value={opt}
                                                      onChange={e => {
                                                        const next = [...subOpts];
                                                        const old = next[oIdx];
                                                        next[oIdx] = e.target.value;
                                                        const upd: Partial<AssessmentSubQuestion> = { options: next };
                                                        if (sub.correctAnswer === old) upd.correctAnswer = e.target.value;
                                                        handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, upd);
                                                      }}
                                                      className="flex-1 p-1 bg-white border border-slate-300 rounded text-xs"
                                                    />
                                                    {subOpts.length > 4 && (
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          const next = subOpts.filter((_, idx) => idx !== oIdx);
                                                          handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, { options: next });
                                                        }}
                                                        className="text-slate-400 hover:text-rose-600 p-0.5"
                                                      >
                                                        ✕
                                                      </button>
                                                    )}
                                                  </div>
                                                ))}
                                              </div>
                                            </div>
                                          );
                                        })()}

                                        {/* Si la sous-question est de type Légendes */}
                                        {sub.type === 'labeling' && (() => {
                                          const isEnSub = isEnglishSubject(editingEvaluation.subject);
                                          const prompts = getNormalizedLegendPrompts(sub, isEnSub);
                                          return (
                                            <div className="p-3 bg-indigo-50/60 border border-indigo-200 rounded-xl space-y-2">
                                              <div className="flex items-center justify-between">
                                                <label className="text-[10px] font-bold text-indigo-900 uppercase">
                                                  🏷️ Légendes à faire écrire par l'élève ({prompts.length}) :
                                                </label>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, {
                                                      legendPrompts: [...prompts, `Légende ${prompts.length + 1}`],
                                                    });
                                                  }}
                                                  className="text-[10px] font-bold text-indigo-700 hover:text-indigo-900"
                                                >
                                                  + Ajouter une légende
                                                </button>
                                              </div>
                                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                                {prompts.map((lp, lIdx) => (
                                                  <div key={lIdx} className="flex items-center gap-1.5 bg-white p-1 rounded border border-indigo-200">
                                                    <span className="w-5 h-5 rounded bg-indigo-600 text-white text-[10px] font-black flex items-center justify-center flex-shrink-0">
                                                      {lIdx + 1}
                                                    </span>
                                                    <input
                                                      type="text"
                                                      value={lp}
                                                      onChange={e => {
                                                        const next = [...prompts];
                                                        next[lIdx] = e.target.value;
                                                        handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, { legendPrompts: next });
                                                      }}
                                                      className="flex-1 text-xs bg-transparent outline-none"
                                                    />
                                                    {prompts.length > 2 && (
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, {
                                                            legendPrompts: prompts.filter((_, idx) => idx !== lIdx),
                                                          });
                                                        }}
                                                        className="text-slate-400 hover:text-rose-600 text-xs px-1"
                                                      >
                                                        ✕
                                                      </button>
                                                    )}
                                                  </div>
                                                ))}
                                              </div>
                                            </div>
                                          );
                                        })()}

                                        {/* Banque de mots donnés si sous-question fill_blanks */}
                                        {sub.type === 'fill_blanks' && (() => {
                                          const bank = getNormalizedWordBank(sub.wordBank || ex.wordBank, sub.content);
                                          return (
                                            <div className="p-2.5 bg-cyan-50/70 border border-cyan-200 rounded-xl space-y-1.5">
                                              <div className="flex items-center justify-between gap-2">
                                                <span className="text-[10px] font-black text-cyan-950 uppercase">
                                                  🔤 Mots donnés ({bank.length}) :
                                                </span>
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, {
                                                      wordBank: [...bank, `mot ${bank.length + 1}`],
                                                    })
                                                  }
                                                  className="text-[10px] font-black text-cyan-800 bg-white px-2 py-0.5 rounded border border-cyan-200"
                                                >
                                                  + Mot
                                                </button>
                                              </div>
                                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                                                {bank.map((w, wIdx) => (
                                                  <div key={wIdx} className="flex items-center gap-1 bg-white border border-cyan-200 rounded-lg px-2 py-1">
                                                    <input
                                                      type="text"
                                                      value={w}
                                                      onChange={e => {
                                                        const next = [...bank];
                                                        next[wIdx] = e.target.value;
                                                        handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, { wordBank: next });
                                                      }}
                                                      className="flex-1 bg-transparent text-xs font-bold outline-none min-w-0"
                                                    />
                                                    {bank.length > 2 && (
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          handleUpdateSubQuestion(editingCriterionIdx, exIdx, subIdx, {
                                                            wordBank: bank.filter((_, idx) => idx !== wIdx),
                                                          })
                                                        }
                                                        className="text-slate-400 hover:text-rose-600 text-xs"
                                                      >
                                                        ✕
                                                      </button>
                                                    )}
                                                  </div>
                                                ))}
                                              </div>
                                            </div>
                                          );
                                        })()}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* ═══════════════════════════════════════════════════════════
                                CAS B : SOUS-ASPECT UNIQUE (SI PAS DE SOUS-QUESTIONS)
                                ═══════════════════════════════════════════════════════════ */}
                            {!hasSubQuestions && (
                              <div className="bg-red-50/70 border border-red-200 rounded-xl p-3 space-y-2">
                                <div className="flex items-center justify-between">
                                  <label className="text-[11px] font-black text-red-700 uppercase tracking-wide flex items-center gap-1">
                                    <span>●</span> Sous-aspect individuel (précisé en rouge sous la question) :
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => handleAddSubQuestionToExercise(editingCriterionIdx, exIdx)}
                                    className="text-[11px] text-indigo-700 hover:text-indigo-900 font-bold underline"
                                  >
                                    ➕ Diviser en sous-questions 1), 2), 3)...
                                  </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                                  <div>
                                    <select
                                      value={ex.strandIndex || romanNumerals[exIdx % romanNumerals.length]}
                                      onChange={e => {
                                        const val = e.target.value;
                                        const matchedDesc = activeCrit.strands?.find(s => s.toLowerCase().startsWith(`${val}.`))?.replace(/^[ivx]+[\.\)]\s*/i, '') || '';
                                        handleUpdateEditingExercise(editingCriterionIdx, exIdx, {
                                          strandIndex: val,
                                          strandText: matchedDesc || ex.strandText || '',
                                          criterionReference: `Critère ${activeCrit.criterion} : ${val}.`,
                                        });
                                      }}
                                      className="w-full p-2 bg-white border border-red-300 rounded-lg text-xs font-bold text-red-800 focus:outline-none"
                                    >
                                      {romanNumerals.map(r => (
                                        <option key={r} value={r}>
                                          Sous-aspect ({r})
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <div className="sm:col-span-3">
                                    <input
                                      type="text"
                                      value={ex.strandText || ''}
                                      onChange={e => handleUpdateEditingExercise(editingCriterionIdx, exIdx, { strandText: e.target.value })}
                                      placeholder="Description de la compétence évaluée (ex: appliquer les concepts mathématiques...)"
                                      className="w-full p-2 bg-white border border-red-300 rounded-lg text-xs font-medium text-red-900 focus:outline-none"
                                    />
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* ═══════════════════════════════════════════════════════════
                                CAS C : ÉDITION DES PROPOSITIONS DU QCM (4 CHOIX GARANTIS)
                                ═══════════════════════════════════════════════════════════ */}
                            {!hasSubQuestions && qType === 'multiple_choice' && (() => {
                              const isEnSub = isEnglishSubject(editingEvaluation.subject);
                              const qcmOptions = ensureFourQcmOptions(ex.options, undefined, isEnSub);
                              const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
                              return (
                                <div className="p-4 bg-purple-50/70 border-2 border-purple-200 rounded-2xl space-y-3">
                                  <div className="flex items-center justify-between flex-wrap gap-2">
                                    <div>
                                      <label className="text-[11px] font-black text-purple-900 uppercase block">
                                        Propositions du QCM (4 choix garantis pour l'élève) :
                                      </label>
                                      <span className="text-[11px] text-purple-700">
                                        Cochez le bouton radio de la réponse correcte : <strong>{ex.correctAnswer || qcmOptions[0]}</strong>
                                      </span>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextLabel = `Proposition ${String.fromCharCode(65 + qcmOptions.length)}`;
                                        handleUpdateEditingExercise(editingCriterionIdx, exIdx, {
                                          options: [...qcmOptions, nextLabel],
                                        });
                                      }}
                                      className="px-3 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-bold text-xs shadow-xs"
                                    >
                                      + Ajouter une proposition
                                    </button>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {qcmOptions.map((opt, optIdx) => (
                                      <div key={optIdx} className="flex items-center gap-2 bg-white p-2 rounded-xl border border-purple-200">
                                        <input
                                          type="radio"
                                          name={`qcm_correct_${exIdx}`}
                                          checked={ex.correctAnswer === opt}
                                          onChange={() => handleUpdateEditingExercise(editingCriterionIdx, exIdx, { options: qcmOptions, correctAnswer: opt })}
                                          className="text-purple-600 focus:ring-purple-400 w-4 h-4 ml-1"
                                          title="Définir comme bonne réponse"
                                        />
                                        <span className="w-6 h-6 rounded-full bg-purple-100 text-purple-800 font-black text-[11px] flex items-center justify-center flex-shrink-0">
                                          {letters[optIdx] || optIdx + 1}
                                        </span>
                                        <input
                                          type="text"
                                          value={opt}
                                          onChange={e => {
                                            const nextOptions = [...qcmOptions];
                                            const oldVal = nextOptions[optIdx];
                                            nextOptions[optIdx] = e.target.value;
                                            const update: Partial<AssessmentExercise> = { options: nextOptions };
                                            if (ex.correctAnswer === oldVal) {
                                              update.correctAnswer = e.target.value;
                                            }
                                            handleUpdateEditingExercise(editingCriterionIdx, exIdx, update);
                                          }}
                                          className="flex-1 p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium"
                                          placeholder={`Proposition ${letters[optIdx] || optIdx + 1}`}
                                        />
                                        {qcmOptions.length > 4 && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const nextOptions = qcmOptions.filter((_, idx) => idx !== optIdx);
                                              handleUpdateEditingExercise(editingCriterionIdx, exIdx, { options: nextOptions });
                                            }}
                                            className="text-slate-400 hover:text-rose-600 p-1"
                                            title="Supprimer cette proposition"
                                          >
                                            ✕
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              );
                            })()}

                            {/* ═══════════════════════════════════════════════════════════
                                CAS C-BIS : ÉDITION DES EMPLACEMENTS DE LÉGENDES À ÉCRIRE
                                ═══════════════════════════════════════════════════════════ */}
                            {!hasSubQuestions && (qType === 'labeling' || (qType === 'open' && isLabelingExercise(ex))) && (() => {
                              const isEnSub = isEnglishSubject(editingEvaluation.subject);
                              const prompts = getNormalizedLegendPrompts(ex, isEnSub);
                              return (
                                <div className="p-4 bg-indigo-50/70 border-2 border-indigo-200 rounded-2xl space-y-3">
                                  <div className="flex items-center justify-between flex-wrap gap-2">
                                    <div>
                                      <label className="text-[11px] font-black text-indigo-950 uppercase block">
                                        🏷️ Emplacements des légendes à écrire par l'élève ({prompts.length}) :
                                      </label>
                                      <span className="text-[11px] text-indigo-700">
                                        L'élève verra un champ de saisie numéroté pour chacun de ces repères.
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleUpdateEditingExercise(editingCriterionIdx, exIdx, {
                                          legendPrompts: [...prompts, `Légende ${prompts.length + 1}`],
                                        });
                                      }}
                                      className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-xs shadow-xs"
                                    >
                                      + Ajouter une légende
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {prompts.map((lp, lIdx) => (
                                      <div key={lIdx} className="flex items-center gap-2 bg-white p-2 rounded-xl border border-indigo-200">
                                        <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white font-black text-[11px] flex items-center justify-center flex-shrink-0">
                                          {lIdx + 1}
                                        </span>
                                        <input
                                          type="text"
                                          value={lp}
                                          onChange={e => {
                                            const next = [...prompts];
                                            next[lIdx] = e.target.value;
                                            handleUpdateEditingExercise(editingCriterionIdx, exIdx, { legendPrompts: next });
                                          }}
                                          className="flex-1 p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium"
                                          placeholder={`Repère / Légende ${lIdx + 1}`}
                                        />
                                        {prompts.length > 2 && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              handleUpdateEditingExercise(editingCriterionIdx, exIdx, {
                                                legendPrompts: prompts.filter((_, idx) => idx !== lIdx),
                                              });
                                            }}
                                            className="text-slate-400 hover:text-rose-600 p-1"
                                            title="Supprimer cette légende"
                                          >
                                            ✕
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              );
                            })()}

                            {/* CAS C-TER : BANQUE DE MOTS DONNÉS POUR COMPLÉTER LES VIDES */}
                            {!hasSubQuestions && qType === 'fill_blanks' && (() => {
                              const bank = getNormalizedWordBank(ex.wordBank, ex.content);
                              return (
                                <div className="p-4 bg-cyan-50/70 border-2 border-cyan-200 rounded-2xl space-y-3">
                                  <div className="flex items-center justify-between flex-wrap gap-2">
                                    <div>
                                      <label className="text-[11px] font-black text-cyan-950 uppercase block">
                                        🔤 Banque de mots donnés à replacer par l’élève ({bank.length}) :
                                      </label>
                                      <span className="text-[11px] text-cyan-800">
                                        Indiquez les emplacements vides par « ___ » dans la consigne ci-dessus.
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUpdateEditingExercise(editingCriterionIdx, exIdx, {
                                          wordBank: [...bank, `mot ${bank.length + 1}`],
                                        })
                                      }
                                      className="px-3 py-1 bg-cyan-700 hover:bg-cyan-800 text-white rounded-lg font-bold text-xs shadow-xs"
                                    >
                                      + Ajouter un mot
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                    {bank.map((w, wIdx) => (
                                      <div key={wIdx} className="flex items-center gap-1.5 bg-white p-2 rounded-xl border border-cyan-200">
                                        <input
                                          type="text"
                                          value={w}
                                          onChange={e => {
                                            const next = [...bank];
                                            next[wIdx] = e.target.value;
                                            handleUpdateEditingExercise(editingCriterionIdx, exIdx, { wordBank: next });
                                          }}
                                          className="flex-1 bg-transparent text-xs font-bold text-slate-900 outline-none min-w-0"
                                        />
                                        {bank.length > 2 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleUpdateEditingExercise(editingCriterionIdx, exIdx, {
                                                wordBank: bank.filter((_, idx) => idx !== wIdx),
                                              })
                                            }
                                            className="text-slate-400 hover:text-rose-600 text-xs"
                                          >
                                            ✕
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              );
                            })()}

                            {/* Options pour Vrai / Faux */}
                            {!hasSubQuestions && qType === 'true_false' && (
                              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                                  {isEnglishSubject(editingEvaluation.subject) ? 'Expected correct answer:' : 'Bonne réponse attendue :'}
                                </label>
                                <div className="flex gap-4 pt-1">
                                  {(isEnglishSubject(editingEvaluation.subject) ? ['True', 'False'] : ['Vrai', 'Faux']).map(opt => (
                                    <label key={opt} className="flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">
                                      <input
                                        type="radio"
                                        name={`tf_correct_${exIdx}`}
                                        checked={ex.correctAnswer === opt || (opt === 'True' && ex.correctAnswer === 'Vrai') || (opt === 'False' && ex.correctAnswer === 'Faux')}
                                        onChange={() => handleUpdateEditingExercise(editingCriterionIdx, exIdx, { correctAnswer: opt })}
                                        className="text-purple-600 focus:ring-purple-400"
                                      />
                                      <span>{opt}</span>
                                    </label>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* 🖼️ DIAGRAMME / SCHÉMA / CARTE GÉNÉRÉ PAR GEMINI AI OU LIEN GOOGLE DRIVE */}
                            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                              <div className="flex items-center justify-between flex-wrap gap-2">
                                <label className="text-[11px] font-black text-slate-800 uppercase flex items-center gap-1.5">
                                  <ImageIcon size={14} className="text-purple-600" />
                                  Diagramme, Schéma, Carte ou Image (Gemini AI ou Lien Google Drive) :
                                </label>
                                {ex.imageUrl && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateEditingExercise(editingCriterionIdx, exIdx, { imageUrl: '', imageCaption: '' })}
                                    className="text-[10px] font-bold text-rose-600 hover:text-rose-800 px-2 py-0.5 bg-rose-50 rounded border border-rose-200"
                                  >
                                    ✕ Supprimer le visuel
                                  </button>
                                )}
                              </div>

                              {/* OPTION 1 : Générer une Photo / Illustration IA contextuelle avec Nano Banana (en relation directe avec l'exercice) */}
                              <div className="bg-gradient-to-r from-amber-50 via-orange-50 to-purple-50 border-2 border-amber-300 rounded-xl p-3.5 space-y-2.5">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="text-[11px] font-black text-amber-950 flex items-center gap-1.5">
                                    <span>🍌</span>
                                    <span>Option 1 — Générer une Photo / Illustration IA en relation avec cet exercice (Nano Banana) :</span>
                                  </span>
                                  <select
                                    value={nanoVisualStyle}
                                    onChange={e => setNanoVisualStyle(e.target.value as NanoBananaVisualStyle)}
                                    className="px-2.5 py-1 bg-white border border-amber-300 rounded-lg text-[11px] font-bold text-amber-950 outline-none"
                                  >
                                    {NANO_BANANA_VISUAL_STYLES.map(st => (
                                      <option key={st.id} value={st.id}>
                                        {st.badge} — {st.labelFr}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="flex flex-col sm:flex-row gap-2">
                                  <input
                                    type="text"
                                    value={geminiDiagramPromptMap[`${editingCriterionIdx}_${exIdx}`] ?? ''}
                                    onChange={e =>
                                      setGeminiDiagramPromptMap(prev => ({
                                        ...prev,
                                        [`${editingCriterionIdx}_${exIdx}`]: e.target.value,
                                      }))
                                    }
                                    placeholder="Optionnel : précisez la scène souhaitée (ou laissez vide : Nano Banana analyse automatiquement l'énoncé de l'exercice)…"
                                    className="flex-1 p-2 bg-white border border-amber-300 rounded-lg text-xs focus:ring-2 focus:ring-amber-400 outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={isGeneratingDiagramKey === `${editingCriterionIdx}_${exIdx}`}
                                    onClick={async () => {
                                      const key = `${editingCriterionIdx}_${exIdx}`;
                                      setIsGeneratingDiagramKey(key);
                                      try {
                                        const customPrompt = (geminiDiagramPromptMap[key] || '').trim();
                                        const generated = await generateDiagramOrMapWithGeminiAI({
                                          subject: editingEvaluation.subject || '',
                                          grade: editingEvaluation.grade || '',
                                          unitTitle: editingEvaluation.unitTitle || editingEvaluation.title,
                                          exerciseTitle: ex.title,
                                          exerciseContent: ex.content,
                                          customPrompt: customPrompt || undefined,
                                          visualStyle: nanoVisualStyle,
                                        });
                                        if (generated) {
                                          handleUpdateEditingExercise(editingCriterionIdx, exIdx, {
                                            imageUrl: generated.imageUrl,
                                            imageCaption: generated.imageCaption,
                                          });
                                        }
                                      } catch (err) {
                                        console.error(err);
                                      } finally {
                                        setIsGeneratingDiagramKey(null);
                                      }
                                    }}
                                    className="px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white rounded-lg text-xs font-black transition flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-60 whitespace-nowrap"
                                  >
                                    {isGeneratingDiagramKey === `${editingCriterionIdx}_${exIdx}` ? (
                                      <>
                                        <Loader2 size={13} className="animate-spin" />
                                        <span>Génération Nano Banana…</span>
                                      </>
                                    ) : (
                                      <>
                                        <Sparkles size={13} className="text-yellow-200" />
                                        <span>🍌 Générer Photo IA liée à l'exercice</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>

                              {/* OPTION 2 : Insérer par lien Google Drive ou URL directe */}
                              <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                                <span className="text-[11px] font-black text-slate-800 block">
                                  🔗 Option 2 — Insérer une image, carte ou document depuis un lien Google Drive (ou URL) :
                                </span>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <div>
                                    <input
                                      type="text"
                                      value={ex.imageUrl || ''}
                                      onChange={e => {
                                        const rawVal = e.target.value;
                                        const converted = rawVal.includes('drive.google.com')
                                          ? convertGoogleDriveUrl(rawVal)
                                          : rawVal;
                                        handleUpdateEditingExercise(editingCriterionIdx, exIdx, { imageUrl: converted });
                                      }}
                                      placeholder="Collez un lien Google Drive (https://drive.google.com/file/d/...) ou URL"
                                      className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-purple-400 outline-none"
                                    />
                                  </div>
                                  <div>
                                    <input
                                      type="text"
                                      value={ex.imageCaption || ''}
                                      onChange={e => handleUpdateEditingExercise(editingCriterionIdx, exIdx, { imageCaption: e.target.value })}
                                      placeholder="Légende de la carte / figure / image (Titre, Source, Échelle…)"
                                      className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-purple-400 outline-none"
                                    />
                                  </div>
                                </div>
                                <p className="text-[10px] text-slate-500">
                                  💡 Astuce Google Drive : partagez votre image/carte sur Drive (« Tous les utilisateurs disposant du lien ») et collez le lien ici — il est converti automatiquement pour l'affichage élève et l'impression A4.
                                </p>
                              </div>

                              {/* Boutons d'insertion rapide d'oeuvres d'art célèbres */}
                              <div className="pt-1">
                                <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                  Galerie de vraies photographies d'œuvres d'art célèbres (1 clic) :
                                </span>
                                <div className="flex gap-1.5 flex-wrap">
                                  {FAMOUS_ARTWORKS.map(art => (
                                    <button
                                      key={art.id}
                                      type="button"
                                      onClick={() => handleUpdateEditingExercise(editingCriterionIdx, exIdx, {
                                        imageUrl: getSafeArtworkImageUrl(art.url),
                                        imageCaption: art.caption
                                      })}
                                      className="px-2 py-1 bg-white hover:bg-purple-100 border border-slate-200 rounded text-[10px] font-semibold text-slate-700 transition flex items-center gap-1 shadow-2xs"
                                      title={`${art.name} (${art.artist}, ${art.year})`}
                                    >
                                      <span>🖼️</span>
                                      <span>{art.name}</span>
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {/* Boutons d'insertion intelligente et sur-mesure de figures & courbes */}
                              <div className="pt-2 space-y-2">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="text-[10px] font-black text-indigo-950 uppercase">
                                    Figures, Courbes & Schémas sur-mesure (100% compatibles) :
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const detected = detectAndAttachEducationalDiagram(
                                        editingEvaluation.subject || '',
                                        editingEvaluation.title || '',
                                        ex.title,
                                        stripHtmlTags(ex.content)
                                      );
                                      if (detected) {
                                        handleUpdateEditingExercise(editingCriterionIdx, exIdx, {
                                          imageUrl: detected.imageUrl,
                                          imageCaption: detected.imageCaption
                                        });
                                      } else {
                                        alert("💡 Cet exercice ne nécessite pas de figure géométrique ou de schéma visuel (résolution algébrique ou textuelle directe).");
                                      }
                                    }}
                                    className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-bold transition flex items-center gap-1 shadow-2xs"
                                    title="Analyser l'énoncé et générer une figure rigoureusement compatible avec les lettres et valeurs"
                                  >
                                    <Sparkles size={11} className="text-yellow-300" />
                                    <span>Adapter automatiquement à cet énoncé</span>
                                  </button>
                                </div>

                                {/* Générateurs dynamiques */}
                                <div className="flex gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const res = generateDynamicFunctionCurve({});
                                      handleUpdateEditingExercise(editingCriterionIdx, exIdx, { imageUrl: res.imageUrl, imageCaption: res.imageCaption });
                                    }}
                                    className="px-2 py-1 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded text-[10px] font-bold text-purple-900 transition flex items-center gap-1"
                                    title="Repère orthonormé avec droite affine graduée"
                                  >
                                    <span>📈</span>
                                    <span>Courbe & Repère (O, I, J)</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      const res = generateDynamicRightTriangle({ points: ['A', 'B', 'C'], rightAngleAt: 'B' });
                                      handleUpdateEditingExercise(editingCriterionIdx, exIdx, { imageUrl: res.imageUrl, imageCaption: res.imageCaption });
                                    }}
                                    className="px-2 py-1 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded text-[10px] font-bold text-blue-900 transition flex items-center gap-1"
                                    title="Triangle rectangle avec angle droit et hypoténuse"
                                  >
                                    <span>📐</span>
                                    <span>Triangle rectangle</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      const res = generateDynamicSolid('cylindre');
                                      handleUpdateEditingExercise(editingCriterionIdx, exIdx, { imageUrl: res.imageUrl, imageCaption: res.imageCaption });
                                    }}
                                    className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded text-[10px] font-bold text-emerald-900 transition flex items-center gap-1"
                                    title="Cylindre de révolution avec rayon et hauteur"
                                  >
                                    <span>🥫</span>
                                    <span>Cylindre (R, h)</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      const res = generateDynamicSolid('cone');
                                      handleUpdateEditingExercise(editingCriterionIdx, exIdx, { imageUrl: res.imageUrl, imageCaption: res.imageCaption });
                                    }}
                                    className="px-2 py-1 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded text-[10px] font-bold text-amber-900 transition flex items-center gap-1"
                                    title="Cône de révolution avec sommet S, rayon R et hauteur h"
                                  >
                                    <span>🍦</span>
                                    <span>Cône (S, R, h)</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      const res = generateDynamicSolid('cube');
                                      handleUpdateEditingExercise(editingCriterionIdx, exIdx, { imageUrl: res.imageUrl, imageCaption: res.imageCaption });
                                    }}
                                    className="px-2 py-1 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded text-[10px] font-bold text-slate-800 transition flex items-center gap-1"
                                    title="Cube en perspective cavalière"
                                  >
                                    <span>📦</span>
                                    <span>Cube (arête c)</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      const res = generateDynamicPlantCell();
                                      handleUpdateEditingExercise(editingCriterionIdx, exIdx, { imageUrl: res.imageUrl, imageCaption: res.imageCaption });
                                    }}
                                    className="px-2 py-1 bg-green-50 hover:bg-green-100 border border-green-200 rounded text-[10px] font-bold text-green-900 transition flex items-center gap-1"
                                    title="Cellule végétale avec paroi pectocellulosique rectangulaire et chloroplastes"
                                  >
                                    <span>🌿</span>
                                    <span>Cellule végétale</span>
                                  </button>
                                </div>
                              </div>

                              {/* Catalogue classique de schémas scientifiques normalisés */}
                              <div className="pt-1 border-t border-slate-200">
                                <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                  Catalogue de schémas normalisés & diagrammes scientifiques :
                                </span>
                                <div className="flex gap-1.5 flex-wrap">
                                  {EDUCATIONAL_DIAGRAMS.map(diag => (
                                    <button
                                      key={diag.id}
                                      type="button"
                                      onClick={() => handleUpdateEditingExercise(editingCriterionIdx, exIdx, { imageUrl: diag.svgDataUri, imageCaption: diag.caption })}
                                      className="px-2 py-1 bg-white hover:bg-slate-100 border border-slate-200 rounded text-[10px] font-medium text-slate-700 transition flex items-center gap-1 shadow-2xs"
                                      title={diag.description}
                                    >
                                      <span>🔬</span>
                                      <span>{diag.title}</span>
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {/* Aperçu de l'image / Photo Google Drive (Format 4:3 très clair et bien visible) */}
                              {ex.imageUrl && (() => {
                                const resolved = resolveArtworkOrImage(ex.imageUrl, ex.imageCaption);
                                const previewSrc = resolved?.imageUrl || convertGoogleDriveUrl(ex.imageUrl) || ex.imageUrl;
                                return (
                                  <div className="p-3 bg-white rounded-2xl border-2 border-slate-200 text-center max-w-md mx-auto shadow-sm">
                                    <div className="w-full aspect-[4/3] bg-slate-50 rounded-xl border border-slate-200 p-2 flex items-center justify-center overflow-hidden">
                                      <img
                                        src={previewSrc}
                                        alt={ex.imageCaption || 'Aperçu Photo Google Drive 4:3'}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-contain rounded-lg"
                                      />
                                    </div>
                                    {ex.imageCaption && (
                                      <p className="text-xs text-slate-700 italic mt-2 font-bold">🖼️ {ex.imageCaption}</p>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>

                            {/* 🧪 ACTIVITÉS INTERACTIVES ÉLÈVE (TABLEAU À REMPLIR, ÉTIQUETTES À DÉPLACER, LABO VIRTUEL) */}
                            <InteractiveExerciseWidgets
                              module={ex.interactiveModule}
                              subject={editingEvaluation.subject || ''}
                              isTeacherEditMode={true}
                              onUpdateModule={newMod =>
                                handleUpdateEditingExercise(editingCriterionIdx, exIdx, {
                                  interactiveModule: newMod,
                                })
                              }
                              onGenerateTableWithAI={() =>
                                handleAutoGenerateExerciseTable(editingCriterionIdx, exIdx, ex)
                              }
                              isGeneratingTable={generatingTableKey === `${editingCriterionIdx}_${exIdx}`}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Footer de sauvegarde */}
              <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Les modifications seront immédiatement visibles par les élèves lors de la passation et sur les fiches d'impression A4.
                </span>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setEditingEvaluation(null)}
                    className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold rounded-xl transition"
                  >
                    Annuler
                  </button>
                  <button
                    onClick={handleSaveEditedEvaluation}
                    disabled={isSavingEvalChanges}
                    className="px-6 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl shadow transition disabled:opacity-60"
                  >
                    {isSavingEvalChanges ? 'Enregistrement…' : 'Enregistrer les modifications'}
                  </button>
                </div>
              </div>

            </div>
          </div>
        )}

        {/* ═════════════════════════════════════════════════════════════════
            MODALE : CODE D'ACCÈS UNIQUE DE LA CLASSE & MATRICULES PAR ÉLÈVE
            ═════════════════════════════════════════════════════════════════ */}
        {managingCodesEval && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-fadeIn my-auto border border-purple-200">
              
              {/* Header */}
              <div className="bg-gradient-to-r from-purple-800 via-indigo-800 to-violet-900 p-5 text-white flex items-center justify-between gap-4 flex-shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center">
                    <Key size={22} className="text-yellow-300" />
                  </div>
                  <div>
                    <h3 className="text-base font-black tracking-tight">
                      Code d'Accès Unique de la Classe & Matricules des Élèves
                    </h3>
                    <p className="text-xs text-purple-200">
                      {managingCodesEval.title} ({managingCodesEval.subject} · {managingCodesEval.grade})
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleSaveAllStudentMatricules()}
                    disabled={isSavingCodes}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-white rounded-xl text-xs font-black shadow transition disabled:opacity-60"
                    title="Enregistrer les noms et matricules modifiés"
                  >
                    <Check size={14} /> {isSavingCodes ? 'Enregistrement…' : 'Enregistrer les matricules'}
                  </button>
                  <button
                    onClick={() => setShowPrintCodesModal(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-yellow-400 hover:bg-yellow-300 text-yellow-950 rounded-xl text-xs font-black shadow transition"
                    title="Imprimer les fiches avec le code unique de la classe et le matricule de chaque élève"
                  >
                    <Printer size={14} /> Imprimer fiches A4
                  </button>
                  <button
                    onClick={() => setManagingCodesEval(null)}
                    className="p-1.5 text-white/70 hover:text-white rounded-xl hover:bg-white/10 transition"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              {/* Contenu */}
              <div className="p-6 space-y-5 overflow-y-auto flex-1">
                {/* ── BANNIÈRE : UN SEUL CODE D'ACCÈS UNIQUE + LIEN POUR CLASSROOM / TABLETTES / ORDINATEURS ── */}
                <div className="bg-gradient-to-r from-purple-50 via-indigo-50 to-violet-50 border-2 border-purple-300 rounded-2xl p-4 space-y-3 shadow-xs">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-purple-800 bg-purple-100 px-2.5 py-0.5 rounded-full">
                        🔑 Un seul Code d'Accès Unique pour tous les élèves de la classe
                      </span>
                      <div className="flex items-center gap-3 pt-1">
                        <span className="text-2xl font-mono font-black text-purple-950 bg-white px-4 py-1.5 rounded-xl border-2 border-purple-400 tracking-wider shadow-2xs">
                          {managingCodesEval.accessCode}
                        </span>
                        <button
                          onClick={() => handleCopyCode(managingCodesEval.accessCode)}
                          className="flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-purple-100 text-purple-800 border border-purple-300 rounded-xl text-xs font-bold transition shadow-2xs"
                        >
                          {copiedCode === managingCodesEval.accessCode ? <Check size={14} className="text-green-600" /> : <Copy size={14} />}
                          <span>{copiedCode === managingCodesEval.accessCode ? 'Code copié !' : 'Copier le Code'}</span>
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-600 pt-1">
                        Publiez ce <strong>Code Unique</strong> (ou le lien direct ci-dessous) sur <strong>Google Classroom</strong> ou collez-le dans les <strong>tablettes / ordinateurs</strong> des élèves.
                      </p>
                    </div>

                    <div className="flex flex-col gap-2 min-w-[260px]">
                      <button
                        onClick={() => handleCopyStudentLink(managingCodesEval.accessCode)}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black shadow transition"
                      >
                        {copiedCode === `link_${managingCodesEval.accessCode}` ? <Check size={15} /> : <ExternalLink size={15} />}
                        <span>
                          {copiedCode === `link_${managingCodesEval.accessCode}`
                            ? '✔ Lien copié (prêt à coller) !'
                            : '📋 Copier le Lien (Tablettes / PC / Classroom)'}
                        </span>
                      </button>

                      <button
                        onClick={() => handleCopyClassroomPost(managingCodesEval)}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs transition"
                      >
                        {copiedCode === `classroom_${managingCodesEval.accessCode}` ? <Check size={15} /> : <Copy size={15} />}
                        <span>
                          {copiedCode === `classroom_${managingCodesEval.accessCode}`
                            ? '✔ Message Classroom copié !'
                            : '📢 Copier l\'annonce pour Google Classroom'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="bg-white/90 border border-purple-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 font-semibold flex-shrink-0">Lien direct élève :</span>
                    <code className="font-mono text-purple-900 font-bold truncate flex-1">
                      {`${window.location.origin}?mode=student&code=${encodeURIComponent(managingCodesEval.accessCode)}`}
                    </code>
                  </div>
                </div>

                {/* Cartes statistiques */}
                {(() => {
                  const codes = managingCodesEval.studentAccessCodes || [];
                  const total = codes.length;
                  const used = codes.filter(c => c.isUsed).length;
                  const available = codes.filter(c => !c.isUsed).length;
                  const retakes = codes.filter(c => c.isUsed && c.allowedRetake).length;

                  return (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="bg-purple-50 border border-purple-200 rounded-2xl p-3">
                        <span className="text-[10px] font-bold text-purple-700 uppercase block">Total Matricules</span>
                        <span className="text-xl font-black text-purple-950">{total}</span>
                        <span className="text-[10px] text-purple-600 block mt-0.5">élèves autorisés</span>
                      </div>
                      <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3">
                        <span className="text-[10px] font-bold text-emerald-700 uppercase block">Disponibles</span>
                        <span className="text-xl font-black text-emerald-950">{available}</span>
                        <span className="text-[10px] text-emerald-600 block mt-0.5">prêts pour passation</span>
                      </div>
                      <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3">
                        <span className="text-[10px] font-bold text-rose-700 uppercase block">Ont composé (Verrouillés)</span>
                        <span className="text-xl font-black text-rose-950">{used - retakes}</span>
                        <span className="text-[10px] text-rose-600 block mt-0.5">2e essai bloqué</span>
                      </div>
                      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3">
                        <span className="text-[10px] font-bold text-amber-700 uppercase block">2e Essai Réautorisé</span>
                        <span className="text-xl font-black text-amber-950">{retakes}</span>
                        <span className="text-[10px] text-amber-600 block mt-0.5">accès réouvert par vous</span>
                      </div>
                    </div>
                  );
                })()}

                {/* Explication règles */}
                <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-3.5 text-xs text-amber-950 flex items-start gap-2.5">
                  <ShieldCheck size={18} className="text-amber-700 flex-shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold text-amber-900">
                      Contrôle d'accès par Matricule Élève (défini par l'enseignant) :
                    </p>
                    <p className="text-[11px] leading-relaxed text-amber-900">
                      Tous les élèves utilisent le <strong>même Code d'Accès Unique ({managingCodesEval.accessCode})</strong> ou le même lien, mais <strong>chaque élève doit obligatoirement écrire son Matricule exact</strong> configuré ci-dessous pour avoir accès à l'évaluation. Si le matricule écrit est incorrect, l'accès est bloqué.
                    </p>
                  </div>
                </div>

                {/* Barre d'outils d'ajout & synchronisation des matricules élèves */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                        Définir les élèves et leurs Matricules d'accès
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Ajoutez vos élèves et saisissez le matricule de chaque élève directement dans le tableau ci-dessous
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        onClick={handleSyncCodesWithClassRoster}
                        disabled={isSavingCodes}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition shadow-xs"
                        title="Importer la liste des élèves et matricules enregistrés pour cette classe"
                      >
                        <Users size={13} />
                        <span>🎓 Charger les élèves de {managingCodesEval.grade}</span>
                      </button>
                      <button
                        onClick={() => handleGenerateBatchCodes(5)}
                        disabled={isSavingCodes}
                        className="px-2.5 py-1 bg-white hover:bg-purple-50 text-purple-700 border border-purple-200 rounded-lg text-xs font-bold transition"
                      >
                        +5 élèves
                      </button>
                      <button
                        onClick={() => handleGenerateBatchCodes(10)}
                        disabled={isSavingCodes}
                        className="px-2.5 py-1 bg-white hover:bg-purple-50 text-purple-700 border border-purple-200 rounded-lg text-xs font-bold transition"
                      >
                        +10 élèves
                      </button>
                      <button
                        onClick={handleCopyAllCodes}
                        className="flex items-center gap-1 px-3 py-1 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-bold transition"
                        title="Copier le code unique, le lien et la liste des matricules"
                      >
                        <Copy size={13} /> Copier la liste
                      </button>
                    </div>
                  </div>

                  {/* Formulaire d'ajout d'un élève + son Matricule */}
                  <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row items-center gap-2">
                    <input
                      type="text"
                      value={newCustomStudentName}
                      onChange={e => setNewCustomStudentName(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') handleAddCustomCode(); }}
                      placeholder="Nom et Prénom de l'élève (ex: Yasmine Mansouri)"
                      className="w-full sm:flex-1 px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-purple-400 outline-none"
                    />
                    <input
                      type="text"
                      value={newCustomStudentNumber}
                      onChange={e => setNewCustomStudentNumber(e.target.value.toUpperCase())}
                      onKeyDown={e => { if (e.key === 'Enter') handleAddCustomCode(); }}
                      placeholder="Matricule obligatoire de l'élève (ex: PEI1-001)"
                      className="w-full sm:w-64 px-3 py-2 bg-white border-2 border-indigo-300 rounded-xl text-xs font-mono font-bold text-indigo-950 focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                    <button
                      onClick={handleAddCustomCode}
                      disabled={isSavingCodes}
                      className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition shadow-xs whitespace-nowrap flex items-center justify-center gap-1"
                    >
                      <Plus size={14} /> Ajouter élève & matricule
                    </button>
                  </div>
                </div>

                {/* Tableau interactif des élèves et de leurs Matricules */}
                {(!managingCodesEval.studentAccessCodes || managingCodesEval.studentAccessCodes.length === 0) ? (
                  <div className="p-8 text-center bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200 space-y-3">
                    <Users size={36} className="mx-auto text-slate-300" />
                    <div>
                      <p className="font-bold text-slate-700 text-sm">Aucun matricule d'élève configuré</p>
                      <p className="text-xs text-slate-400 mt-1">
                        Ajoutez vos élèves et définissez le matricule de chaque élève pour lui donner accès à l'évaluation.
                      </p>
                    </div>
                    <button
                      onClick={() => handleGenerateBatchCodes(25)}
                      className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl shadow transition"
                    >
                      ⚡ Préparer 25 matricules pour la classe
                    </button>
                  </div>
                ) : (
                  (() => {
                    const indexedCodes = managingCodesEval.studentAccessCodes.map((codeObj, idx) => ({
                      codeObj,
                      idx,
                      section: resolveCodeSection(codeObj),
                    }));
                    const fillesItems = indexedCodes.filter(x => x.section === 'filles');
                    const garconsItems = indexedCodes.filter(x => x.section === 'garcons');
                    const unassignedItems = indexedCodes.filter(x => x.section === '');
                    const hasSections = fillesItems.length > 0 || garconsItems.length > 0;

                    const filteredItems = indexedCodes.filter(x => {
                      if (codesSectionFilter === 'filles') return x.section === 'filles';
                      if (codesSectionFilter === 'garcons') return x.section === 'garcons';
                      if (codesSectionFilter === 'unassigned') return x.section === '';
                      return true;
                    });

                    const renderCodeRow = (
                      codeObj: IndividualAccessCode,
                      idx: number,
                      displayNum: number,
                      sec: StudentSection | ''
                    ) => {
                      const isUsed = Boolean(codeObj.isUsed);
                      const isRetakeAllowed = Boolean(codeObj.allowedRetake);
                      const gradeDigit = (managingCodesEval.grade || '').replace(/[^1-5]/g, '') || '1';
                      const fallbackMat = `PEI${gradeDigit}-${String(idx + 1).padStart(3, '0')}`;

                      return (
                        <tr key={`stu_row_${idx}`} className="hover:bg-slate-50/80 transition">
                          <td className="px-3 py-2.5 text-center font-mono text-slate-400 text-[11px]">
                            {displayNum}
                          </td>

                          <td className="px-4 py-2">
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={codeObj.studentName || ''}
                                onChange={e => handleUpdateStudentRowField(idx, 'studentName', e.target.value)}
                                onBlur={() => handleSaveAllStudentMatricules()}
                                placeholder={`Nom de l'élève ${idx + 1}`}
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 focus:border-purple-500 rounded-lg text-xs font-bold text-slate-800 outline-none transition"
                              />
                              {hasSections && sec && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase flex-shrink-0 ${
                                    sec === 'filles'
                                      ? 'bg-rose-100 text-rose-700'
                                      : 'bg-sky-100 text-sky-700'
                                  }`}
                                >
                                  {sec === 'filles' ? 'Fille' : 'Garçon'}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-4 py-2">
                            <div className="flex items-center gap-1.5">
                              <span className="text-indigo-600 text-xs">🔒</span>
                              <input
                                type="text"
                                value={codeObj.studentNumber ?? fallbackMat}
                                onChange={e => handleUpdateStudentRowField(idx, 'studentNumber', e.target.value.toUpperCase())}
                                onBlur={() => handleSaveAllStudentMatricules()}
                                placeholder={fallbackMat}
                                className="w-40 px-2.5 py-1.5 bg-indigo-50/70 border-2 border-indigo-200 focus:border-indigo-600 rounded-lg text-xs font-mono font-black text-indigo-950 uppercase outline-none transition"
                              />
                              <button
                                type="button"
                                onClick={() => handleCopyCode(codeObj.studentNumber || fallbackMat)}
                                className="p-1 text-slate-400 hover:text-indigo-700 rounded transition"
                                title="Copier ce matricule"
                              >
                                {copiedCode === (codeObj.studentNumber || fallbackMat) ? (
                                  <Check size={13} className="text-green-600" />
                                ) : (
                                  <Copy size={13} />
                                )}
                              </button>
                            </div>
                          </td>

                          <td className="px-4 py-2.5">
                            {isUsed && !isRetakeAllowed && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                                <Lock size={11} className="text-rose-600" />
                                <span>A composé (2e essai bloqué)</span>
                              </span>
                            )}
                            {isUsed && isRetakeAllowed && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                <Unlock size={11} className="text-amber-700" />
                                <span>Accès réouvert (2e essai autorisé)</span>
                              </span>
                            )}
                            {!isUsed && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                <CheckCircle size={11} className="text-emerald-600" />
                                <span>Autorisé (Prêt à composer)</span>
                              </span>
                            )}
                            {codeObj.usedAt && (
                              <span className="block text-[9px] text-slate-400 mt-0.5">
                                {new Date(codeObj.usedAt).toLocaleString('fr-FR')}
                              </span>
                            )}
                          </td>

                          <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                            {/* Bouton de déblocage / réouverture du matricule pour un deuxième essai */}
                            {isUsed && (
                              <button
                                onClick={() => handleToggleCodeRetake(idx)}
                                className={`px-3 py-1 rounded-lg text-xs font-bold transition shadow-2xs ${
                                  isRetakeAllowed
                                    ? 'bg-rose-100 hover:bg-rose-200 text-rose-800 border border-rose-300'
                                    : 'bg-amber-400 hover:bg-amber-300 text-amber-950 font-black'
                                }`}
                                title={isRetakeAllowed ? "Reverrouiller l'accès" : "Autoriser l'élève à repasser l'épreuve avec son matricule"}
                              >
                                {isRetakeAllowed ? '🔒 Reverrouiller' : '🔓 Réouvrir l\'accès (2e essai)'}
                              </button>
                            )}

                            {/* Réinitialiser l'accès à neuf */}
                            {isUsed && (
                              <button
                                onClick={() => handleResetCodeUsage(idx)}
                                className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition"
                                title="Réinitialiser l'accès de ce matricule"
                              >
                                <RefreshCw size={13} />
                              </button>
                            )}

                            {/* Supprimer */}
                            <button
                              onClick={() => handleDeleteCode(idx)}
                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                              title="Supprimer cet élève / matricule"
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      );
                    };

                    const groups = [
                      {
                        key: 'filles',
                        title: 'Section Filles',
                        rowCls: 'bg-rose-50 border-y border-rose-200 text-rose-900',
                        badgeCls: 'bg-rose-600 text-white',
                        items: fillesItems,
                      },
                      {
                        key: 'garcons',
                        title: 'Section Garçons',
                        rowCls: 'bg-sky-50 border-y border-sky-200 text-sky-900',
                        badgeCls: 'bg-sky-600 text-white',
                        items: garconsItems,
                      },
                      {
                        key: 'unassigned',
                        title: 'Section non assignée',
                        rowCls: 'bg-slate-100 border-y border-slate-200 text-slate-700',
                        badgeCls: 'bg-slate-600 text-white',
                        items: unassignedItems,
                      },
                    ].filter(g => g.items.length > 0);

                    return (
                      <div className="space-y-2.5">
                        {hasSections && (
                          <div className="flex items-center gap-1.5 flex-wrap bg-white border border-slate-200 rounded-xl px-3 py-2">
                            <span className="text-[11px] font-bold text-slate-500 mr-1">Filtrer par section :</span>
                            <button
                              type="button"
                              onClick={() => setCodesSectionFilter('all')}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                codesSectionFilter === 'all'
                                  ? 'bg-slate-800 border-slate-800 text-white'
                                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              Toutes ({indexedCodes.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setCodesSectionFilter('filles')}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                codesSectionFilter === 'filles'
                                  ? 'bg-rose-600 border-rose-600 text-white'
                                  : 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100'
                              }`}
                            >
                              Section Filles ({fillesItems.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setCodesSectionFilter('garcons')}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                codesSectionFilter === 'garcons'
                                  ? 'bg-sky-600 border-sky-600 text-white'
                                  : 'bg-sky-50 border-sky-200 text-sky-800 hover:bg-sky-100'
                              }`}
                            >
                              Section Garçons ({garconsItems.length})
                            </button>
                            {unassignedItems.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setCodesSectionFilter('unassigned')}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                  codesSectionFilter === 'unassigned'
                                    ? 'bg-amber-600 border-amber-600 text-white'
                                    : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                                }`}
                              >
                                Non assignés ({unassignedItems.length})
                              </button>
                            )}
                          </div>
                        )}

                        <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
                          <table className="w-full text-xs text-left">
                            <thead className="bg-slate-100 text-slate-700 uppercase text-[10px] font-bold border-b border-slate-200">
                              <tr>
                                <th className="px-3 py-2.5 w-12 text-center">N°</th>
                                <th className="px-4 py-2.5">Nom et Prénom de l'élève</th>
                                <th className="px-4 py-2.5">Matricule d'Accès de l'élève (Obligatoire)</th>
                                <th className="px-4 py-2.5">Statut d'accès</th>
                                <th className="px-4 py-2.5 text-right">Actions de l'enseignant</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {hasSections && codesSectionFilter === 'all'
                                ? groups.map(group => (
                                    <React.Fragment key={group.key}>
                                      <tr className={group.rowCls}>
                                        <td colSpan={5} className="px-4 py-2 text-[11px] font-black uppercase tracking-wide">
                                          <div className="flex items-center gap-2">
                                            <span>{group.title}</span>
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${group.badgeCls}`}>
                                              {group.items.length} élève{group.items.length > 1 ? 's' : ''}
                                            </span>
                                          </div>
                                        </td>
                                      </tr>
                                      {group.items.map((item, i) => renderCodeRow(item.codeObj, item.idx, i + 1, item.section))}
                                    </React.Fragment>
                                  ))
                                : filteredItems.map((item, i) => renderCodeRow(item.codeObj, item.idx, i + 1, item.section))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>

              {/* Footer */}
              <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 flex-shrink-0">
                <span className="text-xs text-slate-600">
                  Code d'Accès Unique de la classe : <strong className="font-mono text-purple-900">{managingCodesEval.accessCode}</strong> · {managingCodesEval.studentAccessCodes?.length || 0} matricule(s) élève(s) configuré(s).
                </span>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleSaveAllStudentMatricules()}
                    disabled={isSavingCodes}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow transition disabled:opacity-60"
                  >
                    {isSavingCodes ? 'Enregistrement…' : '💾 Enregistrer les matricules'}
                  </button>
                  <button
                    onClick={() => setManagingCodesEval(null)}
                    className="px-5 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl shadow transition"
                  >
                    Fermer
                  </button>
                </div>
              </div>

            </div>
          </div>
        )}

        {/* ═════════════════════════════════════════════════════════════════
            MODALE D'IMPRESSION A4 DES FICHES / COUPONS DE MATRICULES ÉLÈVES
            ═════════════════════════════════════════════════════════════════ */}
        {showPrintCodesModal && managingCodesEval && (
          <div className="print-modal-container fixed inset-0 z-[90] bg-slate-900/80 backdrop-blur-sm overflow-y-auto flex flex-col items-center p-0 sm:p-4">
            {/* Barre d'action */}
            <div className="no-print sticky top-0 z-50 w-full max-w-4xl bg-white border-b border-slate-200 px-6 py-3 shadow-md flex items-center justify-between rounded-t-none sm:rounded-t-2xl">
              <div>
                <h3 className="font-bold text-slate-800 text-sm">
                  Fiches d'Accès Élèves (Code Unique Classe + Matricule Personnel) — Format A4
                </h3>
                <p className="text-xs text-slate-500">
                  Code Unique de la classe : <strong>{managingCodesEval.accessCode}</strong> · {managingCodesEval.studentAccessCodes?.length || 0} coupons élèves avec matricule personnel
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl shadow transition"
                >
                  <Printer size={16} /> Imprimer les fiches
                </button>
                <button
                  onClick={() => setShowPrintCodesModal(false)}
                  className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Feuilles A4 imprimables */}
            <div className="print-sheet bg-white w-full max-w-[190mm] my-0 sm:my-4 p-[10mm] text-slate-900 font-sans shadow-xl border-0">
              <style>{`
                @page {
                  size: A4 portrait;
                  margin: 10mm;
                }
                @media print {
                  .no-print {
                    display: none !important;
                  }
                  html, body {
                    background: #ffffff !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    width: 100% !important;
                  }
                  .print-modal-container {
                    position: static !important;
                    inset: auto !important;
                    background: transparent !important;
                    backdrop-filter: none !important;
                    overflow: visible !important;
                    display: block !important;
                    padding: 0 !important;
                    margin: 0 !important;
                    width: 100% !important;
                  }
                  .print-sheet {
                    box-shadow: none !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    max-width: 100% !important;
                    width: 100% !important;
                    border: none !important;
                    outline: none !important;
                  }
                  .avoid-break-coupon {
                    page-break-inside: avoid !important;
                    break-inside: avoid !important;
                  }
                }
              `}</style>

              <div className="text-center pb-3 border-b-2 border-slate-800 mb-4 avoid-break-coupon">
                <h2 className="text-base font-black uppercase text-slate-900 tracking-tight">
                  Les Écoles Internationales Al-Kawthar · PEI IB
                </h2>
                <p className="text-xs font-bold text-purple-800 uppercase mt-0.5">
                  Fiches Individuelles de Passation d'Évaluation en Ligne
                </p>
                <p className="text-[11px] text-slate-600 mt-1">
                  Évaluation : <strong>{managingCodesEval.title}</strong> ({managingCodesEval.subject} - {managingCodesEval.grade}) · Code Unique de la Classe : <strong className="font-mono">{managingCodesEval.accessCode}</strong>
                </p>
              </div>

              {/* Grille de coupons découpables */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {(managingCodesEval.studentAccessCodes || [])
                  .map((codeObj, origIdx) => ({ codeObj, origIdx, sec: resolveCodeSection(codeObj) }))
                  .filter(item => {
                    if (codesSectionFilter === 'filles') return item.sec === 'filles';
                    if (codesSectionFilter === 'garcons') return item.sec === 'garcons';
                    if (codesSectionFilter === 'unassigned') return item.sec === '';
                    return true;
                  })
                  .sort((a, b) => {
                    const rank = (s: StudentSection | '') => (s === 'filles' ? 0 : s === 'garcons' ? 1 : 2);
                    const diff = rank(a.sec) - rank(b.sec);
                    return diff !== 0 ? diff : a.origIdx - b.origIdx;
                  })
                  .map(({ codeObj, sec }, cIdx) => {
                  const gradeDigit = (managingCodesEval.grade || '').replace(/[^1-5]/g, '') || '1';
                  const studentMat = codeObj.studentNumber || `PEI${gradeDigit}-${String(cIdx + 1).padStart(3, '0')}`;
                  return (
                    <div
                      key={`print_coupon_${cIdx}`}
                      className="avoid-break-coupon border-2 border-dashed border-slate-400 rounded-2xl p-4 bg-slate-50/50 flex flex-col justify-between space-y-2.5 relative"
                    >
                      <div className="flex items-center justify-between border-b border-slate-200 pb-1.5 text-[10px] text-slate-500 font-bold uppercase">
                        <span>✂️ Découper</span>
                        <span className="flex items-center gap-1.5">
                          {sec && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                                sec === 'filles' ? 'bg-rose-100 text-rose-800' : 'bg-sky-100 text-sky-800'
                              }`}
                            >
                              {sec === 'filles' ? 'Section Filles' : 'Section Garçons'}
                            </span>
                          )}
                          <span className="text-purple-700">Élève N° {cIdx + 1}</span>
                        </span>
                      </div>

                      <div>
                        <h4 className="font-black text-xs text-slate-900 truncate">
                          {managingCodesEval.title}
                        </h4>
                        <p className="text-[10px] text-slate-500">
                          {managingCodesEval.subject} · {managingCodesEval.grade}
                        </p>
                      </div>

                      <div className="space-y-1.5 text-xs">
                        <div>
                          <span className="text-[10px] font-bold text-slate-500 uppercase block">Nom de l'élève :</span>
                          <span className="font-bold text-slate-800 block border-b border-slate-300 pb-0.5 min-h-[18px]">
                            {codeObj.studentName || ''}
                          </span>
                        </div>
                        <div className="bg-indigo-50 border-2 border-indigo-400 rounded-xl p-2 text-center">
                          <span className="text-[9px] font-black uppercase tracking-wider text-indigo-900 block">
                            🔒 Votre N° de Matricule Personnel (Obligatoire)
                          </span>
                          <span className="font-mono font-black text-lg text-indigo-950 tracking-wider">
                            {studentMat}
                          </span>
                        </div>
                      </div>

                      {/* Cadre Code Unique de la classe */}
                      <div className="bg-purple-100/80 border border-purple-400 rounded-xl p-2 text-center">
                        <span className="block text-[9px] font-black uppercase tracking-wider text-purple-900">
                          Code d'Accès Unique de l'Évaluation (Classe)
                        </span>
                        <span className="text-base font-mono font-black text-purple-950 tracking-wider">
                          {managingCodesEval.accessCode}
                        </span>
                      </div>

                      <div className="text-[9px] text-slate-500 leading-tight">
                        <strong>Consignes :</strong> Ouvrez le lien de l'évaluation (Classroom / tablette / PC), vérifiez le code <strong>{managingCodesEval.accessCode}</strong> et saisissez obligatoirement votre matricule <strong>{studentMat}</strong> pour accéder à l'épreuve.
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

         {/* Modal de génération de questions ciblées avec l'IA (ajout ou remplacement d'une question existante) */}
        {showAiGenModal && editingEvaluation && editingEvaluation.assessments[editingCriterionIdx] && (
          <GenerateCriterialQuestionModal
            isOpen={showAiGenModal}
            onClose={() => {
              setShowAiGenModal(false);
              setAiTargetQuestionIdx(null);
            }}
            onAddQuestion={handleAddAiGeneratedQuestion}
            onReplaceQuestion={handleReplaceAiGeneratedQuestion}
            targetQuestionIndex={aiTargetQuestionIdx}
            existingExercise={
              aiTargetQuestionIdx !== null
                ? editingEvaluation.assessments[editingCriterionIdx]?.exercises?.[aiTargetQuestionIdx]
                : undefined
            }
            initialQuestionType={aiInitialType}
            initialStrandIndex={aiInitialStrand}
            subject={editingEvaluation.subject}
            gradeLevel={editingEvaluation.grade}
            criterion={editingEvaluation.assessments[editingCriterionIdx].criterion}
            criterionName={editingEvaluation.assessments[editingCriterionIdx].criterionName}
            availableStrands={editingEvaluation.assessments[editingCriterionIdx].strands || []}
            unitTitle={editingEvaluation.unitTitle || editingEvaluation.title}
            statementOfInquiry={editingEvaluation.statementOfInquiry}
            keyConcept={editingEvaluation.keyConcept}
            relatedConcepts={editingEvaluation.relatedConcepts}
            existingQuestionsCount={editingEvaluation.assessments[editingCriterionIdx].exercises?.length || 0}
          />
        )}

        {/* ═════════════════════════════════════════════════════════════════
            MODALE : VERSION ÉLÈVE & ORGANISATION / MISE EN PAGE EN DIRECT
            ═════════════════════════════════════════════════════════════════ */}
        {studentPreviewEvaluation && (
          <StudentViewLayoutEditorModal
            isOpen={true}
            evaluation={studentPreviewEvaluation}
            onClose={() => setStudentPreviewEvaluation(null)}
            onSave={handleSaveStudentViewLayout}
            onSaveEvaluation={handleSaveStudentViewLayout}
            onOpenDetailedQuestionEditor={(updated, critIdx) => {
              setEditingEvaluation(JSON.parse(JSON.stringify(updated)));
              setEditingCriterionIdx(critIdx || 0);
              setStudentPreviewEvaluation(null);
            }}
          />
        )}

        {/* ═════════════════════════════════════════════════════════════════
            MODALE : CONFIRMATION SUPPRESSION D'UNE COPIE PAR L'ENSEIGNANT / ADMIN
            ═════════════════════════════════════════════════════════════════ */}
        {submissionToDelete && (
          <div className="fixed inset-0 z-[120] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden border-2 border-rose-200 animate-fadeIn">
              <div className="bg-gradient-to-r from-rose-700 to-red-800 p-5 text-white flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center">
                    <ShieldCheck size={22} />
                  </div>
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider bg-black/25 px-2 py-0.5 rounded">
                      Enseignant & Administration
                    </span>
                    <h3 className="text-base font-black mt-0.5">
                      Suppression de Copie & Réouverture d'Accès
                    </h3>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setSubmissionToDelete(null);
                    setAdminDeleteValidated(false);
                  }}
                  className="p-1.5 text-white/80 hover:text-white rounded-lg"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-semibold">Élève :</span>
                    <span className="font-black text-slate-900">{submissionToDelete.studentName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-semibold">Matricule :</span>
                    <span className="font-mono font-bold text-indigo-800">{submissionToDelete.studentNumber}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-semibold">Date de remise :</span>
                    <span className="font-semibold text-slate-700">
                      {new Date(submissionToDelete.submittedAt).toLocaleString('fr-FR')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-semibold">Statut :</span>
                    <span className="font-bold text-slate-800">
                      {submissionToDelete.status === 'graded'
                        ? `Corrigée (${
                            Object.entries(submissionToDelete.criteriaScores || {})
                              .map(([c, v]) => `${c}: ${v}/8`)
                              .join(' · ') || 'notée'
                          })`
                        : 'En attente de correction'}
                    </span>
                  </div>
                </div>

                {/* Case de validation obligatoire */}
                <label className="flex items-start gap-3 p-3.5 rounded-2xl border-2 border-rose-300 bg-rose-50/50 cursor-pointer hover:bg-rose-50 transition">
                  <input
                    type="checkbox"
                    checked={adminDeleteValidated}
                    onChange={e => setAdminDeleteValidated(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-rose-600 rounded"
                  />
                  <span className="text-xs font-bold text-rose-950 leading-snug">
                    Je confirme la suppression définitive de cette copie transmise pour autoriser l'élève à recommencer l'épreuve.
                  </span>
                </label>

                {/* Option pour réinitialiser l'accès du matricule */}
                <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer hover:bg-slate-100 transition">
                  <input
                    type="checkbox"
                    checked={adminResetMatriculeOnDelete}
                    onChange={e => setAdminResetMatriculeOnDelete(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-indigo-600 rounded"
                  />
                  <span className="text-xs text-slate-700 leading-snug">
                    <strong>Réouvrir immédiatement le matricule ({submissionToDelete.studentNumber})</strong> pour que l'élève puisse recomposer une nouvelle copie.
                  </span>
                </label>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSubmissionToDelete(null);
                      setAdminDeleteValidated(false);
                    }}
                    className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    disabled={!adminDeleteValidated || isDeletingSubmission}
                    onClick={handleConfirmAdminDeleteSubmission}
                    className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 disabled:text-slate-500 text-white text-xs font-black rounded-xl shadow-md transition flex items-center justify-center gap-1.5"
                  >
                    <Trash2 size={14} />
                    <span>{isDeletingSubmission ? 'Suppression…' : 'Valider & Supprimer'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

      </div>
          {/* ── MODALE RÉCAPITULATIF DES NOTES CORRIGÉES ── */}
      <GradedEvaluationsRecapModal
        isOpen={showRecapModal}
        onClose={() => setShowRecapModal(false)}
        currentSubject={currentSubject}
        currentGrade={currentGrade}
      />
    </div>
  );
};

export default TeacherEvaluationsManager;
