export interface AssessmentSubQuestion {
  id: string; // e.g. "sub_1", "sub_2"
  label: string; // e.g. "1)", "2)", "3)" or "a)", "b)", "c)"
  content: string; // Consigne de la sous-question
  strandIndex?: string; // "i", "ii", "iii", "iv", etc.
  strandText?: string; // Description de l'aspect spécifique
  type?: 'open' | 'true_false' | 'multiple_choice' | 'labeling' | 'fill_blanks' | 'drawing';
  options?: string[]; // Pour QCM: ["Option A", "Option B", "Option C", "Option D"]
  legendPrompts?: string[]; // Pour les exercices à légender : emplacements numérotés à remplir par l'élève
  wordBank?: string[]; // Pour "Compléter les vides par des mots donnés"
  correctAnswer?: string;
  answer?: string; // Corrigé indicatif pour la sous-question
  points?: number;
  expectedLines?: number; // Hauteur de la zone de réponse (nombre de lignes)
  imageUrl?: string;
  imageCaption?: string;
}

export interface InteractiveDropZone {
  id: string;
  prompt: string;
  correctLabel?: string;
}

export interface InteractiveExerciseModule {
  type: 'table' | 'drag_labels' | 'virtual_lab';
  title?: string;
  instructions?: string;
  // Pour 'table' (Tableau à remplir par l'élève)
  tableHeaders?: string[];
  tableRows?: string[][]; // Les cellules vides "" ou contenant "[...]" sont à remplir par l'élève
  // Pour 'drag_labels' (Étiquettes à déplacer / Glisser-déposer)
  labels?: string[];
  dropZones?: InteractiveDropZone[];
  // Pour 'virtual_lab' (Manipulation de laboratoire / Expérience virtuelle)
  labType?: 'circuit' | 'chemistry_ph' | 'optics_mechanics' | 'biology_microscope';
}

export interface AssessmentExercise {
  title: string;
  content: string;
  criterionReference: string; // e.g. "Critère A : i. ..."
  strandIndex?: string; // "i", "ii", "iii", "iv"
  strandText?: string; // Description de l'aspect spécifique
  type?: 'open' | 'true_false' | 'multiple_choice' | 'labeling' | 'fill_blanks' | 'drawing';
  difficulty?: 'facile' | 'moyen' | 'difficile'; // Degré de difficulté choisi par l'enseignant (conserve les aspects/sous-aspects)
  options?: string[]; // Pour QCM: ["Option A", "Option B", "Option C", "Option D"]
  legendPrompts?: string[]; // Pour les exercices de légendes : emplacements numérotés pour écrire les légendes
  wordBank?: string[]; // Pour "Compléter les vides par des mots donnés"
  correctAnswer?: string; // Pour QCM ou Vrai/Faux
  answer?: string; // Corrigé type / Grille de correction attendue
  workspaceNeeded?: boolean;
  expectedLines?: number; // Hauteur de la zone de réponse (nombre de lignes)
  imageUrl?: string; // Photo / oeuvre d'art / figure géométrique
  imageCaption?: string; // Légende de l'oeuvre (titre, artiste, date)
  documentTitle?: string; // Titre du document / texte de référence généré ou ajouté
  documentContent?: string; // Contenu du document / texte / extrait / tableau source
  audioUrl?: string; // Audio Google Drive / MP3 / compréhension orale
  audioCaption?: string; // Titre ou consigne d'écoute de l'audio
  videoUrl?: string; // Vidéo Google Drive / YouTube / MP4
  videoCaption?: string; // Titre ou légende de la vidéo
  subQuestions?: AssessmentSubQuestion[]; // Sous-questions 1), 2), 3)... avec chacune son sous-aspect individuel
  interactiveModule?: InteractiveExerciseModule; // Tableau à remplir, étiquettes à déplacer ou labo virtuel
}

export interface AssessmentData {
  criterion: string; // e.g. "A"
  criterionName: string; // e.g. "Connaissances et compréhension"
  maxPoints: number; // e.g. 8
  strands: string[]; // e.g. ["i. sélectionner...", "ii. appliquer..."]
  rubricRows: {
    level: string; // "1-2"
    descriptor: string; // "L'élève est capable de..."
  }[];
  exercises: AssessmentExercise[];
}

// ===== NOUVELLES INTERFACES POUR LE PLAN D'UNITÉ DÉTAILLÉ =====

export interface UnitSession {
  numero: number;
  date?: string;
  duree: string;
  objectifApprentissage: string;
  contenu: string;
  concepts: string;
  questionsRecherche: string;
  atl: string;
  activite: string;
  roleEnseignant: string;
  roleEleves: string;
  strategie: string;
  ressources: string;
  technologie: string;
  evaluationFormative: string;
  differenciation: string;
  extensionAvances: string;
  soutienDifficultes: string;
  preuveApprentissage: string;
  reflexion: string;
}

export interface FormativeAssessmentDetail {
  titre: string;
  moment: string;
  objectifEvalue: string;
  activite: string;
  criteres: string;
  methodeEvaluation: string;
  feedbackEnseignant: string;
  autoevaluation: string;
  evaluationPairs: string;
  actionApres: string;
}

export interface SummativeAssessmentDetail {
  titre: string;
  contexte: string;
  situation: string;
  consigne: string;
  productionAttendue: string;
  objectifsEvalues: string[];
  criteresPEI: string[];
  aspectsEvalues: string;
  niveauAttendu: string;
  ressourcesAutorisees: string;
  duree: string;
  modalites: string;
  grilleCriteres: string;
  feedback: string;
  possibiliteRevision: boolean;
}

export interface ATLDetail {
  categorie: string; // Communication, Recherche, Pensée, Autogestion, Social
  competence: string;
  sousCompetence: string;
  objectifDeveloppement: string;
  activite: string;
  methodeEnseignement: string;
  observation: string;
  reflexionEleve: string;
}

export interface UnitPlan {
  id: string;
  teacherName: string;
  title: string;
  subject: string;
  gradeLevel: string;
  duration: string;
  // Informations générales supplémentaires
  schoolYear?: string; // Année scolaire
  numberOfPeriods?: string; // Nombre de périodes
  numberOfHours?: string; // Nombre d'heures
  startDate?: string;
  endDate?: string;
  semester?: 'Semestre 1' | 'Semestre 2' | string; // Semestre 1 ou Semestre 2
  prerequisites?: string; // Prérequis
  
  chapters?: string; // Liste des chapitres/leçons de cette unité

  // === SECTION: CONTEXTE DES ÉLÈVES ===
  studentContext?: {
    priorKnowledge: string;       // Connaissances antérieures
    acquiredSkills: string;        // Compétences déjà acquises
    linksPreviousUnits: string;    // Liens avec unités précédentes
    specificNeeds: string;         // Besoins spécifiques
    profileDiversity: string;      // Diversité des profils
    culturalContexts: string;      // Contextes culturels et locaux
    anticipatedDifficulties: string; // Difficultés anticipées
  };

  // === INQUIRY SECTION ===
  keyConcept: string;
  keyConcepts?: string[];          // Liste des concepts clés (un ou plusieurs)
  keyConceptDefinition?: string;   // Définition du concept clé
  keyConceptJustification?: string; // Justification du choix
  keyConceptDevelopment?: string;  // Comment il sera développé
  relatedConcepts: string[];
  relatedConceptsDetails?: {       // Détails pour chaque concept connexe
    name: string;
    definition: string;
    link: string;
    exploration: string;
  }[];
  globalContext: string;
  globalContextJustification?: string; // Justification du choix
  globalContextAspects?: string;   // Aspects explorés
  globalContextLinks?: string;     // Liens avec concepts et contenu
  statementOfInquiry: string;
  statementExplanation?: string;   // Explication de l'énoncé
  statementTransfer?: string;      // Possibilité de transfert
  inquiryQuestions: {
    factual: string[];
    conceptual: string[];
    debatable: string[];
  };

  // === ACTION SECTION ===
  objectives: string[]; // e.g., A, B, C, D
  objectivesDetails?: {            // Détails pour chaque objectif
    criterion: string;
    criterionName?: string;
    title?: string;
    aspects: string;
    expectedLevel: string;
    activities: string;
    formativeAssessment: string;
    summativeAssessment?: string;
  }[];
  atlSkills: string[];
  atlDetails?: ATLDetail[];        // Détails ATL

  // Contenu
  content: string;
  contentDetails?: {               // Contenu détaillé
    knowledges: string;            // Connaissances
    notions: string;               // Notions
    vocabulary: string;            // Vocabulaire
    methods: string;               // Méthodes
    techniques: string;            // Techniques
    disciplinarySkills: string;    // Compétences disciplinaires
    mandatoryContent: string;      // Contenu obligatoire
    selectedContent: string;       // Contenu sélectionné
    nationalLinks: string;         // Liens programme national
  };

  lessons?: string[];

  // === PROCESSUS D'APPRENTISSAGE ===
  learningProcess?: {
    phase1_activation: string;    // Activation des connaissances
    phase2_acquisition: string;   // Acquisition
    phase3_practice: string;      // Mise en pratique
    phase4_transfer: string;      // Application et transfert
    phase5_reflection: string;    // Réflexion
  };

  // Expériences d'apprentissage et stratégies
  learningExperiences: string;
  teachingStrategies?: string;    // Ce que fait l'enseignant
  studentActivities?: string;     // Ce que font les élèves

  // === SÉANCES DÉTAILLÉES ===
  sessions?: UnitSession[];

  // === ÉVALUATION ===
  summativeAssessment: string;
  summativeDetails?: SummativeAssessmentDetail; // Détails éval sommative
  formativeAssessment: string;
  formativeDetails?: FormativeAssessmentDetail[]; // Liste évals formatives

  // === DIFFÉRENCIATION ===
  differentiation: string;
  differentiationDetails?: {
    supportStudents: {
      vocabulary: string;
      visualSupports: string;
      models: string;
      adaptedInstructions: string;
      intermediateSteps: string;
      smallGroups: string;
      individualSupport: string;
      extraTime: string;
      additionalResources: string;
    };
    advancedStudents: {
      deepening: string;
      autonomousResearch: string;
      complexProblems: string;
      challenges: string;
      transfer: string;
      advancedProduction: string;
    };
    contentDifferentiation: string;
    processDifferentiation: string;
    productDifferentiation: string;
  };
  
  // Resources & Reflection
  resources: string;
  reflection: {
    prior: string;
    during: string;
    after: string;
  };
  // Réflexion détaillée
  reflectionDetails?: {
    before: {
      priorKnowledge: string;
      studentNeeds: string;
      anticipatedDifficulties: string;
      relevance: string;
      previousLinks: string;
      plannedStrategies: string;
      plannedDifferentiation: string;
      expectedOutcomes: string;
    };
    during: {
      progressObserved: string;
      difficulties: string;
      effectiveStrategies: string;
      ineffectiveStrategies: string;
      studentParticipation: string;
      adjustmentsMade: string;
      planningChanges: string;
      emergingNeeds: string;
    };
    after: {
      achievedObjectives: string;
      partialObjectives: string;
      studentDifficulties: string;
      assessmentResults: string;
      activityEfficiency: string;
      teachingEfficiency: string;
      differentiationEfficiency: string;
      successes: string;
      improvements: string;
      modificationsNext: string;
      elementsToKeep: string;
      elementsToRemove: string;
      elementsToAdd: string;
    };
  };

  // === LIENS ===
  interdisciplinaryLinks?: {
    subject: string;
    commonConcept: string;
    commonSkill: string;
    commonContent: string;
    commonActivity: string;
    interdisciplinaryProject: string;
    eachDisciplineRole: string;
    noLinksReason?: string;
  }[];
  verticalCoherence?: {
    before: string;  // Ce qu'ils ont appris
    during: string;  // Ce qu'ils apprennent
    after: string;   // Ce qui sera développé après
    linkedPreviousUnits?: string;
    linkedNextUnits?: string;
  };
  horizontalCoherence?: {
    otherSubjectLinks: string;
    commonConcepts: string;
    commonATL: string;
    commonProjects: string;
    transversalSkills: string;
  };

  // === COHÉRENCE (champs texte simples générés par IA) ===
  verticalCoherenceText?: string;   // Texte cohérence verticale (généré IA)
  horizontalCoherenceText?: string; // Texte cohérence horizontale (généré IA)
  interdisciplinaryLinksText?: string; // Texte liens interdisciplinaires (généré IA)

  // Conformité IB
  ibComplianceScore?: number; // Score de complétude 0-100
  ibComplianceDetails?: Record<string, 'complete' | 'partial' | 'missing'>;

  // Full Document for Criterion Referenced Assessment
  generatedAssessmentDocument: string;
  assessmentData?: AssessmentData; // Legacy single assessment
  assessments: AssessmentData[];

  // Mise à jour des détails (sans toucher titre/objectifs/critères/ATL)
  lastDetailUpdate?: string; // Date dernière mise à jour des détails
  isDetailUpdate?: boolean;  // Flag indiquant si c'est une mise à jour de détails uniquement
}

export enum AppView {
  LOGIN = 'LOGIN',
  HOME = 'HOME',
  DASHBOARD = 'DASHBOARD',
  EDITOR = 'EDITOR',
  EXAMS_DASHBOARD = 'EXAMS_DASHBOARD',
  EXAMS_WIZARD = 'EXAMS_WIZARD',
  STUDENT_PORTAL = 'STUDENT_PORTAL',
  TEACHER_EVALUATIONS = 'TEACHER_EVALUATIONS',
  STUDENT_BOOKLETS = 'STUDENT_BOOKLETS',
  ARABIC_BOOKLET_PORTAL = 'ARABIC_BOOKLET_PORTAL',
  ENGLISH_BOOKLET_PORTAL = 'ENGLISH_BOOKLET_PORTAL',
}

export enum GlobalContext {
  IDENTITIES_AND_RELATIONSHIPS = "Identities and relationships",
  ORIENTATION_IN_SPACE_AND_TIME = "Orientation in space and time",
  PERSONAL_AND_CULTURAL_EXPRESSION = "Personal and cultural expression",
  SCIENTIFIC_AND_TECHNICAL_INNOVATION = "Scientific and technical innovation",
  GLOBALIZATION_AND_SUSTAINABILITY = "Globalization and sustainability",
  FAIRNESS_AND_DEVELOPMENT = "Fairness and development"
}

export interface AIRequestConfig {
  temperature?: number;
}

// ===== EXAM SYSTEM TYPES =====

export enum AppMode {
  PEI_PLANNER = 'PEI_PLANNER',
  EXAMS = 'EXAMS'
}

export enum ExamGrade {
  SIXIEME = 'PEI1',
  CINQUIEME = 'PEI2',
  QUATRIEME = 'PEI3',
  TROISIEME = 'PEI4',
  SECONDE = 'PEI5',
  PREMIERE = '1ère',
  TERMINALE = 'Terminale'
}

export enum Semester {
  SEMESTER_1 = 'Semestre 1',
  SEMESTER_2 = 'Semestre 2'
}

// Type de question d'examen
export enum QuestionType {
  QCM = 'QCM',
  VRAI_FAUX = 'Vrai/Faux',
  TEXTE_A_TROUS = 'Textes à trous',
  LEGENDER = 'Légender',
  RELIER_FLECHE = 'Relier par flèche',
  DEFINITIONS = 'Définitions',
  ANALYSE_DOCUMENTS = 'Analyse de documents',
  REPONSE_LONGUE = 'Réponse longue',
  PROBLEME = 'Résolution de problème',
  COMPLETER_TABLEAU = 'Compléter un tableau'
}

// Ressource utilisée dans l'examen
export interface ExamResource {
  type: 'text' | 'image' | 'table' | 'graph';
  title: string;
  content: string; // Pour text/table, ou description pour image/graph
  imageDescription?: string; // Description détaillée pour les images à insérer
}

// Question individuelle dans l'examen
export interface ExamQuestion {
  id: string;
  type: QuestionType;
  title: string;
  content: string;
  points: number;
  hasResource?: boolean;
  resource?: ExamResource;
  
  // Pour QCM
  options?: string[];
  correctAnswer?: string; // Réponse correcte pour QCM (ex: "A", "B", "C")
  
  // Pour Vrai/Faux
  statements?: { statement: string; isTrue?: boolean }[];
  
  // Pour réponse longue/problème
  expectedLines?: number; // Nombre de lignes de réponse attendues
  answer?: string; // Réponse détaillée/corrigé pour la correction
  
  // Différenciation explicite
  isDifferentiation?: boolean;
  
  // Section pour organisation
  section?: string;
  pointsPerStatement?: number; // Pour Vrai/Faux
}

// Données complètes d'un examen
export interface Exam {
  id: string;
  subject: string;
  grade: ExamGrade;
  semester: Semester;
  teacherName: string;
  className: string;
  duration: string; // Ex: "2H"
  totalPoints: number; // Toujours 30
  date?: string;
  
  // Contenu de l'examen
  title: string;
  questions: ExamQuestion[];
  resources: ExamResource[]; // Ressources générales (textes, tableaux, etc.)
  
  // Métadonnées
  difficulty: 'Facile' | 'Moyen' | 'Difficile';
  style?: 'Brevet' | 'Bac' | 'Standard'; // Pour PEI4, DP1, DP2
  chapters?: string; // Chapitres/sujets couverts
  
  createdAt: Date;
  updatedAt: Date;
}

// Configuration pour la génération d'examen
export interface ExamGenerationConfig {
  subject: string;
  grade: ExamGrade;
  semester: Semester;
  chapters: string;
  teacherName?: string;
  className?: string;
  includeTextResource?: boolean; // Pour Français/Anglais
  includeGraphResource?: boolean; // Pour Sciences/Maths
  examType?: 'Examen' | 'Évaluation'; // Type: Examen (2H) ou Évaluation (40 min)
}

// ===== SERVICE EN TANT QU'ACTION (SEA) =====

export type SEAActionType = 'Direct' | 'Indirect' | 'Défense d\'une cause' | 'Recherche';

export interface SEALearningOutcome {
  id: number; // 1-7 (IB official learning outcomes)
  text: string;
  selected: boolean;
}

export interface SEAReflectionPrompt {
  question: string;
}

export interface SEASuccessCriteria {
  description: string;
}

export interface SEAJournalEntry {
  date: string;
  description: string;
}

export interface ServiceActionPlan {
  id: string;
  grade: string;          // PEI 1..5
  subject: string;        // Matière source
  teacherName: string;
  sourceUnitTitle: string;  // Titre de l'unité dont ce SEA est dérivé
  sourceUnitId: string;

  // A. Identification
  title: string;
  actionTypes: SEAActionType[];

  // B. Cœur du projet
  projectDescription: string;    // Ce que l'élève va faire concrètement
  communityNeed: string;          // Pourquoi / qui aide-t-on
  linkToUnit: string;             // Lien avec la matière / l'unité

  // C. Objectifs d'apprentissage IB (2-3 parmi 7)
  learningOutcomes: SEALearningOutcome[];

  // D. Compétences ATL
  atlSkills: string[];

  // E. Module Évaluation / Réflexion
  journalEntries: SEAJournalEntry[];   // 3 rencontres minimum IB
  reflectionPrompts: SEAReflectionPrompt[];  // 3 questions spécifiques
  successCriteria: SEASuccessCriteria[];

  // Metadata
  globalContext: string;
  keyConcept: string;
  createdAt: string;
}

export interface UnitGroupingPreference {
  id?: string;
  unitTitle: string;
  chapters: string;
  targetCriteria?: ('A' | 'B' | 'C' | 'D')[];
}

// ===== ÉVALUATION CRITÉRIÉE ÉLECTRONIQUE (PORTAIL ÉLÈVE & ENSEIGNANT) =====

export type StudentSection = 'filles' | 'garcons';

export interface IndividualAccessCode {
  code: string; // e.g. "EVAL-8492-01" ou token unique
  studentName?: string;
  studentNumber?: string;
  section?: StudentSection | '';
  submissionId?: string;
  isUsed: boolean;
  usedAt?: string;
  allowedRetake?: boolean; // L'enseignant a réouvert l'accès pour un nouvel essai
  createdAt?: string;
}

export interface EvaluationLayoutConfig {
  displayMode?: 'full_page' | 'tabs'; // 'full_page' = tous les exercices bien structurés sur une page, 'tabs' = onglets par critère
  numberingStyle?: 'continuous' | 'by_criterion'; // 'continuous' = Exercice 1, 2, 3... | 'by_criterion' = par critère
  spacing?: 'compact' | 'normal' | 'spacious'; // Densité de mise en page
  headerStyle?: 'official_ib' | 'modern_card'; // En-tête officiel type Examen IB vs Bannière moderne
  answerBoxRows?: number; // Hauteur par défaut des zones de rédaction (ex: 4, 6, 8)
  showCalculator?: boolean; // Calculatrice scientifique autorisée et visible (défaut: true)
  showMathToolbar?: boolean; // Barre de parenthèses (), accolades {}, crochets [] et symboles (défaut: true)
  showStrandBadges?: boolean; // Afficher les sous-aspects en rouge sous chaque question (défaut: true)
  showPointsPerCriterion?: boolean; // Afficher le barème /8 (défaut: true)
  showSummaryNav?: boolean; // Afficher le sommaire de navigation rapide des questions (défaut: true)
}

export interface OnlineEvaluation {
  id: string; // e.g. "eval_17112345678"
  accessCode: string; // e.g. "EVAL-8492" (code principal / groupe)
  title: string;
  subject: string;
  grade: string;
  unitId?: string;
  unitTitle?: string;
  unitNumber?: number | string; // Numéro d'ordre de l'unité (ex: 1, 2, 3...)
  semester?: 'Semestre 1' | 'Semestre 2' | string;
  teacherName: string;
  teacherUsername?: string;
  createdAt: string;
  status: 'active' | 'closed';
  durationMinutes?: number; // 0 ou undefined = sans limite
  instructions?: string;
  statementOfInquiry?: string;
  globalContext?: string;
  keyConcept?: string;
  relatedConcepts?: string[];
  assessments: AssessmentData[];
  allowStudentFeedbackView?: boolean;
  criterionLetter?: string; // e.g. "A", "B", "C", "D"
  studentAccessCodes?: IndividualAccessCode[]; // Codes individuels à usage unique par élève
  layoutConfig?: EvaluationLayoutConfig; // Organisation et mise en page personnalisée par l'enseignant
  allowCalculator?: boolean; // L'enseignant autorise ou interdit la calculatrice pour cette épreuve
}

export interface StudentAnswer {
  criterion: string; // "A", "B", "C", "D"
  exerciseIndex: number;
  exerciseTitle: string;
  criterionReference?: string;
  strandIndex?: string; // "i", "ii", "iii", "iv"
  strandText?: string;
  questionType?: 'open' | 'true_false' | 'multiple_choice' | 'labeling' | 'fill_blanks' | 'drawing';
  questionContent: string;
  studentResponse: string;
  drawingDataUrl?: string; // Tracé géométrique ou schéma dessiné par l'élève
  subAnswers?: Record<string, { response: string; drawingDataUrl?: string }>; // Réponses spécifiques par sous-question (sub_1, sub_2...)
  // Correction
  score?: number; // Niveau 0-8 (selon le Descripteur de réalisation du critère)
  levelBand?: string; // Bande de niveau IB atteinte pour cette question ("0", "1–2", "3–4", "5–6", "7–8")
  matchedDescriptor?: string; // Descripteur de réalisation exact correspondant à la réponse de l'élève
  teacherComment?: string;
  aiFeedback?: string;
  aiSuggestedScore?: number;
}

export interface DesignStudentAttachment {
  id: string;
  name: string;
  fileType: 'image' | 'video' | 'document' | 'drive_link';
  mimeType?: string;
  url?: string;
  dataUrl?: string;
  sizeBytes?: number;
  driveFolderLabel?: string;
  driveSyncStatus?: 'synced' | 'saved_server' | 'error';
  driveFileUrl?: string;
  uploadedAt: string;
}

export interface CriterionRubricAssessment {
  levelBand: string; // "0", "1–2", "3–4", "5–6", "7–8"
  descriptor: string; // Descripteur de réalisation atteint pour ce critère
  justification?: string; // Explication courte du meilleur ajustement (best-fit)
}

export interface StudentSubmission {
  id: string; // e.g. "sub_17112345678"
  evaluationId: string;
  accessCode: string;
  studentNumber: string; // Numéro d'inscription / Matricule (unique et permanent)
  studentName: string; // Nom et prénom de l'élève
  submittedAt: string;
  lastAutoSavedAt?: string; // Horodatage de la dernière sauvegarde automatique sur le serveur
  timeSpentMinutes?: number;
  status: 'in_progress' | 'submitted' | 'graded';
  isLocked?: boolean; // Copie verrouillée après soumission
  autoClosed?: boolean; // Indique si la copie a été clôturée automatiquement (temps écoulé, Échap, fermeture enseignant)
  submissionReason?: string; // Motif de remise ou de clôture automatique
  answers: StudentAnswer[];
  designAttachments?: DesignStudentAttachment[]; // Travaux images/vidéos/liens Drive importés par l'élève en Design
  
  // Note globale et retour
  criteriaScores?: Record<string, number>; // e.g. { A: 6, B: 7 } — chaque critère évalué séparément sur 0-8
  criteriaDescriptors?: Record<string, CriterionRubricAssessment>; // Descripteur de réalisation atteint par critère
  totalScore?: number; // Conservé uniquement en interne (jamais affiché comme somme cumulée)
  maxTotalScore?: number; // e.g. 16, 24, 32
  overallFeedback?: string;
  aiOverallFeedback?: string;
  gradedAt?: string;
  gradedBy?: string;
}

export interface ClassStudent {
  id: string;
  name: string;          // Nom et prénom de l'élève
  studentNumber: string; // Numéro d'inscription / Matricule
  grade: string;         // ex: "PEI 1", "PEI 2", "PEI 3", "PEI 4", "PEI 5"
  section?: StudentSection | ''; // Section Filles ('filles') ou Garçons ('garcons')
  createdAt?: string;
  birthDate?: string;    // Date de naissance (optionnelle pour livret scolaire, ex: 15/12/2012)
  photoUrl?: string;     // URL ou dataUrl de la photo d'identité
}

// ===== LIVRET SCOLAIRE PEI (BULLETIN OFFICIEL IB) =====

export type ATLLevel = 'E' | 'A' | 'PA' | 'I';

export interface StudentATLSkillRatings {
  communication: ATLLevel;
  collaboration: ATLLevel;
  autogestion: ATLLevel;
  recherche: ATLLevel;
  reflexion: ATLLevel;
}

export interface SubjectCriteriaScore {
  name: string; // Nom du critère (ex: "Analyse", "Recherche de modèles")
  t1?: number | null; // Note Trimestre 1 (0-8)
  t2?: number | null; // Note Trimestre 2 (0-8)
  final?: number | null; // Note finale atteinte (0-8)
  manualT1?: boolean; // Note S1 saisie/modifiée manuellement (prioritaire sur l'évaluation)
  manualT2?: boolean; // Note S2 saisie/modifiée manuellement (prioritaire sur l'évaluation)
  manualFinal?: boolean; // Niveau final saisi/modifié manuellement (prioritaire sur l'évaluation)
}

export interface StudentSubjectReport {
  subject: string;
  teacherName: string;
  criteria: {
    A: SubjectCriteriaScore;
    B: SubjectCriteriaScore;
    C: SubjectCriteriaScore;
    D: SubjectCriteriaScore;
  };
  seuil32?: number | null; // Somme des 4 critères /32
  finalGrade?: number | null; // Note finale /8 (ou niveau IB 1 à 7)
  observations: string; // Commentaire pédagogique narratif
  lastUpdated?: string;
  updatedBy?: string;
}

export interface StudentBooklet {
  id: string; // e.g. "booklet_PEI4_2026_2027_S1_stu_123"
  grade: string; // e.g. "PEI 4"
  schoolYear: string; // e.g. "2026/2027"
  term: string; // e.g. "Semestre 1", "Semestre 2"
  studentId: string;
  studentName: string;
  studentNumber: string;
  birthDate?: string;
  photoUrl?: string;
  licenseNumber?: string; // e.g. "4351440107"
  schoolName?: string;
  schoolAddress?: string;
  schoolPhone?: string;
  schoolWebsite?: string;
  schoolLogoUrl?: string;
  ibLogoUrl?: string;
  directorSignature?: string;
  parentSignature?: string;
  directorComment?: string;
  parentComment?: string;
  // Compétences Approches de l'Apprentissage (ATL) par matière pour le tableau général
  atlBySubject: Record<string, StudentATLSkillRatings>;
  // Détail par matière (critères /8, seuil /32, note finale /8 et observations)
  subjects: Record<string, StudentSubjectReport>;
  createdAt: string;
  updatedAt: string;
  lastUpdatedBy?: string;
}



