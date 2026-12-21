import { OnlineEvaluation, StudentSubmission, StudentAnswer, AssessmentData, AssessmentExercise, AssessmentSubQuestion, CriterionRubricAssessment } from '../types';
import { sanitizeExerciseVisualsForDisplay, stripHtmlTags } from './educationalDiagramService';
import { formatProfessionalHtml, autoEnrichAssessmentsWithLabelsAndTrueFalse, ensureFourQcmOptions, cleanFillBlanksContent } from './evaluationAiOptimizerService';
import { isMuseumPlaceholderSvg } from './artworkService';
import { getCriteriaSync, createFallbackAssessmentForCriterion } from './ibCriteriaService';

export const DESIGN_DRIVE_FOLDER_URL = 'https://drive.google.com/drive/folders/1aIxnSF2DgegT8Ltxl6wQF_YuO4aQJTsp';

/**
 * Détermine si la matière de l'évaluation est le Design (Design, Design numérique, Design produit...).
 * Pour la matière Design uniquement : aucune clôture automatique, reprise libre à tout moment
 * jusqu'à l'envoi définitif de la copie, et import des travaux (images/vidéos) + dossier Drive dédié.
 */
export function isDesignSubject(subject?: string): boolean {
  if (!subject) return false;
  const normalized = subject
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return /\bdesign\b/.test(normalized);
}

/**
 * Formate le nom officiel d'un Dossier de conception par unité (matière Design).
 */
export function formatDesignDossierTitle(unitTitle?: string, unitNumber?: string | number): string {
  const cleanTitle = (unitTitle || '').trim();
  if (/^dossier\s+de\s+conception/i.test(cleanTitle)) {
    return cleanTitle;
  }
  const unitPart = unitNumber ? `Unité ${unitNumber}` : 'Unité';
  if (cleanTitle) {
    return `Dossier de conception — ${unitPart} : ${cleanTitle}`;
  }
  return `Dossier de conception — ${unitPart}`;
}

export function getEvaluationDisplayTypeLabel(subject?: string): string {
  return isDesignSubject(subject) ? 'Dossier de conception' : 'Évaluation électronique';
}

/**
 * Transmet automatiquement un fichier importé par l'élève Design vers la route serveur
 * de synchronisation Google Drive Admin (classé sous Nom de l'élève / Nom du Dossier de conception).
 */
export async function syncDesignFileToAdminDrive(payload: {
  studentName: string;
  dossierName: string;
  folderPath: string;
  fileName: string;
  mimeType?: string;
  dataUrl?: string;
  url?: string;
}): Promise<{ synced: boolean; savedServer: boolean; driveFileUrl?: string; folderPath?: string; message?: string }> {
  try {
    const res = await fetch(`${API_BASE}?action=sync-design-drive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return { synced: false, savedServer: true, folderPath: payload.folderPath };
    }
    const data = await res.json();
    return {
      synced: Boolean(data?.synced),
      savedServer: true,
      driveFileUrl: data?.driveFileUrl,
      folderPath: data?.folderPath || payload.folderPath,
      message: data?.message,
    };
  } catch {
    return { synced: false, savedServer: true, folderPath: payload.folderPath };
  }
}

const API_BASE = '/api/online-evaluations';
const LOCAL_STORAGE_EVALS_KEY = 'ib_online_evaluations_cache';
const LOCAL_STORAGE_SUBS_KEY = 'ib_online_submissions_cache';

/**
 * Résout de manière ultra-résiliente la réponse d'un élève pour un exercice donné,
 * même si l'évaluation a été réorganisée, si les identifiants de sous-questions ont changé
 * ou si la réponse a été enregistrée dans studentResponse vs subAnswers.
 */
export function resolveStudentAnswerForExercise(
  submission: StudentSubmission | null | undefined,
  criterionLetter: string,
  exerciseIndex: number,
  exerciseTitle?: string,
  globalFlatIndex?: number
): StudentAnswer | undefined {
  if (!submission || !Array.isArray(submission.answers) || submission.answers.length === 0) {
    return undefined;
  }

  const answers = submission.answers.filter(Boolean);
  const critUpper = String(criterionLetter || '').trim().toUpperCase();
  const normTitle = (t?: string) =>
    stripHtmlTags(String(t || ''))
      .toLowerCase()
      .replace(/[^a-z0-9àâçéèêëîïôûùüÿñæœ]+/gi, ' ')
      .trim();
  const targetTitle = normTitle(exerciseTitle);

  // 1. Correspondance exacte (critère + exerciseIndex)
  let found = answers.find(
    a => String(a.criterion || '').trim().toUpperCase() === critUpper && Number(a.exerciseIndex) === Number(exerciseIndex)
  );

  // 2. Correspondance par critère + titre d'exercice
  if (!found && targetTitle) {
    found = answers.find(
      a => String(a.criterion || '').trim().toUpperCase() === critUpper && normTitle(a.exerciseTitle) === targetTitle
    );
  }

  // 3. Correspondance par position au sein du même critère
  if (!found) {
    const sameCritAnswers = answers.filter(a => String(a.criterion || '').trim().toUpperCase() === critUpper);
    if (sameCritAnswers[exerciseIndex]) {
      found = sameCritAnswers[exerciseIndex];
    }
  }

  // 4. Correspondance par titre d'exercice global
  if (!found && targetTitle) {
    found = answers.find(a => normTitle(a.exerciseTitle) === targetTitle);
  }

  // 5. Repli par index global si le nombre total de questions correspond
  if (!found && typeof globalFlatIndex === 'number' && answers[globalFlatIndex]) {
    found = answers[globalFlatIndex];
  }

  return found;
}

/**
 * Extrait le texte complet de la réponse d'un élève pour un exercice (combinant studentResponse,
 * les champs alternatifs éventuels et les sous-questions subAnswers).
 */
export function resolveMainExerciseResponseText(ans: StudentAnswer | null | undefined, exercise?: AssessmentExercise): string {
  if (!ans) return '';
  const rawAny = ans as any;
  const directCandidates = [
    ans.studentResponse,
    rawAny.response,
    rawAny.answer,
    rawAny.text,
    rawAny.value,
    rawAny.selectedOption,
  ];

  let mainText = '';
  for (const cand of directCandidates) {
    if (typeof cand === 'string' && cand.trim() && cand.trim() !== '(Sans réponse)' && cand.trim() !== '(Aucune réponse fournie)') {
      mainText = cand.trim();
      break;
    }
  }

  // Extraire aussi les réponses des sous-questions si présentes
  if (ans.subAnswers && typeof ans.subAnswers === 'object') {
    const entries = Object.entries(ans.subAnswers);
    const subParts: string[] = [];
    entries.forEach(([key, val], idx) => {
      const respStr = typeof val === 'string' ? val : (val?.response || (val as any)?.text || '');
      const cleanResp = String(respStr || '').trim();
      if (cleanResp) {
        const subObj = exercise?.subQuestions?.find(sq => sq.id === key) || exercise?.subQuestions?.[idx];
        const label = subObj?.label || `${idx + 1})`;
        subParts.push(`${label} ${cleanResp}`);
      }
    });
    if (subParts.length > 0) {
      if (!mainText) {
        return subParts.join('\n');
      }
      // Si mainText ne contient pas déjà les sous-réponses, on les combine proprement
      const missingSubParts = subParts.filter(sp => {
        const contentOnly = sp.replace(/^[0-9a-zA-Z]+[).]\s*/, '').trim();
        return contentOnly && !mainText.includes(contentOnly);
      });
      if (missingSubParts.length > 0) {
        return `${mainText}\n${missingSubParts.join('\n')}`.trim();
      }
    }
  }

  return mainText;
}

/**
 * Extrait la réponse et le dessin éventuel d'un élève pour une sous-question spécifique,
 * avec repli intelligent sur l'index de la sous-question ou sur studentResponse.
 */
export function resolveSubQuestionResponse(
  ans: StudentAnswer | null | undefined,
  sub: AssessmentSubQuestion,
  subIdx: number,
  totalSubQuestions: number
): { response: string; drawingDataUrl?: string } {
  if (!ans) return { response: '' };

  const subId = sub.id || `sub_${subIdx + 1}`;
  const stdId = `sub_${subIdx + 1}`;
  const subAnswers = ans.subAnswers && typeof ans.subAnswers === 'object' ? ans.subAnswers : undefined;

  if (subAnswers) {
    // 1. Clé exacte sub.id ou clé standard sub_1, sub_2...
    const directHit = subAnswers[subId] || subAnswers[stdId] || (sub.label ? subAnswers[sub.label] : undefined);
    if (directHit) {
      const text = typeof directHit === 'string' ? directHit : (directHit.response || (directHit as any).text || '');
      if (String(text || '').trim() || directHit.drawingDataUrl) {
        return {
          response: String(text || '').trim(),
          drawingDataUrl: directHit.drawingDataUrl,
        };
      }
    }

    // 2. Correspondance par position dans les clés de subAnswers (si les IDs ont été régénérés)
    const keys = Object.keys(subAnswers);
    if (keys[subIdx] && !keys.includes(subId) && !keys.includes(stdId)) {
      const posHit = subAnswers[keys[subIdx]];
      if (posHit) {
        const text = typeof posHit === 'string' ? posHit : (posHit.response || (posHit as any).text || '');
        if (String(text || '').trim() || posHit.drawingDataUrl) {
          return {
            response: String(text || '').trim(),
            drawingDataUrl: posHit.drawingDataUrl,
          };
        }
      }
    }
  }

  // 3. Repli sur studentResponse si subAnswers est vide ou ne contient pas cette sous-question
  const rawMain = String(ans.studentResponse || (ans as any).response || '').trim();
  if (rawMain && rawMain !== '(Sans réponse)' && rawMain !== '(Aucune réponse fournie)') {
    // Chercher un motif [1)] ..., 1) ..., a) ..., [sub_1] ...
    const lines = rawMain.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const labelClean = String(sub.label || `${subIdx + 1})`).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regexLabel = new RegExp(`^(?:\\[${labelClean}\\]|\\[sub_${subIdx + 1}\\]|${labelClean}|Q${subIdx + 1}\\s*[:.)]|${subIdx + 1}\\s*[).:-])\\s*(.+)$`, 'i');
    for (const line of lines) {
      const m = line.match(regexLabel);
      if (m && m[1]?.trim()) {
        return { response: m[1].trim(), drawingDataUrl: subIdx === 0 ? ans.drawingDataUrl : undefined };
      }
    }

    // Si l'exercice n'avait qu'une seule question quand l'élève a répondu (subAnswers vide),
    // afficher la réponse complète de l'élève sur la première sous-question (ou l'unique sous-question)
    const hasAnySubAnswer = subAnswers && Object.values(subAnswers).some(v => {
      const t = typeof v === 'string' ? v : v?.response;
      return Boolean(String(t || '').trim() || v?.drawingDataUrl);
    });
    if (!hasAnySubAnswer) {
      if (totalSubQuestions <= 1 || subIdx === 0) {
        return { response: rawMain, drawingDataUrl: ans.drawingDataUrl };
      }
      // Si le nombre de lignes correspond exactement au nombre de sous-questions
      if (lines.length === totalSubQuestions && lines[subIdx]) {
        return { response: lines[subIdx] };
      }
    }
  }

  return { response: '', drawingDataUrl: (!subAnswers && subIdx === 0) ? ans.drawingDataUrl : undefined };
}

/**
 * Normalise une évaluation pour garantir :
 * 1) Aucune photo décorative ou hors-sujet : seuls les exercices nécessitant une courbe (Maths, IS, Éco, Sciences),
 *    une figure géométrique, un diagramme, un schéma à légender ou une œuvre d'art conservent/reçoivent leur visuel exact,
 *    SAUF si l'enseignant a explicitement attaché une image Google Drive / locale ou un document/audio/vidéo.
 * 2) Un HTML propre et structuré sans aucun symbole Markdown brut (**gras**, ###, etc.), avec les mots-clés de consigne en gras.
 * 3) Préserve intégralement les modifications manuelles de l'enseignant (questions, sous-questions, documents, audios, vidéos).
 */
export function normalizeEvaluationForCleanDisplay(
  evalItem: OnlineEvaluation,
  options?: { autoEnrich?: boolean }
): OnlineEvaluation {
  if (!evalItem) return evalItem;
  const subject = evalItem.subject || '';
  const unitTitle = evalItem.unitTitle || evalItem.title || '';

  const cleanAssessments = (evalItem.assessments || []).map(crit => ({
    ...crit,
    criterionName: stripHtmlTags(crit.criterionName || ''),
    strands: (crit.strands || []).map(s => stripHtmlTags(s)),
    rubricRows: (crit.rubricRows || []).map(r => ({
      ...r,
      descriptor: stripHtmlTags(r.descriptor || ''),
    })),
    exercises: (crit.exercises || []).map(ex => {
      const subQuestionsText = (ex.subQuestions || [])
        .map(sq => stripHtmlTags(sq.content || ''))
        .join(' ');
      const isTeacherCustomImage = Boolean(
        ex.imageUrl &&
        !isMuseumPlaceholderSvg(ex.imageUrl) &&
        (ex.imageUrl.includes('drive.google.com') ||
         ex.imageUrl.includes('googleusercontent.com') ||
         ex.imageUrl.startsWith('http://') ||
         ex.imageUrl.startsWith('https://') ||
         ex.imageUrl.startsWith('data:image/') ||
         ex.imageUrl.startsWith('/api/image-proxy'))
      );
      const sanitizedVisual = isTeacherCustomImage
        ? { imageUrl: ex.imageUrl, imageCaption: ex.imageCaption }
        : sanitizeExerciseVisualsForDisplay({
            subject,
            unitTitle,
            exerciseTitle: ex.title || '',
            exerciseContent: ex.content || '',
            subQuestionsText,
            imageUrl: ex.imageUrl,
            imageCaption: ex.imageCaption,
          });
      const isAutoInjectedGenericDragLabels = Boolean(
        ex.interactiveModule?.type === 'drag_labels' &&
        /^(?:Étiquettes\s+(?:des\s+notions\s+cl[ée]s|m[ée]thodologiques|scientifiques|d['’]analyse\s+documentaire|de\s+rep[ée]rage)|Interactive\s+(?:Concept\s*&\s*Label\s+Matching|Labels\s+to\s+Match))/i.test(
          stripHtmlTags(ex.interactiveModule.title || '').trim()
        )
      );
      return {
        ...ex,
        title: stripHtmlTags(ex.title || ''),
        content: ex.type === 'fill_blanks' ? cleanFillBlanksContent(formatProfessionalHtml(ex.content || '')) : formatProfessionalHtml(ex.content || ''),
        interactiveModule: isAutoInjectedGenericDragLabels ? undefined : ex.interactiveModule,
        imageUrl: sanitizedVisual.imageUrl,
        imageCaption: sanitizedVisual.imageCaption ? stripHtmlTags(sanitizedVisual.imageCaption) : undefined,
        documentTitle: ex.documentTitle ? stripHtmlTags(ex.documentTitle) : undefined,
        documentContent: ex.documentContent ? formatProfessionalHtml(ex.documentContent) : undefined,
        audioUrl: ex.audioUrl ? ex.audioUrl.trim() : undefined,
        audioCaption: ex.audioCaption ? stripHtmlTags(ex.audioCaption) : undefined,
        videoUrl: ex.videoUrl ? ex.videoUrl.trim() : undefined,
        videoCaption: ex.videoCaption ? stripHtmlTags(ex.videoCaption) : undefined,
        answer: ex.answer ? formatProfessionalHtml(ex.answer) : undefined,
        difficulty: ex.difficulty,
        options:
          ex.type === 'multiple_choice'
            ? ensureFourQcmOptions(ex.options ? ex.options.map(o => stripHtmlTags(o)) : undefined)
            : ex.options
            ? ex.options.map(o => stripHtmlTags(o))
            : undefined,
        legendPrompts: Array.isArray(ex.legendPrompts)
          ? ex.legendPrompts.map(p => stripHtmlTags(p)).filter(Boolean)
          : undefined,
        wordBank: Array.isArray(ex.wordBank)
          ? ex.wordBank.map(w => stripHtmlTags(w)).filter(Boolean)
          : undefined,
        subQuestions: ex.subQuestions?.map(sq => ({
          ...sq,
          label: stripHtmlTags(sq.label || ''),
          content: sq.type === 'fill_blanks' ? cleanFillBlanksContent(formatProfessionalHtml(sq.content || '')) : formatProfessionalHtml(sq.content || ''),
          strandText: sq.strandText ? stripHtmlTags(sq.strandText) : undefined,
          options:
            sq.type === 'multiple_choice'
              ? ensureFourQcmOptions(sq.options ? sq.options.map(o => stripHtmlTags(o)) : undefined)
              : sq.options
              ? sq.options.map(o => stripHtmlTags(o))
              : undefined,
          legendPrompts: Array.isArray(sq.legendPrompts)
            ? sq.legendPrompts.map(p => stripHtmlTags(p)).filter(Boolean)
            : undefined,
          wordBank: Array.isArray(sq.wordBank)
            ? sq.wordBank.map(w => stripHtmlTags(w)).filter(Boolean)
            : undefined,
        })),
      };
    }),
  }));

  const structuredAssessments = options?.autoEnrich
    ? autoEnrichAssessmentsWithLabelsAndTrueFalse(cleanAssessments, subject, unitTitle)
    : cleanAssessments;

  return {
    ...evalItem,
    title: stripHtmlTags(evalItem.title || ''),
    unitTitle: evalItem.unitTitle ? stripHtmlTags(evalItem.unitTitle) : undefined,
    statementOfInquiry: evalItem.statementOfInquiry ? stripHtmlTags(evalItem.statementOfInquiry) : undefined,
    assessments: structuredAssessments,
  };
}

// ── Cache local helpers ───────────────────────────────────────────────────────

function getLocalEvaluations(): OnlineEvaluation[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_EVALS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e): e is OnlineEvaluation => Boolean(e && typeof e === 'object' && (e.id || e.accessCode)))
      .map(e => normalizeEvaluationForCleanDisplay(e))
      .filter((e): e is OnlineEvaluation => Boolean(e && typeof e === 'object' && (e.id || e.accessCode)));
  } catch {
    return [];
  }
}

function saveLocalEvaluations(evals: OnlineEvaluation[]): void {
  try {
    const valid = (evals || [])
      .filter((e): e is OnlineEvaluation => Boolean(e && typeof e === 'object' && (e.id || e.accessCode)))
      .map(e => normalizeEvaluationForCleanDisplay(e))
      .slice(0, 40);
    localStorage.setItem(LOCAL_STORAGE_EVALS_KEY, JSON.stringify(valid));
  } catch {}
}

export function getLocalSubmissions(): StudentSubmission[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_SUBS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is StudentSubmission => Boolean(s && typeof s === 'object' && (s.id || s.evaluationId || s.studentNumber))
    );
  } catch {
    return [];
  }
}

function saveLocalSubmissions(subs: StudentSubmission[]): void {
  try {
    const valid = (subs || [])
      .filter((s): s is StudentSubmission => Boolean(s && typeof s === 'object' && (s.id || s.evaluationId || s.studentNumber)))
      .slice(0, 500);
    const serialized = JSON.stringify(valid);
    try {
      localStorage.setItem(LOCAL_STORAGE_SUBS_KEY, serialized);
    } catch {
      // Libérer le cache secondaire des évaluations si le quota localStorage est saturé
      try {
        localStorage.removeItem(LOCAL_STORAGE_EVALS_KEY);
        localStorage.setItem(LOCAL_STORAGE_SUBS_KEY, serialized);
      } catch {
        // En dernier recours, conserver les 50 copies les plus récentes
        try {
          localStorage.setItem(LOCAL_STORAGE_SUBS_KEY, JSON.stringify(valid.slice(0, 50)));
        } catch {}
      }
    }
  } catch {}
}

const PENDING_SUBMISSIONS_QUEUE_KEY = 'ib_pending_submissions_queue_v1';

function normalizeMatStrictLocal(val?: string): string {
  return String(val || '').trim().toUpperCase().replace(/[\s\-_]/g, '');
}

function generateCollisionProofId(prefix: string): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID()}`;
    }
  } catch {}
  const randA = Math.random().toString(36).slice(2, 9);
  const randB = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now()}_${randA}${randB}`;
}

export function getPendingSubmissionsQueue(): StudentSubmission[] {
  try {
    const raw = localStorage.getItem(PENDING_SUBMISSIONS_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePendingSubmissionsQueue(queue: StudentSubmission[]): void {
  try {
    if (!queue || queue.length === 0) {
      localStorage.removeItem(PENDING_SUBMISSIONS_QUEUE_KEY);
    } else {
      const payload = JSON.stringify(queue.slice(0, 100));
      try {
        localStorage.setItem(PENDING_SUBMISSIONS_QUEUE_KEY, payload);
      } catch {
        // Libérer le cache secondaire si nécessaire pour ne JAMAIS perdre une copie en attente
        try {
          localStorage.removeItem(LOCAL_STORAGE_EVALS_KEY);
          localStorage.setItem(PENDING_SUBMISSIONS_QUEUE_KEY, payload);
        } catch {
          try {
            localStorage.setItem(PENDING_SUBMISSIONS_QUEUE_KEY, JSON.stringify(queue.slice(0, 10)));
          } catch {}
        }
      }
    }
  } catch {}
}

function enqueuePendingSubmission(sub: StudentSubmission): void {
  const queue = getPendingSubmissionsQueue().filter(
    q =>
      !(
        q.evaluationId === sub.evaluationId &&
        normalizeMatStrictLocal(q.studentNumber) === normalizeMatStrictLocal(sub.studentNumber)
      )
  );
  queue.unshift(sub);
  savePendingSubmissionsQueue(queue);
}

function dequeuePendingSubmission(evaluationId: string, studentNumber: string): void {
  const norm = normalizeMatStrictLocal(studentNumber);
  const queue = getPendingSubmissionsQueue().filter(
    q => !(q.evaluationId === evaluationId && normalizeMatStrictLocal(q.studentNumber) === norm)
  );
  savePendingSubmissionsQueue(queue);
}

/**
 * Met à jour atomiquement l'accès d'un SEUL élève sur le serveur (évite d'écraser
 * toute l'évaluation lorsque 30 élèves se connectent au même moment).
 */
export async function markStudentAccessUsed(params: {
  evaluationId?: string;
  accessCode?: string;
  studentNumber: string;
  studentName?: string;
  consumeRetake?: boolean;
  submissionId?: string;
}): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}?action=mark_access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Remplace les anciens matricules par les nouveaux dans le cache local des évaluations et des soumissions.
 */
export function applyMatriculeReplacementsToLocalEvaluationCache(
  replacements: { oldMatricule: string; newMatricule: string; studentName?: string }[]
): void {
  if (!replacements || replacements.length === 0) return;

  const evals = getLocalEvaluations();
  let evalsChanged = false;
  const updatedEvals = evals.map(ev => {
    if (!Array.isArray(ev.studentAccessCodes)) return ev;
    let codesChanged = false;
    const mapped = ev.studentAccessCodes.map(sc => {
      if (!sc) return sc;
      const scStrict = normalizeMatStrictLocal(sc.studentNumber);
      const match = replacements.find(r => normalizeMatStrictLocal(r.oldMatricule) === scStrict);
      if (match && match.newMatricule.trim()) {
        codesChanged = true;
        return {
          ...sc,
          studentNumber: match.newMatricule.trim().toUpperCase(),
          studentName: match.studentName?.trim() || sc.studentName,
        };
      }
      return sc;
    });
    if (!codesChanged) return ev;
    evalsChanged = true;
    // Dédupliquer par matricule
    const seen = new Set<string>();
    const deduped = mapped.filter(sc => {
      const k = normalizeMatStrictLocal(sc?.studentNumber);
      if (!k) return true;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return { ...ev, studentAccessCodes: deduped };
  });
  if (evalsChanged) saveLocalEvaluations(updatedEvals);

  const subs = getLocalSubmissions();
  let subsChanged = false;
  const updatedSubs = subs.map(sub => {
    const subStrict = normalizeMatStrictLocal(sub.studentNumber);
    const match = replacements.find(r => normalizeMatStrictLocal(r.oldMatricule) === subStrict);
    if (match && match.newMatricule.trim()) {
      subsChanged = true;
      return {
        ...sub,
        studentNumber: match.newMatricule.trim().toUpperCase(),
        studentName: match.studentName?.trim() || sub.studentName,
      };
    }
    return sub;
  });
  if (subsChanged) saveLocalSubmissions(updatedSubs);
}

// ── Evaluation Management ────────────────────────────────────────────────────

export async function createOrUpdateEvaluation(
  evaluation: Partial<OnlineEvaluation> & { title: string; subject: string; grade: string; assessments: AssessmentData[] }
): Promise<OnlineEvaluation> {
  const rawPayload = {
    ...evaluation,
    id: evaluation.id || generateCollisionProofId('eval'),
    accessCode: (evaluation.accessCode || `EVAL-${Math.floor(1000 + Math.random() * 9000)}`).toUpperCase(),
    status: evaluation.status || 'active',
    createdAt: evaluation.createdAt || new Date().toISOString(),
  } as OnlineEvaluation;

  const payload = normalizeEvaluationForCleanDisplay(rawPayload);

  try {
    const res = await fetch(API_BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      const data = await res.json().catch(() => null);
      const candidate =
        data && typeof data === 'object' && !Array.isArray(data)
          ? (data.evaluation && typeof data.evaluation === 'object' ? data.evaluation : data.id ? data : null)
          : null;
      if (candidate && (candidate.id || candidate.accessCode)) {
        const saved = normalizeEvaluationForCleanDisplay(candidate as OnlineEvaluation);
        const locals = getLocalEvaluations().filter(e => e && e.id !== saved.id && e.accessCode !== saved.accessCode);
        locals.unshift(saved);
        saveLocalEvaluations(locals);
        return saved;
      }
    }
  } catch (err) {
    console.warn('[EvaluationService] API non joignable, fallback local:', err);
  }

  // Fallback local
  const locals = getLocalEvaluations().filter(e => e && e.id !== payload.id && e.accessCode !== payload.accessCode);
  const fullEval = payload;
  locals.unshift(fullEval);
  saveLocalEvaluations(locals);
  return fullEval;
}

export async function getEvaluations(filter?: {
  subject?: string;
  grade?: string;
  teacherUsername?: string;
}): Promise<OnlineEvaluation[]> {
  try {
    const params = new URLSearchParams();
    if (filter?.subject) params.set('subject', filter.subject);
    if (filter?.grade) params.set('grade', filter.grade);
    if (filter?.teacherUsername) params.set('teacherUsername', filter.teacherUsername);

    const res = await fetch(`${API_BASE}?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        const cleaned = data
          .filter((e): e is OnlineEvaluation => Boolean(e && typeof e === 'object' && (e.id || e.accessCode)))
          .map(e => normalizeEvaluationForCleanDisplay(e));
        if (cleaned.length > 0) {
          saveLocalEvaluations(cleaned);
          return cleaned;
        }
      }
    }
  } catch (err) {
    console.warn('[EvaluationService] API non joignable, lecture local:', err);
  }

  let list = getLocalEvaluations();
  if (filter?.subject) list = list.filter(e => e && e.subject === filter.subject);
  if (filter?.grade) list = list.filter(e => e && e.grade === filter.grade);
  if (filter?.teacherUsername) list = list.filter(e => e && e.teacherUsername === filter.teacherUsername);
  return list;
}

export async function getEvaluationByAccessCode(accessCode: string): Promise<OnlineEvaluation | null> {
  const code = accessCode.trim().toUpperCase();
  try {
    const res = await fetch(`${API_BASE}?accessCode=${encodeURIComponent(code)}`);
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data === 'object' && !Array.isArray(data) && data.accessCode) {
        return normalizeEvaluationForCleanDisplay(data as OnlineEvaluation);
      }
    }
  } catch (err) {
    console.warn('[EvaluationService] API offline, recherche locale pour code:', code);
  }

  const locals = getLocalEvaluations();
  const found = locals.find(e =>
    e && (
      e.accessCode?.trim().toUpperCase() === code ||
      (e.studentAccessCodes && e.studentAccessCodes.some(sc => sc && sc.code?.trim().toUpperCase() === code))
    )
  );
  return found ? normalizeEvaluationForCleanDisplay(found) : null;
}

export async function deleteEvaluation(id: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      const locals = getLocalEvaluations().filter(e => e && e.id !== id);
      saveLocalEvaluations(locals);
      return true;
    }
  } catch (err) {
    console.warn('[EvaluationService] Erreur suppression:', err);
  }

  const locals = getLocalEvaluations().filter(e => e && e.id !== id);
  saveLocalEvaluations(locals);
  return true;
}

export async function deleteStudentSubmission(
  submissionId: string,
  accessCode?: string,
  studentNumber?: string,
  evaluationId?: string
): Promise<boolean> {
  const normMat = (v: any) => String(v || '').trim().toUpperCase().replace(/[\s\-_]/g, '');
  const cleanCode = (accessCode || '').trim().toUpperCase();
  const cleanNum = (studentNumber || '').trim();
  const normTargetNum = normMat(cleanNum);

  try {
    const params = new URLSearchParams({
      action: 'delete_submission',
      submissionId,
    });
    if (cleanCode) params.set('accessCode', cleanCode);
    if (cleanNum) params.set('studentNumber', cleanNum);
    if (evaluationId) params.set('evalId', evaluationId);

    const res = await fetch(`${API_BASE}?${params.toString()}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data?.updatedEvaluation && data.updatedEvaluation.id) {
        const localEvals = getLocalEvaluations();
        const idx = localEvals.findIndex(e => e && e.id === data.updatedEvaluation.id);
        if (idx !== -1) {
          localEvals[idx] = data.updatedEvaluation;
          saveLocalEvaluations(localEvals);
        }
      }
    }
  } catch (err) {
    console.warn('[EvaluationService] Erreur suppression copie élève:', err);
  }

  // Purger la copie supprimée du stockage local
  const locals = getLocalSubmissions().filter(s => {
    if (!s) return false;
    if (s.id === submissionId) return false;
    if (normTargetNum && normMat(s.studentNumber) === normTargetNum) {
      if ((evaluationId && s.evaluationId === evaluationId) || (cleanCode && s.accessCode?.trim().toUpperCase() === cleanCode)) {
        return false;
      }
    }
    return true;
  });
  saveLocalSubmissions(locals);

  // Réouvrir également le matricule dans l'évaluation en cache local
  if (normTargetNum && (evaluationId || cleanCode)) {
    const localEvals = getLocalEvaluations().map(ev => {
      if (!ev) return ev;
      const isMatch = (evaluationId && ev.id === evaluationId) || (cleanCode && ev.accessCode?.trim().toUpperCase() === cleanCode);
      if (!isMatch || !ev.studentAccessCodes) return ev;
      return {
        ...ev,
        studentAccessCodes: ev.studentAccessCodes.map(sc => {
          if (sc && (sc.submissionId === submissionId || normMat(sc.studentNumber) === normTargetNum)) {
            return {
              ...sc,
              isUsed: false,
              allowedRetake: true,
              usedAt: undefined,
              submissionId: undefined,
            };
          }
          return sc;
        }),
      };
    });
    saveLocalEvaluations(localEvals);
  }

  // Déverrouiller également en local si présent sur cet appareil
  if (cleanCode && cleanNum) {
    try {
      localStorage.removeItem(`ib_locked_${cleanCode}_${cleanNum}`);
      localStorage.removeItem(`draft_eval_${cleanCode}_${cleanNum}`);
      localStorage.removeItem(`timer_${cleanCode}_${cleanNum}`);
    } catch {}
  }

  return true;
}

// ── Student Submissions (Livraison Garantie Haute Concurrence) ───────────────

async function postSubmissionOnce(payload: StudentSubmission, timeoutMs = 25000): Promise<{
  ok: boolean;
  submission?: StudentSubmission;
  error?: string;
}> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}?action=submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const data = await res.json().catch(() => null);
    if (res.ok && data?.success === true && data?.submission && data.submission.id) {
      return { ok: true, submission: data.submission as StudentSubmission };
    }
    return {
      ok: false,
      error: data?.error || `Erreur serveur HTTP ${res.status}`,
    };
  } catch (err: any) {
    clearTimeout(timeoutId);
    return {
      ok: false,
      error: err?.name === 'AbortError' ? 'Délai dépassé (réseau chargé)' : (err?.message || 'Erreur réseau'),
    };
  }
}

export interface GuaranteedSubmitResult {
  submission: StudentSubmission;
  syncedToServer: boolean;
  attempts: number;
  errorMessage?: string;
}

/**
 * Enregistre automatiquement l'avancement d'un élève sur le serveur (status: 'in_progress')
 * pendant qu'il compose, sans verrouiller sa copie et sans jamais rétrograder une copie déjà remise.
 */
export async function autoSaveStudentProgress(
  draft: Omit<StudentSubmission, 'id' | 'submittedAt' | 'status'> & { id?: string; submittedAt?: string }
): Promise<{ ok: boolean; alreadySubmitted?: boolean; submission?: StudentSubmission }> {
  const payload = {
    ...draft,
    lastAutoSavedAt: new Date().toISOString(),
    status: 'in_progress' as const,
    isLocked: false,
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${API_BASE}?action=autosave`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    const data = await res.json().catch(() => null);
    if (res.ok && data?.success) {
      return {
        ok: true,
        alreadySubmitted: Boolean(data.alreadySubmitted),
        submission: data.submission as StudentSubmission | undefined,
      };
    }
    return { ok: false };
  } catch {
    clearTimeout(timeoutId);
    return { ok: false };
  }
}

/**
 * Envoi résistant à la fermeture de page/onglet (sendBeacon ou fetch keepalive)
 * pour sauvegarder automatiquement le travail en cours ou la soumission finale.
 */
export function sendBeaconAutoSave(
  draft: Omit<StudentSubmission, 'id' | 'submittedAt' | 'status'> & { id?: string; submittedAt?: string },
  mode: 'autosave' | 'submit' = 'autosave'
): void {
  try {
    const now = new Date().toISOString();
    const payload: StudentSubmission = {
      ...draft,
      id: draft.id || generateCollisionProofId('sub'),
      submittedAt: draft.submittedAt || now,
      lastAutoSavedAt: now,
      status: mode === 'submit' ? 'submitted' : 'in_progress',
      isLocked: mode === 'submit',
    };

    // En cas de soumission finale (fermeture d'onglet), enregistrer immédiatement dans la file
    // d'attente locale et le cache local afin qu'aucune réponse ne soit jamais perdue hors-ligne.
    if (mode === 'submit') {
      enqueuePendingSubmission(payload);
      try {
        const normNum = normalizeMatStrictLocal(payload.studentNumber);
        const locals = getLocalSubmissions().filter(
          s => !(s && s.evaluationId === payload.evaluationId && normalizeMatStrictLocal(s.studentNumber) === normNum)
        );
        locals.unshift(payload);
        saveLocalSubmissions(locals);
      } catch {}
    }

    const url = `${API_BASE}?action=${mode}`;
    const fullBodyStr = JSON.stringify(payload);
    const fullByteSize = new Blob([fullBodyStr]).size;

    // sendBeacon et fetch(keepalive) ont une limite navigateur d'environ 64 Ko.
    // Si la copie contient des dessins volumineux, on envoie d'abord une version garantie < 60 Ko
    // contenant 100 % des réponses textuelles (le serveur conserve automatiquement les dessins déjà auto-sauvés),
    // puis on tente aussi un fetch complet.
    if (fullByteSize > 58000) {
      const compactAnswers: StudentAnswer[] = (payload.answers || []).map(ans => {
        const compactSubAnswers = ans.subAnswers
          ? Object.fromEntries(
              Object.entries(ans.subAnswers).map(([k, v]) => [
                k,
                {
                  response: v?.response || '',
                  ...(v?.drawingDataUrl && v.drawingDataUrl.length <= 6000 ? { drawingDataUrl: v.drawingDataUrl } : {}),
                },
              ])
            )
          : undefined;
        return {
          ...ans,
          drawingDataUrl: ans.drawingDataUrl && ans.drawingDataUrl.length <= 6000 ? ans.drawingDataUrl : undefined,
          ...(compactSubAnswers ? { subAnswers: compactSubAnswers } : {}),
        };
      });
      const compactBodyStr = JSON.stringify({ ...payload, answers: compactAnswers });

      let compactSent = false;
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        compactSent = navigator.sendBeacon(url, new Blob([compactBodyStr], { type: 'application/json' }));
      }
      if (!compactSent) {
        fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: compactBodyStr,
          keepalive: true,
        }).catch(() => {});
      }
      // Tentative complémentaire avec les dessins complets
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: fullBodyStr,
      }).catch(() => {});
      return;
    }

    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([fullBodyStr], { type: 'application/json' });
      const sent = navigator.sendBeacon(url, blob);
      if (sent) return;
    }
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: fullBodyStr,
      keepalive: true,
    }).catch(() => {});
  } catch {}
}

/**
 * Soumet la copie d'un élève avec garantie de livraison :
 * - Identifiant unique anti-collision (UUID) même si 50 élèves envoient à la même milliseconde
 * - Jusqu'à 5 tentatives automatiques avec backoff exponentiel + jitter aléatoire
 * - File d'attente de synchronisation persistante en local si la connexion est coupée
 */
export async function submitStudentEvaluationGuaranteed(
  submission: Omit<StudentSubmission, 'id' | 'submittedAt' | 'status'> & { id?: string; submittedAt?: string },
  onRetryAttempt?: (attempt: number, maxAttempts: number) => void
): Promise<GuaranteedSubmitResult> {
  const payload: StudentSubmission = {
    ...submission,
    id: submission.id || generateCollisionProofId('sub'),
    submittedAt: submission.submittedAt || new Date().toISOString(),
    lastAutoSavedAt: new Date().toISOString(),
    status: 'submitted',
  };

  // Sauvegarder immédiatement dans la file locale avant même l'envoi réseau (zéro perte possible)
  enqueuePendingSubmission(payload);

  const maxAttempts = 5;
  const baseDelays = [0, 400, 950, 1800, 3200];
  let lastError = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (attempt > 1) {
      onRetryAttempt?.(attempt, maxAttempts);
      const jitter = Math.floor(Math.random() * 350);
      await new Promise(resolve => setTimeout(resolve, (baseDelays[attempt - 1] || 2000) + jitter));
    }

    const result = await postSubmissionOnce(payload, 25000);
    if (result.ok && result.submission) {
      const saved = result.submission;
      dequeuePendingSubmission(saved.evaluationId, saved.studentNumber);
      const locals = getLocalSubmissions().filter(
        s =>
          s &&
          !(
            s.evaluationId === saved.evaluationId &&
            normalizeMatStrictLocal(s.studentNumber) === normalizeMatStrictLocal(saved.studentNumber)
          )
      );
      locals.unshift(saved);
      saveLocalSubmissions(locals);
      return { submission: saved, syncedToServer: true, attempts: attempt };
    }
    lastError = result.error || 'Échec de communication avec le serveur';
    console.warn(`[EvaluationService] Tentative soumission ${attempt}/${maxAttempts} échouée:`, lastError);
  }

  // Conserver dans le cache local + file d'attente pour renvoi automatique dès retour réseau
  const locals = getLocalSubmissions().filter(
    s =>
      s &&
      !(
        s.evaluationId === payload.evaluationId &&
        normalizeMatStrictLocal(s.studentNumber) === normalizeMatStrictLocal(payload.studentNumber)
      )
  );
  locals.unshift(payload);
  saveLocalSubmissions(locals);

  return {
    submission: payload,
    syncedToServer: false,
    attempts: maxAttempts,
    errorMessage: lastError,
  };
}

/**
 * Renvoie automatiquement toutes les copies mises en file d'attente hors-ligne.
 */
export async function flushPendingSubmissions(): Promise<{ synced: number; remaining: number }> {
  const queue = getPendingSubmissionsQueue();
  if (queue.length === 0) return { synced: 0, remaining: 0 };

  let synced = 0;
  const remaining: StudentSubmission[] = [];

  for (const sub of queue) {
    const result = await postSubmissionOnce(sub, 20000);
    if (result.ok && result.submission) {
      synced++;
      const locals = getLocalSubmissions().filter(
        s =>
          s &&
          !(
            s.evaluationId === result.submission!.evaluationId &&
            normalizeMatStrictLocal(s.studentNumber) === normalizeMatStrictLocal(result.submission!.studentNumber)
          )
      );
      locals.unshift(result.submission);
      saveLocalSubmissions(locals);
    } else {
      remaining.push(sub);
    }
  }

  savePendingSubmissionsQueue(remaining);
  return { synced, remaining: remaining.length };
}

export async function submitStudentEvaluation(
  submission: Omit<StudentSubmission, 'id' | 'submittedAt' | 'status'> & { id?: string }
): Promise<StudentSubmission> {
  const res = await submitStudentEvaluationGuaranteed(submission);
  return res.submission;
}

export async function getSubmissionsForEvaluation(evaluationId: string): Promise<StudentSubmission[]> {
  // Tenter de synchroniser d'abord toute copie en attente locale avant de lire le serveur
  await flushPendingSubmissions().catch(() => {});
  try {
    const res = await fetch(`${API_BASE}?action=submissions&evalId=${encodeURIComponent(evaluationId)}`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        const serverSubs = data.filter((s): s is StudentSubmission => Boolean(s && typeof s === 'object'));
        // Compléter avec toute copie encore en file d'attente locale non synchronisée pour cette évaluation
        const pendingForEval = getPendingSubmissionsQueue().filter(p => p && p.evaluationId === evaluationId);
        if (pendingForEval.length > 0) {
          const existingMats = new Set(serverSubs.map(s => normalizeMatStrictLocal(s.studentNumber)));
          for (const p of pendingForEval) {
            if (!existingMats.has(normalizeMatStrictLocal(p.studentNumber))) {
              serverSubs.unshift(p);
            }
          }
        }
        return serverSubs;
      }
    }
  } catch (err) {
    console.warn('[EvaluationService] API offline, recherche submissions locales');
  }

  return getLocalSubmissions().filter(s => s && s.evaluationId === evaluationId);
}

export async function getAllSubmissions(): Promise<StudentSubmission[]> {
  try {
    const res = await fetch(`${API_BASE}?action=submissions`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        return data.filter((s): s is StudentSubmission => Boolean(s && typeof s === 'object'));
      }
    }
  } catch (err) {
    console.warn('[EvaluationService] API offline, utilisation cache submissions');
  }
  return getLocalSubmissions();
}

export async function getStudentSubmission(accessCode: string, studentNumber: string, evaluationId?: string): Promise<StudentSubmission | null> {
  const code = accessCode.trim().toUpperCase();
  const num = studentNumber.trim();
  const normNum = num.toLowerCase();
  const normStrict = normalizeMatStrictLocal(num);

  // Tenter d'abord d'envoyer toute copie en file d'attente hors-ligne avant d'interroger le serveur
  await flushPendingSubmissions().catch(() => {});

  // Vérifier si une copie de cet élève attend encore dans la file hors-ligne
  const pendingMatch = getPendingSubmissionsQueue().find(
    s =>
      s &&
      (s.accessCode?.trim().toUpperCase() === code || (evaluationId && s.evaluationId === evaluationId)) &&
      normalizeMatStrictLocal(s.studentNumber) === normStrict
  );

  try {
    const params = new URLSearchParams({
      action: 'student_submission',
      accessCode: code,
      studentNumber: num,
    });
    if (evaluationId) params.set('evalId', evaluationId);

    const res = await fetch(`${API_BASE}?${params.toString()}`, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data && data.submission) {
        const freshSub = data.submission as StudentSubmission;
        // Mettre à jour le cache local avec la version fraîche (ex: nouvellement corrigée)
        const locals = getLocalSubmissions();
        const existingIdx = locals.findIndex(s => s && s.id === freshSub.id);
        if (existingIdx >= 0) {
          locals[existingIdx] = freshSub;
        } else {
          locals.unshift(freshSub);
        }
        saveLocalSubmissions(locals);
        return freshSub;
      }
      // Si une copie est encore en file d'attente locale (hors-ligne), NE PAS l'effacer !
      if (pendingMatch) return pendingMatch;

      // Le serveur répond 200 OK avec submission: null -> aucune copie (ou copie supprimée par l'enseignant)
      const locals = getLocalSubmissions().filter(
        s => s && !(
          (s.accessCode?.trim().toUpperCase() === code || (evaluationId && s.evaluationId === evaluationId)) &&
          (s.studentNumber?.trim().toLowerCase() === normNum || normalizeMatStrictLocal(s.studentNumber) === normStrict)
        )
      );
      saveLocalSubmissions(locals);
      try {
        localStorage.removeItem(`ib_locked_${code}_${num}`);
        if (evaluationId) localStorage.removeItem(`ib_locked_${evaluationId}_${num}`);
      } catch {}
      return null;
    }
  } catch (err) {
    console.warn('[EvaluationService] API offline pour student submission');
  }

  if (pendingMatch) return pendingMatch;

  const locals = getLocalSubmissions();
  const found = locals.find(
    s => s &&
         (s.accessCode?.trim().toUpperCase() === code || (evaluationId && s.evaluationId === evaluationId)) &&
         (s.studentNumber?.trim().toLowerCase() === normNum || normalizeMatStrictLocal(s.studentNumber) === normStrict)
  );
  return found || null;
}

export async function gradeSubmission(
  submissionId: string,
  gradingData: {
    criteriaScores: Record<string, number>;
    criteriaDescriptors?: Record<string, CriterionRubricAssessment>;
    totalScore: number;
    overallFeedback: string;
    answers: StudentAnswer[];
    gradedBy: string;
  }
): Promise<StudentSubmission> {
  try {
    const res = await fetch(`${API_BASE}?action=grade`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ submissionId, ...gradingData }),
    });

    if (res.ok) {
      const data = await res.json().catch(() => null);
      const updated = (data?.submission && typeof data.submission === 'object' ? data.submission : null) as StudentSubmission | null;
      if (updated && updated.id) {
        const locals = getLocalSubmissions();
        const idx = locals.findIndex(s => s && s.id === updated.id);
        if (idx >= 0) {
          locals[idx] = updated;
        } else {
          locals.unshift(updated);
        }
        saveLocalSubmissions(locals);
        return updated;
      }
    }
  } catch (err) {
    console.warn('[EvaluationService] API grade offline, mise à jour locale');
  }

  const locals = getLocalSubmissions();
  const idx = locals.findIndex(s => s && s.id === submissionId);
  if (idx !== -1) {
    locals[idx] = {
      ...locals[idx],
      ...gradingData,
      status: 'graded',
      gradedAt: new Date().toISOString(),
    };
    saveLocalSubmissions(locals);
    return locals[idx];
  }

  throw new Error('Soumission non trouvée pour correction');
}

// ── Utilitaires Officiels IB PEI : Grille Niveau / Descripteur de réalisation ─

export function scoreToRubricBand(score: number): '0' | '1–2' | '3–4' | '5–6' | '7–8' {
  const s = Math.max(0, Math.min(8, Math.round(Number(score) || 0)));
  if (s <= 0) return '0';
  if (s <= 2) return '1–2';
  if (s <= 4) return '3–4';
  if (s <= 6) return '5–6';
  return '7–8';
}

export function parseRubricBandRange(levelStr: string): [number, number] {
  const nums = String(levelStr || '').match(/\d+/g);
  if (!nums || nums.length === 0) return [0, 0];
  const min = parseInt(nums[0], 10);
  const max = nums.length >= 2 ? parseInt(nums[1], 10) : min;
  return [Math.min(min, max), Math.max(min, max)];
}

/**
 * Retourne la grille complète officielle `Niveau | Descripteur de réalisation` (0, 1–2, 3–4, 5–6, 7–8)
 * pour un critère donné, en combinant :
 *  1) la grille embarquée dans l'évaluation (`assessment.rubricRows`),
 *  2) les objectifs/rubriques IB personnalisés enregistrés par l'enseignant (`ibCriteriaService`),
 *  3) les descripteurs standards PEI de la matière.
 */
export function getEffectiveRubricRowsForCriterion(
  assessment: AssessmentData | undefined,
  subject?: string,
  grade?: string
): { level: string; descriptor: string }[] {
  const isEn = isEnglishEvaluationSubject(subject);
  const zeroDescriptor = isEn
    ? 'The student does not reach a standard described by any of the descriptors below.'
    : "L'élève n'atteint aucun des niveaux décrits par les descripteurs ci-dessous.";

  let baseRows: { level: string; descriptor: string }[] = [];

  if (assessment?.rubricRows && assessment.rubricRows.length > 0) {
    baseRows = assessment.rubricRows
      .filter(r => r && (r.level || r.descriptor))
      .map(r => ({
        level: stripHtmlTags(r.level || '').replace(/-/g, '–').trim(),
        descriptor: stripHtmlTags(r.descriptor || '').trim(),
      }));
  }

  // Compléter depuis la configuration IB officielle sauvegardée par l'enseignant si absente
  if (baseRows.length === 0 && subject && grade && assessment?.criterion) {
    const critLetter = normalizeCriterionCode(assessment.criterion) as 'A' | 'B' | 'C' | 'D';
    const savedConfig = getCriteriaSync(subject, grade);
    const savedCrit = savedConfig?.criteria?.find(c => normalizeCriterionCode(c.criterion) === critLetter);
    if (savedCrit?.rubricRows && savedCrit.rubricRows.length > 0) {
      baseRows = savedCrit.rubricRows.map(r => ({
        level: stripHtmlTags(r.level || '').replace(/-/g, '–').trim(),
        descriptor: stripHtmlTags(r.descriptor || '').trim(),
      }));
    }
  }

  // Repli standard PEI de la matière
  if (baseRows.length === 0) {
    const critLetter = (normalizeCriterionCode(assessment?.criterion) || 'A') as 'A' | 'B' | 'C' | 'D';
    const fallbackAssessment = createFallbackAssessmentForCriterion(
      ['A', 'B', 'C', 'D'].includes(critLetter) ? critLetter : 'A',
      subject || '',
      grade || '',
      '',
      '',
      assessment?.criterionName
    );
    baseRows = (fallbackAssessment.rubricRows || []).map(r => ({
      level: stripHtmlTags(r.level || '').replace(/-/g, '–').trim(),
      descriptor: stripHtmlTags(r.descriptor || '').trim(),
    }));
  }

  // Toujours garantir la présence du Niveau 0 en tête de grille
  const hasZero = baseRows.some(r => {
    const [min, max] = parseRubricBandRange(r.level);
    return min === 0 && max === 0;
  });

  const normalized = hasZero ? [...baseRows] : [{ level: '0', descriptor: zeroDescriptor }, ...baseRows];
  return normalized.sort((a, b) => parseRubricBandRange(a.level)[0] - parseRubricBandRange(b.level)[0]);
}

/**
 * Trouve exactement la ligne `Niveau | Descripteur de réalisation` correspondant à un niveau chiffré (0 à 8).
 */
export function findRubricRowForScore(
  rubricRows: { level: string; descriptor: string }[],
  score: number,
  isEn = false
): { levelBand: string; descriptor: string } {
  const s = Math.max(0, Math.min(8, Math.round(Number(score) || 0)));
  const band = scoreToRubricBand(s);

  const exact = (rubricRows || []).find(r => {
    const [min, max] = parseRubricBandRange(r.level);
    return s >= min && s <= max;
  });

  if (exact && exact.descriptor) {
    return {
      levelBand: exact.level || band,
      descriptor: stripHtmlTags(exact.descriptor),
    };
  }

  const defaultDescriptorsFr: Record<string, string> = {
    '0': "L'élève n'atteint aucun des niveaux décrits par les descripteurs ci-dessous.",
    '1–2': "L'élève démontre une maîtrise limitée des aspects du critère et nécessite un accompagnement soutenu.",
    '3–4': "L'élève démontre une maîtrise de base / partielle des aspects du critère dans des situations simples.",
    '5–6': "L'élève démontre une bonne maîtrise des aspects du critère avec une démarche structurée et pertinente.",
    '7–8': "L'élève démontre une maîtrise approfondie, rigoureuse et complète de l'ensemble des aspects du critère.",
  };
  const defaultDescriptorsEn: Record<string, string> = {
    '0': 'The student does not reach a standard described by any of the descriptors below.',
    '1–2': 'The student demonstrates limited understanding and application of the criterion aspects.',
    '3–4': 'The student demonstrates basic / partial understanding of the criterion aspects in simple contexts.',
    '5–6': 'The student demonstrates good, clear understanding and accurate application of the criterion aspects.',
    '7–8': 'The student demonstrates thorough, rigorous, and perceptive mastery of all criterion aspects.',
  };

  return {
    levelBand: band,
    descriptor: (isEn ? defaultDescriptorsEn : defaultDescriptorsFr)[band] || '',
  };
}

/**
 * Calcule le niveau de réalisation d'un critère sur 0–8 selon l'approche IB « meilleur ajustement » (best-fit)
 * à partir des niveaux obtenus sur les questions de CE critère uniquement (jamais divisé entre critères).
 */
export function computeBestFitCriterionLevel(questionScores: number[], maxPoints = 8): number {
  const valid = (questionScores || [])
    .map(n => Number(n))
    .filter(n => !Number.isNaN(n) && n >= 0);
  if (valid.length === 0) return 0;
  // Si toutes les questions du critère sont au niveau 0 (non traitées ou aucun descripteur atteint) -> Niveau 0
  if (valid.every(v => v <= 0)) return 0;

  // Meilleur ajustement IB : moyenne pondérée équilibrée des niveaux atteints sur les tâches du critère,
  // bornée strictement sur la pleine échelle 0–maxPoints (jamais divisée par le nombre de critères).
  const avg = valid.reduce((acc, v) => acc + v, 0) / valid.length;
  return Math.max(0, Math.min(maxPoints || 8, Math.round(avg)));
}

// ── AI Automatic Grading (Gemini + Repli Intelligent Local PEI) ───────────────

export interface AIGradingResult {
  criteriaScores: Record<string, number>;
  criteriaDescriptors: Record<string, CriterionRubricAssessment>;
  totalScore: number;
  overallFeedback: string;
  strengths: string[];
  areasForImprovement: string[];
  answersGrading: {
    criterion: string;
    exerciseIndex: number;
    suggestedScore: number; // 0-8 (selon le Descripteur de réalisation exact de la question)
    levelBand: string; // "0" | "1–2" | "3–4" | "5–6" | "7–8"
    matchedDescriptor: string; // Descripteur de réalisation correspondant à cette question
    comment: string;
  }[];
}

/**
 * Construit le texte complet de la réponse d'un élève (incluant les sous-questions 1), 2), 3) éventuelles).
 */
function extractFullStudentResponseText(ans: StudentAnswer): string {
  const parts: string[] = [];
  if (ans.studentResponse && ans.studentResponse.trim()) {
    parts.push(ans.studentResponse.trim());
  }
  if (ans.subAnswers && typeof ans.subAnswers === 'object') {
    const subEntries = Object.entries(ans.subAnswers)
      .map(([k, v]) => {
        const resp = (v?.response || '').trim();
        return resp ? `[${k}] ${resp}` : '';
      })
      .filter(Boolean);
    if (subEntries.length > 0) {
      parts.push(subEntries.join(' | '));
    }
  }
  return parts.join('\n').trim();
}

function normalizeAnswerComparisonText(raw?: string): string {
  return stripHtmlTags(String(raw || ''))
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Moteur de correction critériée PEI locale intelligente (fallback instantané si le serveur IA est indisponible).
 * Évalue CHAQUE question séparément sur sa grille `Niveau | Descripteur de réalisation` (0 à 8)
 * et détermine chaque critère indépendamment sur 0–8 (sans jamais diviser la note entre critères).
 */
function generateSmartLocalIBGrading(
  evaluation: OnlineEvaluation,
  submission: StudentSubmission
): AIGradingResult {
  const isEn = isEnglishEvaluationSubject(evaluation.subject);
  const answersGrading: AIGradingResult['answersGrading'] = [];
  const scoresByCriterion: Record<string, number[]> = {};
  let answeredCount = 0;
  let totalQuestions = 0;

  const rubricCache: Record<string, { level: string; descriptor: string }[]> = {};
  (evaluation.assessments || []).forEach(a => {
    const key = normalizeCriterionCode(a.criterion) || a.criterion;
    rubricCache[key] = getEffectiveRubricRowsForCriterion(a, evaluation.subject, evaluation.grade);
  });

  (submission.answers || []).forEach((ans, idx) => {
    totalQuestions++;
    const critKey = normalizeCriterionCode(ans.criterion) || ans.criterion;
    const critObj = (evaluation.assessments || []).find(
      a => normalizeCriterionCode(a.criterion) === critKey
    );
    const exObj = critObj?.exercises?.[ans.exerciseIndex];
    const rubricRows =
      rubricCache[critKey] || getEffectiveRubricRowsForCriterion(critObj, evaluation.subject, evaluation.grade);
    const fullStudentText = extractFullStudentResponseText(ans);
    const cleanTitle = stripHtmlTags(ans.exerciseTitle || exObj?.title || `Question ${idx + 1}`);
    const hasDrawing = answerHasDrawing(ans);

    if (!scoresByCriterion[critKey]) {
      scoresByCriterion[critKey] = [];
    }

    // Cas 0 : Aucune réponse fournie ni dessin -> Note minimale 1/8 (jamais 0) alignée sur la bande 1–2 de la grille du critère
    if ((!fullStudentText || fullStudentText === '(Aucune réponse fournie)' || fullStudentText === '(Sans réponse)') && !hasDrawing) {
      const matched = findRubricRowForScore(rubricRows, 1, isEn);
      scoresByCriterion[critKey].push(1);
      answersGrading.push({
        criterion: ans.criterion,
        exerciseIndex: ans.exerciseIndex,
        suggestedScore: 1,
        levelBand: matched.levelBand,
        matchedDescriptor: matched.descriptor,
        comment: isEn
          ? `Level 1/8 (Band ${matched.levelBand}) — No answer provided for "${cleanTitle}" (minimum level 1 applied in accordance with Criterion ${critKey}'s rubric). Descriptor: "${matched.descriptor}" Be sure to address every required aspect of Criterion ${critKey}.`
          : `Niveau 1/8 (Bande ${matched.levelBand}) — Aucune réponse fournie pour « ${cleanTitle} » (note minimale de 1 appliquée dans le respect de la grille du Critère ${critKey}). Descripteur correspondant : « ${matched.descriptor} ». Veillez à traiter chaque aspect du Critère ${critKey}.`,
      });
      return;
    }

    answeredCount++;

    // Cas 0b : Dessin / figure seul sans texte
    if ((!fullStudentText || fullStudentText === '(Aucune réponse fournie)') && hasDrawing) {
      const score = exObj?.type === 'drawing' ? 6 : 5;
      const matched = findRubricRowForScore(rubricRows, score, isEn);
      scoresByCriterion[critKey].push(score);
      answersGrading.push({
        criterion: ans.criterion,
        exerciseIndex: ans.exerciseIndex,
        suggestedScore: score,
        levelBand: matched.levelBand,
        matchedDescriptor: matched.descriptor,
        comment: isEn
          ? `Level ${score}/8 (Band ${matched.levelBand}) — Diagram/sketch provided for "${cleanTitle}". Matches descriptor: "${matched.descriptor}" Add written annotations or justification to reach level 7–8.`
          : `Niveau ${score}/8 (Bande ${matched.levelBand}) — Tracé / croquis fourni pour « ${cleanTitle} ». Correspond au descripteur : « ${matched.descriptor} ». Pensez à annoter et justifier votre figure par écrit pour viser le niveau 7–8.`,
      });
      return;
    }

    // Cas 1 : QCM ou Vrai/Faux avec réponse attendue connue
    if ((exObj?.type === 'multiple_choice' || exObj?.type === 'true_false') && exObj.correctAnswer) {
      const expected = normalizeAnswerComparisonText(exObj.correctAnswer);
      const given = normalizeAnswerComparisonText(fullStudentText);
      const isCorrect =
        Boolean(expected) &&
        (given === expected ||
          given.includes(expected) ||
          (given.length >= 2 && expected.includes(given)));
      const score = isCorrect ? 8 : 1;
      const matched = findRubricRowForScore(rubricRows, score, isEn);
      scoresByCriterion[critKey].push(score);
      answersGrading.push({
        criterion: ans.criterion,
        exerciseIndex: ans.exerciseIndex,
        suggestedScore: score,
        levelBand: matched.levelBand,
        matchedDescriptor: matched.descriptor,
        comment: isCorrect
          ? isEn
            ? `Level ${score}/8 (Band ${matched.levelBand}) — Exact answer ("${fullStudentText}") for "${cleanTitle}". Meets descriptor: "${matched.descriptor}".`
            : `Niveau ${score}/8 (Bande ${matched.levelBand}) — Réponse exacte (« ${fullStudentText} ») pour « ${cleanTitle} ». Correspond au descripteur : « ${matched.descriptor} ».`
          : isEn
          ? `Level ${score}/8 (Band ${matched.levelBand}) — Incorrect choice ("${fullStudentText}"); expected "${stripHtmlTags(exObj.correctAnswer)}". Descriptor: "${matched.descriptor}".`
          : `Niveau ${score}/8 (Bande ${matched.levelBand}) — Réponse incorrecte (« ${fullStudentText} ») ; la réponse attendue était « ${stripHtmlTags(exObj.correctAnswer)} ». Descripteur : « ${matched.descriptor} ».`,
      });
      return;
    }

    // Cas 2 : Exercice avec sous-questions disposant de corrigés individuels
    if (exObj?.subQuestions && exObj.subQuestions.length > 0) {
      const totalSubs = exObj.subQuestions.length;
      let answeredSubs = 0;
      let subScoreSum = 0;
      let gradedSubs = 0;

      exObj.subQuestions.forEach((sq, sIdx) => {
        const resSub = resolveSubQuestionResponse(ans, sq, sIdx, totalSubs);
        const subText = (resSub.response || '').trim();
        if (!subText && !resSub.drawingDataUrl) {
          gradedSubs++;
          subScoreSum += 0;
          return;
        }
        answeredSubs++;
        gradedSubs++;

        if ((sq.type === 'multiple_choice' || sq.type === 'true_false') && sq.correctAnswer) {
          const exp = normalizeAnswerComparisonText(sq.correctAnswer);
          const giv = normalizeAnswerComparisonText(subText);
          const ok = Boolean(exp) && (giv === exp || giv.includes(exp) || (giv.length >= 2 && exp.includes(giv)));
          subScoreSum += ok ? 8 : 1;
        } else if (sq.answer || sq.correctAnswer) {
          const expectedTokens = normalizeAnswerComparisonText(sq.correctAnswer || sq.answer)
            .split(/\s+/)
            .filter(w => w.length >= 3);
          const givNorm = normalizeAnswerComparisonText(subText);
          const matchedTokens = expectedTokens.filter(w => givNorm.includes(w));
          const overlap = expectedTokens.length > 0 ? matchedTokens.length / expectedTokens.length : 0;
          if (overlap >= 0.55) subScoreSum += 8;
          else if (overlap >= 0.35) subScoreSum += 6;
          else if (overlap >= 0.18) subScoreSum += 4;
          else subScoreSum += subText.split(/\s+/).length >= 8 ? 3 : 2;
        } else {
          const wc = subText.split(/\s+/).filter(Boolean).length;
          if (wc >= 18) subScoreSum += 7;
          else if (wc >= 9) subScoreSum += 5;
          else if (wc >= 3) subScoreSum += 3;
          else subScoreSum += 2;
        }
      });

      const suggestedScore = gradedSubs > 0 ? Math.max(1, Math.min(8, Math.round(subScoreSum / gradedSubs))) : 1;
      const matched = findRubricRowForScore(rubricRows, suggestedScore, isEn);
      scoresByCriterion[critKey].push(suggestedScore);

      answersGrading.push({
        criterion: ans.criterion,
        exerciseIndex: ans.exerciseIndex,
        suggestedScore,
        levelBand: matched.levelBand,
        matchedDescriptor: matched.descriptor,
        comment: isEn
          ? `Level ${suggestedScore}/8 (Band ${matched.levelBand}) — ${answeredSubs}/${totalSubs} sub-question(s) answered on "${cleanTitle}". Matched descriptor: "${matched.descriptor}".`
          : `Niveau ${suggestedScore}/8 (Bande ${matched.levelBand}) — ${answeredSubs}/${totalSubs} sous-question(s) traitée(s) pour « ${cleanTitle} ». Descripteur correspondant : « ${matched.descriptor} ».`,
      });
      return;
    }

    // Cas 3 : Question ouverte / légendes / texte à trous — évaluation selon le corrigé et les descripteurs PEI (0-8)
    const wordCount = fullStudentText.split(/\s+/).filter(Boolean).length;
    const hasNumbersOrMath = /[0-9=+\-*/^√%()×÷≤≥≠]/.test(fullStudentText);
    const hasReasoningConnectors =
      /\b(car|parce que|donc|ainsi|or|puisque|on sait que|d'après|selon|permet|implique|conséquence|effet|en effet|conclusion|because|therefore|thus|since|however)\b/i.test(
        fullStudentText
      );

    let keywordRatio = -1;
    const referenceText = exObj?.correctAnswer || exObj?.answer || '';
    if (referenceText) {
      const expectedWords = normalizeAnswerComparisonText(referenceText)
        .split(/\s+/)
        .filter(w => w.length >= 4);
      if (expectedWords.length > 0) {
        const lowerStudent = normalizeAnswerComparisonText(fullStudentText);
        const matchedW = expectedWords.filter(w => lowerStudent.includes(w));
        keywordRatio = matchedW.length / expectedWords.length;
      }
    }

    let suggestedScore = 3;
    if (keywordRatio >= 0) {
      if (keywordRatio >= 0.55 && (wordCount >= 12 || hasNumbersOrMath)) suggestedScore = 8;
      else if (keywordRatio >= 0.42) suggestedScore = 7;
      else if (keywordRatio >= 0.28) suggestedScore = 6;
      else if (keywordRatio >= 0.16) suggestedScore = 5;
      else if (keywordRatio >= 0.08) suggestedScore = 3;
      else suggestedScore = wordCount >= 10 ? 2 : 1;
    } else {
      if (wordCount >= 30 && (hasReasoningConnectors || hasNumbersOrMath)) suggestedScore = 7;
      else if (wordCount >= 16 || (wordCount >= 8 && hasNumbersOrMath)) suggestedScore = 5;
      else if (wordCount >= 6) suggestedScore = 4;
      else suggestedScore = 2;
    }

    const matched = findRubricRowForScore(rubricRows, suggestedScore, isEn);
    scoresByCriterion[critKey].push(suggestedScore);

    const comment = isEn
      ? `Level ${suggestedScore}/8 (Band ${matched.levelBand}) on "${cleanTitle}". Matched descriptor: "${matched.descriptor}" ${
          suggestedScore >= 7
            ? 'Clear, rigorous, and well-justified response.'
            : suggestedScore >= 5
            ? 'Relevant response; deepen precision and justification to reach level 7–8.'
            : 'Partial or limited elements; review the key concepts and justify each step clearly.'
        }`
      : `Niveau ${suggestedScore}/8 (Bande ${matched.levelBand}) pour « ${cleanTitle} ». Descripteur correspondant : « ${matched.descriptor} » ${
          suggestedScore >= 7
            ? 'Raisonnement structuré, précis et conforme aux exigences du critère.'
            : suggestedScore >= 5
            ? "Les éléments essentiels sont présents ; approfondissez la justification et la terminologie pour atteindre le niveau 7–8."
            : 'Éléments encore partiels ou insuffisants ; reprenez les notions clés et justifiez chaque étape de votre démarche.'
        }`;

    answersGrading.push({
      criterion: ans.criterion,
      exerciseIndex: ans.exerciseIndex,
      suggestedScore,
      levelBand: matched.levelBand,
      matchedDescriptor: matched.descriptor,
      comment,
    });
  });

  // Calcul indépendant de chaque critère sur 0–8 (JAMAIS divisé entre critères) + descripteur atteint
  const criteriaScores: Record<string, number> = {};
  const criteriaDescriptors: Record<string, CriterionRubricAssessment> = {};
  (evaluation.assessments || []).forEach(a => {
    const critKey = normalizeCriterionCode(a.criterion) || a.criterion;
    const rubricRows = rubricCache[critKey] || getEffectiveRubricRowsForCriterion(a, evaluation.subject, evaluation.grade);
    const arr = scoresByCriterion[critKey] || [];
    const finalCritScore = Math.max(1, computeBestFitCriterionLevel(arr, a.maxPoints || 8));
    criteriaScores[critKey] = finalCritScore;

    const matchedCritRow = findRubricRowForScore(rubricRows, finalCritScore, isEn);
    criteriaDescriptors[critKey] = {
      levelBand: matchedCritRow.levelBand,
      descriptor: matchedCritRow.descriptor,
      justification: isEn
        ? `Best-fit level ${finalCritScore}/8 (Band ${matchedCritRow.levelBand}) evaluated independently on Criterion ${critKey}.`
        : `Niveau ${finalCritScore}/8 (Bande ${matchedCritRow.levelBand}) attribué par meilleur ajustement indépendant sur le Critère ${critKey}.`,
    };
  });

  const critEntries = Object.entries(criteriaScores);
  const avgRatio =
    critEntries.length > 0
      ? critEntries.reduce((acc, [, v]) => acc + (Number(v) || 0) / 8, 0) / critEntries.length
      : 0;
  const totalScore = Object.values(criteriaScores).reduce((sum, val) => sum + (Number(val) || 0), 0);
  const criteriaSummaryLabel = critEntries
    .map(([c, v]) => (isEn ? `Criterion ${c}: ${v}/8 (${scoreToRubricBand(v)})` : `Critère ${c} : ${v}/8 (Niveau ${scoreToRubricBand(v)})`))
    .join(' · ');

  const strengths: string[] = [];
  const areasForImprovement: string[] = [];

  if (answeredCount === totalQuestions && totalQuestions > 0) {
    strengths.push(
      isEn
        ? 'All tasks in the assessment were attempted thoughtfully.'
        : "L'ensemble des tâches de l'évaluation a été traité avec sérieux."
    );
  } else if (answeredCount > 0) {
    strengths.push(
      isEn
        ? `Engagement demonstrated across ${answeredCount} completed task(s).`
        : `Implication démontrée sur ${answeredCount} tâche(s) traitée(s).`
    );
    areasForImprovement.push(
      isEn
        ? 'Manage time carefully to answer every question in each criterion.'
        : 'Veiller à répondre à la totalité des questions posées dans chaque critère.'
    );
  }

  if (avgRatio >= 0.7) {
    strengths.push(
      isEn
        ? 'Strong command of the evaluated MYP achievement descriptors.'
        : 'Très bonne maîtrise des descripteurs de réalisation PEI évalués.'
    );
    areasForImprovement.push(
      isEn
        ? 'Maintain precise disciplinary vocabulary and thorough justifications to consistently reach level 7–8.'
        : "Poursuivre la précision du vocabulaire disciplinaire et l'argumentation détaillée pour consolider le niveau 7–8."
    );
  } else if (avgRatio >= 0.45) {
    strengths.push(
      isEn
        ? 'Core unit concepts are understood.'
        : "Compréhension globale des notions fondamentales de l'unité."
    );
    areasForImprovement.push(
      isEn
        ? 'Align each answer closely with the rubric descriptors by justifying every step.'
        : 'Aligner davantage chaque réponse sur les descripteurs de réalisation en explicitant toutes les étapes du raisonnement.'
    );
  } else {
    strengths.push(
      isEn
        ? 'Initial engagement with the assessment criteria.'
        : 'Prise de contact avec les objectifs évalués.'
    );
    areasForImprovement.push(
      isEn
        ? 'Review foundational concepts and use the criterion descriptors to structure complete answers.'
        : "Revoir les notions fondamentales de l'unité et s'appuyer sur les descripteurs de réalisation pour rédiger des réponses complètes."
    );
  }

  const cleanEvalTitle = stripHtmlTags(evaluation.title);
  const overallFeedback = isEn
    ? avgRatio >= 0.7
      ? `Strong work by ${submission.studentName} (${criteriaSummaryLabel}) on "${cleanEvalTitle}". Each criterion was evaluated independently on /8 against its official MYP achievement descriptors.`
      : avgRatio >= 0.45
      ? `Encouraging work by ${submission.studentName} (${criteriaSummaryLabel}) on "${cleanEvalTitle}". Foundations are understood; developing deeper justifications aligned with each criterion's descriptors will unlock higher levels.`
      : `Developing work by ${submission.studentName} (${criteriaSummaryLabel}) on "${cleanEvalTitle}". Revisiting the core lessons and addressing every question thoroughly will support clear progress.`
    : avgRatio >= 0.7
    ? `Très bon travail d'ensemble de ${submission.studentName} (${criteriaSummaryLabel}) sur « ${cleanEvalTitle} ». Chaque critère a été évalué indépendamment sur 8 selon ses descripteurs de réalisation officiels du PEI.`
    : avgRatio >= 0.45
    ? `Ensemble encourageant de ${submission.studentName} (${criteriaSummaryLabel}) sur « ${cleanEvalTitle} ». Les bases sont comprises ; un effort supplémentaire dans la justification détaillée conformément aux descripteurs de réalisation permettra d'atteindre les niveaux supérieurs.`
    : `Travail encore fragile pour ${submission.studentName} (${criteriaSummaryLabel}) sur « ${cleanEvalTitle} ». Il est important de reprendre les notions clés de l'unité et de répondre de manière complète et justifiée à chaque question pour progresser.`;

  return {
    criteriaScores,
    criteriaDescriptors,
    totalScore,
    overallFeedback,
    strengths,
    areasForImprovement,
    answersGrading,
  };
}

function normalizeCriterionCode(raw?: string): string {
  const clean = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/^CRIT[ÈE]RE\s*/i, '')
    .replace(/^CRITERION\s*/i, '')
    .trim();
  const match = clean.match(/[A-D]/);
  return match ? match[0] : clean;
}

function isEnglishEvaluationSubject(subject?: string): boolean {
  return /\b(english|anglais)\b/i.test(String(subject || ''));
}

function answerHasDrawing(ans: StudentAnswer): boolean {
  return Boolean(
    ans.drawingDataUrl ||
      (ans.subAnswers && Object.values(ans.subAnswers).some(sa => Boolean(sa?.drawingDataUrl)))
  );
}

function isZeroLevelDescriptorText(text?: string): boolean {
  const norm = String(text || '').toLowerCase();
  return (
    norm.includes("n'atteint aucun") ||
    norm.includes('n’atteint aucun') ||
    norm.includes('does not reach a standard') ||
    norm.includes('aucun des niveaux')
  );
}

/**
 * Aligne de manière résiliente les notes (1–8 pour la correction IA, 0–8 sinon), descripteurs de niveau et commentaires renvoyés par l'IA
 * sur les questions exactes de la copie (tolère "Critère A" vs "A" et index 0-based vs 1-based).
 */
function alignAnswersGradingToSubmission(
  evaluation: OnlineEvaluation,
  submissionAnswers: StudentAnswer[],
  rawAnswersGrading: Array<{
    criterion?: string;
    exerciseIndex?: number | string;
    suggestedScore?: number | string;
    levelBand?: string;
    matchedDescriptor?: string;
    comment?: string;
  }>,
  fallbackAnswersGrading: AIGradingResult['answersGrading'],
  minScore = 0
): AIGradingResult['answersGrading'] {
  const isEn = isEnglishEvaluationSubject(evaluation.subject);
  const rawList = Array.isArray(rawAnswersGrading) ? rawAnswersGrading : [];
  const usedRawIndices = new Set<number>();

  return submissionAnswers.map((ans, idx) => {
    const targetCrit = normalizeCriterionCode(ans.criterion);
    const targetExIdx = Number(ans.exerciseIndex);
    const critObj = (evaluation.assessments || []).find(a => normalizeCriterionCode(a.criterion) === targetCrit);
    const rubricRows = getEffectiveRubricRowsForCriterion(critObj, evaluation.subject, evaluation.grade);

    // 1. Correspondance exacte (critère + exerciseIndex 0-based)
    let matchedIdx = rawList.findIndex(
      (g, i) =>
        !usedRawIndices.has(i) &&
        normalizeCriterionCode(g?.criterion) === targetCrit &&
        Number(g?.exerciseIndex) === targetExIdx &&
        (Boolean(String(g?.comment || '').trim()) || g?.suggestedScore !== undefined)
    );

    // 2. Correspondance 1-based si le modèle a numéroté à partir de 1
    if (matchedIdx === -1) {
      matchedIdx = rawList.findIndex(
        (g, i) =>
          !usedRawIndices.has(i) &&
          normalizeCriterionCode(g?.criterion) === targetCrit &&
          Number(g?.exerciseIndex) === targetExIdx + 1 &&
          (Boolean(String(g?.comment || '').trim()) || g?.suggestedScore !== undefined)
      );
    }

    // 3. Correspondance positionnelle globale si le critère correspond (ou n'a pas été précisé)
    if (matchedIdx === -1 && rawList[idx] && !usedRawIndices.has(idx)) {
      const candidate = rawList[idx];
      const candCrit = normalizeCriterionCode(candidate?.criterion);
      if ((!candCrit || candCrit === targetCrit) && (Boolean(String(candidate?.comment || '').trim()) || candidate?.suggestedScore !== undefined)) {
        matchedIdx = idx;
      }
    }

    const fallback =
      fallbackAnswersGrading.find(
        f => normalizeCriterionCode(f.criterion) === targetCrit && Number(f.exerciseIndex) === targetExIdx
      ) || fallbackAnswersGrading[idx];

    if (matchedIdx !== -1) {
      usedRawIndices.add(matchedIdx);
      const matched = rawList[matchedIdx];
      const parsedScore = matched.suggestedScore !== undefined && matched.suggestedScore !== null && matched.suggestedScore !== ''
        ? Number(matched.suggestedScore)
        : NaN;
      const finalScore = !Number.isNaN(parsedScore)
        ? Math.max(minScore, Math.min(critObj?.maxPoints || 8, Math.round(parsedScore)))
        : Math.max(minScore, fallback?.suggestedScore ?? minScore);

      // Toujours aligner levelBand et matchedDescriptor sur la grille officielle du critère pour ce niveau
      const rubricMatch = findRubricRowForScore(rubricRows, finalScore, isEn);
      const rawMatchedDesc = String(matched.matchedDescriptor || '').trim();
      const finalDescriptor =
        rawMatchedDesc && !(finalScore >= 1 && isZeroLevelDescriptorText(rawMatchedDesc))
          ? rawMatchedDesc
          : rubricMatch.descriptor;

      return {
        criterion: ans.criterion,
        exerciseIndex: ans.exerciseIndex,
        suggestedScore: finalScore,
        levelBand: rubricMatch.levelBand,
        matchedDescriptor: finalDescriptor,
        comment:
          String(matched.comment || '').trim() ||
          fallback?.comment ||
          `Niveau ${finalScore}/8 (${rubricMatch.levelBand}) — ${rubricMatch.descriptor}`,
      };
    }

    const fbScore = Math.max(minScore, fallback?.suggestedScore ?? minScore);
    const fbRubric = findRubricRowForScore(rubricRows, fbScore, isEn);
    return {
      criterion: ans.criterion,
      exerciseIndex: ans.exerciseIndex,
      suggestedScore: fbScore,
      levelBand: fbRubric.levelBand,
      matchedDescriptor:
        fallback?.matchedDescriptor && !(fbScore >= 1 && isZeroLevelDescriptorText(fallback.matchedDescriptor))
          ? fallback.matchedDescriptor
          : fbRubric.descriptor,
      comment:
        fallback?.comment ||
        `Niveau ${fbScore}/8 (${fbRubric.levelBand}) — ${fbRubric.descriptor}`,
    };
  });
}

function buildScoreAwareFallbackComments(
  evaluation: OnlineEvaluation,
  submission: StudentSubmission,
  currentCriteriaScores: Record<string, number>
): {
  questionComments: Record<string, string>;
  overallFeedback: string;
  strengths: string[];
  areasForImprovement: string[];
} {
  const localBase = generateSmartLocalIBGrading(evaluation, submission);
  const isEn = isEnglishEvaluationSubject(evaluation.subject);
  const questionComments: Record<string, string> = {};

  (submission.answers || []).forEach((ans, idx) => {
    const key = `${ans.criterion}_${ans.exerciseIndex}`;
    const critKey = normalizeCriterionCode(ans.criterion) || ans.criterion;
    const critObj = (evaluation.assessments || []).find(a => normalizeCriterionCode(a.criterion) === critKey);
    const rubricRows = getEffectiveRubricRowsForCriterion(critObj, evaluation.subject, evaluation.grade);
    const qScore =
      ans.score !== undefined && !Number.isNaN(Number(ans.score))
        ? Number(ans.score)
        : currentCriteriaScores[ans.criterion] ?? currentCriteriaScores[critKey];

    const localItem =
      localBase.answersGrading.find(
        g => normalizeCriterionCode(g.criterion) === critKey && g.exerciseIndex === ans.exerciseIndex
      ) || localBase.answersGrading[idx];

    const exObj = critObj?.exercises?.[ans.exerciseIndex];
    const cleanTitle = stripHtmlTags(ans.exerciseTitle || exObj?.title || `Question ${idx + 1}`);
    const fullText = extractFullStudentResponseText(ans);
    const hasDraw = answerHasDrawing(ans);

    if (qScore !== undefined && !Number.isNaN(Number(qScore)) && Number(qScore) >= 0) {
      const nScore = Math.max(0, Math.min(8, Math.round(Number(qScore))));
      const matched = findRubricRowForScore(rubricRows, nScore, isEn);
      if (!fullText && !hasDraw) {
        questionComments[key] = isEn
          ? `Level ${nScore}/8 (Band ${matched.levelBand}) — No answer provided for "${cleanTitle}". Descriptor: "${matched.descriptor}"`
          : `Niveau ${nScore}/8 (Bande ${matched.levelBand}) — Aucune réponse rédigée pour « ${cleanTitle} ». Descripteur : « ${matched.descriptor} »`;
      } else {
        questionComments[key] = isEn
          ? `Level ${nScore}/8 (Band ${matched.levelBand}) on "${cleanTitle}". Matched descriptor: "${matched.descriptor}"`
          : `Niveau ${nScore}/8 (Bande ${matched.levelBand}) pour « ${cleanTitle} ». Descripteur de réalisation correspondant : « ${matched.descriptor} »`;
      }
    } else {
      questionComments[key] = localItem?.comment || '';
    }
  });

  // Calcul du bilan global par critère séparément (jamais de somme cumulée ni de division)
  const effectiveScores: Record<string, number> = { ...localBase.criteriaScores };
  Object.entries(currentCriteriaScores || {}).forEach(([k, v]) => {
    const n = Number(v);
    const cleanKey = normalizeCriterionCode(k) || k;
    if (!Number.isNaN(n) && n >= 0) effectiveScores[cleanKey] = n;
  });

  const effectiveEntries = Object.entries(effectiveScores);
  const ratio =
    effectiveEntries.length > 0
      ? effectiveEntries.reduce((acc, [, v]) => acc + (Number(v) || 0) / 8, 0) / effectiveEntries.length
      : 0;
  const criteriaSummaryLabel = effectiveEntries
    .map(([c, v]) => (isEn ? `Criterion ${c}: ${v}/8 (${scoreToRubricBand(v)})` : `Critère ${c} : ${v}/8 (Niveau ${scoreToRubricBand(v)})`))
    .join(' · ');
  const cleanEvalTitle = stripHtmlTags(evaluation.title);

  const strengths = isEn
    ? ratio >= 0.7
      ? ['Strong grasp of key MYP concepts and clear argumentation.', 'Consistent alignment with the top achievement descriptors.']
      : ratio >= 0.45
      ? ['Good understanding of core concepts.', 'Encouraging engagement with the assessment tasks.']
      : ['Attempted the assessment tasks and engaged with the subject.', 'Initial familiarity with key vocabulary.']
    : localBase.strengths;

  const areasForImprovement = isEn
    ? ratio >= 0.7
      ? ['Continue refining precision and critical evaluation to consistently achieve top level 7–8.']
      : ratio >= 0.45
      ? ['Develop more detailed step-by-step justifications supported by evidence from the prompt.']
      : ['Review foundational unit concepts and practice writing structured, justified responses.']
    : localBase.areasForImprovement;

  const overallFeedback = isEn
    ? ratio >= 0.7
      ? `Excellent overall work by ${submission.studentName} (${criteriaSummaryLabel}) on "${cleanEvalTitle}". The evaluated MYP criteria are well mastered with clear and structured reasoning.`
      : ratio >= 0.45
      ? `Encouraging performance by ${submission.studentName} (${criteriaSummaryLabel}) on "${cleanEvalTitle}". The core concepts are understood; strengthening justifications and subject terminology will help reach higher achievement levels.`
      : `Developing performance by ${submission.studentName} (${criteriaSummaryLabel}) on "${cleanEvalTitle}". Reviewing the unit fundamentals and detailing each step of the reasoning will support steady progress.`
    : ratio >= 0.7
    ? `Très bon travail d'ensemble de ${submission.studentName} (${criteriaSummaryLabel}) sur « ${cleanEvalTitle} ». Les compétences évaluées au PEI sont solidement maîtrisées et les réponses témoignent d'une démarche rigoureuse.`
    : ratio >= 0.45
    ? `Ensemble encourageant de ${submission.studentName} (${criteriaSummaryLabel}) sur « ${cleanEvalTitle} ». Les bases sont acquises ; un effort supplémentaire dans la justification détaillée et l'emploi du vocabulaire disciplinaire permettra d'atteindre les niveaux supérieurs.`
    : `Travail encore fragile pour ${submission.studentName} (${criteriaSummaryLabel}) sur « ${cleanEvalTitle} ». Il est conseillé de reprendre les exercices clés de l'unité et de structurer systématiquement chaque justification pour progresser.`;

  return {
    questionComments,
    overallFeedback,
    strengths,
    areasForImprovement,
  };
}

export interface GeneratedCommentsResult {
  questionComments: Record<string, string>;
  overallFeedback: string;
  strengths: string[];
  areasForImprovement: string[];
}

/**
 * Génère par IA (Gemini côté serveur) les commentaires pédagogiques détaillés lors de la correction :
 * - s'appuie explicitement sur la table `Niveau | Descripteur de réalisation` de chaque critère ;
 * - respecte strictement les notes déjà saisies par l'enseignant sans jamais les modifier.
 */
export async function generateGradingCommentsWithAI(
  evaluation: OnlineEvaluation,
  submission: StudentSubmission,
  currentCriteriaScores: Record<string, number> = {},
  options?: {
    targetQuestionKey?: string;
    onlyOverall?: boolean;
    existingComments?: Record<string, string>;
  }
): Promise<GeneratedCommentsResult> {
  const isEn = isEnglishEvaluationSubject(evaluation.subject);
  const langLabel = isEn ? 'anglais' : 'français';
  const fallback = buildScoreAwareFallbackComments(evaluation, submission, currentCriteriaScores);

  const criteriaSummary = (evaluation.assessments || []).map(a => {
    const critKey = normalizeCriterionCode(a.criterion) || a.criterion;
    const rubric = getEffectiveRubricRowsForCriterion(a, evaluation.subject, evaluation.grade);
    const teacherLevel = currentCriteriaScores[a.criterion] ?? currentCriteriaScores[critKey] ?? null;
    return {
      criterion: critKey,
      name: stripHtmlTags(a.criterionName),
      maxPoints: a.maxPoints || 8,
      strands: (a.strands || []).map(s => stripHtmlTags(s)),
      teacherSelectedLevel: teacherLevel,
      matchedCriterionDescriptor:
        teacherLevel !== null ? findRubricRowForScore(rubric, teacherLevel, isEn) : null,
      rubric,
    };
  });

  const allStudentResponses = (submission.answers || []).map((ans, idx) => {
    const critKey = normalizeCriterionCode(ans.criterion) || ans.criterion;
    const critObj = (evaluation.assessments || []).find(a => normalizeCriterionCode(a.criterion) === critKey);
    const exObj = critObj?.exercises?.[ans.exerciseIndex];
    const key = `${ans.criterion}_${ans.exerciseIndex}`;
    const fullText = extractFullStudentResponseText(ans);
    const hasDraw = answerHasDrawing(ans);
    const rubric = getEffectiveRubricRowsForCriterion(critObj, evaluation.subject, evaluation.grade);
    return {
      key,
      questionIndex: idx + 1,
      criterion: critKey,
      exerciseIndex: ans.exerciseIndex,
      exerciseTitle: stripHtmlTags(ans.exerciseTitle || exObj?.title || `Exercice ${idx + 1}`),
      strandReference: stripHtmlTags(ans.criterionReference || exObj?.criterionReference || ''),
      questionText: stripHtmlTags(ans.questionContent || exObj?.content || '').slice(0, 900),
      expectedAnswer: exObj?.correctAnswer || (exObj?.answer ? stripHtmlTags(exObj.answer).slice(0, 500) : undefined),
      studentText: fullText || (hasDraw ? '(Figure / schéma géométrique ou artistique fourni par l’élève)' : '(Aucune réponse fournie)'),
      hasDrawing: hasDraw,
      questionLevel: ans.score !== undefined ? ans.score : null,
      questionMatchedDescriptor:
        ans.score !== undefined ? findRubricRowForScore(rubric, ans.score, isEn) : null,
      existingComment: options?.existingComments?.[key] || ans.teacherComment || '',
    };
  });

  // ── Mode 1 : Commentaire pour UNE seule question ciblée ──
  if (options?.targetQuestionKey) {
    const targetItem = allStudentResponses.find(r => r.key === options.targetQuestionKey);
    if (!targetItem) {
      return fallback;
    }
    const targetCrit = criteriaSummary.find(c => normalizeCriterionCode(c.criterion) === normalizeCriterionCode(targetItem.criterion));

    const systemInstruction = `Tu es un examinateur expert et bienveillant du Programme d'Éducation Intermédiaire (PEI / MYP) de l'IB.
Rédige un commentaire pédagogique précis, concret et constructif en ${langLabel} pour UNE question précise d'une copie d'élève.
- Appuie-toi explicitement sur le tableau « Niveau | Descripteur de réalisation » (0, 1–2, 3–4, 5–6, 7–8) du critère concerné.
- Analyse la réponse réelle de l'élève par rapport à l'énoncé, au corrigé attendu et au descripteur de niveau correspondant.
- Explique ce qui est réussi, identifie clairement l'erreur ou l'élément manquant, et indique comment progresser vers le niveau supérieur du descripteur.
- Ne jamais additionner ni diviser les notes entre plusieurs critères.
- Concis mais précis (2 à 4 phrases). Réponds UNIQUEMENT en JSON valide : { "comment": "..." }.`;

    const prompt = `ÉVALUATION : ${stripHtmlTags(evaluation.title)} (${evaluation.subject} — ${evaluation.grade})
ÉLÈVE : ${submission.studentName}
CRITÈRE ET GRILLE NIVEAU / DESCRIPTEUR DE RÉALISATION : ${JSON.stringify(targetCrit || { criterion: targetItem.criterion })}
QUESTION ET RÉPONSE DE L'ÉLÈVE :
${JSON.stringify(targetItem)}

Retourne UNIQUEMENT le JSON : { "comment": "<Commentaire détaillé relié au Descripteur de réalisation en ${langLabel}>" }`;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 22000);
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: prompt,
          systemInstruction,
          generationConfig: { temperature: 0.25, responseMimeType: 'application/json' },
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json();
        let text = String(data?.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
        const fb = text.indexOf('{');
        const lb = text.lastIndexOf('}');
        if (fb !== -1 && lb > fb) text = text.slice(fb, lb + 1);
        const parsed = JSON.parse(text);
        if (parsed?.comment && String(parsed.comment).trim()) {
          return {
            ...fallback,
            questionComments: {
              ...fallback.questionComments,
              [targetItem.key]: String(parsed.comment).trim(),
            },
          };
        }
      }
    } catch (err) {
      console.warn('[Comments AI] Repli local pour la question ciblée:', err);
    }
    return fallback;
  }

  // ── Mode 2 : Uniquement l'appréciation générale ──
  if (options?.onlyOverall) {
    const systemInstruction = `Tu es un examinateur expert et bienveillant du PEI (IB).
Rédige en ${langLabel} l'appréciation générale de fin de copie d'un élève, en t'appuyant sur ses réponses, les niveaux séparés (/8) de chaque critère et leur « Descripteur de réalisation » officiel.
INTERDICTION ABSOLUE d'additionner ou de diviser les notes entre plusieurs critères : cite toujours chaque critère séparément sur 8 (ex: Critère A : 6/8, Critère B : 7/8).
Réponds UNIQUEMENT en JSON valide avec les champs "overallFeedback", "strengths" (tableau de 2 points forts) et "areasForImprovement" (tableau de 2 axes de progrès).`;

    const prompt = `ÉVALUATION : ${stripHtmlTags(evaluation.title)} (${evaluation.subject} — ${evaluation.grade})
ÉLÈVE : ${submission.studentName}
CRITÈRES, NIVEAUX ET DESCRIPTEURS DE RÉALISATION : ${JSON.stringify(criteriaSummary)}
SYNTHÈSE DES RÉPONSES ET COMMENTAIRES :
${JSON.stringify(allStudentResponses.map(r => ({
  title: r.exerciseTitle,
  criterion: r.criterion,
  questionLevel: r.questionLevel,
  studentText: r.studentText.slice(0, 260),
  comment: r.existingComment.slice(0, 260),
})))}

Retourne UNIQUEMENT le JSON :
{
  "overallFeedback": "<Appréciation générale complète, bienveillante et personnalisée en ${langLabel} (sans jamais additionner les critères)>",
  "strengths": ["<Point fort 1>", "<Point fort 2>"],
  "areasForImprovement": ["<Axe de progrès 1>", "<Axe de progrès 2>"]
}`;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 22000);
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: prompt,
          systemInstruction,
          generationConfig: { temperature: 0.25, responseMimeType: 'application/json' },
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json();
        let text = String(data?.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
        const fb = text.indexOf('{');
        const lb = text.lastIndexOf('}');
        if (fb !== -1 && lb > fb) text = text.slice(fb, lb + 1);
        const parsed = JSON.parse(text);
        if (parsed?.overallFeedback && String(parsed.overallFeedback).trim()) {
          return {
            questionComments: fallback.questionComments,
            overallFeedback: String(parsed.overallFeedback).trim(),
            strengths: Array.isArray(parsed.strengths) ? parsed.strengths.filter(Boolean) : fallback.strengths,
            areasForImprovement: Array.isArray(parsed.areasForImprovement)
              ? parsed.areasForImprovement.filter(Boolean)
              : fallback.areasForImprovement,
          };
        }
      }
    } catch (err) {
      console.warn('[Comments AI] Repli local pour l’appréciation générale:', err);
    }
    return fallback;
  }

  // ── Mode 3 : Génération complète de TOUS les commentaires (chaque question + appréciation générale) ──
  const systemInstruction = `Tu es un examinateur expert et bienveillant du Programme d'Éducation Intermédiaire (PEI / MYP) du Baccalauréat International.
Ta mission est de générer les COMMENTAIRES PÉDAGOGIQUES complets pour la correction de la copie d'un élève en ${langLabel}.
RÈGLES IMPÉRATIVES :
1. Rédige un commentaire individuel, précis et personnalisé pour CHAQUE question dans "answersGrading" en t'appuyant sur le tableau « Niveau | Descripteur de réalisation » (0, 1–2, 3–4, 5–6, 7–8) du critère correspondant.
2. Analyse la réponse réelle de l'élève par rapport à l'énoncé et au corrigé attendu : valorise les éléments justes, explique clairement les erreurs ou manques, et cite le niveau/descripteur de réalisation correspondant.
3. Ne JAMAIS additionner ni diviser les notes entre plusieurs critères : chaque critère est évalué séparément sur 8.
4. Rédige une appréciation générale ("overallFeedback") chaleureuse et structurée par critère, accompagnée de "strengths" et "areasForImprovement".
5. Réponds UNIQUEMENT en JSON valide strict.`;

  const prompt = `ÉVALUATION : ${stripHtmlTags(evaluation.title)} (${evaluation.subject} — ${evaluation.grade})
ÉLÈVE : ${submission.studentName}
CRITÈRES, NIVEAUX ET GRILLES NIVEAU / DESCRIPTEUR DE RÉALISATION :
${JSON.stringify(criteriaSummary)}

RÉPONSES DE L'ÉLÈVE :
${JSON.stringify(allStudentResponses)}

Réponds en JSON STRICT :
{
  "overallFeedback": "<Appréciation générale complète et bienveillante en ${langLabel} présentant chaque critère séparément sur 8>",
  "strengths": ["<Point fort 1>", "<Point fort 2>"],
  "areasForImprovement": ["<Axe de progrès 1>", "<Axe de progrès 2>"],
  "answersGrading": [
    ${allStudentResponses
      .map(
        (r, i) => `{
      "criterion": "${r.criterion}",
      "exerciseIndex": ${r.exerciseIndex},
      "comment": "<Commentaire précis et personnalisé en ${langLabel} relié au Descripteur de réalisation pour la question ${i + 1} (${r.exerciseTitle})>"
    }`
      )
      .join(',\n    ')}
  ]
}`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 28000);
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: prompt,
        systemInstruction,
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      let text = String(data?.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      const fb = text.indexOf('{');
      const lb = text.lastIndexOf('}');
      if (fb !== -1 && lb > fb) text = text.slice(fb, lb + 1);
      const parsed = JSON.parse(text);

      const fallbackGrading = (submission.answers || []).map((ans, idx) => {
        const critObj = (evaluation.assessments || []).find(
          a => normalizeCriterionCode(a.criterion) === normalizeCriterionCode(ans.criterion)
        );
        const rubric = getEffectiveRubricRowsForCriterion(critObj, evaluation.subject, evaluation.grade);
        const s = ans.score !== undefined ? Number(ans.score) : Number(currentCriteriaScores[ans.criterion] ?? 0);
        const rm = findRubricRowForScore(rubric, s, isEn);
        return {
          criterion: ans.criterion,
          exerciseIndex: ans.exerciseIndex,
          suggestedScore: s,
          levelBand: rm.levelBand,
          matchedDescriptor: rm.descriptor,
          comment: fallback.questionComments[`${ans.criterion}_${ans.exerciseIndex}`] || `Question ${idx + 1}`,
        };
      });

      const aligned = alignAnswersGradingToSubmission(
        evaluation,
        submission.answers || [],
        Array.isArray(parsed?.answersGrading) ? parsed.answersGrading : [],
        fallbackGrading
      );

      const questionComments: Record<string, string> = {};
      aligned.forEach(item => {
        questionComments[`${item.criterion}_${item.exerciseIndex}`] = item.comment;
      });

      return {
        questionComments,
        overallFeedback: String(parsed?.overallFeedback || '').trim() || fallback.overallFeedback,
        strengths: Array.isArray(parsed?.strengths) && parsed.strengths.length > 0 ? parsed.strengths.filter(Boolean) : fallback.strengths,
        areasForImprovement:
          Array.isArray(parsed?.areasForImprovement) && parsed.areasForImprovement.length > 0
            ? parsed.areasForImprovement.filter(Boolean)
            : fallback.areasForImprovement,
      };
    }
  } catch (err) {
    console.warn('[Comments AI] Basculement sur le générateur de commentaires PEI local:', err);
  }

  return fallback;
}

export async function generateAIGradingWithGemini(
  evaluation: OnlineEvaluation,
  submission: StudentSubmission
): Promise<AIGradingResult> {
  const isEn = isEnglishEvaluationSubject(evaluation.subject);
  const langLabel = isEn ? 'anglais' : 'français';
  const localFallback = generateSmartLocalIBGrading(evaluation, submission);

  const criteriaData = (evaluation.assessments || []).map(a => {
    const critKey = normalizeCriterionCode(a.criterion) || a.criterion;
    return {
      criterion: critKey,
      name: stripHtmlTags(a.criterionName),
      maxPoints: a.maxPoints || 8,
      strands: (a.strands || []).map(s => stripHtmlTags(s)),
      rubricTable_Niveau_DescripteurDeRealisation: getEffectiveRubricRowsForCriterion(
        a,
        evaluation.subject,
        evaluation.grade
      ),
    };
  });

  const studentResponses = (submission.answers || []).map((ans, idx) => {
    const critKey = normalizeCriterionCode(ans.criterion) || ans.criterion;
    const critObj = (evaluation.assessments || []).find(a => normalizeCriterionCode(a.criterion) === critKey);
    const exObj = critObj?.exercises?.[ans.exerciseIndex];
    const fullText = extractFullStudentResponseText(ans);
    const hasDraw = answerHasDrawing(ans);

    // Détail des sous-questions (énoncé + aspect + corrigé + réponse exacte de l'élève)
    const subQuestionsDetail =
      exObj?.subQuestions && exObj.subQuestions.length > 0
        ? exObj.subQuestions.map((sq, sIdx) => {
            const resSub = resolveSubQuestionResponse(ans, sq, sIdx, exObj.subQuestions?.length || 1);
            return {
              label: sq.label || `${sIdx + 1})`,
              strand: sq.strandIndex ? `${sq.strandIndex}. ${stripHtmlTags(sq.strandText || '')}`.trim() : undefined,
              type: sq.type || 'open',
              question: stripHtmlTags(sq.content || '').slice(0, 450),
              expectedAnswer: sq.correctAnswer || (sq.answer ? stripHtmlTags(sq.answer).slice(0, 300) : undefined),
              studentAnswer:
                resSub.response ||
                (resSub.drawingDataUrl ? '(Figure / schéma dessiné par l’élève)' : '(Aucune réponse)'),
            };
          })
        : undefined;

    return {
      questionIndex: idx + 1,
      criterion: critKey,
      exerciseIndex: ans.exerciseIndex,
      exerciseTitle: stripHtmlTags(ans.exerciseTitle || exObj?.title || `Exercice ${idx + 1}`),
      questionType: ans.questionType || exObj?.type || 'open',
      difficulty: exObj?.difficulty || undefined,
      strandIndex: ans.strandIndex || exObj?.strandIndex || undefined,
      strandText: stripHtmlTags(ans.strandText || exObj?.strandText || ''),
      strandReference: stripHtmlTags(ans.criterionReference || exObj?.criterionReference || ''),
      questionText: stripHtmlTags(ans.questionContent || exObj?.content || '').slice(0, 1200),
      expectedAnswer:
        exObj?.correctAnswer || (exObj?.answer ? stripHtmlTags(exObj.answer).slice(0, 800) : undefined),
      subQuestions: subQuestionsDetail,
      studentText:
        fullText.slice(0, 2000) ||
        (hasDraw ? '(Figure / schéma géométrique ou artistique fourni par l’élève)' : '(Aucune réponse fournie)'),
      hasDrawing: hasDraw,
    };
  });

  const systemInstruction = `Tu es un examinateur officiel expert et rigoureux du Programme d'Éducation Intermédiaire (PEI / MYP) du Baccalauréat International (IB).
Ta mission est de corriger avec une PRÉCISION ABSOLUE la copie d'un élève en ${langLabel}, en appliquant strictement les grilles officielles « Niveau | Descripteur de réalisation » (1–2, 3–4, 5–6, 7–8) de chaque critère.

RÈGLES FONDAMENTALES ET NON NÉGOCIABLES :

1. NE JAMAIS DONNER 0 — LA NOTE MINIMALE EST TOUJOURS 1 (EN RESPECTANT LA GRILLE DE CHAQUE CRITÈRE) :
   - INTERDICTION ABSOLUE d'attribuer la note **0** (ni pour une question individuelle dans "suggestedScore", ni pour un critère dans "criteriaScores").
   - La note minimale est TOUJOURS **1/8** (bande **1–2** de la grille du critère), même si une réponse est absente, incomplète ou hors-sujet.
   - Respecte toujours fidèlement la grille « Niveau | Descripteur de réalisation » propre à CHAQUE critère pour choisir le niveau exact entre **1 et 8**.

2. NE JAMAIS DIVISER UNE NOTE ENTRE PLUSIEURS CRITÈRES (NI FAIRE DE SOMME) :
   - S'il y a 2, 3 ou 4 critères dans l'évaluation (ex: Critères A, B et C), NE DIVISE JAMAIS une note (comme /8 ou /20) entre ces critères (ex: INTERDIT de répartir 8 points en 3 + 3 + 2 ou de réduire le barème d'un critère).
   - CHAQUE critère présent dans l'évaluation (A, B, C, D) est évalué de manière 100 % INDÉPENDANTE sur l'échelle de **1 à 8** selon sa PROPRE table « Niveau | Descripteur de réalisation » (1–2, 3–4, 5–6, 7–8).
   - Par exemple, un élève qui maîtrise excellemment les 3 critères peut obtenir Critère A = 8/8, Critère B = 7/8, Critère C = 8/8 ; un élève qui n'a pas traité le Critère B mais a très bien réussi le Critère A obtient Critère A = 7/8 et Critère B = 1/8 (jamais 0).
   - INTERDICTION ABSOLUE d'afficher ou mentionner une somme cumulée (jamais 13/16, 18/24 ou 25/32). Cite toujours chaque critère séparément sur /8.

3. CORRECTION PRÉCISE QUESTION PAR QUESTION SELON LE DESCRIPTEUR DE NIVEAU QUI LUI CONVIENT :
   - Pour CHAQUE question/exercice individuellement (chaque entrée de "answersGrading") :
     a) Vérifie avec rigueur le contenu exact de la réponse de l'élève (justesse des calculs, exactitude du choix QCM / Vrai-Faux, complétude des sous-questions, précision des légendes, qualité du raisonnement et du vocabulaire disciplinaire).
     b) Confronte directement la réponse de l'élève aux lignes du tableau « Niveau | Descripteur de réalisation » du critère concerné (1–2, 3–4, 5–6, 7–8).
     c) Choisis le niveau exact de **1 à 8** ("suggestedScore", JAMAIS 0) qui correspond au descripteur réellement atteint par l'élève sur CETTE question :
        - **1 ou 2** : correspond au descripteur de la bande 1–2 de la grille du critère (**1** = note minimale obligatoire : aucune réponse, hors-sujet ou tout juste ébauché / très lacunaire ; **2** = atteint le haut de la bande 1–2).
        - **3 ou 4** : correspond au descripteur de la bande 3–4 de la grille du critère (3 = début de la bande ; 4 = maîtrise complète de la bande 3–4).
        - **5 ou 6** : correspond au descripteur de la bande 5–6 de la grille du critère (5 = satisfaisant ; 6 = solide, proche du niveau supérieur).
        - **7 ou 8** : correspond au descripteur de la bande 7–8 de la grille du critère (7 = très rigoureux avec nuance mineure ; 8 = maîtrise complète et irréprochable de tous les attendus).
     d) Indique la bande exacte ("levelBand" : "1–2", "3–4", "5–6" ou "7–8" — jamais "0").
     e) Recopie ou cite fidèlement dans "matchedDescriptor" le **Descripteur de réalisation** de la table du critère qui convient à cette réponse.
     f) Rédige un "comment" précis, constructif et personnalisé qui justifie ce niveau en citant les éléments réels (réussis, incomplets ou erronés) de la réponse de l'élève par rapport au descripteur et aux sous-aspects (i, ii, iii, iv).

4. NIVEAU FINAL DE CHAQUE CRITÈRE PAR MEILLEUR AJUSTEMENT (BEST-FIT IB) :
   - Pour chaque critère présent dans "criteriaData", examine l'ensemble des questions de CE critère uniquement et attribue le niveau final entier de **1 à 8** (JAMAIS 0) dans "criteriaScores" selon le principe officiel du « meilleur ajustement » (best-fit) de la grille « Niveau | Descripteur de réalisation » de ce critère.
   - Renseigne "criteriaDescriptors" pour CHAQUE critère avec la bande ("levelBand"), le "descriptor" exact de la table atteint par l'élève, et une courte "justification" de ce niveau.

5. APPRÉCIATION GÉNÉRALE :
   - Rédige "overallFeedback" en ${langLabel} en présentant le bilan de chaque critère séparément sur 8 (sans jamais faire de somme ni de division), accompagné de "strengths" (2 points forts concrets) et "areasForImprovement" (2 axes d'amélioration concrets).

IMPORTANT : Réponds UNIQUEMENT en JSON valide strict, sans aucun texte ni balise autour.`;

  const prompt = `Voici l'évaluation critériée PEI, les tables officielles « Niveau | Descripteur de réalisation » de chaque critère, et la copie complète de l'élève à corriger :

TITRE : ${stripHtmlTags(evaluation.title)}
MATIÈRE : ${evaluation.subject}
NIVEAU : ${evaluation.grade}
ÉNONCÉ DE RECHERCHE : ${stripHtmlTags(evaluation.statementOfInquiry || 'Non spécifié')}

CRITÈRES ET TABLES OFFICIELLES « NIVEAU | DESCRIPTEUR DE RÉALISATION » (CHAQUE CRITÈRE EST NOTÉ SÉPARÉMENT DE 1 À 8 — NOTE MINIMALE = 1, NE JAMAIS DONNER 0, NE JAMAIS DIVISER) :
${JSON.stringify(criteriaData)}

COPIE COMPLÈTE DE L'ÉLÈVE (${submission.studentName}) :
${JSON.stringify(studentResponses)}

Réponds en JSON STRICT avec la structure exacte suivante :
{
  "criteriaScores": {
    ${criteriaData.map(c => `"${c.criterion}": 6`).join(', ')}
  },
  "criteriaDescriptors": {
    ${criteriaData
      .map(
        c => `"${c.criterion}": {
      "levelBand": "5–6",
      "descriptor": "<Descripteur de réalisation exact de la table du Critère ${c.criterion} correspondant au niveau attribué>",
      "justification": "<Justification concise en 1 phrase expliquant pourquoi la copie pour le Critère ${c.criterion} correspond à ce descripteur>"
    }`
      )
      .join(',\n    ')}
  },
  "overallFeedback": "<Bilan général complet et bienveillant en ${langLabel} citant chaque critère séparément sur /8 sans jamais les additionner>",
  "strengths": [
    "<Point fort 1 constaté dans la copie>",
    "<Point fort 2 constaté dans la copie>"
  ],
  "areasForImprovement": [
    "<Axe de progrès 1 relié aux descripteurs PEI>",
    "<Axe de progrès 2 relié aux descripteurs PEI>"
  ],
  "answersGrading": [
    ${studentResponses
      .map(
        (r, i) => `{
      "criterion": "${r.criterion}",
      "exerciseIndex": ${r.exerciseIndex},
      "suggestedScore": 6,
      "levelBand": "5–6",
      "matchedDescriptor": "<Descripteur de réalisation exact de la grille du Critère ${r.criterion} convenant à cette question>",
      "comment": "<Commentaire précis et détaillé en ${langLabel} pour la question ${i + 1} (${r.exerciseTitle}) justifiant ce niveau selon la réponse réelle de l'élève et le descripteur>"
    }`
      )
      .join(',\n    ')}
  ]
}`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 35000);

    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: prompt,
        systemInstruction,
        generationConfig: {
          temperature: 0.15,
          responseMimeType: 'application/json',
        },
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `Erreur serveur ${res.status}`);
    }

    const data = await res.json();
    let text = (data.text || '').trim();
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      text = text.slice(firstBrace, lastBrace + 1);
    }
    const parsed = JSON.parse(text) as Partial<AIGradingResult>;

    // 1. Aligner d'abord les corrections question par question (1–8, note minimale = 1 + levelBand + matchedDescriptor + comment)
    const alignedAnswersGrading = alignAnswersGradingToSubmission(
      evaluation,
      submission.answers || [],
      Array.isArray(parsed.answersGrading) ? parsed.answersGrading : [],
      localFallback.answersGrading,
      1
    );

    // 2. Normaliser les scores par critère (1–8 indépendamment, note minimale = 1, JAMAIS 0 ni divisés) + associer leur Descripteur de réalisation officiel
    const normalizedScores: Record<string, number> = {};
    const normalizedDescriptors: Record<string, CriterionRubricAssessment> = {};
    const rawScores = parsed.criteriaScores || {};
    const rawDescs = parsed.criteriaDescriptors || {};

    (evaluation.assessments || []).forEach(a => {
      const targetCrit = normalizeCriterionCode(a.criterion) || a.criterion;
      const rubricRows = getEffectiveRubricRowsForCriterion(a, evaluation.subject, evaluation.grade);
      const matchingKey = Object.keys(rawScores).find(k => normalizeCriterionCode(k) === targetCrit);
      const rawVal = matchingKey !== undefined ? Number(rawScores[matchingKey]) : NaN;

      // Calcul best-fit des questions de ce critère en secours si l'IA a omis un critère
      const critQuestionScores = alignedAnswersGrading
        .filter(g => normalizeCriterionCode(g.criterion) === targetCrit)
        .map(g => g.suggestedScore);
      const computedFromQuestions =
        critQuestionScores.length > 0
          ? Math.max(1, computeBestFitCriterionLevel(critQuestionScores, a.maxPoints || 8))
          : Math.max(1, localFallback.criteriaScores[targetCrit] ?? 1);

      const finalScore =
        !Number.isNaN(rawVal) && rawVal >= 0
          ? Math.max(1, Math.min(a.maxPoints || 8, Math.round(rawVal)))
          : computedFromQuestions;

      normalizedScores[targetCrit] = finalScore;

      const rubricRow = findRubricRowForScore(rubricRows, finalScore, isEn);
      const rawDescKey = Object.keys(rawDescs).find(k => normalizeCriterionCode(k) === targetCrit);
      const rawDescObj = rawDescKey ? rawDescs[rawDescKey] : undefined;
      const rawCritDescText = String(rawDescObj?.descriptor || '').trim();

      normalizedDescriptors[targetCrit] = {
        levelBand: rubricRow.levelBand,
        descriptor:
          rawCritDescText && !isZeroLevelDescriptorText(rawCritDescText)
            ? rawCritDescText
            : rubricRow.descriptor,
        justification: String(rawDescObj?.justification || '').trim() || undefined,
      };
    });

    const total = Object.values(normalizedScores).reduce((sum, val) => sum + (Number(val) || 0), 0);

    return {
      criteriaScores: normalizedScores,
      criteriaDescriptors: normalizedDescriptors,
      totalScore: total,
      overallFeedback: String(parsed.overallFeedback || '').trim() || localFallback.overallFeedback,
      strengths: Array.isArray(parsed.strengths) && parsed.strengths.length > 0 ? parsed.strengths.filter(Boolean) : localFallback.strengths,
      areasForImprovement:
        Array.isArray(parsed.areasForImprovement) && parsed.areasForImprovement.length > 0
          ? parsed.areasForImprovement.filter(Boolean)
          : localFallback.areasForImprovement,
      answersGrading: alignedAnswersGrading,
    };
  } catch (error: any) {
    console.warn('[AI Grading] Basculement automatique sur le moteur de correction critériée PEI local:', error?.message || error);
    return localFallback;
  }
}
