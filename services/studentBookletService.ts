import { StudentBooklet, StudentSubjectReport, StudentATLSkillRatings, ATLLevel, ClassStudent, OnlineEvaluation, StudentSubmission } from '../types';
import { isDPGrade } from '../constants';
import {
  getEvaluations,
  getSubmissionsForEvaluation,
  generateAIGradingWithGemini,
  gradeSubmission,
  getEffectiveRubricRowsForCriterion,
  findRubricRowForScore,
} from './onlineEvaluationService';
import { isEnglishSubject } from './criterialQuestionGeneratorService';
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

export const DP_BOOKLET_SUBJECTS = [
  'Langue et littérature',
  'Acquisition de langues – Arabe',
  'Acquisition de langues – Anglais',
  'Individus et sociétés',
  'Sciences – Biologie',
  'Sciences – Physique Chimie',
  'Mathématiques',
  'Éducation physique et à la santé',
] as const;

export function getBookletSubjectsForGrade(grade?: string): readonly string[] {
  return isDPGrade(grade) ? DP_BOOKLET_SUBJECTS : BOOKLET_SUBJECTS;
}

export function getArabicBookletSubjectForGrade(grade?: string): string {
  return isDPGrade(grade)
    ? 'Acquisition de langues – Arabe'
    : 'Acquisition de langue (اللغة العربية)';
}

export function getEnglishBookletSubjectForGrade(grade?: string): string {
  return isDPGrade(grade)
    ? 'Acquisition de langues – Anglais'
    : 'Acquisition de langues (Anglais)';
}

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
  'Acquisition de langues – Arabe': {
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
  'Acquisition de langues – Anglais': {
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
  'Sciences – Biologie': {
    A: 'Connaissances et compréhension',
    B: 'Recherche et élaboration',
    C: 'Traitement et évaluation',
    D: 'Réflexion sur les répercussions',
  },
  'Sciences – Physique Chimie': {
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
 * Normalise le nom de la matière vers le standard du livret scolaire (PEI ou Programme du Diplôme DP)
 */
export function matchBookletSubject(subjectName: string, grade?: string): string {
  const norm = (subjectName || '').trim().toLowerCase();
  if (isDPGrade(grade)) {
    if (norm.includes('langue et litt') || norm === 'français' || norm === 'francais') {
      return 'Langue et littérature';
    }
    if (norm.includes('arabe') || norm.includes('arab') || norm.includes('عربي')) {
      return 'Acquisition de langues – Arabe';
    }
    if (norm.includes('anglais') || norm.includes('english') || norm.includes('langue anglaise') || norm.includes('acquisition')) {
      return 'Acquisition de langues – Anglais';
    }
    if (norm.includes('sport') || norm.includes('eps') || norm.includes('santé') || norm.includes('sante') || (norm.includes('éducation') && norm.includes('physique')) || (norm.includes('education') && norm.includes('physique'))) {
      return 'Éducation physique et à la santé';
    }
    if (norm.includes('biolog') || norm.includes('svt')) {
      return 'Sciences – Biologie';
    }
    if (norm.includes('physique') || norm.includes('chimie')) {
      return 'Sciences – Physique Chimie';
    }
    if (norm.includes('individu') || norm.includes('société') || norm.includes('societe') || norm.includes('histoire') || norm.includes('géo') || norm.includes('geo')) {
      return 'Individus et sociétés';
    }
    if (norm.includes('math')) {
      return 'Mathématiques';
    }
    return subjectName.trim();
  }

  if (norm.includes('langue et litt') || norm === 'français' || norm === 'francais') {
    return 'Langue et littérature (Français)';
  }
  if (norm.includes('arabe') || norm.includes('arab') || norm.includes('عربي')) {
    return 'Acquisition de langue (اللغة العربية)';
  }
  if (norm.includes('anglais') || norm.includes('english') || norm.includes('langue anglaise') || norm.includes('acquisition')) {
    return 'Acquisition de langues (Anglais)';
  }
  if (norm.includes('individu') || norm.includes('société') || norm.includes('societe') || norm.includes('histoire') || norm.includes('géo') || norm.includes('geo')) {
    return 'Individus et sociétés';
  }
  if (norm.includes('sport') || norm.includes('eps') || norm.includes('physique et sportive') || norm.includes('santé') || norm.includes('sante')) {
    return 'Éducation physique et sportive';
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

  getBookletSubjectsForGrade(normGrade).forEach(sub => {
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
  const targetSubject = matchBookletSubject(subject, grade);
  const cleanTerm = normalizeBookletTerm(targetSemester);
  const targetMat = normalizeMatCompact(studentNumber);
  const targetName = normalizeNameCompact(studentName);

  // Filtrer les évaluations correspondantes
  const matchedEvals = allEvals.filter(ev => {
    const evGrade = normalizeGradeLabel(ev.grade || '').toLowerCase();
    const evSub = matchBookletSubject(ev.subject || '', grade);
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
 * strictement basée sur les résultats des deux tableaux :
 * 1) Critères Initiaux — Compétences Approches de l'Apprentissage (ATL)
 * 2) Notes par Critère IB (A, B, C, D), Seuil /32 et Note Finale
 */
export async function generateBookletObservationWithAI(params: {
  studentName: string;
  grade: string;
  subject: string;
  teacherName?: string;
  criteriaScores: { A?: number | null; B?: number | null; C?: number | null; D?: number | null };
  criteriaDetails?: {
    A?: { name: string; t1?: number | null; t2?: number | null; final?: number | null };
    B?: { name: string; t1?: number | null; t2?: number | null; final?: number | null };
    C?: { name: string; t1?: number | null; t2?: number | null; final?: number | null };
    D?: { name: string; t1?: number | null; t2?: number | null; final?: number | null };
  };
  seuil32?: number | null;
  finalGrade?: number | null;
  atlRatings?: StudentATLSkillRatings;
  term?: string;
  customGuidance?: string;
}): Promise<string> {
  const {
    studentName,
    grade,
    subject,
    teacherName,
    criteriaScores,
    criteriaDetails,
    seuil32,
    finalGrade,
    atlRatings,
    term,
    customGuidance,
  } = params;

  const subjectLower = (subject || '').toLowerCase();
  const isArabic =
    subjectLower.includes('عربي') ||
    subjectLower.includes('arabe') ||
    subjectLower.includes('arabic');
  const isEnglish =
    !isArabic && (subjectLower.includes('anglais') || subjectLower.includes('english'));

  const defaultCritMeta = SUBJECT_CRITERIA_NAMES[subject] || (
    isArabic
      ? { A: 'الاستماع', B: 'القراءة', C: 'التحدث', D: 'الكتابة' }
      : isEnglish
      ? { A: 'Listening', B: 'Reading', C: 'Speaking', D: 'Writing' }
      : { A: 'Critère A', B: 'Critère B', C: 'Critère C', D: 'Critère D' }
  );

  const formatScore = (val?: number | null) => {
    if (typeof val === 'number' && !isNaN(val)) return `${val}/8`;
    if (isArabic) return 'غير مُقيَّم';
    if (isEnglish) return 'Not assessed';
    return 'Non évalué';
  };

  const isSem2Term = String(term || '').includes('2') || String(term || '').includes('3');

  const atlLabelFr: Record<string, string> = {
    E: 'E (Excellent)',
    A: 'A (Acquis)',
    PA: 'PA (Partiellement Acquis)',
    I: 'I (Insuffisant)',
  };
  const atlLabelEn: Record<string, string> = {
    E: 'E (Exceeds expectations / Excellent)',
    A: 'A (Meets expectations / Acquired)',
    PA: 'PA (Approaching expectations / Partially Acquired)',
    I: 'I (Below expectations / Insufficient)',
  };
  const atlLabelAr: Record<string, string> = {
    E: 'ممتاز',
    A: 'مكتسب',
    PA: 'مكتسب جزئياً',
    I: 'غير كافٍ',
  };

  const scoreA = criteriaDetails?.A?.final ?? criteriaScores.A ?? null;
  const scoreB = criteriaDetails?.B?.final ?? criteriaScores.B ?? null;
  const scoreC = criteriaDetails?.C?.final ?? criteriaScores.C ?? null;
  const scoreD = criteriaDetails?.D?.final ?? criteriaScores.D ?? null;

  const nameA = isArabic ? defaultCritMeta.A : isEnglish ? defaultCritMeta.A : (criteriaDetails?.A?.name || defaultCritMeta.A);
  const nameB = isArabic ? defaultCritMeta.B : isEnglish ? defaultCritMeta.B : (criteriaDetails?.B?.name || defaultCritMeta.B);
  const nameC = isArabic ? defaultCritMeta.C : isEnglish ? defaultCritMeta.C : (criteriaDetails?.C?.name || defaultCritMeta.C);
  const nameD = isArabic ? defaultCritMeta.D : isEnglish ? defaultCritMeta.D : (criteriaDetails?.D?.name || defaultCritMeta.D);

  const computedSeuil =
    typeof seuil32 === 'number'
      ? seuil32
      : (scoreA || 0) + (scoreB || 0) + (scoreC || 0) + (scoreD || 0);
  const computedFinal =
    typeof finalGrade === 'number' && finalGrade > 0
      ? finalGrade
      : computedSeuil > 0
      ? calculateIBFinalGrade(computedSeuil)
      : null;

  let prompt = '';
  let systemInstruction = '';

  if (isArabic) {
    const arTerm = isSem2Term ? 'الفصل الدراسي الثاني' : 'الفصل الدراسي الأول';
    systemInstruction = `أنت أستاذ خبير في برنامج السنوات المتوسطة للبكالوريا الدولية لتدريس اللغة العربية.
اكتب ملاحظة تقييمية وتربوية رسمية وشخصية للدفتر المدرسي للتلميذ ${studentName} بالاعتماد الحصري والدقيق على نتائج الجدولين المرفقين:
1) جدول مهارات أساليب التعلم: التواصل، التعاون، الإدارة الذاتية، البحث، التفكير.
2) جدول درجات معايير التقييم الأربعة للغة العربية (الاستماع، القراءة، التحدث، الكتابة من 8) وحدّ الإسناد من 32 والدرجة النهائية.
الشروط الإلزامية الصارمة:
- الكتابة بالكامل باللغة العربية الفصحى الرسمية والأنيقة فقط. يُمنع منعاً باتاً إدراج أي كلمة فرنسية أو إنجليزية أو رموز لاتينية في النص النهائي.
- صياغة فقرة واحدة مترابطة من 4 إلى 6 جمل (حوالي 65 إلى 95 كلمة).
- ربط التعليق بدقة وصدق بالدرجات الفعلية في الجدولين: إبراز نقاط القوة في المعايير ومهارات أساليب التعلم، وتقديم توجيه تربوي بنّاء ومشجع لأي معيار أو مهارة تحتاج إلى تطوير.
- عدم سرد الأرقام بشكل جاف أو آلي، بل تحويلها إلى تقييم تربوي نوعي راقٍ.
- نص عادي فقط دون نقاط أو نجوم أو علامات تنسيق.`;

    prompt = `التلميذ: ${studentName}
الصف: ${grade}
المادة: اكتساب اللغة (اللغة العربية)
الفصل الدراسي: ${arTerm}
الأستاذ: ${teacherName || 'غير محدد'}

الجدول الأول — مهارات أساليب التعلم:
- التواصل: ${atlLabelAr[atlRatings?.communication || 'A'] || 'مكتسب'}
- التعاون: ${atlLabelAr[atlRatings?.collaboration || 'A'] || 'مكتسب'}
- الإدارة الذاتية: ${atlLabelAr[atlRatings?.autogestion || 'A'] || 'مكتسب'}
- البحث: ${atlLabelAr[atlRatings?.recherche || 'A'] || 'مكتسب'}
- التفكير: ${atlLabelAr[atlRatings?.reflexion || 'A'] || 'مكتسب'}

الجدول الثاني — درجات معايير التقييم والدرجة النهائية:
- معيار الاستماع: ${formatScore(scoreA)}
- معيار القراءة: ${formatScore(scoreB)}
- معيار التحدث: ${formatScore(scoreC)}
- معيار الكتابة: ${formatScore(scoreD)}
- حدّ الإسناد (من 32): ${computedSeuil > 0 ? `${computedSeuil}/32` : 'غير محدد'}
- الدرجة النهائية: ${computedFinal ? `${computedFinal}/7` : 'غير محددة'}
${customGuidance ? `\nتوجيه إضافي من الأستاذ (يُصاغ باللغة العربية الفصحى): ${customGuidance}` : ''}`;
  } else if (isEnglish) {
    const enTerm = isSem2Term ? 'Semester 2' : 'Semester 1';
    systemInstruction = `You are an expert International Baccalaureate (IB) Middle Years Programme (MYP) English Language Acquisition educator.
Write a formal, personalized, accurate narrative observation for the official IB MYP Student Report Card for ${studentName}, grounded strictly in the student's actual performance across BOTH tables provided:
1) Table 1 — Approaches to Learning (ATL) Skills (Communication, Collaboration, Self-management, Research, Thinking).
2) Table 2 — IB Language Acquisition Criteria (A: Listening, B: Reading, C: Speaking, D: Writing out of 8), Grade Boundary (/32), and Final IB Grade.
STRICT MANDATORY RULES:
- Write 100% in polished, formal English ONLY. NEVER include any French or Arabic words anywhere in the response.
- Write one cohesive paragraph of 4 to 6 sentences (approx. 65 to 95 words).
- Reflect the exact levels shown in both tables honestly and constructively: highlight strengths across high-scoring criteria and solid ATL skills (E/A), and provide clear, encouraging guidance for any lower criteria scores or developing ATL areas (PA/I).
- Do not list raw numbers mechanically; translate both tables into authentic, natural educational commentary.
- Plain prose only: no bullet points, no markdown asterisks, no quotation marks.`;

    prompt = `Student: ${studentName}
Class: ${grade}
Subject: Language Acquisition (English)
Term: ${enTerm}
Teacher: ${teacherName || 'Not specified'}

Table 1 — Approaches to Learning (ATL) Skills:
- Communication: ${atlLabelEn[atlRatings?.communication || 'A'] || 'A (Acquired)'}
- Collaboration: ${atlLabelEn[atlRatings?.collaboration || 'A'] || 'A (Acquired)'}
- Self-management: ${atlLabelEn[atlRatings?.autogestion || 'A'] || 'A (Acquired)'}
- Research: ${atlLabelEn[atlRatings?.recherche || 'A'] || 'A (Acquired)'}
- Thinking / Reflection: ${atlLabelEn[atlRatings?.reflexion || 'A'] || 'A (Acquired)'}

Table 2 — IB Criteria Scores & Final Grade:
- Criterion A (${nameA}): ${formatScore(scoreA)}
- Criterion B (${nameB}): ${formatScore(scoreB)}
- Criterion C (${nameC}): ${formatScore(scoreC)}
- Criterion D (${nameD}): ${formatScore(scoreD)}
- Grade Boundary (/32): ${computedSeuil > 0 ? `${computedSeuil}/32` : 'Not assessed'}
- Final IB Grade: ${computedFinal ? `${computedFinal}/7` : 'Not assessed'}
${customGuidance ? `\nAdditional teacher guidance (express in natural English): ${customGuidance}` : ''}`;
  } else {
    systemInstruction = `Tu es un enseignant expert du Programme d'Éducation Intermédiaire (PEI) du Baccalauréat International (IB).
Rédige une observation pédagogique officielle, personnalisée, constructive et rigoureuse pour le livret scolaire de ${studentName} en "${subject}", en t'appuyant EXCLUSIVEMENT et FIDÈLEMENT sur les résultats des DEUX tableaux fournis :
1) Tableau 1 — Critères Initiaux : Compétences Approches de l'Apprentissage (ATL : Communication, Collaboration, Autogestion, Recherche, Réflexion).
2) Tableau 2 — Notes par Critère IB (A, B, C, D sur 8), Seuil d'attribution (/32) et Note Finale.
RÈGLES IMPÉRATIVES :
- Rédiger en français soutenu, naturel et bienveillant (un seul paragraphe fluide de 4 à 6 phrases, environ 65 à 95 mots).
- Traduire fidèlement le niveau réel des deux tableaux : valoriser les critères IB les mieux maîtrisés et les compétences ATL solides (E, A), et formuler un conseil concret et encourageant sur les critères plus fragiles ou les compétences ATL en cours d'acquisition (PA, I).
- Ne pas réciter mécaniquement la liste chiffrée des notes, mais les synthétiser en appréciation pédagogique nuancée et cohérente avec le niveau final atteint.
- Texte brut uniquement : aucune puce, aucun astérisque markdown, aucun guillemet encadrant.`;

    prompt = `Élève : ${studentName}
Classe : ${grade}
Matière : ${subject}
Période : ${term || 'Semestre 1'}
Enseignant(e) : ${teacherName || ''}

Tableau 1 — Critères Initiaux (Compétences Approches de l'Apprentissage - ATL) :
- Communication : ${atlLabelFr[atlRatings?.communication || 'A'] || 'A (Acquis)'}
- Collaboration : ${atlLabelFr[atlRatings?.collaboration || 'A'] || 'A (Acquis)'}
- Autogestion : ${atlLabelFr[atlRatings?.autogestion || 'A'] || 'A (Acquis)'}
- Recherche : ${atlLabelFr[atlRatings?.recherche || 'A'] || 'A (Acquis)'}
- Réflexion : ${atlLabelFr[atlRatings?.reflexion || 'A'] || 'A (Acquis)'}

Tableau 2 — Notes par Critère IB & Note Finale :
- Critère A (${nameA}) : ${formatScore(scoreA)}
- Critère B (${nameB}) : ${formatScore(scoreB)}
- Critère C (${nameC}) : ${formatScore(scoreC)}
- Critère D (${nameD}) : ${formatScore(scoreD)}
- Seuil d'attribution (/32) : ${computedSeuil > 0 ? `${computedSeuil}/32` : 'Non évalué'}
- Note finale IB : ${computedFinal ? `${computedFinal}/7` : 'Non évaluée'}
${customGuidance ? `\nConsigne particulière de l'enseignant : ${customGuidance}` : ''}`;
  }

  const res = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: prompt,
      systemInstruction,
      generationConfig: {
        temperature: 0.65,
      },
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.message || `Erreur génération commentaire IA (${res.status})`);
  }

  const data = await res.json();
  const rawText: string = data.text || '';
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
    const bookletSubject = matchBookletSubject(evaluation.subject || '', grade);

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
        const isTargetManual = isSem2 ? Boolean(prev.manualT2) : Boolean(prev.manualT1);
        const t1Val = !isSem2 ? (prev.manualT1 ? prev.t1 : bestNew) : prev.t1;
        const t2Val = isSem2 ? (prev.manualT2 ? prev.t2 : bestNew) : prev.t2;
        const autoFinal = isSem2 ? (t2Val ?? t1Val ?? bestNew) : (t1Val ?? t2Val ?? bestNew);
        const preserveFinal = Boolean(prev.manualFinal) || (isTargetManual && prev.final !== null && prev.final !== undefined);
        const finalVal = preserveFinal ? prev.final : autoFinal;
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

    // Ne plus recopier les commentaires bruts des évaluations : conserver uniquement l'observation du livret
    const updatedObservations = existingSubReport.observations || '';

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
      const bookletSubject = matchBookletSubject(ev.subject || '', normGrade);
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
            const isTargetManual = isSem2 ? Boolean(prev.manualT2) : Boolean(prev.manualT1);
            const preserveFinal = Boolean(prev.manualFinal) || (isTargetManual && prev.final !== null && prev.final !== undefined);

            const nextTargetVal = isTargetManual ? prev[targetField] : best;
            const nextFinalVal = preserveFinal ? prev.final : nextTargetVal;

            if (prev[targetField] !== nextTargetVal || prev.final !== nextFinalVal) {
              updatedCriteria[c] = {
                ...prev,
                name: prev.name || criteriaMeta[c],
                [targetField]: nextTargetVal,
                final: nextFinalVal,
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

        // Ne plus recopier les commentaires des évaluations dans les observations du livret
        const nextObservations = existingSub.observations || '';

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

/**
 * Corrige automatiquement une copie élève via l'IA Gemini (avec repli local IB),
 * enregistre la correction complète et transfère automatiquement les notes vers
 * le livret scolaire de l'élève en conservant intactes les notes saisies manuellement.
 */
export async function autoGradeSubmissionAndSyncBooklet(
  evaluation: OnlineEvaluation,
  submission: StudentSubmission,
  gradedByLabel?: string
): Promise<StudentSubmission> {
  const teacherLabel = gradedByLabel || evaluation.teacherName || 'Enseignant (IA)';
  const isEnEval = isEnglishSubject(evaluation.subject || '');

  const aiResult = await generateAIGradingWithGemini(evaluation, submission);

  const clampedCriteriaScores: Record<string, number> = {};
  Object.entries(aiResult.criteriaScores || {}).forEach(([crit, sc]) => {
    const critObj = (evaluation.assessments || []).find(a => a.criterion === crit);
    clampedCriteriaScores[crit] = Math.max(1, Math.min(critObj?.maxPoints || 8, Math.round(Number(sc) || 1)));
  });

  let feedbackText = aiResult.overallFeedback;
  if (aiResult.strengths?.length > 0) {
    feedbackText += `\n\nPoints forts : ${aiResult.strengths.join(' ; ')}`;
  }
  if (aiResult.areasForImprovement?.length > 0) {
    feedbackText += `\n\nAxes d'amélioration : ${aiResult.areasForImprovement.join(' ; ')}`;
  }

  const gradingByKey = new Map<string, (typeof aiResult.answersGrading)[number]>();
  const newComments: Record<string, string> = {};
  aiResult.answersGrading.forEach(g => {
    const key = `${g.criterion}_${g.exerciseIndex}`;
    gradingByKey.set(key, g);
    if (g.comment && g.comment.trim()) {
      newComments[key] = g.comment.trim();
    }
  });

  const updatedAnswers = (submission.answers || []).map(ans => {
    const key = `${ans.criterion}_${ans.exerciseIndex}`;
    const matchedGrading = gradingByKey.get(key);
    const comment = newComments[key] || ans.teacherComment || '';
    const critObj = (evaluation.assessments || []).find(a => a.criterion === ans.criterion);
    const maxPts = critObj?.maxPoints || 8;
    const rawQScore =
      matchedGrading?.suggestedScore !== undefined
        ? matchedGrading.suggestedScore
        : clampedCriteriaScores[ans.criterion] ?? ans.score ?? 1;
    const qScore = Math.max(1, Math.min(maxPts, Math.round(Number(rawQScore) || 1)));
    const rubricRows = getEffectiveRubricRowsForCriterion(
      critObj,
      evaluation.subject,
      evaluation.grade
    );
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

  const graded = await gradeSubmission(submission.id, {
    criteriaScores: clampedCriteriaScores,
    criteriaDescriptors: aiResult.criteriaDescriptors,
    totalScore: total,
    overallFeedback: feedbackText,
    answers: updatedAnswers,
    gradedBy: teacherLabel,
  });

  await syncEvaluationGradeToStudentBooklet(evaluation, graded, teacherLabel);
  return graded;
}



