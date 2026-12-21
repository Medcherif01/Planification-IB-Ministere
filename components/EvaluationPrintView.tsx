import React, { useRef, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, Award, Clock, Download } from 'lucide-react';
import { OnlineEvaluation, StudentSubmission, AssessmentSubQuestion, StudentAnswer } from '../types';
import { isEnglishSubject } from '../services/criterialQuestionGeneratorService';
import { stripHtmlTags, sanitizeExerciseVisualsForDisplay } from '../services/educationalDiagramService';
import {
  formatProfessionalHtml,
  ensureFourQcmOptions,
  isLabelingExercise,
  getNormalizedLegendPrompts,
  getNormalizedWordBank,
  countFillBlanksSlots,
  EXERCISE_DIFFICULTY_META,
} from '../services/evaluationAiOptimizerService';
import { resolveArtworkOrImage, generateDynamicMuseumArtCard, isMuseumPlaceholderSvg } from '../services/artworkService';
import { convertGoogleDriveUrl } from '../services/studentRosterService';
import {
  resolveStudentAnswerForExercise,
  resolveMainExerciseResponseText,
  resolveSubQuestionResponse,
  isDesignSubject,
  getEffectiveRubricRowsForCriterion,
  findRubricRowForScore,
  scoreToRubricBand,
  parseRubricBandRange,
} from '../services/onlineEvaluationService';
import RichExerciseContent from './RichExerciseContent';
import { formatFillBlanksHtmlWithRedDots } from './FillBlanksDragTextWidget';

interface EvaluationPrintViewProps {
  evaluation: OnlineEvaluation;
  submission?: StudentSubmission | null;
  onClose: () => void;
  defaultStudentName?: string;
}

const CRITERION_COLORS: Record<string, { bg: string; border: string; text: string; badge: string }> = {
  A: { bg: '#f8fafc', border: '#cbd5e1', text: '#1e3a8a', badge: '#1e40af' },
  B: { bg: '#f8fafc', border: '#cbd5e1', text: '#14532d', badge: '#15803d' },
  C: { bg: '#f8fafc', border: '#cbd5e1', text: '#78350f', badge: '#b45309' },
  D: { bg: '#f8fafc', border: '#cbd5e1', text: '#881337', badge: '#be123c' },
};

function PrintSafeImage({
  imageUrl,
  imageCaption,
  isEn = false,
}: {
  imageUrl?: string;
  imageCaption?: string;
  isEn?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [tryProxy, setTryProxy] = useState(false);
  if (!imageUrl) return null;

  const resolvedDriveUrl = convertGoogleDriveUrl(imageUrl);
  const activeUrl = resolvedDriveUrl || imageUrl;

  // 1. Si SVG brut
  if (activeUrl.startsWith('<svg')) {
    return (
      <div className="my-2.5 p-2 bg-slate-50 border border-slate-300 rounded text-center avoid-break">
        <div
          className="max-h-56 max-w-full mx-auto flex items-center justify-center [&>svg]:max-h-56 [&>svg]:max-w-full [&>svg]:mx-auto"
          dangerouslySetInnerHTML={{ __html: activeUrl }}
        />
        {imageCaption && (
          <p className="text-[10px] text-slate-700 italic mt-1 font-bold">
            🖼️ {stripHtmlTags(imageCaption)}
          </p>
        )}
      </div>
    );
  }

  // 2. Si SVG data URI (hors ancienne carte générique noire de musée)
  if (activeUrl.startsWith('data:image/svg+xml') && !isMuseumPlaceholderSvg(activeUrl)) {
    return (
      <div className="my-2.5 p-2 bg-slate-50 border border-slate-300 rounded text-center avoid-break">
        <img
          src={activeUrl}
          alt={imageCaption || 'Illustration vectorielle'}
          className="max-h-56 max-w-full mx-auto object-contain rounded"
        />
        {imageCaption && (
          <p className="text-[10px] text-slate-700 italic mt-1 font-bold">
            🖼️ {stripHtmlTags(imageCaption)}
          </p>
        )}
      </div>
    );
  }

  // 3. Résolution d'oeuvres d'art (photo réelle avec repli vectoriel hors-ligne)
  const resolved = resolveArtworkOrImage(activeUrl, imageCaption);
  if (resolved && resolved.artwork) {
    return (
      <div className="my-2.5 p-2.5 bg-slate-50 border border-slate-300 rounded text-center avoid-break">
        <img
          src={resolved.imageUrl}
          alt={resolved.imageCaption}
          referrerPolicy="no-referrer"
          onError={e => {
            if (resolved.fallbackSvgUrl && e.currentTarget.src !== resolved.fallbackSvgUrl) {
              e.currentTarget.src = resolved.fallbackSvgUrl;
            }
          }}
          className="max-h-56 max-w-full mx-auto object-contain rounded"
        />
        <div className="mt-1 text-[9.5px] text-slate-800 font-bold">
          🎨 {resolved.artwork.name} ({resolved.artwork.year}) — {resolved.artwork.artist}
        </div>
        <p className="text-[8.5px] text-slate-500 italic">
          {resolved.artwork.medium} • {resolved.artwork.museum}
        </p>
      </div>
    );
  }

  const isImageSource = activeUrl.startsWith('data:image/') || activeUrl.startsWith('http://') || activeUrl.startsWith('https://') || activeUrl.startsWith('/');

  if (!isImageSource || failed) {
    const captionText = imageCaption || (!isImageSource ? activeUrl : (isEn ? 'Visual Document' : 'Document visuel'));
    const artCard = generateDynamicMuseumArtCard({
      title: stripHtmlTags(captionText) || "Document d'Histoire des Arts",
      artist: "Document Iconographique Officiel",
      periodOrYear: "Épreuve PEI",
      medium: "Document d'étude",
      caption: stripHtmlTags(captionText),
    });

    return (
      <div className="my-2.5 p-2 bg-slate-50 border border-slate-300 rounded text-center avoid-break">
        <img
          src={artCard.imageUrl}
          alt={artCard.imageCaption}
          className="max-h-52 max-w-full mx-auto object-contain rounded"
        />
        {captionText && (
          <p className="text-[9.5px] text-slate-700 italic mt-1 font-bold">
            🖼️ {stripHtmlTags(captionText)}
          </p>
        )}
      </div>
    );
  }

  const finalSrc = tryProxy ? `/api/image-proxy?url=${encodeURIComponent(activeUrl)}` : activeUrl;

  return (
    <div className="my-2.5 p-2 bg-slate-50 border border-slate-300 rounded text-center avoid-break">
      <img
        src={finalSrc}
        alt={imageCaption || (isEn ? 'Task illustration' : 'Illustration exercice')}
        referrerPolicy="no-referrer"
        onError={() => {
          if (!tryProxy && (activeUrl.startsWith('http://') || activeUrl.startsWith('https://'))) {
            setTryProxy(true);
          } else {
            setFailed(true);
          }
        }}
        className="max-h-56 max-w-full mx-auto object-contain rounded"
      />
      {imageCaption && (
        <p className="text-[10px] text-slate-700 italic mt-1 font-bold">
          🖼️ {stripHtmlTags(imageCaption)}
        </p>
      )}
    </div>
  );
}

/**
 * Construit le nom de fichier PDF officiel et structuré :
 * Format exigé : Matiere- Classe-unité- critere- nom de l'eleve
 */
export function buildEvaluationPdfTitle(
  evaluation: OnlineEvaluation,
  submission?: StudentSubmission | null,
  isEn: boolean = false,
  studentNameOverride?: string
): string {
  const sanitize = (val?: string) =>
    (val || '')
      .trim()
      .replace(/[\\/:*?"<>|#%&{}]/g, '')
      .replace(/\s+/g, '_');

  const subjectStr = sanitize(evaluation.subject) || 'Matiere';
  const gradeStr = sanitize(evaluation.grade) || 'Classe';
  const unitStr = sanitize(evaluation.unitTitle || evaluation.title || 'Unite');

  // Détermination précise du/des critères évalués
  const critLetters = evaluation.assessments?.map(a => a.criterion).filter(Boolean) || [];
  const critStr = sanitize(
    evaluation.criterionLetter
      ? `Critere_${evaluation.criterionLetter}`
      : critLetters.length > 0
      ? `Critere_${critLetters.join('_')}`
      : 'Critere'
  );

  const rawStudent = studentNameOverride || submission?.studentName;
  const studentStr = sanitize(rawStudent || (isEn ? 'Copie_Eleve' : 'Copie_Eleve'));

  // Format exigé : Matiere- Classe-unité- critere- nom de l'eleve
  return `${subjectStr}-${gradeStr}-${unitStr}-${critStr}-${studentStr}`;
}

// Helper: Nettoyer le texte des artefacts de formulaire et formater en HTML soigné
function sanitizeText(text: string): string {
  if (!text) return '';
  const withoutArtifacts = text
    .replace(/(?:^|\n)\s*Réponse\s*:\s*[\.\_\-\s]{2,}.*$/gi, '')
    .replace(/\s*Réponse\s*:\s*[\.\_\-\s]{2,}.*$/gi, '');
  return formatProfessionalHtml(withoutArtifacts);
}

/**
 * Rendu imprimé soigné sans aucune balise HTML brute (<p>, <strong>...)
 * Formate le gras, les paragraphes, les listes et les tableaux avec une belle typographie
 */
function CleanFormattedText({ text, className = '' }: { text?: string; className?: string }) {
  if (!text) return null;
  return <RichExerciseContent content={text} className={className} />;
}

// Helper: Extraire le texte support (stimulus) et les sous-questions proprement sans duplication
interface ParsedExercise {
  stimulusText: string;
  subQuestions: AssessmentSubQuestion[];
}

function parseExerciseContent(
  exercise: any,
  criterionLetter: string,
  strands: string[] = []
): ParsedExercise {
  const content = exercise.content || '';

  // 1. Si des sous-questions explicites sont déjà fournies
  if (exercise.subQuestions && exercise.subQuestions.length > 0) {
    return {
      stimulusText: sanitizeText(content),
      subQuestions: exercise.subQuestions.map((sq: AssessmentSubQuestion) => ({
        ...sq,
        label: stripHtmlTags(sq.label || ''),
        content: sanitizeText(sq.content),
      })),
    };
  }

  // Ne jamais découper un QCM, Vrai/Faux, Légendes, Texte à trous ou Dessin en sous-questions automatiques
  if (
    exercise.type === 'multiple_choice' ||
    exercise.type === 'true_false' ||
    exercise.type === 'labeling' ||
    exercise.type === 'fill_blanks' ||
    exercise.type === 'drawing'
  ) {
    return { stimulusText: '', subQuestions: [] };
  }

  // Normaliser les sauts de paragraphes HTML en retours à la ligne avant découpage pour ne jamais couper une balise <p>
  const normalizedForSplit = content
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/^<p[^>]*>/i, '')
    .replace(/<\/p>$/i, '');

  // 2. Détection du schéma de questions numérotées : 1) ... 2) ... ou 1. ... 2. ...
  const pattern = /(?:^|\n)\s*(?:(?:\*\*|<strong>)?([0-9]+|[a-d])\s*[\)\.](?:\*\*|<\/strong>)?\s+)/gi;
  const matches = Array.from(normalizedForSplit.matchAll(pattern)) as RegExpExecArray[];

  if (matches.length >= 2) {
    const firstMatchPos = matches[0].index || 0;
    const stimulus = sanitizeText(normalizedForSplit.substring(0, firstMatchPos));
    const subQuestions: AssessmentSubQuestion[] = [];
    const romanNumerals = ['i', 'ii', 'iii', 'iv', 'v'];

    for (let i = 0; i < matches.length; i++) {
      const match = matches[i];
      const nextMatch = matches[i + 1];
      const startPos = (match.index || 0) + match[0].length;
      const endPos = nextMatch ? nextMatch.index : normalizedForSplit.length;
      const rawSubText = normalizedForSplit.substring(startPos, endPos).trim();
      const subText = sanitizeText(rawSubText);
      const label = stripHtmlTags(match[1]) + ')';
      const roman = romanNumerals[i % romanNumerals.length];
      const matchedStrand = strands.find(s => s.toLowerCase().startsWith(`${roman}.`))?.replace(/^[ivx]+[\.\)]\s*/i, '').trim();

      subQuestions.push({
        id: `sub_${i + 1}`,
        label,
        content: subText,
        strandIndex: roman,
        strandText: stripHtmlTags(matchedStrand || ''),
        type: exercise.type || 'open',
        options: exercise.options,
        correctAnswer: exercise.correctAnswer,
      });
    }

    return {
      stimulusText: stimulus,
      subQuestions,
    };
  }

  // 3. Question unique
  return {
    stimulusText: '',
    subQuestions: [],
  };
}

// Helper: résoudre le sous-aspect individuel précis pour chaque question (i, ii, iii, etc.)
function getQuestionStrandLabel(
  criterionLetter: string,
  strands: string[] = [],
  exercise: { criterionReference?: string; strandIndex?: string; strandText?: string; title?: string },
  exerciseIndex: number,
  isEn: boolean = false
): { roman: string; description: string; fullText: string } {
  const prefix = isEn ? 'Strand' : 'Sous-aspect';
  if (exercise.strandIndex && exercise.strandText) {
    return {
      roman: exercise.strandIndex,
      description: exercise.strandText,
      fullText: `${prefix} (${exercise.strandIndex}) : ${exercise.strandText}`,
    };
  }

  const ref = exercise.criterionReference || '';
  const match = ref.match(/(?:aspect|sous-aspect|strand)?\s*([ivx]+)\s*[\.\:\-\)]\s*(.*)/i);
  if (match) {
    const roman = match[1].toLowerCase();
    const desc = match[2]?.trim() || '';
    return {
      roman,
      description: desc,
      fullText: `${prefix} (${roman})${desc ? ` : ${desc}` : ''}`,
    };
  }

  const romanNumerals = ['i', 'ii', 'iii', 'iv', 'v'];
  const targetRoman = romanNumerals[exerciseIndex % romanNumerals.length] || 'i';

  const matched = strands.find(s =>
    s.toLowerCase().trim().startsWith(`${targetRoman}.`) ||
    s.toLowerCase().trim().startsWith(`${targetRoman})`)
  );

  if (matched) {
    const cleanDesc = matched.replace(/^[ivx]+[\.\)]\s*/i, '').trim();
    return {
      roman: targetRoman,
      description: cleanDesc,
      fullText: `${prefix} (${targetRoman}) : ${cleanDesc}`,
    };
  }

  const fallback = strands[exerciseIndex % Math.max(1, strands.length)] || '';
  const cleanFallback = fallback.replace(/^[ivx]+[\.\)]\s*/i, '').trim();
  return {
    roman: targetRoman,
    description: cleanFallback,
    fullText: `${prefix} (${targetRoman}) : ${cleanFallback || (isEn ? `Criterion ${criterionLetter} skill` : `Compétence ${criterionLetter}`)}`,
  };
}

// Helper: résoudre le sous-aspect d'une sous-question spécifique
function getSubQuestionStrandLabel(
  criterionLetter: string,
  strands: string[] = [],
  sub: AssessmentSubQuestion,
  subIndex: number,
  isEn: boolean = false
): { roman: string; description: string; fullText: string } {
  const prefix = isEn ? 'Strand' : 'Sous-aspect';
  if (sub.strandIndex && sub.strandText) {
    return {
      roman: sub.strandIndex,
      description: sub.strandText,
      fullText: `${prefix} (${sub.strandIndex}) : ${sub.strandText}`,
    };
  }

  const romanNumerals = ['i', 'ii', 'iii', 'iv', 'v'];
  const targetRoman = (sub.strandIndex || romanNumerals[subIndex % romanNumerals.length] || 'i').toLowerCase();

  const matched = strands.find(s =>
    s.toLowerCase().trim().startsWith(`${targetRoman}.`) ||
    s.toLowerCase().trim().startsWith(`${targetRoman})`)
  );

  if (matched) {
    const cleanDesc = matched.replace(/^[ivx]+[\.\)]\s*/i, '').trim();
    return {
      roman: targetRoman,
      description: cleanDesc,
      fullText: `${prefix} (${targetRoman}) : ${cleanDesc}`,
    };
  }

  const fallback = strands[subIndex % Math.max(1, strands.length)] || '';
  const cleanFallback = fallback.replace(/^[ivx]+[\.\)]\s*/i, '').trim();
  return {
    roman: targetRoman,
    description: cleanFallback,
    fullText: `${prefix} (${targetRoman}) : ${cleanFallback || (isEn ? `Criterion ${criterionLetter} skill` : `Compétence ${criterionLetter}`)}`,
  };
}

const EvaluationPrintView: React.FC<EvaluationPrintViewProps> = ({
  evaluation,
  submission,
  onClose,
  defaultStudentName,
}) => {
  const isCorrectedCopy = Boolean(submission);
  const printContentRef = useRef<HTMLDivElement>(null);
  const isEn = isEnglishSubject(evaluation.subject);

  // Nom de l'élève pour le fichier PDF (permet à l'enseignant de personnaliser le PDF même pour une copie vierge)
  const [studentNameInput, setStudentNameInput] = useState<string>(
    submission?.studentName || defaultStudentName || ''
  );

  const dateLocale = isEn ? 'en-US' : 'fr-FR';
  const currentDateFormatted = new Date().toLocaleDateString(dateLocale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const examDateFormatted = submission?.submittedAt
    ? new Date(submission.submittedAt).toLocaleDateString(dateLocale, { day: '2-digit', month: '2-digit', year: 'numeric' })
    : evaluation.createdAt
    ? new Date(evaluation.createdAt).toLocaleDateString(dateLocale, { day: '2-digit', month: '2-digit', year: 'numeric' })
    : currentDateFormatted;

  // Nom officiel de la fiche pour l'impression / PDF : Matiere- Classe-unité- critere- nom de l'eleve
  const pdfFileName = buildEvaluationPdfTitle(evaluation, submission, isEn, studentNameInput);

  // Synchronisation du titre du document navigateur pour que le PDF généré porte automatiquement ce nom
  useEffect(() => {
    const prevTitle = document.title;
    document.title = pdfFileName;
    const handleAfterPrint = () => {
      document.title = prevTitle;
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      document.title = prevTitle;
    };
  }, [pdfFileName]);

  const handlePrint = () => {
    const prevTitle = document.title;
    document.title = pdfFileName;
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 2000);
  };

  const handleDownloadHtml = () => {
    if (!printContentRef.current) return;
    const content = printContentRef.current.innerHTML;
    const title = pdfFileName;

    const fullHtml = `<!DOCTYPE html>
<html lang="${isEn ? 'en' : 'fr'}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    @page {
      size: A4 portrait;
      margin: 10mm;
    }
    @media print {
      html, body {
        background: #ffffff !important;
        color: #0f172a !important;
        margin: 0 !important;
        padding: 0 !important;
        width: 100% !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .no-print {
        display: none !important;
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
      table, tr, td, th {
        page-break-inside: avoid !important;
        break-inside: avoid !important;
      }
      .avoid-break {
        page-break-inside: avoid !important;
        break-inside: avoid !important;
        break-inside: avoid-page !important;
      }
      .print-footer-fixed {
        position: fixed;
        bottom: 0;
        left: 0;
        right: 0;
        height: 6mm;
        font-size: 8pt;
        color: #64748b;
        border-top: 1px solid #cbd5e1;
        display: flex !important;
        justify-content: space-between;
        align-items: center;
        background: #ffffff !important;
        padding-top: 1mm;
        z-index: 9999;
      }
      .print-page-num::after {
        content: counter(page);
      }
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background-color: #f1f5f9;
      margin: 0;
      padding: 16px;
      display: flex;
      justify-content: center;
    }
    .print-sheet {
      background: #ffffff;
      width: 100%;
      max-width: 190mm;
      box-sizing: border-box;
      padding: 10mm;
    }
    .print-footer-fixed {
      display: flex;
      justify-content: space-between;
      border-top: 1px solid #cbd5e1;
      padding-top: 6px;
      margin-top: 20px;
      font-size: 10px;
      color: #64748b;
    }
    .avoid-break {
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    table {
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    .rich-exercise-html p { margin-bottom: 0.45rem; }
    .rich-exercise-html p:last-child { margin-bottom: 0; }
    .rich-exercise-html strong, .rich-exercise-html b { font-weight: 800; color: #0f172a; }
    .rich-exercise-html em, .rich-exercise-html i { font-style: italic; color: #334155; }
    .rich-exercise-html ul { list-style-type: disc; padding-left: 1.25rem; margin: 0.4rem 0; }
    .rich-exercise-html ol { list-style-type: decimal; padding-left: 1.25rem; margin: 0.4rem 0; }
    .rich-exercise-html table { width: 100%; border-collapse: collapse; margin: 0.5rem 0; font-size: 11px; }
    .rich-exercise-html th, .rich-exercise-html td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    .rich-exercise-html th { background-color: #f1f5f9; font-weight: 700; color: #0f172a; }
  </style>
</head>
<body>
  <div class="print-sheet">
    ${content}
  </div>
</body>
</html>`;

    const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${title}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const totalMaxPoints = (evaluation.assessments || []).reduce((acc, a) => acc + (a.maxPoints || 8), 0);
  const totalScoreObtained = submission?.totalScore ?? 0;
  const duration = evaluation.durationMinutes || 45;

  const modalContent = (
    <div className="print-modal-container fixed inset-0 z-[9999] bg-slate-900/85 backdrop-blur-sm overflow-y-auto flex flex-col items-center p-0 sm:p-4">
      {/* ── BARRE D'OUTILS D'IMPRESSION (MASQUÉE SUR IMPRIMANTE) ── */}
      <div className="no-print sticky top-0 z-50 w-full max-w-4xl bg-white border-b border-slate-200 px-6 py-3 shadow-md flex items-center justify-between rounded-t-none sm:rounded-t-2xl">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-purple-100 text-purple-700 rounded-lg flex items-center justify-center font-bold">
            <Printer size={20} />
          </div>
          <div>
            <h3 className="font-bold text-slate-800 text-sm">
              {isCorrectedCopy
                ? (isEn
                    ? `Graded Copy — ${submission?.studentName} (${submission?.studentNumber})`
                    : `Copie Corrigée — ${submission?.studentName} (${submission?.studentNumber})`)
                : (isEn
                    ? `Official Assessment Paper — ${evaluation.title}`
                    : `Sujet d'Évaluation Officiel — ${evaluation.title}`)}
            </h3>
            <p className="text-xs text-slate-500">
              {isEn
                ? 'Official IB MYP Layout · A4 Format · 1 cm Margins · No Question Break'
                : 'Mise en page officielle PEI IB · Format A4 · Marges 1 cm · Aucune coupure de questions'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap justify-end">
          {!isCorrectedCopy && (
            <div className="flex items-center gap-1.5 bg-purple-50/90 border border-purple-200 rounded-xl px-2.5 py-1 text-xs">
              <span className="font-bold text-purple-950 text-[11px] whitespace-nowrap">
                Élève (nom du PDF) :
              </span>
              <input
                type="text"
                value={studentNameInput}
                onChange={e => setStudentNameInput(e.target.value)}
                placeholder="Nom_Prénom"
                className="bg-white border border-purple-300 rounded-lg px-2 py-0.5 text-xs text-slate-800 w-32 sm:w-40 focus:outline-none focus:ring-1 focus:ring-purple-600 font-medium"
                title="Nom de l'élève à inclure dans le fichier PDF (Matiere-Classe-unité-critere-nom de l'eleve)"
              />
            </div>
          )}

          <button
            onClick={handleDownloadHtml}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow transition"
            title={isEn ? 'Download standalone HTML version' : 'Télécharger la version autonome HTML'}
          >
            <Download size={15} /> {isEn ? 'Download HTML' : 'Télécharger HTML'}
          </button>
          <button
            onClick={handlePrint}
            className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl shadow transition"
            title={`Imprimer / Enregistrer en PDF (${pdfFileName}.pdf)`}
          >
            <Printer size={16} /> {isEn ? 'Print / PDF' : 'Imprimer / PDF'}
          </button>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition"
            title={isEn ? 'Close' : 'Fermer'}
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {/* ── PAGE D'IMPRESSION A4 STRICTE (SANS ENCADREMENT ET ISOLÉE DU FOND DE L'APP) ── */}
      <div
        ref={printContentRef}
        className="print-sheet bg-white w-full max-w-[190mm] my-0 sm:my-4 p-[10mm] text-slate-900 font-sans shadow-2xl sm:rounded-sm border-0"
        style={{ boxSizing: 'border-box' }}
      >
        <style>{`
          @page {
            size: A4 portrait;
            margin: 10mm;
          }
          @media print {
            /* 1. CACHER COMPLÈTEMENT LE RESTE DU PORTAIL / APPLICATION EN ARRIÈRE-PLAN */
            #root {
              display: none !important;
            }
            body > *:not(.print-modal-container) {
              display: none !important;
            }
            .no-print {
              display: none !important;
            }

            /* 2. RÉINITIALISER LE CORPS DE PAGE POUR L'IMPRESSION */
            html, body {
              background: #ffffff !important;
              color: #0f172a !important;
              margin: 0 !important;
              padding: 0 !important;
              width: 100% !important;
              height: auto !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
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
              height: auto !important;
            }

            .print-sheet {
              box-shadow: none !important;
              margin: 0 !important;
              padding: 0 !important;
              max-width: 100% !important;
              width: 100% !important;
              border: none !important;
              outline: none !important;
              background: #ffffff !important;
            }

            table, tr, td, th {
              page-break-inside: avoid !important;
              break-inside: avoid !important;
            }

            .avoid-break {
              page-break-inside: avoid !important;
              break-inside: avoid !important;
              break-inside: avoid-page !important;
            }

            /* PIED DE PAGE FIXE EN BAS DE CHAQUE PAGE A4 */
            .print-footer-fixed {
              position: fixed;
              bottom: 0;
              left: 0;
              right: 0;
              height: 6mm;
              font-size: 8pt;
              color: #64748b;
              border-top: 1px solid #cbd5e1;
              display: flex !important;
              justify-content: space-between;
              align-items: center;
              background: #ffffff !important;
              padding-top: 1mm;
              z-index: 9999;
            }

            .print-page-num::after {
              content: counter(page);
            }
          }

          @media screen {
            .print-footer-fixed {
              display: flex;
              justify-content: space-between;
              border-top: 1px solid #e2e8f0;
              padding-top: 8px;
              margin-top: 24px;
              font-size: 10px;
              color: #64748b;
            }
          }
        `}</style>

        {/* ── 1. EN-TÊTE ACADÉMIQUE OFFICIEL ÉCOLES AL-KAWTHAR & PEI IB ── */}
        <header className="border-b-2 border-slate-900 pb-2.5 mb-2.5 avoid-break">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <img
                src="/logo-alkawtar.png"
                alt="Logo Al-Kawthar"
                className="w-14 h-14 object-contain shrink-0"
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
              <div>
                <h1 className="text-[15px] font-black tracking-tight text-slate-900 uppercase font-sans">
                  {isEn ? 'Al-Kawthar International Schools' : 'Les Écoles Internationales Al-Kawthar'}
                </h1>
                <p className="text-[11px] font-bold text-purple-900 uppercase tracking-wide">
                  {isEn
                    ? 'Middle Years Programme (MYP) · International Baccalaureate (IB)'
                    : "Programme d'Éducation Intermédiaire (PEI) · Baccalauréat International (IB)"}
                </p>
                <div className="flex items-center gap-3 mt-0.5">
                  <span className="text-[11px] text-slate-700 font-bold uppercase tracking-wider">
                    {isDesignSubject(evaluation.subject)
                      ? 'Dossier de Conception — Cycle Progressif A · B · C · D'
                      : isEn
                      ? 'Summative Criterion-Referenced Assessment'
                      : 'Épreuve Sommative Critériée'}
                  </span>
                  {!isDesignSubject(evaluation.subject) && (
                    <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 flex items-center gap-1">
                      <Clock size={11} /> {isEn ? `Duration: ${duration} minutes` : `Durée : ${duration} minutes`}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Notes séparées par critère si copie corrigée (sans somme cumulée) */}
            {isCorrectedCopy ? (
              <div className="border-2 border-purple-800 bg-purple-50 rounded-lg px-3 py-1.5 text-center min-w-[125px] shrink-0">
                <span className="block text-[9px] font-bold text-purple-800 uppercase tracking-wider mb-1">
                  {isEn ? 'MYP Criteria Marks' : 'Notes par Critère'}
                </span>
                <div className="flex flex-wrap items-center justify-center gap-1">
                  {(evaluation.assessments || []).map(a => {
                    const sc = submission?.criteriaScores?.[a.criterion];
                    return (
                      <span
                        key={a.criterion}
                        className="inline-block px-1.5 py-0.5 bg-white border border-purple-300 rounded text-[11px] font-black text-purple-950"
                      >
                        {a.criterion} : {sc !== undefined ? `${sc}/${a.maxPoints || 8}` : '—'}
                      </span>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="border border-slate-300 bg-slate-50 rounded-lg px-3.5 py-1.5 text-center min-w-[105px] shrink-0">
                <span className="block text-[9px] font-bold text-slate-500 uppercase">
                  {isEn ? 'MYP Scale' : 'Barème PEI'}
                </span>
                <span className="text-lg font-black text-slate-800 leading-tight">/ 8</span>
                <span className="block text-[9px] text-slate-500">
                  {isEn ? 'Per criterion' : 'Par critère'}
                </span>
              </div>
            )}
          </div>

          {/* Cartouche d'identification élève & examen */}
          <div className="mt-2.5 border border-slate-400 text-[11px] divide-y divide-slate-300">
            <div className="grid grid-cols-4 divide-x divide-slate-300 bg-slate-50/70">
              <div className="p-1.5">
                <span className="text-[9px] font-bold text-slate-500 uppercase block">
                  {isEn ? 'Subject' : 'Matière'}
                </span>
                <span className="font-bold text-slate-900">{evaluation.subject}</span>
              </div>
              <div className="p-1.5">
                <span className="text-[9px] font-bold text-slate-500 uppercase block">
                  {isEn ? 'Grade / Level' : 'Classe / Niveau'}
                </span>
                <span className="font-bold text-slate-900">{evaluation.grade}</span>
              </div>
              <div className="p-1.5">
                <span className="text-[9px] font-bold text-slate-500 uppercase block">
                  {isEn ? 'Teacher' : 'Enseignant(e)'}
                </span>
                <span className="font-medium text-slate-800">{evaluation.teacherName || '—'}</span>
              </div>
              <div className="p-1.5">
                <span className="text-[9px] font-bold text-slate-500 uppercase block">
                  {isEn ? 'Date' : 'Date'}
                </span>
                <span className="font-medium text-slate-800">{examDateFormatted}</span>
              </div>
            </div>

            <div className="grid grid-cols-4 divide-x divide-slate-300">
              <div className="p-1.5 col-span-2">
                <span className="text-[9px] font-bold text-slate-500 uppercase block">
                  {isEn ? 'Student Full Name' : "Nom & Prénom de l'élève"}
                </span>
                <span className="font-bold text-sm text-slate-900">
                  {submission?.studentName || studentNameInput || '________________________________________'}
                </span>
              </div>
              <div className="p-1.5">
                <span className="text-[9px] font-bold text-slate-500 uppercase block">
                  {isEn ? 'Candidate ID' : 'N° Matricule'}
                </span>
                <span className="font-mono font-bold text-slate-900">
                  {submission?.studentNumber || '________________'}
                </span>
              </div>
              <div className="p-1.5">
                <span className="text-[9px] font-bold text-slate-500 uppercase block">
                  {isEn ? 'Assessment Code' : 'Code Examen'}
                </span>
                <span className="font-mono font-bold text-purple-700">{evaluation.accessCode}</span>
              </div>
            </div>
          </div>
        </header>

        {/* ── 2. CADRE DE RECHERCHE PEI & ÉNONCÉ DE RECHERCHE ── */}
        <section className="mb-3 p-2.5 border border-slate-300 bg-slate-50/50 rounded text-xs avoid-break">
          <div className="flex items-center gap-1.5 mb-1">
            <Award size={14} className="text-purple-700 shrink-0" />
            <span className="font-black text-slate-900 uppercase text-xs">
              {stripHtmlTags(evaluation.title)}
            </span>
          </div>

          {evaluation.statementOfInquiry && (
            <div className="text-slate-800 italic text-[11px] mb-1.5 bg-white p-1.5 rounded border border-slate-200">
              <strong className="not-italic text-purple-900 font-bold uppercase text-[10px] mr-1">
                {isEn ? 'Statement of inquiry:' : 'Énoncé de recherche :'}
              </strong>
              « {stripHtmlTags(evaluation.statementOfInquiry)} »
            </div>
          )}

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-600">
            {evaluation.keyConcept && (
              <span><strong>{isEn ? 'Key concept:' : 'Concept clé :'}</strong> {stripHtmlTags(evaluation.keyConcept)}</span>
            )}
            {evaluation.globalContext && (
              <span><strong>{isEn ? 'Global context:' : 'Contexte mondial :'}</strong> {stripHtmlTags(evaluation.globalContext)}</span>
            )}
            {evaluation.relatedConcepts && evaluation.relatedConcepts.length > 0 && (
              <span><strong>{isEn ? 'Related concepts:' : 'Concepts connexes :'}</strong> {evaluation.relatedConcepts.map(c => stripHtmlTags(c)).join(', ')}</span>
            )}
          </div>
        </section>

        {/* ── 3. TABLEAU SYNTHÉTIQUE DES CRITÈRES ÉVALUÉS ── */}
        <section className="mb-3.5 avoid-break">
          <table className="w-full text-[10px] border-collapse border border-slate-300" style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
            <thead>
              <tr className="bg-slate-100 text-slate-700 uppercase" style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
                <th className="border border-slate-300 px-2 py-1 text-center w-16">
                  {isEn ? 'Criterion' : 'Critère'}
                </th>
                <th className="border border-slate-300 px-2 py-1 text-left">
                  {isEn ? 'Skill / Criterion Title' : 'Intitulé de la compétence'}
                </th>
                <th className="border border-slate-300 px-2 py-1 text-left">
                  {isEn ? 'Assessed Specific Strands' : 'Aspects spécifiques évalués'}
                </th>
                <th className="border border-slate-300 px-2 py-1 text-center w-16">
                  {isEn ? 'Scale' : 'Barème'}
                </th>
                {isCorrectedCopy && (
                  <th className="border border-slate-300 px-2 py-1 text-center w-20 bg-purple-100 text-purple-900 font-bold">
                    {isEn ? 'Mark' : 'Note'}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {evaluation.assessments.map(a => {
                const color = CRITERION_COLORS[a.criterion] || CRITERION_COLORS.A;
                const score = submission?.criteriaScores?.[a.criterion];
                return (
                  <tr key={a.criterion} style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
                    <td className="border border-slate-300 px-2 py-1 text-center font-black" style={{ color: color.badge }}>
                      {isEn ? `Criterion ${a.criterion}` : `Critère ${a.criterion}`}
                    </td>
                    <td className="border border-slate-300 px-2 py-1 font-bold text-slate-800">
                      {stripHtmlTags(a.criterionName)}
                    </td>
                    <td className="border border-slate-300 px-2 py-1 text-slate-600 text-[9.5px]">
                      {(a.strands || []).map(s => stripHtmlTags(s)).join(' ; ')}
                    </td>
                    <td className="border border-slate-300 px-2 py-1 text-center font-semibold text-slate-700">
                      0 - {a.maxPoints || 8}
                    </td>
                    {isCorrectedCopy && (
                      <td className="border border-slate-300 px-2 py-1 text-center font-black text-purple-900 bg-purple-50 text-[11px]">
                        {score !== undefined ? `${score} / ${a.maxPoints || 8}` : '—'}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        {/* ── 4. TÂCHES D'ÉVALUATION ET QUESTIONS (SANS DUPLICATION, STYLE EXAMEN PRO) ── */}
        <main className="space-y-4">
          {evaluation.assessments.map((crit, cIdx) => {
            return (
              <div key={crit.criterion} className="space-y-3">
                {/* Bandeau d'intitulé de Critère */}
                <div
                  className="py-1 px-2.5 bg-slate-800 text-white font-bold text-xs uppercase tracking-wide flex items-center justify-between rounded-xs avoid-break"
                >
                  <span>{isEn ? `Criterion ${crit.criterion}: ${stripHtmlTags(crit.criterionName)}` : `Critère ${crit.criterion} : ${stripHtmlTags(crit.criterionName)}`}</span>
                  <span className="text-[10px] text-slate-300 font-normal">
                    {isEn ? `Achievement scale: 1 - ${crit.maxPoints || 8} points` : `Barème de réalisation : 1 - ${crit.maxPoints || 8}`}
                  </span>
                </div>

                {/* Rubrique descriptive Niveau | Descripteur de réalisation (avec surlignage du niveau atteint si corrigé) */}
                {(() => {
                  const effectiveRubricRows = getEffectiveRubricRowsForCriterion(crit, evaluation.subject, evaluation.grade);
                  const critScoreVal = submission?.criteriaScores?.[crit.criterion];
                  const hasCritScore = isCorrectedCopy && critScoreVal !== undefined && critScoreVal !== null && !Number.isNaN(Number(critScoreVal));
                  return effectiveRubricRows.length > 0 ? (
                    <div className="avoid-break overflow-x-auto" style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
                      <table className="w-full text-[9.5px] border-collapse border border-slate-200" style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
                        <thead>
                          <tr className="bg-slate-50 text-slate-600" style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
                            <th className="border border-slate-200 px-2 py-0.5 text-center w-16">
                              {isEn ? 'Level' : 'Niveau'}
                            </th>
                            <th className="border border-slate-200 px-2 py-0.5 text-left">
                              {isEn ? 'Achievement Descriptor' : 'Descripteur de réalisation'}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {effectiveRubricRows.map((r, ri) => {
                            const [bMin, bMax] = parseRubricBandRange(r.level);
                            const isAchievedRow = hasCritScore && Number(critScoreVal) >= bMin && Number(critScoreVal) <= bMax;
                            return (
                              <tr
                                key={ri}
                                className={isAchievedRow ? 'bg-purple-50 font-semibold' : ''}
                                style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
                              >
                                <td className={`border border-slate-200 px-2 py-0.5 text-center font-bold ${isAchievedRow ? 'text-purple-900 bg-purple-100/80' : 'text-slate-700'}`}>
                                  <div>{stripHtmlTags(r.level)}</div>
                                  {isAchievedRow && (
                                    <div className="text-[8.5px] font-black text-purple-900 mt-0.5">
                                      ✓ {critScoreVal}/8
                                    </div>
                                  )}
                                </td>
                                <td className={`border border-slate-200 px-2 py-0.5 ${isAchievedRow ? 'text-purple-950' : 'text-slate-600'}`}>
                                  {stripHtmlTags(r.descriptor)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : null;
                })()}

                {/* Exercices / Tâches du critère */}
                {(crit.exercises || []).map((ex, exIdx) => {
                  const flatOffset = (evaluation.assessments || [])
                    .slice(0, cIdx)
                    .reduce((acc, prevC) => acc + (prevC.exercises?.length || 0), 0) + exIdx;
                  const studentAns = resolveStudentAnswerForExercise(
                    submission,
                    crit.criterion,
                    exIdx,
                    ex.title,
                    flatOffset
                  );
                  const fullMainResponse = resolveMainExerciseResponseText(studentAns, ex);

                  // Décomposition propre du stimulus et des sous-questions sans duplication
                  const { stimulusText, subQuestions } = parseExerciseContent(ex, crit.criterion, crit.strands);
                  const hasSubQuestions = subQuestions.length > 0;
                  const strandInfo = getQuestionStrandLabel(crit.criterion, crit.strands, ex, exIdx, isEn);

                  const subQuestionsText = (ex.subQuestions || [])
                    .map(sq => stripHtmlTags(sq.content || ''))
                    .join(' ');
                  const isCustomImage = Boolean(
                    ex.imageUrl &&
                    (ex.imageUrl.includes('drive.google.com') ||
                     ex.imageUrl.includes('googleusercontent.com') ||
                     ex.imageUrl.startsWith('data:image/') ||
                     ex.imageUrl.startsWith('/api/image-proxy'))
                  );
                  const sanitizedVisual = isCustomImage
                    ? { imageUrl: ex.imageUrl, imageCaption: ex.imageCaption }
                    : sanitizeExerciseVisualsForDisplay({
                        subject: evaluation.subject || '',
                        unitTitle: evaluation.unitTitle || evaluation.title || '',
                        exerciseTitle: ex.title || '',
                        exerciseContent: ex.content || '',
                        subQuestionsText,
                        imageUrl: ex.imageUrl,
                        imageCaption: ex.imageCaption,
                      });

                  // Pré-calculer les réponses par sous-question pour savoir si la réponse globale doit aussi être affichée
                  const resolvedSubList = hasSubQuestions
                    ? subQuestions.map((sub, sIdx) => resolveSubQuestionResponse(studentAns, sub, sIdx, subQuestions.length))
                    : [];
                  const anySubAnswered = resolvedSubList.some(r => Boolean(r.response || r.drawingDataUrl));

                  return (
                    <div
                      key={exIdx}
                      className="border border-slate-300 rounded p-3 text-xs bg-white space-y-2.5"
                    >
                      {/* Entête de tâche */}
                      <div className="flex items-center justify-between border-b border-slate-200 pb-1.5 avoid-break">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 bg-slate-700 text-white font-bold text-[10px] rounded-xs uppercase">
                            {isEn ? `Task ${exIdx + 1}` : `Tâche ${exIdx + 1}`}
                          </span>
                          <span className="font-bold text-slate-900 text-xs">{stripHtmlTags(ex.title)}</span>
                          {ex.difficulty && EXERCISE_DIFFICULTY_META[ex.difficulty] && (
                            <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${EXERCISE_DIFFICULTY_META[ex.difficulty].badgeClass}`}>
                              {isEn ? EXERCISE_DIFFICULTY_META[ex.difficulty].labelEn : EXERCISE_DIFFICULTY_META[ex.difficulty].label} ({EXERCISE_DIFFICULTY_META[ex.difficulty].ibLevels})
                            </span>
                          )}
                        </div>

                        {/* Note & Bande de niveau de la tâche si corrigé */}
                        {isCorrectedCopy && studentAns?.score !== undefined && studentAns.score !== null && (
                          <span className="text-[11px] font-black text-purple-900 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded">
                            {isEn
                              ? `Level ${studentAns.score} / ${crit.maxPoints || 8} (${studentAns.levelBand || scoreToRubricBand(studentAns.score)})`
                              : `Niveau ${studentAns.score} / ${crit.maxPoints || 8} (${studentAns.levelBand || scoreToRubricBand(studentAns.score)})`}
                          </span>
                        )}
                      </div>

                      {/* Descripteur de réalisation correspondant à cette question si copie corrigée */}
                      {isCorrectedCopy && studentAns?.score !== undefined && studentAns.score !== null && (() => {
                        const qRubricRows = getEffectiveRubricRowsForCriterion(crit, evaluation.subject, evaluation.grade);
                        const qMatched = findRubricRowForScore(qRubricRows, Number(studentAns.score), isEn);
                        const descText = studentAns.matchedDescriptor || qMatched.descriptor;
                        return descText ? (
                          <div className="px-2.5 py-1.5 bg-indigo-50/70 border border-indigo-200 rounded text-[10px] text-indigo-950 avoid-break">
                            <span className="font-black uppercase text-[9px] text-indigo-800 mr-1.5">
                              {isEn
                                ? `Matched Descriptor (Level ${studentAns.levelBand || qMatched.levelBand}):`
                                : `Descripteur atteint (Niveau ${studentAns.levelBand || qMatched.levelBand}) :`}
                            </span>
                            <span>{descText}</span>
                          </div>
                        ) : null;
                      })()}

                      {/* Document ou Texte de référence généré / attaché par l'enseignant */}
                      {ex.documentContent && (
                        <div className="my-2 p-2.5 bg-amber-50/70 border-l-4 border-amber-600 text-slate-800 text-[11px] leading-relaxed rounded-r avoid-break">
                          <div className="font-black uppercase text-[9.5px] text-amber-900 tracking-wider flex items-center gap-1.5 mb-1">
                            <span>📚</span>
                            <span>{stripHtmlTags(ex.documentTitle || (isEn ? 'Reference Document' : 'Document de référence'))}</span>
                          </div>
                          <div className="font-serif text-slate-800 leading-relaxed text-[11px]">
                            <CleanFormattedText text={ex.documentContent} />
                          </div>
                        </div>
                      )}

                      {/* Illustration / Courbe / Figure / Schéma / Œuvre d'Art strictement liée à l'exercice */}
                      {sanitizedVisual.imageUrl && (
                        <PrintSafeImage
                          imageUrl={sanitizedVisual.imageUrl}
                          imageCaption={sanitizedVisual.imageCaption}
                          isEn={isEn}
                        />
                      )}

                      {/* Mention Audio / Vidéo si présente */}
                      {(ex.audioUrl || ex.videoUrl) && (
                        <div className="flex flex-wrap gap-2 my-1.5 text-[10px] text-indigo-900 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded avoid-break">
                          {ex.audioUrl && (
                            <span className="font-bold">🎧 Support Audio : {ex.audioCaption || 'Fichier audio joint sur le portail numérique'}</span>
                          )}
                          {ex.videoUrl && (
                            <span className="font-bold">🎬 Support Vidéo : {ex.videoCaption || 'Vidéo jointe sur le portail numérique'}</span>
                          )}
                        </div>
                      )}

                      {/* TEXTE SUPPORT / STIMULUS (SANS BALISES HTML RÉSIDUELLES) */}
                      {stimulusText && (
                        <div className="my-2 p-2.5 bg-purple-50/50 border-l-4 border-purple-700 text-slate-800 text-[11px] leading-relaxed rounded-r avoid-break">
                          <div className="font-black uppercase text-[9.5px] text-purple-900 tracking-wider flex items-center gap-1.5 mb-1 not-italic">
                            <span>📄</span>
                            <span>{isEn ? 'Document / Context Stimulus :' : 'Mise en situation & Consigne :'}</span>
                          </div>
                          <div className="font-sans text-slate-800 leading-relaxed text-[11px]">
                            <CleanFormattedText text={stimulusText} />
                          </div>
                        </div>
                      )}

                      {/* CAS 1 : SOUS-QUESTIONS */}
                      {hasSubQuestions ? (
                        <div className="space-y-3 pt-1">
                          {subQuestions.map((sub, sIdx) => {
                            const subStrand = getSubQuestionStrandLabel(crit.criterion, crit.strands, sub, sIdx, isEn);
                            const subId = sub.id || `sub_${sIdx + 1}`;
                            const resolvedSub = resolvedSubList[sIdx] || { response: '' };
                            const subResponseText = resolvedSub.response;
                            const subDrawing = resolvedSub.drawingDataUrl;

                            return (
                              <div
                                key={subId}
                                className="border-t border-slate-200 pt-2 space-y-1.5 avoid-break"
                                style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
                              >
                                <div className="flex items-baseline gap-2">
                                  <span className="font-bold text-xs text-purple-950 bg-purple-100 px-1.5 py-0.5 rounded flex-shrink-0">
                                    {sub.label}
                                  </span>
                                  <div className="font-bold text-slate-900 text-xs sm:text-[13px] leading-snug">
                                    {sub.type === 'fill_blanks' ? (
                                      <div
                                        className="leading-8"
                                        dangerouslySetInnerHTML={{
                                          __html: formatFillBlanksHtmlWithRedDots(formatProfessionalHtml(sub.content || '')),
                                        }}
                                      />
                                    ) : (
                                      <CleanFormattedText text={sub.content} />
                                    )}
                                  </div>
                                </div>

                                {/* 🔴 SOUS-ASPECT EN ROUGE BIEN MIS EN VALEUR */}
                                <div className="text-red-700 font-bold text-[10px] flex items-center gap-1.5 bg-red-50/80 px-2 py-0.5 rounded border border-red-200 w-fit">
                                  <span>● {subStrand.fullText}</span>
                                </div>

                                {/* QCM (4 choix garantis) */}
                                {sub.type === 'multiple_choice' && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                                    {ensureFourQcmOptions(sub.options, ex.options, isEn).map((opt, oIdx) => {
                                      const cleanOpt = stripHtmlTags(opt);
                                      const isChosen = subResponseText === cleanOpt || subResponseText === opt;
                                      const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
                                      return (
                                        <div key={oIdx} className="flex items-center gap-2 text-xs">
                                          <span className={`w-4 h-4 rounded border flex items-center justify-center font-bold text-[9px] flex-shrink-0 ${
                                            isChosen ? 'bg-purple-700 text-white border-purple-700' : 'border-slate-400 bg-white text-slate-700'
                                          }`}>
                                            {isChosen ? '✓' : letters[oIdx] || oIdx + 1}
                                          </span>
                                          <span className={isChosen ? 'font-bold text-purple-950' : 'text-slate-700'}>{cleanOpt}</span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}

                                {/* Vrai / Faux (feuille vierge : cases + espace de justification) */}
                                {sub.type === 'true_false' && !isCorrectedCopy && (
                                  <div className="mt-1.5 p-2.5 border border-purple-200 rounded bg-purple-50/20 space-y-2 avoid-break">
                                    <div className="flex items-center gap-6 text-xs font-bold text-slate-800">
                                      <span className="flex items-center gap-1.5">
                                        <span className="w-4 h-4 inline-block border border-slate-500 rounded-xs bg-white"></span>
                                        {isEn ? 'True' : 'Vrai'}
                                      </span>
                                      <span className="flex items-center gap-1.5">
                                        <span className="w-4 h-4 inline-block border border-slate-500 rounded-xs bg-white"></span>
                                        {isEn ? 'False' : 'Faux'}
                                      </span>
                                    </div>
                                    <div className="space-y-1">
                                      <div className="text-[9.5px] font-bold text-slate-600">
                                        {isEn ? 'Justification (if needed):' : 'Justification (si nécessaire) :'}
                                      </div>
                                      <div className="border-b border-dashed border-slate-400 h-5"></div>
                                      <div className="border-b border-dashed border-slate-400 h-5"></div>
                                    </div>
                                  </div>
                                )}

                                {/* Légendes (feuille vierge : emplacements espacés et numérotés) */}
                                {(sub.type === 'labeling' || isLabelingExercise(sub)) && !isCorrectedCopy && sub.type !== 'multiple_choice' && (
                                  <div className="mt-1.5 p-3 border border-indigo-200 rounded bg-indigo-50/30 space-y-2 avoid-break">
                                    <div className="text-[9.5px] font-bold text-indigo-900 uppercase">
                                      🏷️ {isEn ? 'Write the labels below:' : 'Espace réservé aux légendes — Écrivez chaque légende ci-dessous :'}
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
                                      {getNormalizedLegendPrompts(sub, isEn).map((lp, lIdx) => (
                                        <div key={lIdx} className="flex items-end gap-2 text-[11px] text-slate-800">
                                          <span className="font-bold whitespace-nowrap">{lIdx + 1}. {lp} :</span>
                                          <span className="flex-1 border-b-2 border-dotted border-slate-500 h-6"></span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {/* Mots donnés à compléter (feuille vierge : étiquettes à placer dans les pointillés rouges) */}
                                {sub.type === 'fill_blanks' && !isCorrectedCopy && (() => {
                                  const bank = getNormalizedWordBank(sub.wordBank || ex.wordBank, sub.content);
                                  return (
                                    <div className="mt-1.5 p-2.5 border border-indigo-200 rounded bg-indigo-50/30 space-y-1.5 avoid-break">
                                      <div className="text-[9.5px] font-bold text-indigo-950 uppercase">
                                        🔤 {isEn ? 'Word labels to place in the text:' : 'Étiquettes de mots à replacer dans le texte :'}
                                      </div>
                                      <div className="flex flex-wrap gap-1.5">
                                        {bank.map((w, wIdx) => (
                                          <span key={wIdx} className="px-2 py-0.5 bg-white border border-indigo-300 rounded text-[10.5px] font-bold text-indigo-950">
                                            {w}
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  );
                                })()}

                                {/* Cadre de dessin / croquis (feuille vierge) */}
                                {sub.type === 'drawing' && !isCorrectedCopy && (
                                  <div className="mt-1.5 p-3 border-2 border-dashed border-teal-400 rounded bg-white h-40 flex items-start justify-between avoid-break">
                                    <span className="text-[9.5px] font-bold text-teal-900 uppercase">
                                      ✏️ {isEn ? 'Design Sketch / Drawing Box' : 'Cadre de dessin / croquis de conception annoté'}
                                    </span>
                                  </div>
                                )}

                                {/* Réponse libre */}
                                {sub.type !== 'multiple_choice' &&
                                  !(sub.type === 'true_false' && !isCorrectedCopy) &&
                                  !((sub.type === 'labeling' || isLabelingExercise(sub)) && !isCorrectedCopy) &&
                                  !(sub.type === 'fill_blanks' && !isCorrectedCopy) &&
                                  !(sub.type === 'drawing' && !isCorrectedCopy) && (
                                  isCorrectedCopy ? (
                                    subResponseText || subDrawing ? (
                                      <div className="mt-1 bg-slate-50 border border-slate-200 rounded p-2 text-xs">
                                        <span className="text-[9.5px] font-bold text-slate-500 uppercase block mb-0.5">
                                          {isEn ? `Student's response (${sub.label}):` : `Réponse de l'élève (${sub.label}) :`}
                                        </span>
                                        {subResponseText && (
                                          <p className="text-slate-900 font-serif text-[11px] whitespace-pre-wrap leading-relaxed">
                                            {subResponseText}
                                          </p>
                                        )}
                                        {subDrawing && (
                                          <div className="mt-2 pt-1 border-t border-slate-200 text-center">
                                            <span className="text-[9.5px] font-bold text-slate-500 block mb-0.5">
                                              {isEn ? 'Drawing / Attached figure:' : 'Tracé / Dessin rattaché :'}
                                            </span>
                                            <img src={subDrawing} alt="Figure élève" className="max-h-36 max-w-full mx-auto border rounded bg-white" />
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <div className="mt-1 px-2.5 py-1 bg-slate-50 border border-dashed border-slate-200 rounded text-[10px] text-slate-400 italic">
                                        {isEn ? 'Not answered by student' : "Non répondu par l'élève"}
                                      </div>
                                    )
                                  ) : (
                                    <div className="mt-1.5 p-2.5 border border-slate-300 rounded bg-slate-50/20 avoid-break">
                                      <div className="text-[9.5px] font-semibold text-slate-400 uppercase mb-1 flex items-center justify-between">
                                        <span>{isEn ? `Answer space for ${sub.label}:` : `Espace réponse pour ${sub.label} :`}</span>
                                        <span className="text-[9px] text-slate-400 font-normal">{isEn ? 'Detailed steps and reasoning' : 'Rédigez vos calculs ou votre réponse'}</span>
                                      </div>
                                      <div className="border-b border-dashed border-slate-300 h-5"></div>
                                      <div className="border-b border-dashed border-slate-300 h-5"></div>
                                      <div className="border-b border-dashed border-slate-300 h-5"></div>
                                    </div>
                                  )
                                )}
                              </div>
                            );
                          })}

                          {/* Si la réponse globale de l'élève existe mais n'était pas répartie par sous-question */}
                          {isCorrectedCopy && !anySubAnswered && (fullMainResponse || studentAns?.drawingDataUrl) && (
                            <div className="mt-2 bg-slate-50 border border-slate-200 rounded p-2 text-xs">
                              <span className="text-[9.5px] font-bold text-slate-500 uppercase block mb-0.5">
                                {isEn ? "Student's written response:" : "Réponse rédigée par l'élève :"}
                              </span>
                              {fullMainResponse && (
                                <p className="text-slate-900 font-serif text-[11px] whitespace-pre-wrap leading-relaxed">
                                  {fullMainResponse}
                                </p>
                              )}
                              {studentAns?.drawingDataUrl && (
                                <div className="mt-2 pt-1 border-t border-slate-200 text-center">
                                  <span className="text-[9.5px] font-bold text-slate-500 block mb-0.5">
                                    {isEn ? "Student's drawing / diagram:" : "Figure / Tracé de l'élève :"}
                                  </span>
                                  <img
                                    src={studentAns.drawingDataUrl}
                                    alt="Figure élève"
                                    className="max-h-44 max-w-full mx-auto border border-slate-300 rounded bg-white"
                                  />
                                </div>
                              )}
                            </div>
                          )}

                          {/* Commentaire enseignant pour la tâche complète */}
                          {isCorrectedCopy && (studentAns?.teacherComment || studentAns?.aiFeedback) && (
                            <div className="mt-2.5 p-2 bg-purple-50 border border-purple-200 rounded text-[10.5px]">
                              <span className="text-[9px] font-bold text-purple-900 block uppercase">
                                {isEn ? "Teacher's comment on this task:" : "Commentaire de l'enseignant pour cette question :"}
                              </span>
                              <p className="text-purple-950 italic">
                                {studentAns.teacherComment || studentAns.aiFeedback}
                              </p>
                            </div>
                          )}
                        </div>
                      ) : (
                        /* CAS 2 : QUESTION UNIQUE (SANS SOUS-QUESTIONS) */
                        <div className="space-y-2 avoid-break" style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
                          {/* Énoncé de la question si pas de sous-questions */}
                          {ex.content && (
                            <div className="text-slate-900 font-medium text-xs sm:text-[13px] leading-relaxed">
                              {ex.type === 'fill_blanks' ? (
                                <div
                                  className="leading-8"
                                  dangerouslySetInnerHTML={{
                                    __html: formatFillBlanksHtmlWithRedDots(formatProfessionalHtml(ex.content || '')),
                                  }}
                                />
                              ) : (
                                <CleanFormattedText text={ex.content} />
                              )}
                            </div>
                          )}

                          {/* 🔴 SOUS-ASPECT EN ROUGE BIEN MIS EN VALEUR */}
                          <div className="text-red-700 font-bold text-[10px] flex items-center gap-1.5 bg-red-50/80 px-2 py-0.5 rounded border border-red-200 w-fit">
                            <span>● {strandInfo.fullText}</span>
                          </div>

                          {/* QCM simple (4 choix garantis) */}
                          {ex.type === 'multiple_choice' && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                              {ensureFourQcmOptions(ex.options, undefined, isEn).map((opt, oIdx) => {
                                const cleanOpt = stripHtmlTags(opt);
                                const isChosen = fullMainResponse === cleanOpt || fullMainResponse === opt || studentAns?.studentResponse === cleanOpt || studentAns?.studentResponse === opt;
                                const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
                                return (
                                  <div key={oIdx} className="flex items-center gap-2 text-xs">
                                    <span className={`w-4 h-4 rounded border flex items-center justify-center font-bold text-[9px] flex-shrink-0 ${
                                      isChosen ? 'bg-purple-700 text-white border-purple-700' : 'border-slate-400 bg-white text-slate-700'
                                    }`}>
                                      {isChosen ? '✓' : letters[oIdx] || oIdx + 1}
                                    </span>
                                    <span className={isChosen ? 'font-bold text-purple-950' : 'text-slate-700'}>{cleanOpt}</span>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Vrai / Faux (feuille vierge : cases + espace de justification) */}
                          {ex.type === 'true_false' && !isCorrectedCopy && (
                            <div className="mt-1.5 p-2.5 border border-purple-200 rounded bg-purple-50/20 space-y-2 avoid-break">
                              <div className="flex items-center gap-6 text-xs font-bold text-slate-800">
                                <span className="flex items-center gap-1.5">
                                  <span className="w-4 h-4 inline-block border border-slate-500 rounded-xs bg-white"></span>
                                  {isEn ? 'True' : 'Vrai'}
                                </span>
                                <span className="flex items-center gap-1.5">
                                  <span className="w-4 h-4 inline-block border border-slate-500 rounded-xs bg-white"></span>
                                  {isEn ? 'False' : 'Faux'}
                                </span>
                              </div>
                              <div className="space-y-1">
                                <div className="text-[9.5px] font-bold text-slate-600">
                                  {isEn ? 'Justification (if needed):' : 'Justification (si nécessaire) :'}
                                </div>
                                <div className="border-b border-dashed border-slate-400 h-5"></div>
                                <div className="border-b border-dashed border-slate-400 h-5"></div>
                              </div>
                            </div>
                          )}

                          {/* Exercice de légendes (feuille vierge : emplacements espacés et numérotés) */}
                          {(ex.type === 'labeling' || isLabelingExercise(ex)) && !isCorrectedCopy && ex.type !== 'multiple_choice' && (
                            <div className="mt-1.5 p-3 border border-indigo-200 rounded bg-indigo-50/30 space-y-2 avoid-break">
                              <div className="text-[9.5px] font-bold text-indigo-900 uppercase">
                                🏷️ {isEn ? 'Write the diagram labels below:' : 'Espace réservé aux légendes — Écrivez chaque légende ci-dessous :'}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
                                {getNormalizedLegendPrompts(ex, isEn).map((lp, lIdx) => (
                                  <div key={lIdx} className="flex items-end gap-2 text-[11px] text-slate-800">
                                    <span className="font-bold whitespace-nowrap">{lIdx + 1}. {lp} :</span>
                                    <span className="flex-1 border-b-2 border-dotted border-slate-500 h-6"></span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Mots donnés à compléter (feuille vierge : étiquettes à placer dans les pointillés rouges) */}
                          {ex.type === 'fill_blanks' && !isCorrectedCopy && (() => {
                            const bank = getNormalizedWordBank(ex.wordBank, ex.content);
                            return (
                              <div className="mt-1.5 p-2.5 border border-indigo-200 rounded bg-indigo-50/30 space-y-1.5 avoid-break">
                                <div className="text-[9.5px] font-bold text-indigo-950 uppercase">
                                  🔤 {isEn ? 'Word labels to place in the text:' : 'Étiquettes de mots à replacer dans le texte :'}
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {bank.map((w, wIdx) => (
                                    <span key={wIdx} className="px-2 py-0.5 bg-white border border-indigo-300 rounded text-[10.5px] font-bold text-indigo-950">
                                      {w}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}

                          {/* Cadre de dessin / croquis de conception (feuille vierge) */}
                          {ex.type === 'drawing' && !isCorrectedCopy && (
                            <div className="mt-1.5 p-3 border-2 border-dashed border-teal-400 rounded bg-white h-48 flex items-start justify-between avoid-break">
                              <span className="text-[9.5px] font-bold text-teal-900 uppercase">
                                ✏️ {isEn ? 'Design Sketch / Drawing Area' : 'Cadre réservé au dessin / croquis de conception annoté'}
                              </span>
                            </div>
                          )}

                          {/* Réponse libre */}
                          {ex.type !== 'multiple_choice' &&
                            !(ex.type === 'true_false' && !isCorrectedCopy) &&
                            !((ex.type === 'labeling' || isLabelingExercise(ex)) && !isCorrectedCopy) &&
                            !(ex.type === 'fill_blanks' && !isCorrectedCopy) &&
                            !(ex.type === 'drawing' && !isCorrectedCopy) && (
                            isCorrectedCopy ? (
                              fullMainResponse || studentAns?.drawingDataUrl ? (
                                <div className="mt-1.5 bg-slate-50 border border-slate-200 rounded p-2 text-xs">
                                  <span className="text-[9.5px] font-bold text-slate-500 uppercase block mb-0.5">
                                    {isEn ? "Student's written response:" : "Réponse rédigée par l'élève :"}
                                  </span>
                                  {fullMainResponse && (
                                    <p className="text-slate-900 font-serif text-[11px] whitespace-pre-wrap leading-relaxed">
                                      {fullMainResponse}
                                    </p>
                                  )}

                                  {studentAns?.drawingDataUrl && (
                                    <div className="mt-2 pt-1 border-t border-slate-200 text-center">
                                      <span className="text-[9.5px] font-bold text-slate-500 block mb-0.5">
                                        {isEn ? "Student's drawing / diagram:" : "Figure / Tracé de l'élève :"}
                                      </span>
                                      <img
                                        src={studentAns.drawingDataUrl}
                                        alt="Figure élève"
                                        className="max-h-44 max-w-full mx-auto border border-slate-300 rounded bg-white"
                                      />
                                    </div>
                                  )}

                                  {/* Commentaire enseignant */}
                                  {(studentAns?.teacherComment || studentAns?.aiFeedback) && (
                                    <div className="mt-2 p-1.5 bg-purple-50 border border-purple-200 rounded text-[10.5px]">
                                      <span className="text-[9px] font-bold text-purple-900 block uppercase">
                                        {isEn ? "Teacher's comment:" : "Commentaire de l'enseignant :"}
                                      </span>
                                      <p className="text-purple-950 italic">
                                        {studentAns.teacherComment || studentAns.aiFeedback}
                                      </p>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div className="space-y-1.5">
                                  <div className="mt-1 px-2.5 py-1 bg-slate-50 border border-dashed border-slate-200 rounded text-[10px] text-slate-400 italic">
                                    {isEn ? 'Not answered by student' : "Non répondu par l'élève"}
                                  </div>
                                  {(studentAns?.teacherComment || studentAns?.aiFeedback) && (
                                    <div className="p-1.5 bg-purple-50 border border-purple-200 rounded text-[10.5px]">
                                      <span className="text-[9px] font-bold text-purple-900 block uppercase">
                                        {isEn ? "Teacher's comment:" : "Commentaire de l'enseignant :"}
                                      </span>
                                      <p className="text-purple-950 italic">
                                        {studentAns.teacherComment || studentAns.aiFeedback}
                                      </p>
                                    </div>
                                  )}
                                </div>
                              )
                            ) : (
                              <div className="mt-2 p-2.5 border border-slate-300 rounded bg-slate-50/20 avoid-break">
                                <div className="text-[9.5px] font-semibold text-slate-400 uppercase mb-1 flex items-center justify-between">
                                  <span>{isEn ? 'Reserved zone for student written response:' : 'Zone réservée pour la réponse rédigée de l\'élève :'}</span>
                                  <span className="text-[9px] text-slate-400 font-normal">{isEn ? 'Detailed steps and reasoning' : 'Rédigez vos calculs ou votre réponse'}</span>
                                </div>
                                <div className="border-b border-dashed border-slate-300 h-5"></div>
                                <div className="border-b border-dashed border-slate-300 h-5"></div>
                                <div className="border-b border-dashed border-slate-300 h-5"></div>
                                <div className="border-b border-dashed border-slate-300 h-5"></div>
                              </div>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </main>

        {/* Travaux Design importés (images / vidéos / liens Drive) */}
        {submission?.designAttachments && submission.designAttachments.length > 0 && (
          <section className="mt-4 p-3 border border-teal-300 bg-teal-50/40 rounded avoid-break space-y-2">
            <h4 className="text-[11px] font-black text-teal-900 uppercase">
              📁 Travaux Design joints par l'élève ({submission.designAttachments.length})
            </h4>
            <div className="grid grid-cols-2 gap-2">
              {submission.designAttachments.map(att => (
                <div key={att.id} className="bg-white border border-slate-200 rounded p-2 text-[10px] space-y-1">
                  <div className="font-bold text-slate-900">
                    {att.fileType === 'image' ? '🖼️' : att.fileType === 'video' ? '🎬' : '☁️'} {att.name}
                  </div>
                  {att.fileType === 'image' && (att.dataUrl || att.url) && (
                    <img
                      src={att.dataUrl || convertGoogleDriveUrl(att.url || '')}
                      alt={att.name}
                      className="max-h-36 max-w-full mx-auto object-contain rounded border border-slate-100"
                    />
                  )}
                  {att.url && (
                    <div className="text-[9px] text-blue-700 break-all">{att.url}</div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ── 5. BILAN DE L'ÉVALUATION ET SIGNATURES OFFICIELLES ── */}
        <footer className="mt-6 pt-3 border-t-2 border-slate-900 avoid-break text-xs space-y-2.5">
          {isCorrectedCopy && submission?.overallFeedback && (
            <div className="bg-purple-50/80 border border-purple-200 rounded p-2.5">
              <span className="text-[10px] font-bold text-purple-900 block uppercase mb-0.5">
                {isEn ? "💬 Teacher's General Feedback:" : "💬 Appréciation globale de l'enseignant :"}
              </span>
              <p className="text-slate-800 italic leading-relaxed text-[11px]">
                "{submission.overallFeedback}"
              </p>
            </div>
          )}

          {/* Grille de signature officielle */}
          <div className="grid grid-cols-3 gap-3 pt-1">
            <div className="border border-slate-400 rounded p-2 h-20 bg-slate-50/40">
              <span className="text-[9.5px] font-bold text-slate-700 block uppercase">
                {isEn ? "Teacher's Signature" : "Signature de l'enseignant(e)"}
              </span>
              <div className="mt-6 text-[8.5px] text-slate-400 italic">
                {isEn ? 'Date and signature' : 'Date et signature'}
              </div>
            </div>
            <div className="border border-slate-400 rounded p-2 h-20 bg-slate-50/40">
              <span className="text-[9.5px] font-bold text-slate-700 block uppercase">
                {isEn ? 'IB MYP Coordinator / School Leadership' : 'Visa Direction / Coordonnateur PEI'}
              </span>
              <div className="mt-6 text-[8.5px] text-slate-400 italic">
                {isEn ? 'Signature and stamp' : 'Signature et cachet'}
              </div>
            </div>
            <div className="border border-slate-400 rounded p-2 h-20 bg-slate-50/40">
              <span className="text-[9.5px] font-bold text-slate-700 block uppercase">
                {isEn ? "Parents' Signature" : 'Signature des parents'}
              </span>
              <div className="mt-6 text-[8.5px] text-slate-400 italic">
                {isEn ? 'Seen and acknowledged' : 'Vu et pris connaissance'}
              </div>
            </div>
          </div>

          <div className="text-center text-[9.5px] text-slate-500 pt-1 border-t border-slate-200">
            {isEn
              ? 'Official Assessment Document · Al-Kawthar International Schools · IB MYP'
              : "Document officiel d'évaluation · Les Écoles Internationales Al-Kawthar · Système PEI IB"}
          </div>
        </footer>

        {/* ── 6. PIED DE PAGE (DATE & NUMÉRO DE PAGE) ── */}
        <div className="print-footer-fixed">
          <div>
            <span>{isEn ? 'Al-Kawthar Schools · IB MYP' : 'Écoles Al-Kawthar · PEI IB'}</span>
            <span className="mx-1.5 text-slate-300">|</span>
            <span>{isEn ? 'Date: ' : 'Date : '}{examDateFormatted}</span>
          </div>
          <div className="font-semibold text-slate-700">
            {evaluation.title} ({isEn ? 'Code' : 'Code'} : {evaluation.accessCode})
          </div>
          <div>
            <span>{isEn ? 'Page ' : 'Page '}</span>
            <span className="print-page-num font-bold">1</span>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};

export default EvaluationPrintView;
