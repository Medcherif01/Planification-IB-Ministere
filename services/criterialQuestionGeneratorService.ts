import { AssessmentExercise, AssessmentSubQuestion } from '../types';
import {
  stripHtmlTags,
  detectAndAttachEducationalDiagram,
  generateDiagramOrMapWithGeminiAI,
  shouldExerciseHaveVisual,
  NanoBananaVisualStyle,
} from './educationalDiagramService';
import {
  formatProfessionalHtml,
  ensureFourQcmOptions,
  getNormalizedWordBank,
} from './evaluationAiOptimizerService';
import { resolveArtworkOrImage } from './artworkService';

export interface GenerateQuestionOptions {
  subject: string;
  gradeLevel: string;
  unitTitle?: string;
  statementOfInquiry?: string;
  chapters?: string;
  keyConcept?: string;
  relatedConcepts?: string[];
  globalContext?: string;
  criterion: string; // e.g. "A", "B", "C", "D"
  criterionName?: string; // e.g. "Connaissances et compréhension"
  strandIndex: string; // "i", "ii", "iii", "iv", "v" or "all"
  strandText?: string; // e.g. "Sélectionner les mathématiques appropriées..."
  availableStrands?: string[]; // Tous les sous-aspects officiels du critère
  questionType:
    | 'multiple_choice'
    | 'true_false'
    | 'open'
    | 'subquestions'
    | 'fill_in_blanks'
    | 'table'
    | 'drawing'
    | 'labeling'
    | 'geometry'
    | 'art';
  subQuestionsCount?: number; // Nombre exact de sous-questions souhaité (ajout ou remplacement)
  existingSubQuestions?: AssessmentSubQuestion[]; // Sous-questions existantes à préserver en nombre et aspects lors d'un remplacement/régénération
  difficulty?: 'facile' | 'moyen' | 'difficile' | 'approfondi';
  customGuidance?: string; // Consigne libre optionnelle de l'enseignant
  taskNumber?: number; // e.g. 1, 2, 3...
  generateNanoBananaPhoto?: boolean; // Générer automatiquement une photo contextuelle Nano Banana liée à l'exercice
  visualStyle?: NanoBananaVisualStyle;
}

export interface QuestionTypeOption {
  id: GenerateQuestionOptions['questionType'];
  labelFr: string;
  labelEn: string;
  icon: string;
  descFr: string;
  descEn: string;
}

export const QUESTION_TYPES: QuestionTypeOption[] = [
  {
    id: 'multiple_choice',
    labelFr: 'QCM (4 choix)',
    labelEn: 'Multiple Choice (4 options)',
    icon: '☑️',
    descFr: '4 propositions générées automatiquement selon l’exercice (A, B, C, D) et bonne réponse',
    descEn: '4 contextual options (A, B, C, D) automatically generated from the exercise',
  },
  {
    id: 'true_false',
    labelFr: 'Vrai ou Faux',
    labelEn: 'True or False',
    icon: '⚖️',
    descFr: 'Affirmation ciblée générée automatiquement selon l’exercice avec justification',
    descEn: 'Targeted contextual statement automatically generated with justification',
  },
  {
    id: 'fill_in_blanks',
    labelFr: 'Remplir avec étiquettes (glisser-déposer)',
    labelEn: 'Fill in the Blanks (Drag & Drop Labels)',
    icon: '🔤',
    descFr: 'Texte à trous + étiquettes de mots générées selon l’exercice à glisser aux bons endroits',
    descEn: 'Cloze text + contextual draggable word labels generated from the exercise',
  },
  {
    id: 'table',
    labelFr: 'Tableau à compléter',
    labelEn: 'Fillable Interactive Table',
    icon: '📊',
    descFr: 'Tableau interactif avec colonnes, lignes et cases [...] générés automatiquement selon l’exercice',
    descEn: 'Interactive table with columns, rows and [...] blanks automatically generated for the exercise',
  },
  {
    id: 'subquestions',
    labelFr: 'Exercice à sous-questions 1), 2), 3)...',
    labelEn: 'Multi-part Problem 1), 2), 3)...',
    icon: '🔢',
    descFr: 'Mise en situation découpée en N sous-questions ciblant les aspects i, ii, iii, iv',
    descEn: 'Scenario broken down into N progressive sub-questions addressing specific strands',
  },
  {
    id: 'open',
    labelFr: 'Rédaction libre / Développement',
    labelEn: 'Open-ended / Essay Response',
    icon: '📝',
    descFr: 'Question ouverte exigeant analyse, explication ou démarche détaillée',
    descEn: 'Open-ended prompt requiring in-depth reasoning, analysis or problem-solving steps',
  },
  {
    id: 'drawing',
    labelFr: 'Dessin / Croquis de conception',
    labelEn: 'Design Sketch / Drawing',
    icon: '✏️',
    descFr: 'Atelier de dessin ou croquis annoté (idéal pour les conceptions en Design)',
    descEn: 'Drawing / annotated concept sketch workspace (ideal for Design)',
  },
  {
    id: 'labeling',
    labelFr: 'Schéma à légender',
    labelEn: 'Diagram Labeling',
    icon: '🏷️',
    descFr: 'Schéma illustré avec emplacements numérotés pour écrire les légendes',
    descEn: 'Illustrated diagram with numbered slots for student labels',
  },
  {
    id: 'geometry',
    labelFr: 'Géométrie & Construction',
    labelEn: 'Geometry & Construction',
    icon: '📐',
    descFr: 'Consigne de tracé ou construction aux instruments (équerre, compas, rapporteur)',
    descEn: 'Geometric construction task using ruler, compass, protractor or coordinate grid',
  },
  {
    id: 'art',
    labelFr: 'Analyse Visuelle & Artistique',
    labelEn: 'Visual Arts & Image Analysis',
    icon: '🎨',
    descFr: "Étude d'une œuvre d'art ou d'un support visuel avec consigne créative/critique",
    descEn: 'Visual analysis of an artwork or document with creative and critical prompts',
  },
];

export const isEnglishSubject = (subject?: string): boolean => {
  if (!subject) return false;
  const normalized = subject.toLowerCase().trim();
  return (
    normalized.includes('anglais') ||
    normalized === 'english' ||
    normalized.includes('language acquisition') ||
    (normalized.includes('acquisition') && normalized.includes('langue')) ||
    normalized.includes('english language')
  );
};

// Nettoyer le JSON retourné par le LLM
const cleanJson = (text: string): string => {
  if (!text) return '{}';
  const clean = text.replace(/```json/gi, '').replace(/```/gi, '').trim();
  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end > start) {
    return clean.substring(start, end + 1);
  }
  return clean;
};

const ROMAN_STRANDS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii'];

function normalizeSubQuestionType(
  rawType?: string
): 'open' | 'true_false' | 'multiple_choice' | 'labeling' | 'fill_blanks' | 'drawing' {
  if (
    rawType === 'multiple_choice' ||
    rawType === 'true_false' ||
    rawType === 'labeling' ||
    rawType === 'fill_blanks' ||
    rawType === 'drawing'
  ) {
    return rawType;
  }
  if (rawType === 'fill_in_blanks') return 'fill_blanks';
  return 'open';
}

function getStrandInfoForIndex(
  index: number,
  options: GenerateQuestionOptions
): { strandIndex: string; strandText: string } {
  const existing = options.existingSubQuestions?.[index];
  if (existing) {
    return {
      strandIndex: existing.strandIndex || ROMAN_STRANDS[index % 4] || 'i',
      strandText: existing.strandText || options.strandText || '',
    };
  }
  const available = options.availableStrands || [];
  if (available.length > 0) {
    const raw = available[index % available.length] || '';
    const match = raw.trim().match(/^([ivx]+)[\.\)]\s*(.*)$/i);
    if (match) {
      return {
        strandIndex: match[1].toLowerCase(),
        strandText: match[2].trim() || options.strandText || '',
      };
    }
    return {
      strandIndex: ROMAN_STRANDS[index % available.length] || 'i',
      strandText: raw.trim() || options.strandText || '',
    };
  }
  return {
    strandIndex: ROMAN_STRANDS[index % 4] || 'i',
    strandText: options.strandText || '',
  };
}

/**
 * Génère une question ciblée avec l'IA selon le type et le sous-aspect choisis.
 * Prend en charge la création d'exercices à N sous-questions ET conserve exactement
 * le nombre de sous-questions (et leurs aspects IB) lors d'un remplacement/régénération.
 */
export async function generateCriterialQuestion(
  options: GenerateQuestionOptions
): Promise<AssessmentExercise> {
  const isEn = isEnglishSubject(options.subject);
  const taskNum = options.taskNumber || 1;
  const strandLabel =
    options.strandIndex === 'all'
      ? isEn
        ? 'All strands / Synthesis'
        : 'Synthèse de tous les sous-aspects'
      : `strand ${options.strandIndex}`;

  const defaultTitle = isEn
    ? `Task ${taskNum}: Criterion ${options.criterion} (${strandLabel})`
    : `Tâche ${taskNum} : Critère ${options.criterion} (${strandLabel})`;

  const existingSubs =
    Array.isArray(options.existingSubQuestions) && options.existingSubQuestions.length > 0
      ? options.existingSubQuestions
      : [];

  const targetSubCount =
    existingSubs.length > 0
      ? existingSubs.length
      : options.questionType === 'subquestions'
      ? Math.max(2, Math.min(8, Math.round(options.subQuestionsCount || 3)))
      : 0;

  const expectedExerciseType: AssessmentExercise['type'] =
    options.questionType === 'multiple_choice'
      ? 'multiple_choice'
      : options.questionType === 'true_false'
      ? 'true_false'
      : options.questionType === 'fill_in_blanks'
      ? 'fill_blanks'
      : options.questionType === 'drawing'
      ? 'drawing'
      : options.questionType === 'labeling'
      ? 'labeling'
      : 'open';

  const subQuestionsSpecLines =
    targetSubCount > 0
      ? Array.from({ length: targetSubCount }, (_, idx) => {
          const info = getStrandInfoForIndex(idx, options);
          const existing = existingSubs[idx];
          const label = existing?.label || `${idx + 1})`;
          const sqType = existing?.type || 'open';
          return isEn
            ? `  - Sub-question ${idx + 1}: label "${label}", strandIndex "${info.strandIndex}", strandText "${info.strandText || 'Criterion skill'}", preferred type "${sqType}"`
            : `  - Sous-question ${idx + 1} : label "${label}", strandIndex "${info.strandIndex}", strandText "${info.strandText || 'Compétence du critère'}", format souhaité "${sqType}"`;
        }).join('\n')
      : '';

  const subQuestionsSchemaSample =
    targetSubCount > 0
      ? Array.from({ length: targetSubCount }, (_, idx) => {
          const info = getStrandInfoForIndex(idx, options);
          const existing = existingSubs[idx];
          const label = existing?.label || `${idx + 1})`;
          const sqType = existing?.type || 'open';
          return `    {
      "id": "sub_${idx + 1}",
      "label": "${label}",
      "content": "${isEn ? `[Sub-question ${idx + 1} targeting strand ${info.strandIndex}]` : `<p><strong>Consigne ${idx + 1}</strong> ciblant le sous-aspect ${info.strandIndex}...</p>`}",
      "strandIndex": "${info.strandIndex}",
      "strandText": "${(info.strandText || options.strandText || '').replace(/"/g, "'")}",
      "type": "${sqType}"${sqType === 'multiple_choice' ? ',\n      "options": ["Option A", "Option B", "Option C", "Option D"]' : ''}${sqType === 'fill_blanks' ? ',\n      "wordBank": ["mot1", "mot2", "mot3"]' : ''}
    }`;
        }).join(',\n')
      : '';

  // Construction du prompt
  let systemInstruction = '';
  let userPrompt = '';

  if (isEn) {
    systemInstruction = `
You are an expert International Baccalaureate (IB) Middle Years Programme (MYP) English and Language Acquisition educator.
CRITICAL MANDATORY RULES:
1. EVERYTHING MUST BE 100% IN ENGLISH. ABSOLUTELY NO FRENCH WORDS. All titles, stimulus texts, prompts, questions, options, word banks, True/False labels, explanations, and rubric connections must be purely in English.
2. The question must strictly align with IB MYP Criterion ${options.criterion} (${options.criterionName || ''}), specifically targeting ${strandLabel} (${options.strandText || ''}).
3. ${
      targetSubCount > 0
        ? `SUB-QUESTION COUNT MANDATE: You MUST generate EXACTLY ${targetSubCount} sub-questions in the "subQuestions" array — no more, no fewer — preserving every listed strandIndex and strandText.`
        : 'Format the question strictly according to the requested type.'
    }
4. Return ONLY a valid JSON object matching the requested schema. Do NOT include markdown code fences if possible.
    `.trim();

    userPrompt = `
Generate a single high-quality criterion-referenced assessment question for:
- Subject: ${options.subject}
- Grade Level: ${options.gradeLevel}
- Unit Title: "${options.unitTitle || 'Language & Inquiry'}"
- Statement of Inquiry: "${options.statementOfInquiry || ''}"
- Chapters / Content: "${options.chapters || ''}"
- Key Concept: "${options.keyConcept || ''}"
- Related Concepts: ${(options.relatedConcepts || []).join(', ')}
- Targeted IB Criterion: Criterion ${options.criterion} — ${options.criterionName || ''}
- Targeted Strand / Aspect: ${strandLabel} — ${options.strandText || 'Demonstrate understanding'}
- Question Type / Nature: ${options.questionType}
- Desired Difficulty: ${options.difficulty || 'medium'}
${options.customGuidance ? `- Teacher's Specific Guidance: "${options.customGuidance}"` : ''}
${
  targetSubCount > 0
    ? `\nMANDATORY SUB-QUESTIONS STRUCTURE (EXACTLY ${targetSubCount} ITEMS):\n${subQuestionsSpecLines}\n`
    : ''
}
${
  options.questionType === 'multiple_choice'
    ? '\nMCQ REQUIREMENT: Automatically generate 4 distinct, realistic, exercise-specific choices in "options" (NEVER generic placeholders) and specify the exact matching answer in "correctAnswer".\n'
    : ''
}
${
  options.questionType === 'true_false'
    ? '\nTRUE/FALSE REQUIREMENT: Automatically write a concrete, unambiguous statement directly tied to this exercise/unit inside "content" for the student to judge as True or False (with brief justification), and set "correctAnswer" to "True" or "False".\n'
    : ''
}
${
  options.questionType === 'fill_in_blanks'
    ? '\nFILL-IN-THE-BLANKS (DRAG & DROP LABELS) REQUIREMENT: Write a cohesive contextual passage directly tied to this exercise with 4 to 6 key missing words strictly marked as "___" inside "content", and provide those exact missing words (shuffled) in "wordBank" so the student can drag each word label into the right blank to complete the text.\n'
    : ''
}
${
  options.questionType === 'table'
    ? '\nINTERACTIVE FILLABLE TABLE REQUIREMENT: Automatically generate an "interactiveTable" object directly tailored to this exercise with 3 to 4 contextual "tableHeaders" and 3 to 5 "tableRows" where the first column (and known exercise data) contains real exercise items and the cells to be completed by the student are written strictly as "[...]".\n'
    : ''
}
${
  options.questionType === 'drawing'
    ? '\nDRAWING / SKETCH REQUIREMENT: Ask the student to create a clear annotated design sketch or diagram using the built-in drawing studio, specifying visual criteria to include.\n'
    : ''
}
${
  options.questionType === 'labeling'
    ? '\nLABELING REQUIREMENT: Provide 4 clear "legendPrompts" (e.g. ["Label 1", "Label 2", "Label 3", "Label 4"]) that the student must fill in.\n'
    : ''
}

Output JSON schema:
{
  "title": "Task ${taskNum}: [Concise English Title]",
  "content": "[Clear English question stimulus and instructions${options.questionType === 'fill_in_blanks' ? ' with 4 to 6 ___ blanks' : ''}]",
  "type": "${expectedExerciseType}",
  "options": [${expectedExerciseType === 'multiple_choice' ? '"Contextual Option A", "Contextual Option B", "Contextual Option C", "Contextual Option D"' : ''}],
  "wordBank": [${expectedExerciseType === 'fill_blanks' ? '"term1", "term2", "term3", "term4"' : ''}],
  "legendPrompts": [${expectedExerciseType === 'labeling' ? '"Label 1", "Label 2", "Label 3", "Label 4"' : ''}],${
    options.questionType === 'table'
      ? `
  "interactiveTable": {
    "title": "Table to Complete — [Exercise Focus]",
    "instructions": "Complete the empty cells [...] in the table below.",
    "tableHeaders": ["Contextual Column 1", "Contextual Column 2", "Contextual Column 3"],
    "tableRows": [
      ["Exercise Item 1", "[...]", "[...]"],
      ["Exercise Item 2", "[...]", "[...]"],
      ["Exercise Item 3", "[...]", "[...]"]
    ]
  },`
      : ''
  }
  "correctAnswer": "${expectedExerciseType === 'true_false' ? 'True' : expectedExerciseType === 'multiple_choice' ? 'Contextual Option A' : ''}",
  "answer": "[Detailed model answer, correction points, and marking criteria in English]",
  "subQuestions": [
${subQuestionsSchemaSample}
  ]
}
    `.trim();
  } else {
    // Mode Français
    systemInstruction = `
Tu es un expert pédagogique du Programme d'Éducation Intermédiaire (PEI) de l'IB (Baccalauréat International).
RÈGLES IMPÉRATIVES :
1. Rédige en français soigné, clair et pédagogiquement rigoureux.
2. La question doit cibler précisément le Critère ${options.criterion} (${options.criterionName || ''}) et spécifiquement le sous-aspect ${strandLabel} (${options.strandText || ''}).
3. La question doit être concrète, stimulante et adaptée au niveau scolaire (${options.gradeLevel}).
4. Si pertinent (expériences, mesures, comparaisons), formate l'énoncé en HTML propre avec des tableaux <table>, listes <ul>.
4b. ÉCRITURE MATHÉMATIQUE & SCIENTIFIQUE : N'utilise JAMAIS de délimiteurs LaTeX bruts ($...$, \\(...\\), \\frac, \\times, ^, _). Écris TOUJOURS en notation mathématique et scientifique propre avec <sup>, <sub> et symboles Unicode (ex: x<sup>2</sup>, 10<sup>−3</sup>, H<sub>2</sub>O, CO<sub>2</sub>, m·s<sup>−2</sup>, ×, ÷, ≤, ≥, ≠, ≈, √, π, Δ, →).
5. FIGURES, COURBES & ŒUVRES D'ART :
   - Pour les tâches d'arts visuels, d'histoire des arts ou d'analyse d'image, base l'étude sur une œuvre d'art authentique et reconnaissable (ex: "Autoportrait" de Vincent van Gogh, "La Jeune Fille à la perle" de Vermeer, "Dora Maar au chat" de Pablo Picasso, "Guernica", "La Nuit étoilée" de Vincent van Gogh, "La Grande Vague de Kanagawa" d'Hokusai, "La Joconde" de Léonard de Vinci, "Le Cri" d'Edvard Munch, "Composition" de Mondrian, ou "Mosaïque et zellige de l'Alhambra"). Nomme explicitement l'œuvre et l'artiste dans le titre et l'énoncé.
   - Pour les sciences et mathématiques : si la question nécessite un schéma ou une courbe, assure-toi d'une cohérence absolue entre l'énoncé et la figure (mêmes sommets, mêmes valeurs, mêmes équations). Si aucune figure n'est requise, n'en invente pas.
6. ${
      targetSubCount > 0
        ? `CONSERVATION STRICTE DES SOUS-QUESTIONS : Tu DOIS générer EXACTEMENT ${targetSubCount} sous-questions dans le tableau "subQuestions" (ni plus, ni moins), en conservant chaque sous-aspect (strandIndex et strandText) demandé.`
        : 'Respecte strictement la nature de question demandée.'
    }
7. Retourne UNIQUEMENT un objet JSON valide conforme au schéma demandé.
    `.trim();

    userPrompt = `
Génère une question d'évaluation critériée pour :
- Matière : ${options.subject}
- Niveau / Classe : ${options.gradeLevel}
- Titre de l'unité : "${options.unitTitle || "Unité d'apprentissage"}"
- Énoncé de recherche : "${options.statementOfInquiry || ''}"
- Chapitres / Notions couvertes : "${options.chapters || ''}"
- Concept clé : "${options.keyConcept || ''}"
- Concepts connexes : ${(options.relatedConcepts || []).join(', ')}
- Critère IB ciblé : Critère ${options.criterion} — ${options.criterionName || ''}
- Sous-aspect ciblé (Strand) : ${strandLabel} — ${options.strandText || 'Maîtriser les notions'}
- Nature / Type de question : ${options.questionType}
- Niveau de difficulté souhaité : ${options.difficulty || 'moyen'}
${options.customGuidance ? `- Consigne spécifique de l'enseignant : "${options.customGuidance}"` : ''}
${
  targetSubCount > 0
    ? `\nSTRUCTURE OBLIGATOIRE DES SOUS-QUESTIONS (EXACTEMENT ${targetSubCount} SOUS-QUESTIONS À CONSERVER) :\n${subQuestionsSpecLines}\n`
    : ''
}
${
  options.questionType === 'fill_in_blanks'
    ? '\nEXIGENCE TEXTE À TROUS (ÉTIQUETTES À GLISSER) : Rédige un texte cohérent et complet directement lié à l’exercice/unité contenant 4 à 6 mots-clés manquants remplacés strictement par "___" dans "content", et renseigne "wordBank" avec exactement ces mots manquants (mélangés dans le désordre) afin que l’élève glisse chaque étiquette à l’endroit convenable pour compléter le texte.\n'
    : ''
}
${
  options.questionType === 'table'
    ? '\nEXIGENCE TABLEAU INTERACTIF À COMPLÉTER : Génère automatiquement un objet "interactiveTable" 100% adapté à cet exercice avec 3 à 4 colonnes pertinentes ("tableHeaders") et 3 à 5 lignes ("tableRows") contenant de vraies données/éléments de l’exercice dans la première colonne et "[...]" dans les cellules que l’élève doit compléter.\n'
    : ''
}
${
  options.questionType === 'true_false'
    ? '\nEXIGENCE VRAI OU FAUX : Génère automatiquement une affirmation précise, claire et directement liée à cet exercice/unité dans "content" que l’élève jugera par Vrai ou Faux (avec demande de brève justification), et précise exactement "Vrai" ou "Faux" dans "correctAnswer".\n'
    : ''
}
${
  options.questionType === 'drawing'
    ? '\nEXIGENCE DESSIN / CROQUIS DE CONCEPTION : Demande à l’élève de réaliser un croquis ou dessin technique/créatif annoté dans l’atelier de dessin intégré, en précisant clairement les éléments visuels attendus.\n'
    : ''
}
${
  options.questionType === 'labeling'
    ? '\nEXIGENCE SCHÉMA À LÉGENDER : Fournis 4 emplacements dans "legendPrompts" (ex: ["Légende 1", "Légende 2", "Légende 3", "Légende 4"]) que l’élève devra compléter.\n'
    : ''
}
${
  options.questionType === 'multiple_choice'
    ? '\nEXIGENCE QCM : Génère automatiquement 4 propositions distinctes, réalistes et directement liées à l’exercice (A, B, C, D) dans "options" (JAMAIS de texte générique) et précise la bonne réponse exacte dans "correctAnswer".\n'
    : ''
}

Schéma JSON attendu :
{
  "title": "Tâche ${taskNum} : [Titre concis et explicite]",
  "content": "<p><strong>Mise en situation :</strong> [Énoncé détaillé${options.questionType === 'fill_in_blanks' ? ' ou texte à trous avec 4 à 6 blancs marqués strictement par ___' : ''}]</p><p><strong>Consigne :</strong> [Consigne claire avec verbes directifs de l'IB]</p>",
  "type": "${expectedExerciseType}",
  "options": [${expectedExerciseType === 'multiple_choice' ? '"Proposition contextuelle A", "Proposition contextuelle B", "Proposition contextuelle C", "Proposition contextuelle D"' : ''}],
  "wordBank": [${expectedExerciseType === 'fill_blanks' ? '"mot 1", "mot 2", "mot 3", "mot 4"' : ''}],
  "legendPrompts": [${expectedExerciseType === 'labeling' ? '"Légende 1", "Légende 2", "Légende 3", "Légende 4"' : ''}],${
    options.questionType === 'table'
      ? `
  "interactiveTable": {
    "title": "Tableau à compléter — [Thème exact de l'exercice]",
    "instructions": "Complétez les cases [...] dans le tableau ci-dessous.",
    "tableHeaders": ["Colonne contextuelle 1", "Colonne contextuelle 2", "Colonne contextuelle 3"],
    "tableRows": [
      ["Élément concret 1", "[...]", "[...]"],
      ["Élément concret 2", "[...]", "[...]"],
      ["Élément concret 3", "[...]", "[...]"]
    ]
  },`
      : ''
  }
  "correctAnswer": "${expectedExerciseType === 'true_false' ? 'Vrai' : expectedExerciseType === 'multiple_choice' ? 'Proposition contextuelle A' : ''}",
  "answer": "<p>[Corrigé type détaillé avec éléments de réponse et barème de notation]</p>",
  "subQuestions": [
${subQuestionsSchemaSample}
  ]
}
    `.trim();
  }

  // Appel au serveur via /api/generate
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60_000);

  try {
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: userPrompt,
        systemInstruction,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.6,
        },
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `Erreur serveur (${res.status})`);
    }

    const data = await res.json();
    const rawText = data?.text || '';
    const cleaned = cleanJson(rawText);
    const parsed = JSON.parse(cleaned);

    const cleanTitle = stripHtmlTags(parsed.title) || defaultTitle;
    let cleanContent =
      formatProfessionalHtml(parsed.content) ||
      (isEn
        ? '<p>Complete the task described above.</p>'
        : '<p>Répondez à la consigne ci-dessus.</p>');

    // Détection et génération de photo IA contextuelle (Nano Banana), œuvre d'art ou figure géométrique
    let imageUrl = parsed.imageUrl || '';
    let imageCaption = parsed.imageCaption || '';

    const shouldUseNanoBanana =
      options.generateNanoBananaPhoto !== false &&
      (Boolean(options.generateNanoBananaPhoto) ||
        options.questionType === 'geometry' ||
        options.questionType === 'art' ||
        options.questionType === 'labeling' ||
        shouldExerciseHaveVisual(options.subject, cleanTitle, cleanContent, imageCaption));

    if (shouldUseNanoBanana) {
      try {
        const nanoGenerated = await generateDiagramOrMapWithGeminiAI({
          subject: options.subject,
          gradeLevel: options.gradeLevel,
          unitTitle: options.unitTitle,
          exerciseTitle: cleanTitle,
          exerciseContent: cleanContent,
          customPrompt: imageCaption || options.customGuidance,
          visualStyle: options.visualStyle || 'auto',
        });
        if (nanoGenerated?.imageUrl) {
          imageUrl = nanoGenerated.imageUrl;
          imageCaption = nanoGenerated.imageCaption;
        }
      } catch {
        // Repli sur détection locale ci-dessous
      }
    }

    if (!imageUrl) {
      const resolvedArt = resolveArtworkOrImage(
        imageUrl,
        `${cleanTitle} ${stripHtmlTags(cleanContent)}`
      );
      if (resolvedArt) {
        imageUrl = resolvedArt.imageUrl;
        imageCaption = resolvedArt.imageCaption;
      } else {
        const detected = detectAndAttachEducationalDiagram(
          options.subject,
          options.unitTitle || '',
          cleanTitle,
          stripHtmlTags(cleanContent)
        );
        if (detected) {
          imageUrl = detected.imageUrl;
          imageCaption = detected.imageCaption;
        }
      }
    }

    const resolvedType: AssessmentExercise['type'] =
      targetSubCount > 0
        ? 'open'
        : expectedExerciseType !== 'open'
        ? expectedExerciseType
        : normalizeSubQuestionType(parsed.type);

    let normalizedOptions: string[] | undefined =
      Array.isArray(parsed.options) && parsed.options.length > 0
        ? parsed.options.map((o: any) => stripHtmlTags(String(o)))
        : undefined;

    if (resolvedType === 'multiple_choice') {
      normalizedOptions = ensureFourQcmOptions(normalizedOptions, undefined, isEn);
    }

    let normalizedWordBank: string[] | undefined;
    if (resolvedType === 'fill_blanks') {
      normalizedWordBank = getNormalizedWordBank(parsed.wordBank, cleanContent);
      if (!/_{3,}|\[___\]/.test(stripHtmlTags(cleanContent))) {
        cleanContent = `${cleanContent}<p>${
          isEn
            ? 'Complete the missing terms: 1) ___ · 2) ___ · 3) ___.'
            : 'Complétez les espaces vides à l’aide des mots donnés : 1) ___ · 2) ___ · 3) ___.'
        }</p>`;
      }
    }

    let normalizedLegends: string[] | undefined;
    if (resolvedType === 'labeling') {
      const rawLegends = Array.isArray(parsed.legendPrompts)
        ? parsed.legendPrompts.map((l: any) => stripHtmlTags(String(l))).filter(Boolean)
        : [];
      normalizedLegends =
        rawLegends.length >= 2
          ? rawLegends
          : isEn
          ? ['Label 1', 'Label 2', 'Label 3', 'Label 4']
          : ['Légende 1', 'Légende 2', 'Légende 3', 'Légende 4'];
    }

    let normalizedInteractiveModule: AssessmentExercise['interactiveModule'] | undefined;
    if (options.questionType === 'table' || parsed.interactiveTable) {
      const rawT = parsed.interactiveTable || {};
      const headers: string[] =
        Array.isArray(rawT.tableHeaders) && rawT.tableHeaders.length >= 2
          ? rawT.tableHeaders.map((h: any) => stripHtmlTags(String(h)).trim()).filter(Boolean)
          : isEn
          ? ['Element / Concept', 'Analysis / Value', 'Justification']
          : ['Élément / Donnée', 'Analyse / Valeur', 'Justification'];

      const rawRows: string[][] =
        Array.isArray(rawT.tableRows) && rawT.tableRows.length >= 2
          ? rawT.tableRows.map((row: any) => {
              const arr = Array.isArray(row) ? row.map((c: any) => stripHtmlTags(String(c ?? '')).trim()) : [];
              while (arr.length < headers.length) arr.push('[...]');
              return arr.slice(0, headers.length);
            })
          : [
              [isEn ? 'Case 1' : 'Élément 1', ...Array(headers.length - 1).fill('[...]')],
              [isEn ? 'Case 2' : 'Élément 2', ...Array(headers.length - 1).fill('[...]')],
              [isEn ? 'Case 3' : 'Élément 3', ...Array(headers.length - 1).fill('[...]')],
            ];

      const normalizedRows = rawRows.map(row =>
        row.some(c => !c || c.includes('[...]')) ? row : [...row.slice(0, row.length - 1), '[...]']
      );

      normalizedInteractiveModule = {
        type: 'table',
        title:
          stripHtmlTags(rawT.title || '') ||
          (isEn ? `Interactive Table — ${cleanTitle}` : `Tableau à compléter — ${cleanTitle}`),
        instructions:
          stripHtmlTags(rawT.instructions || '') ||
          (isEn
            ? 'Complete the empty cells [...] in the table below.'
            : 'Complétez les cases [...] dans le tableau ci-dessous.'),
        tableHeaders: headers,
        tableRows: normalizedRows,
      };
    }

    let normalizedCorrectAnswer = parsed.correctAnswer
      ? stripHtmlTags(String(parsed.correctAnswer)).trim()
      : undefined;
    if (resolvedType === 'true_false') {
      const tfPair = isEn ? ['True', 'False'] : ['Vrai', 'Faux'];
      const lower = (normalizedCorrectAnswer || '').toLowerCase();
      normalizedCorrectAnswer = lower.includes('faux') || lower.includes('false') ? tfPair[1] : tfPair[0];
    } else if (resolvedType === 'multiple_choice' && normalizedOptions && normalizedOptions.length > 0) {
      if (!normalizedCorrectAnswer || !normalizedOptions.includes(normalizedCorrectAnswer)) {
        normalizedCorrectAnswer = normalizedOptions[0];
      }
    }

    const exercise: AssessmentExercise = {
      title: cleanTitle,
      content: cleanContent,
      imageUrl: imageUrl || undefined,
      imageCaption: imageCaption || undefined,
      criterionReference: isEn
        ? `Criterion ${options.criterion} : strand ${options.strandIndex}`
        : `Critère ${options.criterion} : ${options.strandIndex}.`,
      strandIndex: options.strandIndex === 'all' ? 'i' : options.strandIndex,
      strandText:
        options.strandText ||
        (isEn ? `Criterion ${options.criterion} skill` : `Compétence ${options.criterion}`),
      type: resolvedType,
      options: normalizedOptions,
      wordBank: normalizedWordBank,
      legendPrompts: normalizedLegends,
      interactiveModule: normalizedInteractiveModule,
      correctAnswer: normalizedCorrectAnswer,
      answer: parsed.answer ? formatProfessionalHtml(String(parsed.answer)) : undefined,
      difficulty:
        options.difficulty === 'approfondi' ? 'difficile' : options.difficulty,
      workspaceNeeded:
        options.questionType === 'geometry' ||
        options.questionType === 'art' ||
        options.questionType === 'drawing' ||
        resolvedType === 'drawing',
    };

    // GARANTIE ABSOLUE DU NOMBRE EXACT DE SOUS-QUESTIONS (création ou remplacement/régénération)
    if (targetSubCount > 0) {
      const rawSubs = Array.isArray(parsed.subQuestions) ? parsed.subQuestions : [];
      exercise.subQuestions = Array.from({ length: targetSubCount }, (_, idx) => {
        const existing = existingSubs[idx];
        const aiSq = rawSubs[idx];
        const info = getStrandInfoForIndex(idx, options);
        const sqType = normalizeSubQuestionType(aiSq?.type || existing?.type || 'open');

        let sqOptions: string[] | undefined = Array.isArray(aiSq?.options)
          ? aiSq.options.map((o: any) => stripHtmlTags(String(o))).filter(Boolean)
          : undefined;
        if (sqType === 'multiple_choice') {
          sqOptions = ensureFourQcmOptions(sqOptions, undefined, isEn);
        }

        const sqContent =
          (aiSq?.content ? formatProfessionalHtml(String(aiSq.content)) : '') ||
          (isEn
            ? `<p><strong>Task ${idx + 1}:</strong> Address strand ${info.strandIndex} (${info.strandText || 'criterion objective'}) in relation to this scenario.</p>`
            : `<p><strong>Question ${idx + 1} :</strong> Répondez en mobilisant le sous-aspect ${info.strandIndex} (${info.strandText || 'compétence du critère'}) dans le cadre de cette mise en situation.</p>`);

        const sqWordBank =
          sqType === 'fill_blanks'
            ? getNormalizedWordBank(aiSq?.wordBank || existing?.wordBank, sqContent)
            : undefined;

        const sqLegends =
          sqType === 'labeling'
            ? Array.isArray(aiSq?.legendPrompts) && aiSq.legendPrompts.length > 0
              ? aiSq.legendPrompts.map((l: any) => stripHtmlTags(String(l))).filter(Boolean)
              : existing?.legendPrompts ||
                (isEn
                  ? ['Label 1', 'Label 2', 'Label 3']
                  : ['Légende 1', 'Légende 2', 'Légende 3'])
            : undefined;

        return {
          id: existing?.id || aiSq?.id || `sub_${idx + 1}`,
          label: existing?.label || aiSq?.label || `${idx + 1})`,
          content: sqContent,
          strandIndex: existing?.strandIndex || aiSq?.strandIndex || info.strandIndex,
          strandText: existing?.strandText || aiSq?.strandText || info.strandText,
          type: sqType,
          options: sqOptions,
          wordBank: sqWordBank,
          legendPrompts: sqLegends,
          correctAnswer: aiSq?.correctAnswer
            ? stripHtmlTags(String(aiSq.correctAnswer))
            : undefined,
        };
      });
    }

    return exercise;
  } catch (err: any) {
    if (err.name === 'AbortError') {
      throw new Error(
        isEn
          ? 'Generation timed out. Please try again.'
          : "Délai d'attente dépassé. Veuillez réessayer."
      );
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}
