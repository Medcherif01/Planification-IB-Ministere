import { OnlineEvaluation, StudentSubmission, StudentAnswer, AssessmentData, AssessmentExercise, AssessmentSubQuestion } from '../types';
import { sanitizeExerciseVisualsForDisplay, stripHtmlTags } from './educationalDiagramService';
import { formatProfessionalHtml, autoEnrichAssessmentsWithLabelsAndTrueFalse, ensureFourQcmOptions } from './evaluationAiOptimizerService';
import { isMuseumPlaceholderSvg } from './artworkService';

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
      return {
        ...ex,
        title: stripHtmlTags(ex.title || ''),
        content: formatProfessionalHtml(ex.content || ''),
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
          content: formatProfessionalHtml(sq.content || ''),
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

// ── AI Automatic Grading (Gemini + Repli Intelligent Local PEI) ───────────────

export interface AIGradingResult {
  criteriaScores: Record<string, number>;
  totalScore: number;
  overallFeedback: string;
  strengths: string[];
  areasForImprovement: string[];
  answersGrading: {
    criterion: string;
    exerciseIndex: number;
    suggestedScore: number; // 1-8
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

/**
 * Moteur de correction critériée PEI locale intelligente (fallback instantané si le serveur IA répond 504 ou est hors-ligne).
 * Évalue chaque question selon la nature de l'exercice (QCM, Vrai/Faux, Rédaction/Calculs, Sous-questions) et le barème IB 1-8.
 */
function generateSmartLocalIBGrading(
  evaluation: OnlineEvaluation,
  submission: StudentSubmission
): AIGradingResult {
  const answersGrading: AIGradingResult['answersGrading'] = [];
  const scoresByCriterion: Record<string, number[]> = {};
  let answeredCount = 0;
  let totalQuestions = 0;

  (submission.answers || []).forEach((ans, idx) => {
    totalQuestions++;
    const critObj = (evaluation.assessments || []).find(a => a.criterion === ans.criterion);
    const exObj = critObj?.exercises?.[ans.exerciseIndex];
    const fullStudentText = extractFullStudentResponseText(ans);
    const cleanTitle = stripHtmlTags(ans.exerciseTitle || exObj?.title || `Question ${idx + 1}`);

    if (!scoresByCriterion[ans.criterion]) {
      scoresByCriterion[ans.criterion] = [];
    }

    if (!fullStudentText || fullStudentText === '(Aucune réponse fournie)') {
      const hasDrawing = Boolean(
        ans.drawingDataUrl ||
        (ans.subAnswers && Object.values(ans.subAnswers).some(sa => Boolean(sa?.drawingDataUrl)))
      );
      if (hasDrawing) {
        answeredCount++;
        const score = 5;
        scoresByCriterion[ans.criterion].push(score);
        answersGrading.push({
          criterion: ans.criterion,
          exerciseIndex: ans.exerciseIndex,
          suggestedScore: score,
          comment: `Tracé / schéma fourni pour « ${cleanTitle} ». Pensez à accompagner votre figure d'une justification écrite détaillant votre démarche (Critère ${ans.criterion}).`,
        });
        return;
      }

      scoresByCriterion[ans.criterion].push(1);
      answersGrading.push({
        criterion: ans.criterion,
        exerciseIndex: ans.exerciseIndex,
        suggestedScore: 1,
        comment: `Aucune réponse rédigée pour « ${cleanTitle} ». Veillez à traiter chaque aspect du Critère ${ans.criterion} en mobilisant les notions du cours.`,
      });
      return;
    }

    answeredCount++;

    // Cas 1 : QCM ou Vrai/Faux avec réponse attendue connue
    if ((exObj?.type === 'multiple_choice' || exObj?.type === 'true_false') && exObj.correctAnswer) {
      const expected = stripHtmlTags(exObj.correctAnswer).trim().toLowerCase();
      const given = stripHtmlTags(fullStudentText).trim().toLowerCase();
      const isCorrect = given === expected || given.includes(expected) || expected.includes(given);
      const score = isCorrect ? 8 : 2;
      scoresByCriterion[ans.criterion].push(score);
      answersGrading.push({
        criterion: ans.criterion,
        exerciseIndex: ans.exerciseIndex,
        suggestedScore: score,
        comment: isCorrect
          ? `Excellente réponse pour « ${cleanTitle} » (« ${fullStudentText} »). La notion évaluée au Critère ${ans.criterion} est parfaitement maîtrisée.`
          : `Réponse incorrecte (« ${fullStudentText} »). La proposition attendue était « ${stripHtmlTags(exObj.correctAnswer)} ». Revoyez la définition correspondante du cours.`,
      });
      return;
    }

    // Cas 2 : Question ouverte ou sous-questions — évaluation multicritère de la richesse, structure et précision
    const wordCount = fullStudentText.split(/\s+/).filter(Boolean).length;
    const hasNumbersOrMath = /[0-9=+\-*/^√%()]/.test(fullStudentText);
    const hasReasoningConnectors = /\b(car|parce que|donc|ainsi|or|puisque|on sait que|d'après|selon|permet|implique|conséquence|effet|en effet|conclusion|because|therefore|thus|since|however)\b/i.test(fullStudentText);

    // Vérification de correspondance avec le corrigé type s'il existe
    let keywordOverlapBoost = 0;
    if (exObj?.answer) {
      const expectedWords = stripHtmlTags(exObj.answer)
        .toLowerCase()
        .split(/[^a-zàâçéèêëîïôûùüÿñæœ0-9]+/i)
        .filter(w => w.length >= 4);
      if (expectedWords.length > 0) {
        const lowerStudent = fullStudentText.toLowerCase();
        const matched = expectedWords.filter(w => lowerStudent.includes(w));
        const ratio = matched.length / expectedWords.length;
        if (ratio >= 0.45) keywordOverlapBoost = 2;
        else if (ratio >= 0.2) keywordOverlapBoost = 1;
      }
    }

    let suggestedScore = 4;
    if (wordCount >= 28 && (hasReasoningConnectors || hasNumbersOrMath)) {
      suggestedScore = 7 + Math.min(1, keywordOverlapBoost);
    } else if (wordCount >= 14 || (wordCount >= 6 && hasNumbersOrMath)) {
      suggestedScore = Math.min(8, 5 + keywordOverlapBoost);
    } else if (wordCount >= 5) {
      suggestedScore = Math.min(6, 4 + keywordOverlapBoost);
    } else {
      suggestedScore = 3;
    }

    scoresByCriterion[ans.criterion].push(suggestedScore);

    let comment = '';
    if (suggestedScore >= 7) {
      comment = `Très bonne maîtrise sur « ${cleanTitle} » (Niveau ${suggestedScore}/8). Le raisonnement est structuré, précis et répond aux attentes du Critère ${ans.criterion}.`;
    } else if (suggestedScore >= 5) {
      comment = `Réponse pertinente et satisfaisante pour « ${cleanTitle} » (Niveau ${suggestedScore}/8). Les éléments essentiels sont présents ; développez davantage la justification ou la terminologie disciplinaire pour viser le niveau 7-8.`;
    } else {
      comment = `Éléments de réponse partiels pour « ${cleanTitle} » (Niveau ${suggestedScore}/8). Votre proposition (« ${fullStudentText.slice(0, 80)}${fullStudentText.length > 80 ? '…' : ''} ») doit être approfondie et justifiée étape par étape.`;
    }

    answersGrading.push({
      criterion: ans.criterion,
      exerciseIndex: ans.exerciseIndex,
      suggestedScore,
      comment,
    });
  });

  const criteriaScores: Record<string, number> = {};
  (evaluation.assessments || []).forEach(a => {
    const critKey = normalizeCriterionCode(a.criterion) || a.criterion;
    const arr = scoresByCriterion[a.criterion] || scoresByCriterion[critKey] || [];
    if (arr.length > 0) {
      const avg = arr.reduce((acc, v) => acc + v, 0) / arr.length;
      criteriaScores[critKey] = Math.max(1, Math.min(a.maxPoints || 8, Math.round(avg)));
    } else {
      criteriaScores[critKey] = 1;
    }
  });

  const critEntries = Object.entries(criteriaScores);
  const avgRatio =
    critEntries.length > 0
      ? critEntries.reduce((acc, [, v]) => acc + (Number(v) || 0) / 8, 0) / critEntries.length
      : 0;
  const totalScore = Object.values(criteriaScores).reduce((sum, val) => sum + (Number(val) || 0), 0);
  const criteriaSummaryLabel = critEntries
    .map(([c, v]) => `Critère ${c} : ${v}/8`)
    .join(' · ');

  const strengths: string[] = [];
  const areasForImprovement: string[] = [];

  if (answeredCount === totalQuestions && totalQuestions > 0) {
    strengths.push("L'ensemble des tâches de l'évaluation a été traité avec sérieux.");
  } else if (answeredCount > 0) {
    strengths.push(`Implication démontrée sur ${answeredCount} tâche(s) traitée(s).`);
    areasForImprovement.push("Veiller à gérer le temps afin de répondre à la totalité des questions posées.");
  }

  if (avgRatio >= 0.7) {
    strengths.push("Bonne maîtrise des concepts clés et de la démarche attendue au PEI.");
    areasForImprovement.push("Poursuivre la précision du vocabulaire technique et l'argumentation détaillée pour consolider l'excellence (niveau 7-8).");
  } else if (avgRatio >= 0.45) {
    strengths.push("Compréhension globale des notions fondamentales de l'unité.");
    areasForImprovement.push("Structurer chaque réponse en explicitant toutes les étapes du raisonnement et en justifiant à l'aide des données de l'énoncé.");
  } else {
    strengths.push("Participation à l'épreuve et prise de contact avec les objectifs du critère.");
    areasForImprovement.push("Revoir les notions fondamentales de l'unité et s'entraîner à rédiger des réponses complètes et justifiées.");
  }

  const overallFeedback =
    avgRatio >= 0.7
      ? `Très bon travail d'ensemble de ${submission.studentName} (${criteriaSummaryLabel}). Les compétences évaluées dans « ${stripHtmlTags(evaluation.title)} » sont bien acquises et les réponses témoignent d'une réflexion solide conforme aux exigences du PEI.`
      : avgRatio >= 0.45
      ? `Ensemble encourageant de ${submission.studentName} (${criteriaSummaryLabel}) sur « ${stripHtmlTags(evaluation.title)} ». Les bases sont comprises ; un effort supplémentaire dans la justification détaillée et la rigueur du vocabulaire permettra d'atteindre les niveaux supérieurs.`
      : `Travail encore fragile pour ${submission.studentName} (${criteriaSummaryLabel}) sur « ${stripHtmlTags(evaluation.title)} ». Il est important de reprendre les exercices travaillés en classe et de détailler systématiquement vos démarches pour progresser.`;

  return {
    criteriaScores,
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

/**
 * Aligne de manière résiliente les commentaires renvoyés par l'IA sur les questions exactes de la copie
 * (tolère "Critère A" vs "A", index 0-based vs 1-based, ou oubli d'une question par le modèle).
 */
function alignAnswersGradingToSubmission(
  submissionAnswers: StudentAnswer[],
  rawAnswersGrading: Array<{ criterion?: string; exerciseIndex?: number | string; suggestedScore?: number; comment?: string }>,
  fallbackAnswersGrading: AIGradingResult['answersGrading']
): AIGradingResult['answersGrading'] {
  const rawList = Array.isArray(rawAnswersGrading) ? rawAnswersGrading : [];
  const usedRawIndices = new Set<number>();

  return submissionAnswers.map((ans, idx) => {
    const targetCrit = normalizeCriterionCode(ans.criterion);
    const targetExIdx = Number(ans.exerciseIndex);

    // 1. Correspondance exacte (critère + exerciseIndex 0-based)
    let matchedIdx = rawList.findIndex(
      (g, i) =>
        !usedRawIndices.has(i) &&
        normalizeCriterionCode(g?.criterion) === targetCrit &&
        Number(g?.exerciseIndex) === targetExIdx &&
        Boolean(String(g?.comment || '').trim())
    );

    // 2. Correspondance 1-based si le modèle a numéroté à partir de 1
    if (matchedIdx === -1) {
      matchedIdx = rawList.findIndex(
        (g, i) =>
          !usedRawIndices.has(i) &&
          normalizeCriterionCode(g?.criterion) === targetCrit &&
          Number(g?.exerciseIndex) === targetExIdx + 1 &&
          Boolean(String(g?.comment || '').trim())
      );
    }

    // 3. Correspondance positionnelle globale si le critère correspond (ou n'a pas été précisé)
    if (matchedIdx === -1 && rawList[idx] && !usedRawIndices.has(idx)) {
      const candidate = rawList[idx];
      const candCrit = normalizeCriterionCode(candidate?.criterion);
      if ((!candCrit || candCrit === targetCrit) && Boolean(String(candidate?.comment || '').trim())) {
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
      return {
        criterion: ans.criterion,
        exerciseIndex: ans.exerciseIndex,
        suggestedScore: Number(matched.suggestedScore) || fallback?.suggestedScore || 4,
        comment: String(matched.comment || '').trim(),
      };
    }

    return {
      criterion: ans.criterion,
      exerciseIndex: ans.exerciseIndex,
      suggestedScore: fallback?.suggestedScore || 4,
      comment:
        fallback?.comment ||
        `Travail analysé pour cette question (Critère ${ans.criterion}). Veillez à bien justifier votre démarche selon les attentes du PEI.`,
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
    const critScore = Number(currentCriteriaScores[ans.criterion]);
    const localItem =
      localBase.answersGrading.find(
        g => normalizeCriterionCode(g.criterion) === normalizeCriterionCode(ans.criterion) && g.exerciseIndex === ans.exerciseIndex
      ) || localBase.answersGrading[idx];

    const critObj = (evaluation.assessments || []).find(a => a.criterion === ans.criterion);
    const exObj = critObj?.exercises?.[ans.exerciseIndex];
    const cleanTitle = stripHtmlTags(ans.exerciseTitle || exObj?.title || (isEn ? `Question ${idx + 1}` : `Question ${idx + 1}`));
    const fullText = extractFullStudentResponseText(ans);
    const hasDraw = answerHasDrawing(ans);

    if (!Number.isNaN(critScore) && critScore > 0) {
      if (!fullText && !hasDraw) {
        questionComments[key] = isEn
          ? `No answer provided for "${cleanTitle}". Make sure to address all parts of Criterion ${ans.criterion} using course concepts.`
          : `Aucune réponse rédigée pour « ${cleanTitle} ». Pensez à traiter chaque consigne du Critère ${ans.criterion} en mobilisant les notions vues en classe.`;
      } else if (critScore >= 7) {
        questionComments[key] = isEn
          ? `Excellent work on "${cleanTitle}" (Criterion ${ans.criterion} — Level ${critScore}/8). Clear, accurate reasoning and strong command of the subject terminology.`
          : `Très bonne maîtrise sur « ${cleanTitle} » (Critère ${ans.criterion} — Niveau ${critScore}/8). La réponse est structurée, précise et répond pleinement aux exigences du PEI.`;
      } else if (critScore >= 5) {
        questionComments[key] = isEn
          ? `Solid and relevant response for "${cleanTitle}" (Criterion ${ans.criterion} — Level ${critScore}/8). Key elements are present; deepen your justification to reach level 7–8.`
          : `Réponse pertinente et satisfaisante pour « ${cleanTitle} » (Critère ${ans.criterion} — Niveau ${critScore}/8). L'essentiel est maîtrisé ; approfondissez la justification et la précision du vocabulaire pour atteindre le niveau 7-8.`;
      } else if (critScore >= 3) {
        questionComments[key] = isEn
          ? `Partial understanding shown on "${cleanTitle}" (Criterion ${ans.criterion} — Level ${critScore}/8). Review the core concepts and explain each step of your reasoning more clearly.`
          : `Réponse partielle pour « ${cleanTitle} » (Critère ${ans.criterion} — Niveau ${critScore}/8). Des éléments intéressants apparaissent, mais la démarche doit être complétée et justifiée étape par étape.`;
      } else {
        questionComments[key] = isEn
          ? `Limited response on "${cleanTitle}" (Criterion ${ans.criterion} — Level ${critScore}/8). Revisit the lesson fundamentals and practice structuring complete justified answers.`
          : `Maîtrise encore fragile sur « ${cleanTitle} » (Critère ${ans.criterion} — Niveau ${critScore}/8). Reprenez les notions de base de l'unité et entraînez-vous à justifier chaque réponse.`;
      }
    } else {
      questionComments[key] = localItem?.comment || '';
    }
  });

  // Calcul du bilan global par critère séparément (jamais de somme cumulée des critères)
  const effectiveScores: Record<string, number> = { ...localBase.criteriaScores };
  Object.entries(currentCriteriaScores || {}).forEach(([k, v]) => {
    const n = Number(v);
    const cleanKey = normalizeCriterionCode(k) || k;
    if (!Number.isNaN(n) && n > 0) effectiveScores[cleanKey] = n;
  });

  const effectiveEntries = Object.entries(effectiveScores);
  const ratio =
    effectiveEntries.length > 0
      ? effectiveEntries.reduce((acc, [, v]) => acc + (Number(v) || 0) / 8, 0) / effectiveEntries.length
      : 0;
  const criteriaSummaryLabel = effectiveEntries
    .map(([c, v]) => (isEn ? `Criterion ${c}: ${v}/8` : `Critère ${c} : ${v}/8`))
    .join(' · ');
  const cleanEvalTitle = stripHtmlTags(evaluation.title);

  const strengths = isEn
    ? ratio >= 0.7
      ? ['Strong grasp of key MYP concepts and clear argumentation.', 'Consistent rigor across the evaluated criteria.']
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
 * - soit pour toute la copie (toutes les questions + appréciation générale),
 * - soit pour une question précise (`targetQuestionKey`),
 * - soit uniquement pour l'appréciation générale (`onlyOverall`).
 * Respecte strictement les notes déjà saisies par l'enseignant sans jamais les modifier.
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

  const criteriaSummary = (evaluation.assessments || []).map(a => ({
    criterion: a.criterion,
    name: stripHtmlTags(a.criterionName),
    maxPoints: a.maxPoints || 8,
    teacherSelectedLevel: currentCriteriaScores[a.criterion] ?? null,
    rubric: (a.rubricRows || []).map(r => ({
      level: stripHtmlTags(r.level),
      descriptor: stripHtmlTags(r.descriptor),
    })),
  }));

  const allStudentResponses = (submission.answers || []).map((ans, idx) => {
    const critObj = (evaluation.assessments || []).find(a => a.criterion === ans.criterion);
    const exObj = critObj?.exercises?.[ans.exerciseIndex];
    const key = `${ans.criterion}_${ans.exerciseIndex}`;
    const fullText = extractFullStudentResponseText(ans);
    const hasDraw = answerHasDrawing(ans);
    return {
      key,
      questionIndex: idx + 1,
      criterion: ans.criterion,
      exerciseIndex: ans.exerciseIndex,
      exerciseTitle: stripHtmlTags(ans.exerciseTitle || exObj?.title || `Exercice ${idx + 1}`),
      strandReference: stripHtmlTags(ans.criterionReference || ''),
      questionText: stripHtmlTags(ans.questionContent || exObj?.content || '').slice(0, 500),
      expectedAnswer: exObj?.correctAnswer || (exObj?.answer ? stripHtmlTags(exObj.answer).slice(0, 260) : undefined),
      studentText: fullText || (hasDraw ? '(Figure / schéma géométrique ou artistique fourni par l’élève)' : '(Aucune réponse fournie)'),
      hasDrawing: hasDraw,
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
- Analyse la réponse réelle de l'élève par rapport à l'énoncé et au corrigé attendu.
- Pointe ce qui est réussi, explique clairement l'erreur éventuelle ou ce qui manque, et donne un conseil concret d'amélioration.
- Reste cohérent avec le niveau de critère sélectionné par l'enseignant s'il est fourni.
- Concis mais complet (2 à 4 phrases). Réponds UNIQUEMENT en JSON valide : { "comment": "..." }.`;

    const prompt = `ÉVALUATION : ${stripHtmlTags(evaluation.title)} (${evaluation.subject} — ${evaluation.grade})
ÉLÈVE : ${submission.studentName}
CRITÈRE CONCERNÉ : ${JSON.stringify(targetCrit || { criterion: targetItem.criterion })}
QUESTION ET RÉPONSE DE L'ÉLÈVE :
${JSON.stringify(targetItem)}

Retourne UNIQUEMENT le JSON : { "comment": "<Commentaire détaillé en ${langLabel}>" }`;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 18000);
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: prompt,
          systemInstruction,
          generationConfig: { temperature: 0.3, responseMimeType: 'application/json' },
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
Rédige en ${langLabel} l'appréciation générale de fin de copie d'un élève, en t'appuyant sur ses réponses, les commentaires par question et les niveaux de critères attribués par l'enseignant.
Réponds UNIQUEMENT en JSON valide avec les champs "overallFeedback", "strengths" (tableau de 2 points forts) et "areasForImprovement" (tableau de 2 axes de progrès).`;

    const prompt = `ÉVALUATION : ${stripHtmlTags(evaluation.title)} (${evaluation.subject} — ${evaluation.grade})
ÉLÈVE : ${submission.studentName}
NIVEAUX ATTRIBUÉS PAR L'ENSEIGNANT : ${JSON.stringify(criteriaSummary)}
SYNTHÈSE DES RÉPONSES ET COMMENTAIRES :
${JSON.stringify(allStudentResponses.map(r => ({
  title: r.exerciseTitle,
  criterion: r.criterion,
  studentText: r.studentText.slice(0, 220),
  comment: r.existingComment.slice(0, 220),
})))}

Retourne UNIQUEMENT le JSON :
{
  "overallFeedback": "<Appréciation générale complète, bienveillante et personnalisée en ${langLabel}>",
  "strengths": ["<Point fort 1>", "<Point fort 2>"],
  "areasForImprovement": ["<Axe de progrès 1>", "<Axe de progrès 2>"]
}`;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 18000);
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: prompt,
          systemInstruction,
          generationConfig: { temperature: 0.3, responseMimeType: 'application/json' },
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
1. Rédige un commentaire individuel, précis et personnalisé pour CHAQUE question dans "answersGrading" (analyse la réponse réelle de l'élève, valorise ce qui est exact, explique l'erreur ou l'élément manquant, donne un conseil concret).
2. Respecte la cohérence avec les notes par critère déjà attribuées par l'enseignant (si renseignées).
3. Rédige une appréciation générale ("overallFeedback") chaleureuse et structurée, accompagnée de "strengths" et "areasForImprovement".
4. Réponds UNIQUEMENT en JSON valide strict.`;

  const prompt = `ÉVALUATION : ${stripHtmlTags(evaluation.title)} (${evaluation.subject} — ${evaluation.grade})
ÉLÈVE : ${submission.studentName} (Matricule : ${submission.studentNumber})
CRITÈRES ET NIVEAUX DE L'ENSEIGNANT :
${JSON.stringify(criteriaSummary)}

RÉPONSES DE L'ÉLÈVE :
${JSON.stringify(allStudentResponses)}

Réponds en JSON STRICT :
{
  "overallFeedback": "<Appréciation générale complète et bienveillante en ${langLabel}>",
  "strengths": ["<Point fort 1>", "<Point fort 2>"],
  "areasForImprovement": ["<Axe de progrès 1>", "<Axe de progrès 2>"],
  "answersGrading": [
    ${allStudentResponses
      .map(
        (r, i) => `{
      "criterion": "${r.criterion}",
      "exerciseIndex": ${r.exerciseIndex},
      "comment": "<Commentaire précis et personnalisé en ${langLabel} pour la question ${i + 1} (${r.exerciseTitle})>"
    }`
      )
      .join(',\n    ')}
  ]
}`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 24000);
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

      const fallbackGrading = (submission.answers || []).map(ans => ({
        criterion: ans.criterion,
        exerciseIndex: ans.exerciseIndex,
        suggestedScore: Number(currentCriteriaScores[ans.criterion]) || 4,
        comment: fallback.questionComments[`${ans.criterion}_${ans.exerciseIndex}`] || '',
      }));

      const aligned = alignAnswersGradingToSubmission(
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

  const criteriaData = (evaluation.assessments || []).map(a => ({
    criterion: a.criterion,
    name: stripHtmlTags(a.criterionName),
    maxPoints: a.maxPoints || 8,
    strands: (a.strands || []).map(s => stripHtmlTags(s)),
    rubric: (a.rubricRows || []).map(r => ({
      level: stripHtmlTags(r.level),
      descriptor: stripHtmlTags(r.descriptor),
    })),
  }));

  const studentResponses = (submission.answers || []).map((ans, idx) => {
    const critObj = (evaluation.assessments || []).find(a => a.criterion === ans.criterion);
    const exObj = critObj?.exercises?.[ans.exerciseIndex];
    const fullText = extractFullStudentResponseText(ans);
    const hasDraw = answerHasDrawing(ans);
    return {
      questionIndex: idx + 1,
      criterion: ans.criterion,
      exerciseIndex: ans.exerciseIndex,
      exerciseTitle: stripHtmlTags(ans.exerciseTitle || exObj?.title || `Exercice ${idx + 1}`),
      strandReference: stripHtmlTags(ans.criterionReference || ''),
      questionText: stripHtmlTags(ans.questionContent || exObj?.content || '').slice(0, 600),
      expectedAnswer: exObj?.correctAnswer || (exObj?.answer ? stripHtmlTags(exObj.answer).slice(0, 300) : undefined),
      studentText: fullText || (hasDraw ? '(Figure / schéma géométrique ou artistique fourni par l’élève)' : '(Aucune réponse fournie)'),
      hasDrawing: hasDraw,
    };
  });

  const systemInstruction = `Tu es un examinateur expert et bienveillant du Programme d'Éducation Intermédiaire (PEI) du Baccalauréat International (IB).
Ta mission est d'évaluer la copie d'un élève pour une évaluation critériée PEI et de rédiger tous les commentaires en ${langLabel}.

RÈGLES D'ÉVALUATION IB PEI IMPÉRATIVES :
1. NOTATION SÉPARÉE PAR CRITÈRE (JAMAIS DE SOMME) :
   - Chaque critère présent dans l'évaluation (A, B, C, D) DOIT être évalué SÉPARÉMENT et INDÉPENDAMMENT sur l'échelle officielle discrète de 1 à 8 (niveaux 1-2, 3-4, 5-6, 7-8) en analysant uniquement les exercices de ce critère.
   - INTERDICTION ABSOLUE D'ADDITIONNER LES CRITÈRES : ne donne JAMAIS une note cumulée / somme (ex: ne jamais écrire 13/16, 18/24 ou 25/32) dans "overallFeedback" ni dans aucun commentaire. Cite toujours chaque critère séparément sur 8 (ex: Critère A : 6/8, Critère B : 7/8).
2. EXIGENCE MAJEURE - COMMENTAIRE POUR CHAQUE QUESTION SÉPARÉMENT :
   - Tu DOIS impérativement rédiger un commentaire précis, constructif et pédagogique en ${langLabel} pour CHAQUE question individuelle (champ "comment" dans "answersGrading").
   - Ne donne JAMAIS de commentaire générique ou vide. Analyse la réponse exacte de l'élève, pointe les réussites, explique les erreurs de raisonnement ou de calcul, et formule le conseil direct d'amélioration selon le descripteur du critère.
3. EXIGENCE MAJEURE - APPRÉCIATION GÉNÉRALE EN FIN DE CORRECTION :
   - Rédige une appréciation générale complète, chaleureuse et motivante en ${langLabel} (champ "overallFeedback") qui fait le bilan par critère (sans additionner les notes), met en avant l'engagement de l'élève, et synthétise les points forts ("strengths") et les axes de progrès ("areasForImprovement").
4. Sois équitable, rigoureux selon les rubriques PEI et valorisant pour l'élève.

IMPORTANT : Tu DOIS répondre UNIQUEMENT en format JSON valide, sans aucun texte autour, selon le schéma demandé.`;

  const prompt = `Voici l'évaluation critériée PEI et les réponses de l'élève à corriger :

TITRE : ${stripHtmlTags(evaluation.title)}
MATIÈRE : ${evaluation.subject}
NIVEAU : ${evaluation.grade}
ÉNONCÉ DE RECHERCHE : ${stripHtmlTags(evaluation.statementOfInquiry || 'Non spécifié')}

CRITÈRES ET RUBRIQUES OFFICIELLES DU PEI :
${JSON.stringify(criteriaData)}

COPIE DE L'ÉLÈVE (${submission.studentName} - Matricule : ${submission.studentNumber}) :
${JSON.stringify(studentResponses)}

Réponds en JSON STRICT avec la structure exacte suivante :
{
  "criteriaScores": {
    ${criteriaData.map(c => `"${c.criterion}": 6`).join(', ')}
  },
  "overallFeedback": "<Bilan général et appréciation générale complète, détaillée et bienveillante en ${langLabel} à la fin de la copie>",
  "strengths": [
    "<Point fort 1 constaté dans la copie>",
    "<Point fort 2 constaté dans la copie>"
  ],
  "areasForImprovement": [
    "<Axe de progrès 1 pour la prochaine évaluation>",
    "<Axe de progrès 2 pour la prochaine évaluation>"
  ],
  "answersGrading": [
    ${studentResponses.map((r, i) => `{
      "criterion": "${r.criterion}",
      "exerciseIndex": ${r.exerciseIndex},
      "suggestedScore": 6,
      "comment": "<Commentaire spécifique, personnalisé et détaillé en ${langLabel} pour cette question ${i + 1} (${r.exerciseTitle}) analysant la réponse de l'élève>"
    }`).join(',\n    ')}
  ]
}`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 24000);

    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: prompt,
        systemInstruction,
        generationConfig: {
          temperature: 0.2,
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
    const parsed = JSON.parse(text) as AIGradingResult;

    // Normaliser les clés de criteriaScores (ex: "Critère A" -> "A") et compléter tout critère manquant séparément (/8)
    const normalizedScores: Record<string, number> = {};
    const rawScores = parsed.criteriaScores || {};
    (evaluation.assessments || []).forEach(a => {
      const targetCrit = normalizeCriterionCode(a.criterion) || a.criterion;
      const matchingKey = Object.keys(rawScores).find(k => normalizeCriterionCode(k) === targetCrit);
      const rawVal = matchingKey !== undefined ? Number(rawScores[matchingKey]) : NaN;
      const fallbackVal = localFallback.criteriaScores[targetCrit] ?? localFallback.criteriaScores[a.criterion] ?? 4;
      normalizedScores[targetCrit] =
        !Number.isNaN(rawVal) && rawVal >= 1 ? Math.min(a.maxPoints || 8, Math.round(rawVal)) : fallbackVal;
    });

    const total = Object.values(normalizedScores).reduce((sum, val) => sum + (Number(val) || 0), 0);

    // Garantir un commentaire aligné et non-vide pour CHAQUE question individuelle
    const alignedAnswersGrading = alignAnswersGradingToSubmission(
      submission.answers || [],
      Array.isArray(parsed.answersGrading) ? parsed.answersGrading : [],
      localFallback.answersGrading
    );

    return {
      criteriaScores: normalizedScores,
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
