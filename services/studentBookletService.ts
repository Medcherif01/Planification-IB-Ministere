import { StudentBooklet, StudentSubjectReport, StudentATLSkillRatings, ATLLevel, ClassStudent, OnlineEvaluation, StudentSubmission } from '../types';
import { getEvaluations, getSubmissionsForEvaluation } from './onlineEvaluationService';
import { convertGoogleDriveUrl, fetchAllStudents, normalizeGradeLabel } from './studentRosterService';

export { convertGoogleDriveUrl };

/** Année scolaire unique en vigueur pour tous les livrets scolaires */
export const CURRENT_BOOKLET_SCHOOL_YEAR = '2026/2027';

function normalizeMatCompact(val?: string): string {
  return String(val || '').trim().toUpperCase().replace(/[\s\-_]/g, '');
}

function normalizeNameCompact(val?: string): string {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeBookletTerm(term?: string): 'Semestre 1' | 'Semestre 2' {
  const t = String(term || '').trim().toLowerCase();
  return t.includes('2') || t.includes('3') ? 'Semestre 2' : 'Semestre 1';
}

function cleanCommentText(text?: string): string {
  return String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\*\*/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extrait un commentaire propre depuis une copie d'élève :
 * privilégie l'appréciation globale (overallFeedback), sinon regroupe les commentaires
 * par question saisis par l'enseignant ou générés par l'IA.
 */
export function extractCleanCommentFromSubmission(submission: StudentSubmission): string {
  const overall = cleanCommentText(submission.overallFeedback);
  if (overall) return overall;

  const perQuestionComments: string[] = [];
  const seen = new Set<string>();
  for (const ans of submission.answers || []) {
    const raw = cleanCommentText(ans.teacherComment || ans.aiFeedback);
    if (raw && !seen.has(raw.toLowerCase())) {
      seen.add(raw.toLowerCase());
      perQuestionComments.push(raw);
    }
  }
  return perQuestionComments.join(' ');
}

function normalizeCriterionLetter(raw?: string): 'A' | 'B' | 'C' | 'D' | null {
  const clean = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/^CRIT[ÈE]RE\s*/i, '')
    .replace(/^CRITERION\s*/i, '')
    .trim();
  const match = clean.match(/^([A-D])\b/) || clean.match(/([A-D])/);
  return match ? (match[1] as 'A' | 'B' | 'C' | 'D') : null;
}

/**
 * Extrait toutes les notes par critère (A, B, C, D) depuis une copie d'élève.
 * Prend en charge aussi bien les évaluations mono-critère que multi-critères (ex: A+B, A+B+C+D).
 */
function extractCriteriaScoresFromSubmission(
  ev: OnlineEvaluation,
  sub: StudentSubmission
): Partial<Record<'A' | 'B' | 'C' | 'D', number>> {
  const scores: Partial<Record<'A' | 'B' | 'C' | 'D', number>> = {};

  if (sub.criteriaScores && Object.keys(sub.criteriaScores).length > 0) {
    Object.entries(sub.criteriaScores).forEach(([rawKey, rawVal]) => {
      const crit = normalizeCriterionLetter(rawKey);
      const sc = Number(rawVal);
      if (crit && !isNaN(sc) && sc > 0) {
        scores[crit] = Math.min(8, Math.max(1, Math.round(sc)));
      }
    });
  }

  if (Array.isArray(sub.answers) && sub.answers.length > 0) {
    sub.answers.forEach(ans => {
      const crit = normalizeCriterionLetter(ans.criterion);
      const sc = Number(ans.score);
      if (crit && !isNaN(sc) && sc > 0) {
        const clamped = Math.min(8, Math.max(1, Math.round(sc)));
        if (scores[crit] === undefined) {
          scores[crit] = clamped;
        }
      }
    });
  }

  // Repli uniquement si l'évaluation porte sur un seul critère précis et aucun score par critère n'a été trouvé
  if (Object.keys(scores).length === 0 && ev.criterionLetter && (ev.assessments || []).length <= 1) {
    const c = normalizeCriterionLetter(ev.criterionLetter);
    const totalSc = Number(sub.totalScore);
    if (c && !isNaN(totalSc) && totalSc > 0) {
      scores[c] = Math.min(8, Math.max(1, Math.round(totalSc)));
    }
  }

  return scores;
}

function evaluationMatchesTerm(ev: OnlineEvaluation, targetTerm: 'Semestre 1' | 'Semestre 2'): boolean {
  const evSem = (ev.semester || '').trim().toLowerCase();
  const evTitle = (ev.title || '').toLowerCase();
  const isEvSem2 = evSem.includes('2') || evTitle.includes('semestre 2');
  return targetTerm === 'Semestre 2' ? isEvSem2 : !isEvSem2;
}

export const BOOKLET_SUBJECTS = [
  'Langue et littérature (Français)',
  'Acquisition de langue (اللغة العربية)',
  'Acquisition de langues (Anglais)',
  'Individus et sociétés',
  'Sciences',
  'Mathématiques',
  'Art visuel',
  'Éducation physique et sportive',
  'Design',
] as const;

export interface SubjectCriteriaMeta {
  A: string;
  B: string;
  C: string;
  D: string;
}

export const SUBJECT_CRITERIA_NAMES: Record<string, SubjectCriteriaMeta> = {
  'Langue et littérature (Français)': {
    A: 'Analyse',
    B: 'Organisation',
    C: 'Production de texte',
    D: 'Utilisation de la langue',
  },
  'Langue et littérature': {
    A: 'Analyse',
    B: 'Organisation',
    C: 'Production de texte',
    D: 'Utilisation de la langue',
  },
  'Acquisition de langue (اللغة العربية)': {
    A: 'الاستماع',
    B: 'القراءة',
    C: 'التحدث',
    D: 'الكتابة',
  },
  'Acquisition de langues (Anglais)': {
    A: 'Listening',
    B: 'Reading',
    C: 'Speaking',
    D: 'Writing',
  },
  'Acquisition de langues': {
    A: 'Listening',
    B: 'Reading',
    C: 'Speaking',
    D: 'Writing',
  },
  'Individus et sociétés': {
    A: 'Connaissances et compréhension',
    B: 'Recherche',
    C: 'Communication',
    D: 'Pensée critique',
  },
  'Sciences': {
    A: 'Connaissances et compréhension',
    B: 'Recherche et élaboration',
    C: 'Traitement et évaluation',
    D: 'Réflexion sur les répercussions',
  },
  'Mathématiques': {
    A: 'Connaissances et compréhension',
    B: 'Recherche de modèles',
    C: 'Communication',
    D: 'Application des mathématiques',
  },
  'Art visuel': {
    A: 'Connaissances et compréhension',
    B: 'Développement des compétences',
    C: 'Pensée créative',
    D: 'Réaction',
  },
  'Arts': {
    A: 'Connaissances et compréhension',
    B: 'Développement des compétences',
    C: 'Pensée créative',
    D: 'Réaction',
  },
  'Éducation physique et sportive': {
    A: 'Connaissances et compréhension',
    B: 'Planification',
    C: 'Application et exécution',
    D: 'Réflexion et amélioration',
  },
  'Éducation physique et à la santé': {
    A: 'Connaissances et compréhension',
    B: 'Planification',
    C: 'Application et exécution',
    D: 'Réflexion et amélioration',
  },
  'Design': {
    A: 'Recherche et analyse',
    B: 'Développement des idées',
    C: 'Création de la solution',
    D: 'Évaluation',
  },
};

export const DEFAULT_SCHOOL_INFO = {
  name: 'LES ÉCOLES INTERNATIONALES AL KAWTHAR',
  address: 'Route du roi Abdul Aziz, quartier AL muhammadiya',
  phone: '+966 50 635 9280',
  website: 'www.alkawthar.edu.sa',
  licenseNumber: '٤ ٣ ٥ ١ ٤ ٤ ۰ ١ ۰ ٧ (4351440107)',
};

export const IB_GRADE_DESCRIPTORS = [
  {
    grade: 7,
    boundary: '28-32',
    descriptor:
      "L’apprenant produit des travaux de haute qualité, souvent innovants. Il communique une compréhension complète de concepts et des contextes. Il fait constamment preuve d'une pensée critique et créative sophistiquée. Souvent, il transfère les connaissances et les compétences avec indépendance et expertise dans une variété de situations réelles et non réels complexes.",
  },
  {
    grade: 6,
    boundary: '24-27',
    descriptor:
      "L’apprenant produit des travaux de haute qualité, parfois novateurs. Il communique une compréhension approfondie des concepts et des contextes. Il fait preuve d'une pensée critique et créative, souvent sophistiquée. Il utilise les connaissances et les compétences dans des situations réelles et non réelles familières et inconnues, souvent en toute indépendance.",
  },
  {
    grade: 5,
    boundary: '19-23',
    descriptor:
      "L’apprenant produit généralement un travail de haute qualité. Il communique une bonne compréhension des concepts et des contextes. Il fait preuve d'une pensée critique et créative, parfois avec sophistication. Il utilise les connaissances et les compétences dans des situations réelles et non réelles familières et, avec le soutien, dans certaines situations réelles inconnues.",
  },
  {
    grade: 4,
    boundary: '15-18',
    descriptor:
      "L’apprenant produit un travail de qualité. Il communique une compréhension de base de la plupart des concepts et des contextes avec peu d’incompréhensions et des lacunes mineures. Il fait souvent preuve d'une pensée critique et créative fondamentale. Il utilise les connaissances et les compétences avec une certaine souplesse dans des situations en classe familières, mais nécessite un soutien dans des situations inconnues.",
  },
  {
    grade: 3,
    boundary: '10-14',
    descriptor:
      "L’apprenant produit un travail de qualité acceptable. Il communique une compréhension de base de nombreux concepts et contextes, avec parfois des incompréhensions ou des lacunes importantes. Il commence à démontrer quelques pensées critiques et créatives de base. Il est souvent inflexible dans l’utilisation des connaissances et des compétences, nécessitant un soutien même dans des situations de classe familières.",
  },
  {
    grade: 2,
    boundary: '6-9',
    descriptor:
      "L’apprenant produit des travaux de qualité limitée. Il exprime des incompréhensions ou des lacunes importantes dans la compréhension de nombreux concepts et contextes. Il fait rarement preuve de pensée critique ou créative. Généralement, il est inflexible dans l'utilisation des connaissances et des compétences et les applique rarement.",
  },
  {
    grade: 1,
    boundary: '0-5',
    descriptor:
      "L’apprenant produit des travaux de qualité très limitée. Il transmet de nombreux incompréhensions ou manques de compréhension de la plupart des concepts et des contextes. Il démontre très rarement une pensée critique ou créative. Il est très inflexible, utilisant rarement les connaissances ou les compétences.",
  },
];

export const ATL_DESCRIPTORS: { code: ATLLevel; label: string; description: string }[] = [
  { code: 'E', label: 'Excellent', description: "Les progrès de l’apprenant par rapport à l’ATL dépassent les attentes." },
  { code: 'A', label: 'Acquis', description: "Les progrès de l’apprenant par rapport à l’ATL répondent aux attentes." },
  { code: 'PA', label: 'Partiellement Acquis', description: "Les progrès de l’apprenant par rapport à l’ATL se rapprochent des attentes." },
  { code: 'I', label: 'Insuffisant', description: "Les progrès de l’apprenant par rapport à l’ATL sont inférieurs aux attentes." },
];

/**
 * Calcule la note finale IB (1 à 7) à partir du seuil total sur 32
 */
export function calculateIBFinalGrade(totalOutOf32: number | null | undefined): number {
  if (totalOutOf32 === null || totalOutOf32 === undefined || isNaN(totalOutOf32)) return 0;
  const score = Math.round(totalOutOf32);
  if (score >= 28) return 7;
  if (score >= 24) return 6;
  if (score >= 19) return 5;
  if (score >= 15) return 4;
  if (score >= 10) return 3;
  if (score >= 6) return 2;
  return score > 0 ? 1 : 0;
}

const LOCAL_STORAGE_KEY = 'alkawthar_student_booklets_v1';

function loadLocalBooklets(): Record<string, StudentBooklet> {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveLocalBooklets(store: Record<string, StudentBooklet>): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(store));
  } catch (e) {
    console.warn('Erreur sauvegarde localStorage livrets:', e);
  }
}

/**
 * Normalise le nom de la matière vers le standard du livret scolaire
 */
export function matchBookletSubject(subjectName: string): string {
  const norm = subjectName.trim().toLowerCase();
  if (norm.includes('langue et litt') || norm === 'français' || norm === 'francais') {
    return 'Langue et littérature (Français)';
  }
  if (norm.includes('arabe') || norm.includes('arab') || norm.includes('عربي')) {
    return 'Acquisition de langue (اللغة العربية)';
  }
  if (norm.includes('anglais') || norm.includes('english') || norm.includes('langue anglaise')) {
    return 'Acquisition de langues (Anglais)';
  }
  if (norm.includes('individu') || norm.includes('société') || norm.includes('histoire') || norm.includes('géo')) {
    return 'Individus et sociétés';
  }
  if (norm.includes('science') || norm.includes('physique') || norm.includes('chimie') || norm.includes('svt') || norm.includes('biologie')) {
    return 'Sciences';
  }
  if (norm.includes('math')) {
    return 'Mathématiques';
  }
  if (norm.includes('art') || norm.includes('dessin') || norm.includes('visuel')) {
    return 'Art visuel';
  }
  if (norm.includes('sport') || norm.includes('eps') || norm.includes('physique et sportive') || norm.includes('santé')) {
    return 'Éducation physique et sportive';
  }
  if (norm.includes('design') || norm.includes('techno') || norm.includes('ingénierie')) {
    return 'Design';
  }
  return subjectName.trim();
}

/**
 * Crée un livret d'élève vide et pré-rempli pour la classe et le semestre
 */
export function createDefaultBooklet(
  student: ClassStudent,
  grade: string,
  _schoolYear: string = CURRENT_BOOKLET_SCHOOL_YEAR,
  term: string = 'Semestre 1',
  defaultTeachers: Record<string, string> = {}
): StudentBooklet {
  const normGrade = normalizeGradeLabel(grade);
  const cleanSchoolYear = CURRENT_BOOKLET_SCHOOL_YEAR;
  const cleanTerm = normalizeBookletTerm(term);
  const id = `booklet_${normGrade.replace(/\s+/g, '')}_${cleanSchoolYear.replace(/\//g, '_')}_${cleanTerm.replace(/\s+/g, '')}_${student.id}`;

  const defaultAtl: Record<string, StudentATLSkillRatings> = {};
  const defaultSubjects: Record<string, StudentSubjectReport> = {};

  BOOKLET_SUBJECTS.forEach(sub => {
    defaultAtl[sub] = {
      communication: 'A',
      collaboration: 'A',
      autogestion: 'A',
      recherche: 'A',
      reflexion: 'A',
    };

    const criteriaMeta = SUBJECT_CRITERIA_NAMES[sub] || {
      A: 'Connaissances et compréhension',
      B: 'Recherche et développement',
      C: 'Communication',
      D: 'Pensée critique',
    };

    defaultSubjects[sub] = {
      subject: sub,
      teacherName: defaultTeachers[sub] || '',
      criteria: {
        A: { name: criteriaMeta.A, t1: null, t2: null, final: null },
        B: { name: criteriaMeta.B, t1: null, t2: null, final: null },
        C: { name: criteriaMeta.C, t1: null, t2: null, final: null },
        D: { name: criteriaMeta.D, t1: null, t2: null, final: null },
      },
      seuil32: null,
      finalGrade: null,
      observations: '',
    };
  });

  return {
    id,
    grade: normGrade,
    schoolYear: cleanSchoolYear,
    term: cleanTerm,
    studentId: student.id,
    studentName: student.name,
    studentNumber: student.studentNumber,
    birthDate: student.birthDate || '',
    photoUrl: convertGoogleDriveUrl(student.photoUrl || ''),
    licenseNumber: DEFAULT_SCHOOL_INFO.licenseNumber,
    schoolName: DEFAULT_SCHOOL_INFO.name,
    schoolAddress: DEFAULT_SCHOOL_INFO.address,
    schoolPhone: DEFAULT_SCHOOL_INFO.phone,
    schoolWebsite: DEFAULT_SCHOOL_INFO.website,
    directorSignature: '',
    parentSignature: '',
    directorComment: '',
    parentComment: '',
    atlBySubject: defaultAtl,
    subjects: defaultSubjects,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Met à jour les informations de l'élève (nom, date de naissance, photo Drive)
 * dans tous les livrets scolaires existants de cet élève
 */
export async function updateStudentInBooklets(
  studentId: string,
  updates: { name?: string; birthDate?: string; photoUrl?: string }
): Promise<void> {
  const store = loadLocalBooklets();
  let modified = false;

  for (const b of Object.values(store)) {
    if (b.studentId === studentId) {
      if (updates.name !== undefined) b.studentName = updates.name.trim();
      if (updates.birthDate !== undefined) b.birthDate = updates.birthDate.trim();
      if (updates.photoUrl !== undefined) b.photoUrl = convertGoogleDriveUrl(updates.photoUrl);
      b.updatedAt = new Date().toISOString();
      modified = true;
      try {
        await saveBooklet(b);
      } catch (e) {
        console.warn('Erreur synchro livret après mise à jour élève:', e);
      }
    }
  }

  if (modified) {
    saveLocalBooklets(store);
  }
}

/**
 * Récupère tous les livrets d'une classe pour une année et un semestre
 */
export async function fetchBooklets(
  grade: string,
  _schoolYear: string = CURRENT_BOOKLET_SCHOOL_YEAR,
  term: string = 'Semestre 1'
): Promise<StudentBooklet[]> {
  const normGrade = normalizeGradeLabel(grade);
  const cleanSchoolYear = CURRENT_BOOKLET_SCHOOL_YEAR;
  const cleanTerm = normalizeBookletTerm(term);

  const localStore = loadLocalBooklets();
  const localList = Object.values(localStore)
    .filter(
      b =>
        normalizeGradeLabel(b.grade || '').toLowerCase() === normGrade.toLowerCase() &&
        normalizeBookletTerm(b.term) === cleanTerm
    )
    .map(b => ({
      ...b,
      grade: normGrade,
      schoolYear: cleanSchoolYear,
      term: cleanTerm,
    }));

  try {
    const url = `/api/student-booklets?grade=${encodeURIComponent(normGrade)}&schoolYear=${encodeURIComponent(cleanSchoolYear)}&term=${encodeURIComponent(cleanTerm)}`;
    const res = await fetch(url);
    if (res.ok) {
      const serverList: StudentBooklet[] = await res.json();
      if (Array.isArray(serverList) && serverList.length > 0) {
        const normalizedServer = serverList.map(b => ({
          ...b,
          grade: normalizeGradeLabel(b.grade || normGrade),
          schoolYear: cleanSchoolYear,
          term: normalizeBookletTerm(b.term || cleanTerm),
        }));
        normalizedServer.forEach(b => {
          if (b && b.id) {
            localStore[b.id] = b;
          }
        });
        saveLocalBooklets(localStore);
        return normalizedServer;
      }
    }
  } catch (err) {
    console.warn('Erreur lecture livrets serveur:', err);
  }

  return localList;
}

/**
 * Sauvegarde un livret d'élève (toujours sur l'année scolaire en cours 2026/2027)
 */
export async function saveBooklet(booklet: StudentBooklet): Promise<StudentBooklet> {
  const normGrade = normalizeGradeLabel(booklet.grade || 'PEI 1');
  const cleanSchoolYear = CURRENT_BOOKLET_SCHOOL_YEAR;
  const cleanTerm = normalizeBookletTerm(booklet.term);

  const updated: StudentBooklet = {
    ...booklet,
    grade: normGrade,
    schoolYear: cleanSchoolYear,
    term: cleanTerm,
    photoUrl: convertGoogleDriveUrl(booklet.photoUrl || ''),
    updatedAt: new Date().toISOString(),
  };

  // Local sync first
  const localStore = loadLocalBooklets();
  localStore[updated.id] = updated;
  saveLocalBooklets(localStore);

  // Server sync
  try {
    const res = await fetch('/api/student-booklets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updated),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.booklet) {
        const saved = {
          ...data.booklet,
          grade: normGrade,
          schoolYear: cleanSchoolYear,
          term: cleanTerm,
        };
        localStore[saved.id] = saved;
        saveLocalBooklets(localStore);
        return saved;
      }
    }
  } catch (err) {
    console.warn('Erreur synchronisation serveur livret:', err);
  }

  return updated;
}

/**
 * Importe automatiquement les notes obtenues par un élève lors des évaluations électroniques
 * RÈGLE IB EXIGÉE : Si un élève a réalisé le même critère dans plusieurs unités
 * (ex: Critère A dans l'Unité 1 et Critère A dans l'Unité 2), la MEILLEURE note
 * obtenue pour ce critère est accordée pour ce semestre (uniquement 2 semestres).
 */
export async function importStudentScoresFromOnlineEvaluations(
  grade: string,
  subject: string,
  studentNumber: string,
  studentName: string,
  targetSemester: string = 'Semestre 1',
  overrideSubmission?: { evaluation: OnlineEvaluation; submission: StudentSubmission }
): Promise<{
  criteria: { A?: number; B?: number; C?: number; D?: number };
  seuil32: number;
  finalGrade: number;
  extractedComments: string[];
  combinedObservation: string;
  teacherName: string;
  evalCount: number;
  unitDetails: { unitTitle: string; unitNumber?: number | string; criteriaScores: Record<string, number> }[];
}> {
  const allEvals = await getEvaluations();
  const normGrade = normalizeGradeLabel(grade).toLowerCase();
  const targetSubject = matchBookletSubject(subject);
  const cleanTerm = normalizeBookletTerm(targetSemester);
  const targetMat = normalizeMatCompact(studentNumber);
  const targetName = normalizeNameCompact(studentName);

  // Filtrer les évaluations correspondantes
  const matchedEvals = allEvals.filter(ev => {
    const evGrade = normalizeGradeLabel(ev.grade || '').toLowerCase();
    const evSub = matchBookletSubject(ev.subject || '');
    if (evGrade !== normGrade || evSub !== targetSubject) return false;
    return evaluationMatchesTerm(ev, cleanTerm);
  });

  // Inclure l'évaluation passée en override si elle n'était pas encore dans la liste
  if (
    overrideSubmission?.evaluation &&
    !matchedEvals.some(ev => ev.id === overrideSubmission.evaluation.id)
  ) {
    matchedEvals.push(overrideSubmission.evaluation);
  }

  const criteriaScoresAccumulator: Record<'A' | 'B' | 'C' | 'D', number[]> = {
    A: [],
    B: [],
    C: [],
    D: [],
  };
  const commentsEntries: { label: string; text: string; timestamp: number }[] = [];
  const unitDetails: { unitTitle: string; unitNumber?: number | string; criteriaScores: Record<string, number> }[] = [];
  let matchingSubmissionsCount = 0;
  let detectedTeacherName = '';

  const subsByEval = await Promise.all(
    matchedEvals.map(async ev => {
      try {
        const subs = await getSubmissionsForEvaluation(ev.id);
        return { ev, subs };
      } catch {
        return { ev, subs: [] as StudentSubmission[] };
      }
    })
  );

  for (const { ev, subs } of subsByEval) {
    let studentSub: StudentSubmission | undefined;

    // Utiliser la copie fraîchement modifiée si c'est l'évaluation en cours de correction
    if (overrideSubmission && ev.id === overrideSubmission.evaluation.id) {
      studentSub = overrideSubmission.submission;
    } else {
      studentSub = subs.find(s => {
        const sMat = normalizeMatCompact(s.studentNumber);
        const sName = normalizeNameCompact(s.studentName);
        const matMatch = Boolean(targetMat && sMat && sMat === targetMat);
        const nameMatch = Boolean(targetName && sName && sName === targetName);
        return matMatch || nameMatch;
      });
    }

    if (!studentSub) continue;

    const currentEvalScores = extractCriteriaScoresFromSubmission(ev, studentSub);
    const extractedComment = extractCleanCommentFromSubmission(studentSub);
    const hasScores = Object.keys(currentEvalScores).length > 0;
    const isRelevant = hasScores || Boolean(extractedComment) || studentSub.status === 'graded';
    if (!isRelevant) continue;

    matchingSubmissionsCount++;

    (['A', 'B', 'C', 'D'] as const).forEach(crit => {
      const sc = currentEvalScores[crit];
      if (typeof sc === 'number' && sc > 0) {
        criteriaScoresAccumulator[crit].push(sc);
      }
    });

    if (!detectedTeacherName) {
      detectedTeacherName = (studentSub.gradedBy || ev.teacherName || '').replace(/\s*\(IA\)\s*/gi, '').trim();
    }

    unitDetails.push({
      unitTitle: ev.unitTitle || ev.title,
      unitNumber: ev.unitNumber || (ev.title.match(/unit[ée]?\s*(\d+)/i)?.[1] || undefined),
      criteriaScores: currentEvalScores as Record<string, number>,
    });

    if (extractedComment) {
      const ts =
        Date.parse(studentSub.gradedAt || studentSub.submittedAt || '') ||
        Date.now();
      commentsEntries.push({
        label: ev.unitTitle || ev.title || targetSubject,
        text: extractedComment,
        timestamp: ts,
      });
    }
  }

  const computedCriteria: { A?: number; B?: number; C?: number; D?: number } = {};
  (['A', 'B', 'C', 'D'] as const).forEach(crit => {
    const list = criteriaScoresAccumulator[crit];
    if (list.length > 0) {
      // 🏆 Conserver la MEILLEURE note pour ce critère sur le semestre
      const bestScore = Math.max(...list);
      computedCriteria[crit] = Math.min(8, Math.max(1, bestScore));
    }
  });

  const total =
    (computedCriteria.A || 0) +
    (computedCriteria.B || 0) +
    (computedCriteria.C || 0) +
    (computedCriteria.D || 0);
  const finalGrade = calculateIBFinalGrade(total);

  // Trier par date décroissante (commentaire le plus récent en premier) et dédupliquer
  commentsEntries.sort((a, b) => b.timestamp - a.timestamp);
  const uniqueComments: { label: string; text: string }[] = [];
  const seenCommentKeys = new Set<string>();
  for (const entry of commentsEntries) {
    const key = entry.text.toLowerCase();
    if (!seenCommentKeys.has(key)) {
      seenCommentKeys.add(key);
      uniqueComments.push({ label: entry.label, text: entry.text });
    }
  }

  const extractedComments = uniqueComments.map(c =>
    uniqueComments.length > 1 ? `[${c.label}] : ${c.text}` : c.text
  );
  const combinedObservation = extractedComments.join('\n\n');

  return {
    criteria: computedCriteria,
    seuil32: total,
    finalGrade,
    extractedComments,
    combinedObservation,
    teacherName: detectedTeacherName,
    evalCount: matchingSubmissionsCount,
    unitDetails,
  };
}

/**
 * Génère une observation officielle pour le livret scolaire avec l'IA Gemini
 */
export async function generateBookletObservationWithAI(params: {
  studentName: string;
  grade: string;
  subject: string;
  teacherName?: string;
  criteriaScores: { A?: number | null; B?: number | null; C?: number | null; D?: number | null };
  atlRatings?: StudentATLSkillRatings;
  term?: string;
  customGuidance?: string;
}): Promise<string> {
  const { studentName, grade, subject, teacherName, criteriaScores, atlRatings, term, customGuidance } = params;

  const isArabic = subject.includes('العربية') || subject.includes('Arabe');
  const isEnglish = subject.includes('Anglais') || subject.includes('English');

  let prompt = '';
  let systemInstruction = '';

  if (isArabic) {
    systemInstruction = `أنت أستاذ خبير في برنامج السنوات المتوسطة (MYP) للبكالوريا الدولية (IB).
اكتب ملاحظة تقييمية وتربوية رسمية وشخصية لدفتر الدرجات المدرسي (Livret Scolaire PEI) للتلميذ ${studentName}.
الشروط الإلزامية:
1. الكتابة باللغة العربية الفصحى الأنيقة والمهنية (أسلوب التقرير المدرسي الرسمي للبكالوريا الدولية).
2. إبراز نقاط القوة ومستوى التحكم في معايير المادة الأربعة (الاستماع، القراءة، التحدث، الكتابة) ومهارات التعلم (ATL).
3. تقديم نصائح تشجيعية وتوجيهية لتحقيق المزيد من التقدم في الفصل القادم.
4. عدم تكرار الدرجات بالأرقام بشكل جاف، بل تحويلها إلى تقييم نوعي راقٍ وبناء (حوالي 4 إلى 6 أسطر).
5. عدم استخدام علامات التنسيق بالنجوم (markdown asterisks) أو الأقواس الغريبة.`;

    prompt = `التلميذ: ${studentName}
الصف: ${grade}
المادة: ${subject}
الفصل: ${term || 'الفصل الأول'}
الأستاذ: ${teacherName || ''}
درجات المعايير (من 8): الاستماع=${criteriaScores.A ?? 'جيد'}، القراءة=${criteriaScores.B ?? 'جيد'}، التحدث=${criteriaScores.C ?? 'جيد'}، الكتابة=${criteriaScores.D ?? 'جيد'}.
${customGuidance ? `توجيه خاص من الأستاذ: ${customGuidance}` : ''}`;
  } else if (isEnglish) {
    systemInstruction = `You are an expert International Baccalaureate (IB) Middle Years Programme (MYP) educator.
Write a formal, comprehensive, encouraging, and personalized narrative observation for the official IB MYP Student Report Card (Livret Scolaire) for ${studentName}.
CRITICAL MANDATORY RULES:
1. Write 100% in professional English.
2. Synthesize student performance across the 4 IB criteria (Listening, Reading, Speaking, Writing) and ATL skills (Communication, Self-management, Collaboration, Research, Thinking).
3. Balance praise for strengths, active engagement in class, analytical progress, with constructive guidance for continued excellence.
4. Keep the text between 4 and 7 lines of fluent, elegant prose (no bullet points, no markdown asterisks).`;

    prompt = `Student: ${studentName}
Class: ${grade}
Subject: ${subject}
Term: ${term || 'Term 1'}
Teacher: ${teacherName || ''}
Criteria scores (out of 8): Criterion A=${criteriaScores.A ?? 7}, Criterion B=${criteriaScores.B ?? 7}, Criterion C=${criteriaScores.C ?? 7}, Criterion D=${criteriaScores.D ?? 7}.
${atlRatings ? `ATL Skills: Communication=${atlRatings.communication}, Collaboration=${atlRatings.collaboration}, Self-management=${atlRatings.autogestion}` : ''}
${customGuidance ? `Teacher Note: ${customGuidance}` : ''}`;
  } else {
    systemInstruction = `Tu es un enseignant expert du Programme d'Éducation Intermédiaire (PEI) du Baccalauréat International (IB).
Rédige une observation pédagogique officielle, personnalisée, constructive et bienveillante pour le livret scolaire (bulletin officiel IB) de l'élève ${studentName} dans la matière "${subject}".
RÈGLES IMPÉRATIVES :
1. Rédiger en français soutenu et élégant (style bulletin officiel IB d'excellence).
2. Analyser les progrès de l'élève par rapport aux 4 critères IB de la matière et aux compétences d'approche de l'apprentissage (ATL : communication, recherche, pensée, autogestion, collaboration).
3. Mettre en valeur l'attitude de chercheur, la rigueur, la participation et donner un conseil précis pour le prochain trimestre.
4. Longueur : 4 à 6 phrases fluides (environ 60 à 90 mots), sans puces, sans astérisques markdown ni listes de notes brutes.`;

    prompt = `Élève : ${studentName}
Classe : ${grade}
Matière : ${subject}
Période : ${term || '1er trimestre'}
Enseignant(e) : ${teacherName || ''}
Notes critères (/8) : Critère A=${criteriaScores.A ?? 7}, Critère B=${criteriaScores.B ?? 7}, Critère C=${criteriaScores.C ?? 7}, Critère D=${criteriaScores.D ?? 7}.
${atlRatings ? `Compétences ATL : Communication=${atlRatings.communication}, Collaboration=${atlRatings.collaboration}, Autogestion=${atlRatings.autogestion}, Recherche=${atlRatings.recherche}, Réflexion=${atlRatings.reflexion}` : ''}
${customGuidance ? `Consigne particulière de l'enseignant : ${customGuidance}` : ''}`;
  }

  const res = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: prompt,
      systemInstruction,
      generationConfig: {
        temperature: 0.7,
      },
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.message || `Erreur génération commentaire IA (${res.status})`);
  }

  const data = await res.json();
  const rawText: string = data.text || '';
  // Clean markdown asterisks and leading/trailing quotes
  return rawText.replace(/\*\*/g, '').replace(/^["']|["']$/g, '').trim();
}

export function getGlobalSchoolLogo(): string {
  try {
    return localStorage.getItem('global_school_logo_url') || '';
  } catch { return ''; }
}

export function setGlobalSchoolLogo(url: string): void {
  try {
    localStorage.setItem('global_school_logo_url', url);
  } catch {}
}

export function getGlobalIbLogo(): string {
  try {
    return localStorage.getItem('global_ib_logo_url') || '';
  } catch { return ''; }
}

export function setGlobalIbLogo(url: string): void {
  try {
    localStorage.setItem('global_ib_logo_url', url);
  } catch {}
}

/**
 * Transmet automatiquement la note ET les commentaires d'une copie corrigée (par IA ou manuellement)
 * directement vers le Livret Scolaire officiel 2026/2027 de l'élève pour la matière et le semestre concernés.
 */
export async function syncEvaluationGradeToStudentBooklet(
  evaluation: OnlineEvaluation,
  submission: StudentSubmission,
  teacherNameOverride?: string
): Promise<boolean> {
  if (!evaluation || !submission) return false;

  try {
    const grade = normalizeGradeLabel(evaluation.grade || 'PEI 1');
    const targetTerm = evaluationMatchesTerm(evaluation, 'Semestre 2') ? 'Semestre 2' : 'Semestre 1';
    const isSem2 = targetTerm === 'Semestre 2';
    const bookletSubject = matchBookletSubject(evaluation.subject || '');

    const subMat = normalizeMatCompact(submission.studentNumber);
    const subName = normalizeNameCompact(submission.studentName);

    // 1. Rechercher le livret existant de l'élève pour l'année 2026/2027 et ce semestre
    const existingBooklets = await fetchBooklets(grade, CURRENT_BOOKLET_SCHOOL_YEAR, targetTerm);
    let targetBooklet = existingBooklets.find(b => {
      const bMat = normalizeMatCompact(b.studentNumber);
      const bName = normalizeNameCompact(b.studentName);
      return (subMat && bMat && subMat === bMat) || (subName && bName && subName === bName);
    });

    // 2. Si le livret n'existe pas encore, le créer avec le bon grade + année 2026/2027 + semestre
    if (!targetBooklet) {
      let matchedStudent: ClassStudent | undefined;
      try {
        const roster = await fetchAllStudents(grade);
        matchedStudent = roster.find(st => {
          const stMat = normalizeMatCompact(st.studentNumber);
          const stName = normalizeNameCompact(st.name);
          return (subMat && stMat && subMat === stMat) || (subName && stName && subName === stName);
        });
      } catch {}

      const studentRecord: ClassStudent = matchedStudent || {
        id: submission.studentNumber || `st_${Date.now()}`,
        studentNumber: submission.studentNumber || '',
        name: submission.studentName || 'Élève',
        grade,
        birthDate: '',
        photoUrl: '',
      };

      targetBooklet = createDefaultBooklet(studentRecord, grade, CURRENT_BOOKLET_SCHOOL_YEAR, targetTerm);
    }

    // 3. Recalculer les meilleures notes par critère + commentaires sur toutes les évaluations du semestre
    //    en intégrant la copie fraîchement enregistrée
    const imported = await importStudentScoresFromOnlineEvaluations(
      grade,
      bookletSubject,
      submission.studentNumber || '',
      submission.studentName || '',
      targetTerm,
      { evaluation, submission }
    );

    const bestCriteria: Record<'A' | 'B' | 'C' | 'D', number | null> = {
      A: imported.criteria.A ?? null,
      B: imported.criteria.B ?? null,
      C: imported.criteria.C ?? null,
      D: imported.criteria.D ?? null,
    };

    // 4. Mettre à jour la matière dans le livret
    const criteriaMeta = SUBJECT_CRITERIA_NAMES[bookletSubject] || {
      A: 'Connaissances et compréhension',
      B: 'Recherche et développement',
      C: 'Communication',
      D: 'Pensée critique',
    };

    const existingSubReport: StudentSubjectReport = targetBooklet.subjects?.[bookletSubject] || {
      subject: bookletSubject,
      teacherName: teacherNameOverride || evaluation.teacherName || '',
      criteria: {
        A: { name: criteriaMeta.A, t1: null, t2: null, final: null },
        B: { name: criteriaMeta.B, t1: null, t2: null, final: null },
        C: { name: criteriaMeta.C, t1: null, t2: null, final: null },
        D: { name: criteriaMeta.D, t1: null, t2: null, final: null },
      },
      seuil32: null,
      finalGrade: null,
      observations: '',
    };

    const updatedCriteria = { ...existingSubReport.criteria };
    (['A', 'B', 'C', 'D'] as const).forEach(c => {
      const prev = updatedCriteria[c] || { name: criteriaMeta[c], t1: null, t2: null, final: null };
      const bestNew = bestCriteria[c];
      if (bestNew !== null && bestNew > 0) {
        const t1Val = !isSem2 ? bestNew : prev.t1;
        const t2Val = isSem2 ? bestNew : prev.t2;
        const finalVal = isSem2 ? (t2Val ?? t1Val ?? bestNew) : (t1Val ?? t2Val ?? bestNew);
        updatedCriteria[c] = {
          ...prev,
          name: prev.name || criteriaMeta[c],
          t1: t1Val,
          t2: t2Val,
          final: finalVal,
        };
      }
    });

    const totalSeuil32 =
      (updatedCriteria.A?.final || 0) +
      (updatedCriteria.B?.final || 0) +
      (updatedCriteria.C?.final || 0) +
      (updatedCriteria.D?.final || 0);

    const hasAnyCriterionScore = (['A', 'B', 'C', 'D'] as const).some(
      c => typeof updatedCriteria[c]?.final === 'number' && updatedCriteria[c]!.final! > 0
    );

    const computedFinalGrade = hasAnyCriterionScore
      ? calculateIBFinalGrade(totalSeuil32)
      : existingSubReport.finalGrade;

    // Transfert automatique des commentaires (appréciation globale ou commentaires par question)
    const directSubmissionComment = extractCleanCommentFromSubmission(submission);
    const updatedObservations =
      imported.combinedObservation ||
      directSubmissionComment ||
      existingSubReport.observations ||
      '';

    const cleanTeacher = (
      existingSubReport.teacherName ||
      teacherNameOverride ||
      imported.teacherName ||
      evaluation.teacherName ||
      ''
    )
      .replace(/\s*\(IA\)\s*/gi, '')
      .trim();

    const updatedBooklet: StudentBooklet = {
      ...targetBooklet,
      grade,
      schoolYear: CURRENT_BOOKLET_SCHOOL_YEAR,
      term: targetTerm,
      subjects: {
        ...(targetBooklet.subjects || {}),
        [bookletSubject]: {
          ...existingSubReport,
          subject: bookletSubject,
          teacherName: cleanTeacher,
          criteria: updatedCriteria,
          seuil32: hasAnyCriterionScore ? totalSeuil32 : existingSubReport.seuil32,
          finalGrade: computedFinalGrade,
          observations: updatedObservations,
        },
      },
      updatedAt: new Date().toISOString(),
    };

    await saveBooklet(updatedBooklet);
    return true;
  } catch (err) {
    console.warn('[StudentBookletSync] Erreur lors de la transmission automatique au livret:', err);
    return false;
  }
}

/**
 * Synchronise automatiquement toutes les notes et commentaires des évaluations électroniques
 * corrigées vers les livrets scolaires 2026/2027 d'une classe et d'un semestre donnés.
 * Appelé automatiquement à l'ouverture des Livrets pour garantir qu'aucune note ni commentaire
 * ne manque (même pour les évaluations corrigées précédemment).
 */
export async function autoSyncGradedEvaluationsToBooklets(
  grade: string,
  term: string,
  students: ClassStudent[],
  bookletsMap: Record<string, StudentBooklet>
): Promise<{ booklets: Record<string, StudentBooklet>; syncedCount: number }> {
  const normGrade = normalizeGradeLabel(grade);
  const cleanTerm = normalizeBookletTerm(term);
  const isSem2 = cleanTerm === 'Semestre 2';

  const resultMap: Record<string, StudentBooklet> = { ...bookletsMap };
  let syncedCount = 0;

  try {
    const allEvals = await getEvaluations();
    const matchedEvals = allEvals.filter(ev => {
      const evGrade = normalizeGradeLabel(ev.grade || '').toLowerCase();
      return evGrade === normGrade.toLowerCase() && evaluationMatchesTerm(ev, cleanTerm);
    });

    if (matchedEvals.length === 0) {
      return { booklets: resultMap, syncedCount: 0 };
    }

    // Charger toutes les copies des évaluations de cette classe/semestre en parallèle
    const evalSubsPairs = await Promise.all(
      matchedEvals.map(async ev => {
        try {
          const subs = await getSubmissionsForEvaluation(ev.id);
          return { ev, subs };
        } catch {
          return { ev, subs: [] as StudentSubmission[] };
        }
      })
    );

    // Indexer les élèves par matricule et par nom normalisé
    const studentByMat = new Map<string, ClassStudent>();
    const studentByName = new Map<string, ClassStudent>();
    students.forEach(st => {
      const m = normalizeMatCompact(st.studentNumber);
      const n = normalizeNameCompact(st.name);
      if (m) studentByMat.set(m, st);
      if (n) studentByName.set(n, st);
    });

    // Agréger par (studentId -> subject -> critères & commentaires)
    interface AggregatedSubjectData {
      criteria: Record<'A' | 'B' | 'C' | 'D', number[]>;
      comments: { label: string; text: string; timestamp: number }[];
      teacherName: string;
    }
    const aggByStudent = new Map<string, Record<string, AggregatedSubjectData>>();

    for (const { ev, subs } of evalSubsPairs) {
      const bookletSubject = matchBookletSubject(ev.subject || '');
      if (!bookletSubject) continue;

      for (const sub of subs) {
        const scores = extractCriteriaScoresFromSubmission(ev, sub);
        const comment = extractCleanCommentFromSubmission(sub);
        const hasScores = Object.keys(scores).length > 0;
        if (!hasScores && !comment) continue;

        const sMat = normalizeMatCompact(sub.studentNumber);
        const sName = normalizeNameCompact(sub.studentName);
        const matchedStudent =
          (sMat && studentByMat.get(sMat)) ||
          (sName && studentByName.get(sName));

        if (!matchedStudent) continue;

        let stuMap = aggByStudent.get(matchedStudent.id);
        if (!stuMap) {
          stuMap = {};
          aggByStudent.set(matchedStudent.id, stuMap);
        }

        let subAgg = stuMap[bookletSubject];
        if (!subAgg) {
          subAgg = {
            criteria: { A: [], B: [], C: [], D: [] },
            comments: [],
            teacherName: '',
          };
          stuMap[bookletSubject] = subAgg;
        }

        (['A', 'B', 'C', 'D'] as const).forEach(c => {
          if (typeof scores[c] === 'number' && scores[c]! > 0) {
            subAgg.criteria[c].push(scores[c]!);
          }
        });

        if (comment) {
          const ts = Date.parse(sub.gradedAt || sub.submittedAt || '') || 0;
          subAgg.comments.push({
            label: ev.unitTitle || ev.title || bookletSubject,
            text: comment,
            timestamp: ts,
          });
        }

        if (!subAgg.teacherName) {
          subAgg.teacherName = (sub.gradedBy || ev.teacherName || '').replace(/\s*\(IA\)\s*/gi, '').trim();
        }
      }
    }

    const bookletsToPersist: StudentBooklet[] = [];

    for (const [studentId, subjectsAgg] of aggByStudent.entries()) {
      const stu = students.find(s => s.id === studentId);
      if (!stu) continue;

      const baseBooklet =
        resultMap[studentId] || createDefaultBooklet(stu, normGrade, CURRENT_BOOKLET_SCHOOL_YEAR, cleanTerm);
      let bookletModified = false;
      const nextSubjects = { ...(baseBooklet.subjects || {}) };

      for (const [bookletSubject, agg] of Object.entries(subjectsAgg)) {
        const criteriaMeta = SUBJECT_CRITERIA_NAMES[bookletSubject] || {
          A: 'Connaissances et compréhension',
          B: 'Recherche et développement',
          C: 'Communication',
          D: 'Pensée critique',
        };

        const existingSub: StudentSubjectReport = nextSubjects[bookletSubject] || {
          subject: bookletSubject,
          teacherName: agg.teacherName || '',
          criteria: {
            A: { name: criteriaMeta.A, t1: null, t2: null, final: null },
            B: { name: criteriaMeta.B, t1: null, t2: null, final: null },
            C: { name: criteriaMeta.C, t1: null, t2: null, final: null },
            D: { name: criteriaMeta.D, t1: null, t2: null, final: null },
          },
          seuil32: null,
          finalGrade: null,
          observations: '',
        };

        const updatedCriteria = { ...existingSub.criteria };
        let subChanged = false;

        (['A', 'B', 'C', 'D'] as const).forEach(c => {
          if (agg.criteria[c].length > 0) {
            const best = Math.min(8, Math.max(1, Math.max(...agg.criteria[c])));
            const prev = updatedCriteria[c] || { name: criteriaMeta[c], t1: null, t2: null, final: null };
            const targetField = isSem2 ? 't2' : 't1';
            const prevVal = prev[targetField];
            if (prevVal !== best || prev.final !== best) {
              updatedCriteria[c] = {
                ...prev,
                name: prev.name || criteriaMeta[c],
                [targetField]: best,
                final: best,
              };
              subChanged = true;
            }
          }
        });

        const totalSeuil32 =
          (updatedCriteria.A?.final || 0) +
          (updatedCriteria.B?.final || 0) +
          (updatedCriteria.C?.final || 0) +
          (updatedCriteria.D?.final || 0);
        const hasAnyScore = (['A', 'B', 'C', 'D'] as const).some(
          c => typeof updatedCriteria[c]?.final === 'number' && updatedCriteria[c]!.final! > 0
        );
        const computedFinal = hasAnyScore ? calculateIBFinalGrade(totalSeuil32) : existingSub.finalGrade;

        if (hasAnyScore && (existingSub.seuil32 !== totalSeuil32 || existingSub.finalGrade !== computedFinal)) {
          subChanged = true;
        }

        // Construire les commentaires consolidés
        let nextObservations = existingSub.observations || '';
        if (agg.comments.length > 0) {
          agg.comments.sort((a, b) => b.timestamp - a.timestamp);
          const unique: { label: string; text: string }[] = [];
          const seen = new Set<string>();
          for (const entry of agg.comments) {
            const k = entry.text.toLowerCase();
            if (!seen.has(k)) {
              seen.add(k);
              unique.push({ label: entry.label, text: entry.text });
            }
          }
          const combined = unique
            .map(c => (unique.length > 1 ? `[${c.label}] : ${c.text}` : c.text))
            .join('\n\n');

          if (combined && !nextObservations.trim()) {
            nextObservations = combined;
            subChanged = true;
          }
        }

        const nextTeacher = existingSub.teacherName || agg.teacherName || '';
        if (nextTeacher !== existingSub.teacherName) {
          subChanged = true;
        }

        if (subChanged) {
          nextSubjects[bookletSubject] = {
            ...existingSub,
            subject: bookletSubject,
            teacherName: nextTeacher,
            criteria: updatedCriteria,
            seuil32: hasAnyScore ? totalSeuil32 : existingSub.seuil32,
            finalGrade: computedFinal,
            observations: nextObservations,
          };
          bookletModified = true;
        }
      }

      if (bookletModified) {
        const updatedBooklet: StudentBooklet = {
          ...baseBooklet,
          grade: normGrade,
          schoolYear: CURRENT_BOOKLET_SCHOOL_YEAR,
          term: cleanTerm,
          subjects: nextSubjects,
          updatedAt: new Date().toISOString(),
        };
        resultMap[studentId] = updatedBooklet;
        bookletsToPersist.push(updatedBooklet);
        syncedCount++;
      }
    }

    // Persister les livrets mis à jour automatiquement (en arrière-plan sans bloquer l'affichage)
    if (bookletsToPersist.length > 0) {
      Promise.all(bookletsToPersist.map(b => saveBooklet(b).catch(() => b))).catch(() => {});
    }
  } catch (err) {
    console.warn('[AutoSyncBooklets] Synchronisation automatique ignorée:', err);
  }

  return { booklets: resultMap, syncedCount };
}


