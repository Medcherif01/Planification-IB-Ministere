import React, { useState, useEffect, useRef } from 'react';
import {
  Award, CheckCircle, Clock, FileText, LogOut, Printer, Send, ShieldCheck, User, AlertCircle,
  ChevronRight, Save, Image as ImageIcon, Check, Lock, AlertTriangle, Palette, Compass, Ruler,
  Square, Circle, Triangle, Edit3, Calculator, Layers, List, Keyboard, X, Loader2
} from 'lucide-react';
import { OnlineEvaluation, StudentSubmission, StudentAnswer, AssessmentExercise, AssessmentSubQuestion, DesignStudentAttachment } from '../types';
import { fetchAllStudents, normalizeMatricule, normalizeGradeLabel, convertGoogleDriveUrl, extractGoogleDriveId } from '../services/studentRosterService';
import EvaluationPrintView from './EvaluationPrintView';
import GeometricDrawingModal from './GeometricDrawingModal';
import { ScientificCalculatorModal, MathSymbolsAndBracketsToolbar } from './ScientificCalculatorAndMathBar';
import { isEnglishSubject } from '../services/criterialQuestionGeneratorService';
import VirtualTabletKeyboard from './VirtualTabletKeyboard';
import RichExerciseContent, { InlineMathText } from './RichExerciseContent';
import InteractiveExerciseWidgets from './InteractiveExerciseWidgets';
import DesignWorkUploader from './DesignWorkUploader';
import {
  resolveArtworkOrImage,
  findMatchingArtwork,
  generateDynamicMuseumArtCard,
  getSafeArtworkImageUrl,
  isMuseumPlaceholderSvg,
} from '../services/artworkService';
import { sanitizeExerciseVisualsForDisplay, stripHtmlTags } from '../services/educationalDiagramService';
import {
  getEvaluationByAccessCode,
  getStudentSubmission,
  getLocalSubmissions,
  submitStudentEvaluationGuaranteed,
  autoSaveStudentProgress,
  sendBeaconAutoSave,
  markStudentAccessUsed,
  flushPendingSubmissions,
  resolveMainExerciseResponseText,
  isDesignSubject,
  getEvaluationDisplayTypeLabel,
  getEffectiveRubricRowsForCriterion,
  findRubricRowForScore,
  scoreToRubricBand,
} from '../services/onlineEvaluationService';
import {
  ensureFourQcmOptions,
  isLabelingExercise,
  getNormalizedLegendPrompts,
  parseLegendAnswerMap,
  serializeLegendAnswerMap,
  getNormalizedWordBank,
  countFillBlanksSlots,
  parseFillBlanksAnswerMap,
  serializeFillBlanksAnswerMap,
  EXERCISE_DIFFICULTY_META,
} from '../services/evaluationAiOptimizerService';

interface StudentEvaluationPortalProps {
  initialAccessCode?: string;
  onExit: () => void;
}

const CRITERION_COLORS: Record<string, { bg: string; border: string; text: string; badge: string; light: string }> = {
  A: { bg: 'bg-blue-50',    border: 'border-blue-300',   text: 'text-blue-800',    badge: 'bg-blue-600',    light: 'bg-blue-100' },
  B: { bg: 'bg-emerald-50', border: 'border-emerald-300', text: 'text-emerald-800', badge: 'bg-emerald-600', light: 'bg-emerald-100' },
  C: { bg: 'bg-amber-50',   border: 'border-amber-300',  text: 'text-amber-800',   badge: 'bg-amber-600',   light: 'bg-amber-100' },
  D: { bg: 'bg-rose-50',    border: 'border-rose-300',   text: 'text-rose-800',    badge: 'bg-rose-600',    light: 'bg-rose-100' },
};

const DocumentZoomModal: React.FC<{
  src: string;
  caption?: string;
  onClose: () => void;
}> = ({ src, caption, onClose }) => {
  const [zoom, setZoom] = useState(100);
  const [filterMode, setFilterMode] = useState<'normal' | 'contrast' | 'sharpen' | 'invert'>('normal');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const filterStyle =
    filterMode === 'contrast'
      ? 'contrast-150 brightness-105'
      : filterMode === 'sharpen'
      ? 'contrast-125 saturate-125 brightness-100 drop-shadow-md'
      : filterMode === 'invert'
      ? 'invert'
      : '';

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-md flex flex-col select-text"
      role="dialog"
      aria-modal="true"
    >
      {/* Header controls */}
      <div className="bg-slate-900 border-b border-slate-800 p-3 flex items-center justify-between gap-3 text-white flex-wrap z-10">
        <div className="flex items-center gap-2">
          <span className="text-base">🔍</span>
          <span className="font-bold text-xs sm:text-sm">Inspection Haute Résolution du Document / Photo</span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Zoom controls */}
          <div className="flex items-center bg-slate-800 border border-slate-700 rounded-xl p-1 gap-1">
            <button
              type="button"
              onClick={() => setZoom(z => Math.max(50, z - 25))}
              className="px-2.5 py-1 hover:bg-slate-700 rounded-lg text-xs font-bold"
              title="Réduire"
            >
              -
            </button>
            <span className="px-2 font-mono text-xs font-bold text-purple-300 min-w-[50px] text-center">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => setZoom(z => Math.min(400, z + 25))}
              className="px-2.5 py-1 hover:bg-slate-700 rounded-lg text-xs font-bold"
              title="Agrandir"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => setZoom(100)}
              className="px-2 py-1 bg-slate-700 hover:bg-slate-600 rounded-lg text-[11px] font-bold"
            >
              100%
            </button>
            <button
              type="button"
              onClick={() => setZoom(200)}
              className="px-2 py-1 bg-slate-700 hover:bg-slate-600 rounded-lg text-[11px] font-bold"
            >
              200%
            </button>
          </div>

          {/* Filter options for blurry documents */}
          <div className="flex items-center bg-slate-800 border border-slate-700 rounded-xl p-1 gap-1 text-[11px]">
            <button
              type="button"
              onClick={() => setFilterMode('normal')}
              className={`px-2 py-1 rounded-lg font-bold transition ${filterMode === 'normal' ? 'bg-purple-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}
            >
              Standard
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('contrast')}
              className={`px-2 py-1 rounded-lg font-bold transition ${filterMode === 'contrast' ? 'bg-purple-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}
              title="Améliore la lisibilité des textes et photos pâles"
            >
              Contraste +
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('sharpen')}
              className={`px-2 py-1 rounded-lg font-bold transition ${filterMode === 'sharpen' ? 'bg-purple-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}
              title="Renforce la netteté des tracés et formules"
            >
              Netteté +
            </button>
            <button
              type="button"
              onClick={() => setFilterMode(m => m === 'invert' ? 'normal' : 'invert')}
              className={`px-2 py-1 rounded-lg font-bold transition ${filterMode === 'invert' ? 'bg-purple-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}
              title="Inverser les couleurs (négatif)"
            >
              Négatif
            </button>
          </div>

          {/* Close button */}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 bg-slate-800 hover:bg-rose-600 rounded-xl text-white transition ml-2"
            title="Fermer (Échap)"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* Main Image viewer area */}
      <div className="flex-1 overflow-auto p-4 flex items-center justify-center">
        {src.startsWith('<svg') ? (
          <div
            className={`transition-transform duration-150 ${filterStyle}`}
            style={{ transform: `scale(${zoom / 100})`, transformOrigin: 'center center' }}
            dangerouslySetInnerHTML={{ __html: src }}
          />
        ) : (
          <img
            src={src}
            alt={caption || 'Document agrandi'}
            className={`max-w-none transition-transform duration-150 rounded shadow-2xl ${filterStyle}`}
            style={{ transform: `scale(${zoom / 100})`, transformOrigin: 'center center' }}
          />
        )}
      </div>

      {/* Footer caption */}
      {caption && (
        <div className="bg-slate-900 border-t border-slate-800 px-6 py-2.5 text-center text-xs text-slate-200">
          <p className="font-semibold italic">🖼️ {caption}</p>
        </div>
      )}
    </div>
  );
};

const SafeExerciseImage: React.FC<{
  imageUrl?: string;
  imageCaption?: string;
  onZoom?: (src: string, caption?: string) => void;
}> = ({ imageUrl, imageCaption, onZoom }) => {
  const [loadFailed, setLoadFailed] = useState(false);
  const [tryProxy, setTryProxy] = useState(false);

  if (!imageUrl) return null;

  // 0. Traiter et convertir les liens Google Drive en image directe
  const resolvedDriveUrl = convertGoogleDriveUrl(imageUrl);
  const activeUrl = resolvedDriveUrl || imageUrl;

  // 1. Si c'est du SVG brut
  if (activeUrl.startsWith('<svg')) {
    return (
      <div className="my-3 p-3.5 bg-slate-50 border-2 border-slate-200 rounded-2xl text-center shadow-xs">
        <div
          onClick={() => onZoom?.(activeUrl, imageCaption)}
          className="w-full max-w-xl mx-auto aspect-[4/3] bg-white rounded-xl border border-slate-200 p-2 flex items-center justify-center overflow-hidden [&>svg]:w-full [&>svg]:h-full [&>svg]:object-contain cursor-zoom-in"
          title="Cliquer pour zoomer ce schéma vectoriel (Format 4:3)"
          dangerouslySetInnerHTML={{ __html: activeUrl }}
        />
        <div className="mt-2.5 flex items-center justify-center gap-2 flex-wrap">
          {imageCaption && (
            <span className="text-xs text-slate-700 italic font-bold">
              🖼️ {imageCaption}
            </span>
          )}
          {onZoom && (
            <button
              type="button"
              onClick={() => onZoom(activeUrl, imageCaption)}
              className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2.5 py-1 rounded-lg transition inline-flex items-center gap-1"
            >
              🔍 Agrandir (Plein écran)
            </button>
          )}
        </div>
      </div>
    );
  }

  // 2. Si c'est un SVG data URI (hors ancienne carte générique noire de musée)
  if (activeUrl.startsWith('data:image/svg+xml') && !isMuseumPlaceholderSvg(activeUrl)) {
    return (
      <div className="my-3 p-3.5 bg-slate-50 border-2 border-slate-200 rounded-2xl text-center shadow-xs">
        <div className="w-full max-w-xl mx-auto aspect-[4/3] bg-white rounded-xl border border-slate-200 p-2 flex items-center justify-center overflow-hidden">
          <img
            src={activeUrl}
            alt={imageCaption || 'Illustration vectorielle'}
            onClick={() => onZoom?.(activeUrl, imageCaption)}
            className="w-full h-full object-contain cursor-zoom-in"
            title="Cliquer pour zoomer (Format 4:3)"
          />
        </div>
        <div className="mt-2.5 flex items-center justify-center gap-2 flex-wrap">
          {imageCaption && (
            <span className="text-xs text-slate-700 italic font-bold">
              🖼️ <InlineMathText text={imageCaption} />
            </span>
          )}
          {onZoom && (
            <button
              type="button"
              onClick={() => onZoom(activeUrl, imageCaption)}
              className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2.5 py-1 rounded-lg transition inline-flex items-center gap-1"
            >
              🔍 Agrandir (Plein écran)
            </button>
          )}
        </div>
      </div>
    );
  }

  // 3. Vérifier si la source ou la légende correspond à une oeuvre d'art connue du catalogue (PHOTO RÉELLE)
  const resolved = resolveArtworkOrImage(activeUrl, imageCaption);
  if (resolved && resolved.artwork) {
    return (
      <div className="my-2.5 p-3.5 bg-slate-900 border border-slate-800 rounded-2xl text-center shadow-md">
        <img
          src={resolved.imageUrl}
          alt={resolved.imageCaption}
          referrerPolicy="no-referrer"
          onError={e => {
            if (resolved.fallbackSvgUrl && e.currentTarget.src !== resolved.fallbackSvgUrl) {
              e.currentTarget.src = resolved.fallbackSvgUrl;
            }
          }}
          onClick={() => onZoom?.(resolved.imageUrl, resolved.imageCaption)}
          className="max-h-80 max-w-full mx-auto object-contain rounded-xl shadow-xs cursor-zoom-in bg-slate-950"
          title="Cliquer pour agrandir l'oeuvre d'art"
        />
        <div className="mt-2.5 inline-block text-left p-2.5 bg-slate-800/90 border border-slate-700 rounded-xl text-slate-200">
          <p className="text-xs text-white font-bold">
            🎨 {resolved.artwork.name} ({resolved.artwork.year})
          </p>
          <p className="text-[11px] text-slate-300 font-medium">
            {resolved.artwork.artist} • {resolved.artwork.medium} • {resolved.artwork.museum}
          </p>
        </div>
        {onZoom && (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => onZoom(resolved.imageUrl, resolved.imageCaption)}
              className="text-[11px] font-bold text-purple-200 hover:text-white bg-purple-900/60 hover:bg-purple-800 border border-purple-500/40 px-3 py-1 rounded-lg transition inline-flex items-center gap-1"
            >
              🔍 Zoomer en haute résolution
            </button>
          </div>
        )}
      </div>
    );
  }

  const isImageSource = activeUrl.startsWith('data:image/') || activeUrl.startsWith('http://') || activeUrl.startsWith('https://') || activeUrl.startsWith('/');

  // 4. Si ce n'est pas une URL d'image valide ou si le chargement a échoué
  if (!isImageSource || loadFailed) {
    const captionText = imageCaption || (!isImageSource ? activeUrl : '');
    const artCard = generateDynamicMuseumArtCard({
      title: captionText || "Document d'Étude Visuelle",
      artist: "Document Iconographique Officiel",
      periodOrYear: "Analyse Visuelle et Plastique",
      medium: "Support d'évaluation critériée",
      caption: captionText || "Document d'étude pour cette épreuve",
    });

    return (
      <div className="my-2.5 p-3 bg-slate-950 border border-slate-800 rounded-2xl text-center shadow-md">
        <img
          src={artCard.imageUrl}
          alt={artCard.imageCaption}
          onClick={() => onZoom?.(artCard.imageUrl, artCard.imageCaption)}
          className="max-h-72 max-w-full mx-auto object-contain rounded-xl shadow-xs cursor-zoom-in"
          title="Cliquer pour agrandir le document"
        />
        <div className="mt-2 flex items-center justify-center gap-2 flex-wrap">
          {captionText && (
            <span className="text-xs text-slate-300 italic font-bold">
              🖼️ {captionText}
            </span>
          )}
          {onZoom && (
            <button
              type="button"
              onClick={() => onZoom(artCard.imageUrl, artCard.imageCaption)}
              className="text-[11px] font-bold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1 rounded-lg transition inline-flex items-center gap-1"
            >
              🔍 Zoomer le document
            </button>
          )}
        </div>
      </div>
    );
  }

  // 5. Source normale (notamment Photo Google Drive haute définition 4:3) avec retry par proxy
  const finalSrc = tryProxy ? `/api/image-proxy?url=${encodeURIComponent(activeUrl)}` : activeUrl;

  return (
    <div className="my-3 p-3.5 bg-slate-50 border-2 border-slate-200 rounded-2xl text-center shadow-xs">
      <div className="w-full max-w-xl mx-auto aspect-[4/3] bg-white rounded-xl border border-slate-200 p-2 flex items-center justify-center overflow-hidden shadow-2xs">
        <img
          src={finalSrc}
          alt={imageCaption || 'Figure / Photo Google Drive (4:3)'}
          referrerPolicy="no-referrer"
          onClick={() => onZoom?.(finalSrc, imageCaption)}
          onError={() => {
            if (!tryProxy && (activeUrl.startsWith('http://') || activeUrl.startsWith('https://'))) {
              setTryProxy(true);
            } else {
              setLoadFailed(true);
            }
          }}
          className="w-full h-full object-contain cursor-zoom-in"
          title="Cliquer pour zoomer en haute résolution (Format 4:3)"
        />
      </div>
      <div className="mt-2.5 flex items-center justify-center gap-2 flex-wrap">
        {imageCaption && (
          <span className="text-xs text-slate-700 italic font-bold">
            🖼️ {imageCaption}
          </span>
        )}
        {onZoom && (
          <button
            type="button"
            onClick={() => onZoom(finalSrc, imageCaption)}
            className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2.5 py-1 rounded-lg transition inline-flex items-center gap-1"
          >
            🔍 Zoomer / Agrandir le document
          </button>
        )}
      </div>
    </div>
  );
};

// Helper: déterminer précisément le sous-aspect individuel pour une question principale (i, ii, iii...)
function resolveStrandForQuestion(
  criterionLetter: string,
  strands: string[] = [],
  exercise: AssessmentExercise,
  exerciseIndex: number,
  isEn: boolean = false
): { roman: string; description: string; fullLabel: string } {
  const prefix = isEn ? 'Strand' : 'Sous-aspect';
  if (exercise.strandIndex && exercise.strandText) {
    return {
      roman: exercise.strandIndex,
      description: exercise.strandText,
      fullLabel: `${prefix} (${exercise.strandIndex}) : ${exercise.strandText}`,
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
      fullLabel: `${prefix} (${roman})${desc ? ` : ${desc}` : ''}`,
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
      fullLabel: `${prefix} (${targetRoman}) : ${cleanDesc}`,
    };
  }

  const fallback = strands[exerciseIndex % Math.max(1, strands.length)] || '';
  const cleanFallback = fallback.replace(/^[ivx]+[\.\)]\s*/i, '').trim();
  return {
    roman: targetRoman,
    description: cleanFallback,
    fullLabel: `${prefix} (${targetRoman}) : ${cleanFallback || (isEn ? `Criterion ${criterionLetter} Skill` : `Compétence ${criterionLetter}`)}`,
  };
}

// Helper: déterminer le sous-aspect spécifique pour une SOUS-QUESTION 1), 2), 3)...
function resolveStrandForSubQuestion(
  criterionLetter: string,
  strands: string[] = [],
  sub: AssessmentSubQuestion,
  subIndex: number,
  isEn: boolean = false
): { roman: string; description: string; fullLabel: string } {
  const prefix = isEn ? 'Strand' : 'Sous-aspect';
  if (sub.strandIndex && sub.strandText) {
    return {
      roman: sub.strandIndex,
      description: sub.strandText,
      fullLabel: `${prefix} (${sub.strandIndex}) : ${sub.strandText}`,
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
      fullLabel: `${prefix} (${targetRoman}) : ${cleanDesc}`,
    };
  }

  const fallback = strands[subIndex % Math.max(1, strands.length)] || '';
  const cleanFallback = fallback.replace(/^[ivx]+[\.\)]\s*/i, '').trim();
  return {
    roman: targetRoman,
    description: cleanFallback,
    fullLabel: `${prefix} (${targetRoman}) : ${cleanFallback || (isEn ? `Criterion ${criterionLetter} Skill` : `Compétence ${criterionLetter}`)}`,
  };
}

// Helper: Extraire les sous-questions d'un exercice (soit définies explicitement, soit détectées dans le texte 1) ... 2) ...)
function getExerciseSubQuestions(
  exercise: AssessmentExercise,
  criterionLetter: string,
  strands: string[] = []
): AssessmentSubQuestion[] {
  // 1. Sous-questions explicites enregistrées
  if (exercise.subQuestions && exercise.subQuestions.length > 0) {
    return exercise.subQuestions;
  }

  // Ne jamais découper automatiquement un QCM, Vrai/Faux, Légendes, Texte à trous ou Dessin en sous-questions
  if (
    exercise.type === 'multiple_choice' ||
    exercise.type === 'true_false' ||
    exercise.type === 'labeling' ||
    exercise.type === 'fill_blanks' ||
    exercise.type === 'drawing'
  ) {
    return [];
  }

  // 2. Détection intelligente dans le contenu (ex: lignes commençant par 1) ... 2) ... ou a) ... b) ...)
  const content = exercise.content || '';
  const pattern = /(?:^|\n)\s*(?:([0-9]+|[a-d])\s*[\)\.]\s+)/gi;
  const matches = Array.from(content.matchAll(pattern)) as RegExpExecArray[];

  if (matches.length >= 2) {
    const subQuestions: AssessmentSubQuestion[] = [];
    const romanNumerals = ['i', 'ii', 'iii', 'iv', 'v'];

    for (let i = 0; i < matches.length; i++) {
      const match = matches[i];
      const nextMatch = matches[i + 1];
      const startPos = (match.index || 0) + match[0].length;
      const endPos = nextMatch ? nextMatch.index : content.length;
      const subText = content.substring(startPos, endPos).trim();
      const label = match[1] + ')';
      const roman = romanNumerals[i % romanNumerals.length];
      const matchedStrand = strands.find(s => s.toLowerCase().startsWith(`${roman}.`))?.replace(/^[ivx]+[\.\)]\s*/i, '').trim();

      subQuestions.push({
        id: `sub_${i + 1}`,
        label,
        content: subText,
        strandIndex: roman,
        strandText: matchedStrand || '',
        type: exercise.type || 'open',
        options: exercise.options,
        correctAnswer: exercise.correctAnswer,
      });
    }
    return subQuestions;
  }

  return [];
}

const StudentEvaluationPortal: React.FC<StudentEvaluationPortalProps> = ({ initialAccessCode = '', onExit }) => {
  // Login fields
  const [accessCode, setAccessCode] = useState(initialAccessCode);
  const [studentNumber, setStudentNumber] = useState('');
  const [studentName, setStudentName] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isValidating, setIsValidating] = useState(false);

  // Active evaluation & session
  const [evaluation, setEvaluation] = useState<OnlineEvaluation | null>(null);
  const [existingSubmission, setExistingSubmission] = useState<StudentSubmission | null>(null);
  const [isLockedAlready, setIsLockedAlready] = useState(false);

  // Taking evaluation state
  const [activeCriterionIdx, setActiveCriterionIdx] = useState(0);
  // answers stores:
  // - for standard questions: `${criterion}_${exIdx}` -> response
  // - for sub-questions: `${criterion}_${exIdx}_sub_${subIdx}` -> response
  const [answers, setAnswers] = useState<Record<string, string>>({});
  // drawings stores:
  // - `${criterion}_${exIdx}` or `${criterion}_${exIdx}_sub_${subIdx}` -> dataUrl
  const [drawings, setDrawings] = useState<Record<string, string>>({});
  // Travaux importés (images, vidéos, liens Drive) pour la matière Design
  const [designAttachments, setDesignAttachments] = useState<DesignStudentAttachment[]>([]);
  const [previewedIsDesign, setPreviewedIsDesign] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitRetryNotice, setSubmitRetryNotice] = useState<string | null>(null);
  const [submissionSyncStatus, setSubmissionSyncStatus] = useState<'idle' | 'synced' | 'pending_retry'>('idle');
  const [isRetryingSync, setIsRetryingSync] = useState(false);
  const [showConfirmSubmit, setShowConfirmSubmit] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [lastAutoSave, setLastAutoSave] = useState<string | null>(null);
  const [serverAutoSaveState, setServerAutoSaveState] = useState<'idle' | 'saving' | 'saved' | 'offline'>('idle');
  const autoSaveDebounceRef = useRef<any>(null);
  const autoSaveInFlightRef = useRef<boolean>(false);
  const lastSyncedPayloadSigRef = useRef<string>('');
  const isDirtyForServerRef = useRef<boolean>(false);

  // Geometric & Art drawing modal state
  const [drawingModalTarget, setDrawingModalTarget] = useState<string | null>(null);
  const [drawingModalLabel, setDrawingModalLabel] = useState<string>('');

  // Calculatrice scientifique & cible de saisie active
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);
  const [activeTextareaKey, setActiveTextareaKey] = useState<string | null>(null);
  const [activeTextareaLabel, setActiveTextareaLabel] = useState<string>('');
  const [studentDisplayModeOverride, setStudentDisplayModeOverride] = useState<'full_page' | 'tabs' | 'focus' | null>(null);
  const [focusedExerciseGlobalIdx, setFocusedExerciseGlobalIdx] = useState<number>(0);

  // Clavier virtuel tablette (Empêche le clavier natif de masquer la zone de saisie)
  const [isVirtualKeyboardOpen, setIsVirtualKeyboardOpen] = useState(false);
  const [isTabletModeNoNative, setIsTabletModeNoNative] = useState(false);

  // 45 min timer (calculé en temps réel pour rester actif durant la mise en veille)
  const [secondsRemaining, setSecondsRemaining] = useState<number>(45 * 60);
  const timerIntervalRef = useRef<any>(null);

  // Zoom écran élève (85% à 150%) pour confort de lecture
  const [screenZoom, setScreenZoom] = useState<number>(100);

  // Zoom lightbox photo / document
  const [zoomedDoc, setZoomedDoc] = useState<{ src: string; caption?: string } | null>(null);

  // Détection automatique si l'évaluation est en anglais ou en Design
  const isEn = evaluation ? isEnglishSubject(evaluation.subject) : false;
  const isDesignEval = isDesignSubject(evaluation?.subject);

  // Helper: Obtenir le numéro d'unité de l'évaluation
  const getEvaluationUnitNumber = (ev: OnlineEvaluation | null): string => {
    if (!ev) return '1';
    if (ev.unitNumber !== undefined && ev.unitNumber !== null && String(ev.unitNumber).trim() !== '') {
      return String(ev.unitNumber);
    }
    const match = (ev.unitTitle || ev.title || '').match(/unit[ée]?\s*(\d+)/i);
    if (match) return match[1];
    return '1';
  };

  // Sécurité plein écran & surveillance anti-fraude
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [terminatedReason, setTerminatedReason] = useState<string | null>(null);
  const [exitConfirmInfo, setExitConfirmInfo] = useState<{ reason: string } | null>(null);
  const hasTriggeredViolationRef = useRef(false);
  const hasBeaconSubmittedOnUnloadRef = useRef(false);
  const fullscreenEngagedRef = useRef(false);
  const examStartTimeRef = useRef(0);
  const answersRef = useRef(answers);
  const drawingsRef = useRef(drawings);
  const designAttachmentsRef = useRef(designAttachments);
  const evaluationRef = useRef(evaluation);
  const studentNumberRef = useRef(studentNumber);
  const studentNameRef = useRef(studentName);
  const isLockedAlreadyRef = useRef(isLockedAlready);
  const isSubmittingRef = useRef(isSubmitting);
  const exitConfirmInfoRef = useRef(exitConfirmInfo);
  const showConfirmSubmitRef = useRef(showConfirmSubmit);
  const isCalculatorOpenRef = useRef(isCalculatorOpen);
  const drawingModalTargetRef = useRef(drawingModalTarget);
  const zoomedDocRef = useRef(zoomedDoc);
  const handleSubmitRef = useRef<((forceAutoSubmit?: boolean, reason?: string) => Promise<void>) | null>(null);

  useEffect(() => { answersRef.current = answers; }, [answers]);
  useEffect(() => { drawingsRef.current = drawings; }, [drawings]);
  useEffect(() => { designAttachmentsRef.current = designAttachments; }, [designAttachments]);
  useEffect(() => { evaluationRef.current = evaluation; }, [evaluation]);
  useEffect(() => { studentNumberRef.current = studentNumber; }, [studentNumber]);
  useEffect(() => { studentNameRef.current = studentName; }, [studentName]);
  useEffect(() => { isLockedAlreadyRef.current = isLockedAlready; }, [isLockedAlready]);
  useEffect(() => { isSubmittingRef.current = isSubmitting; }, [isSubmitting]);
  useEffect(() => { exitConfirmInfoRef.current = exitConfirmInfo; }, [exitConfirmInfo]);
  useEffect(() => { showConfirmSubmitRef.current = showConfirmSubmit; }, [showConfirmSubmit]);
  useEffect(() => { isCalculatorOpenRef.current = isCalculatorOpen; }, [isCalculatorOpen]);
  useEffect(() => { drawingModalTargetRef.current = drawingModalTarget; }, [drawingModalTarget]);
  useEffect(() => { zoomedDocRef.current = zoomedDoc; }, [zoomedDoc]);

  // Synchroniser le code d'accès si fourni par l'URL (ex: ?code=EVAL-1234-01)
  useEffect(() => {
    if (initialAccessCode) {
      setAccessCode(initialAccessCode.trim().toUpperCase());
    }
  }, [initialAccessCode]);

  // Synchronisation automatique en arrière-plan des copies en file d'attente (si connexion rétablie)
  useEffect(() => {
    const tryFlush = async () => {
      const res = await flushPendingSubmissions();
      if (res.synced > 0 && res.remaining === 0) {
        setSubmissionSyncStatus(prev => (prev === 'pending_retry' ? 'synced' : prev));
      }
    };
    tryFlush();
    window.addEventListener('online', tryFlush);
    const interval = setInterval(() => {
      if (submissionSyncStatus === 'pending_retry') {
        tryFlush();
      }
    }, 5000);
    return () => {
      window.removeEventListener('online', tryFlush);
      clearInterval(interval);
    };
  }, [submissionSyncStatus]);

  // Détecter si le code saisi correspond à une évaluation de Design (pour afficher le bandeau approprié dès la connexion)
  useEffect(() => {
    const cleanCode = accessCode.trim().toUpperCase();
    if (cleanCode.length < 4) {
      setPreviewedIsDesign(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const evalData = await getEvaluationByAccessCode(cleanCode);
        if (!cancelled && evalData) {
          setPreviewedIsDesign(isDesignSubject(evalData.subject));
        }
      } catch {}
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [accessCode]);

  // Reconnaissance automatique du nom de l'élève uniquement LORSQUE l'élève saisit son Matricule exact (le matricule n'est jamais pré-rempli)
  useEffect(() => {
    const cleanCode = accessCode.trim().toUpperCase();
    const enteredMat = normalizeMatricule(studentNumber);
    if (cleanCode.length < 4 || !enteredMat) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const evalData = await getEvaluationByAccessCode(cleanCode);
        if (cancelled || !evalData) return;
        setPreviewedIsDesign(isDesignSubject(evalData.subject));
        const matchedInEval = evalData.studentAccessCodes?.find(
          sc => sc.studentNumber && normalizeMatricule(sc.studentNumber) === enteredMat
        );
        if (matchedInEval && matchedInEval.studentName) {
          setStudentName(matchedInEval.studentName);
          return;
        }
        const classStudents = await fetchAllStudents(normalizeGradeLabel(evalData.grade));
        if (cancelled) return;
        const matchedInRoster = classStudents.find(
          s => s.studentNumber && normalizeMatricule(s.studentNumber) === enteredMat
        );
        if (matchedInRoster && matchedInRoster.name) {
          setStudentName(matchedInRoster.name);
        }
      } catch {}
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [accessCode, studentNumber]);

  // Demander le mode plein écran au navigateur
  const enterFullscreen = async () => {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if ((el as any).webkitRequestFullscreen) {
        await (el as any).webkitRequestFullscreen();
      } else if ((el as any).mozRequestFullscreen) {
        await (el as any).mozRequestFullscreen();
      } else if ((el as any).msRequestFullscreen) {
        await (el as any).msRequestFullscreen();
      }
      setIsFullscreen(true);
      fullscreenEngagedRef.current = true;
    } catch (err) {
      console.warn('Mode plein écran :', err);
    }
  };

  // ⏱️ Gestion du chronomètre réel résistant à la mise en veille de l'ordinateur/tablette
  // RÈGLE : Pour la matière DESIGN uniquement, aucune clôture automatique ni compte à rebours limitant.
  // Pour les autres matières, si l'ordinateur se met en veille, l'évaluation reste ouverte mais le temps reste actif.
  useEffect(() => {
    if (!evaluation || isLockedAlready || existingSubmission) return;
    if (isDesignSubject(evaluation.subject)) return;

    const timerEndKey = `timer_end_${evaluation.accessCode}_${studentNumber}`;
    const initialDurationSec = evaluation.durationMinutes ? evaluation.durationMinutes * 60 : 45 * 60;

    let targetEndTime: number;
    const savedEndTime = localStorage.getItem(timerEndKey);
    const now = Date.now();

    if (savedEndTime && !isNaN(parseInt(savedEndTime, 10))) {
      const parsedEnd = parseInt(savedEndTime, 10);
      // Si un ancien timer expiré trainait dans le navigateur alors que l'accès est déverrouillé, réinitialiser le temps
      if (parsedEnd <= now) {
        targetEndTime = now + initialDurationSec * 1000;
        try {
          localStorage.setItem(timerEndKey, targetEndTime.toString());
        } catch {}
      } else {
        targetEndTime = parsedEnd;
      }
    } else {
      targetEndTime = now + initialDurationSec * 1000;
      try {
        localStorage.setItem(timerEndKey, targetEndTime.toString());
      } catch {}
    }

    const calcRemainingSeconds = (): number => {
      const diffSec = Math.round((targetEndTime - Date.now()) / 1000);
      return Math.max(0, diffSec);
    };

    const initialRem = calcRemainingSeconds();
    setSecondsRemaining(initialRem);

    // Maintien de l'écran actif (Wake Lock API) sur tablette/ordinateur si supporté
    let wakeLockSentinel: any = null;
    const requestWakeLock = async () => {
      try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible') {
          wakeLockSentinel = await (navigator as any).wakeLock.request('screen');
        }
      } catch {}
    };
    requestWakeLock();

    // Intervalle régulier d'actualisation de la pendule
    timerIntervalRef.current = setInterval(() => {
      const left = calcRemainingSeconds();
      setSecondsRemaining(left);
      if (left <= 0) {
        clearInterval(timerIntervalRef.current);
        handleSubmitRef.current?.(true, "Temps imparti de l'évaluation écoulé.");
      }
    }, 1000);

    // ÉCOUTEUR VEILLE / SORTIE DE VEILLE :
    // Lorsque l'ordinateur ou la tablette se met en veille puis se réveille (visibilitychange / focus / pageshow),
    // l'évaluation RESTE OUVERTE (ne se clôture pas), le brouillon est préservé et le temps réel reste actif.
    const handleSleepWakeSync = () => {
      const left = calcRemainingSeconds();
      setSecondsRemaining(left);
      autoSaveDraftAnswers(answersRef.current, drawingsRef.current);
      if (document.visibilityState === 'visible') {
        requestWakeLock();
      }
      if (left <= 0) {
        if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
        handleSubmitRef.current?.(true, "Temps imparti de l'évaluation écoulé.");
      }
    };

    document.addEventListener('visibilitychange', handleSleepWakeSync);
    window.addEventListener('focus', handleSleepWakeSync);
    window.addEventListener('pageshow', handleSleepWakeSync);

    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      document.removeEventListener('visibilitychange', handleSleepWakeSync);
      window.removeEventListener('focus', handleSleepWakeSync);
      window.removeEventListener('pageshow', handleSleepWakeSync);
      if (wakeLockSentinel && typeof wakeLockSentinel.release === 'function') {
        wakeLockSentinel.release().catch(() => {});
      }
    };
  }, [evaluation?.id, isLockedAlready, Boolean(existingSubmission)]);

  // Formatage mm:ss
  const formatTimeRemaining = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // ── Helper : Extraction complète des réponses/dessins depuis une copie sauvegardée ──
  const extractAnswersAndDrawingsFromSubmission = (
    sub: StudentSubmission,
    evalData: OnlineEvaluation
  ): { prefilledAnswers: Record<string, string>; prefilledDrawings: Record<string, string> } => {
    const prefilledAnswers: Record<string, string> = {};
    const prefilledDrawings: Record<string, string> = {};

    (sub.answers || []).forEach(ans => {
      if (!ans) return;
      const mainKey = `${ans.criterion}_${ans.exerciseIndex}`;
      const critObj = (evalData.assessments || []).find(
        c => String(c.criterion || '').toUpperCase() === String(ans.criterion || '').toUpperCase()
      );
      const exObj = critObj?.exercises?.[ans.exerciseIndex];
      const subQuestions = exObj ? getExerciseSubQuestions(exObj, critObj!.criterion, critObj!.strands) : [];

      if (ans.subAnswers && Object.keys(ans.subAnswers).length > 0) {
        Object.entries(ans.subAnswers).forEach(([subId, subData], fallbackIdx) => {
          let sIdx = subQuestions.findIndex(sq => sq.id === subId);
          if (sIdx === -1) {
            const sIdxMatch = subId.match(/sub_(\d+)/i);
            sIdx = sIdxMatch ? Math.max(0, parseInt(sIdxMatch[1], 10) - 1) : fallbackIdx;
          }
          const subKey = `${ans.criterion}_${ans.exerciseIndex}_sub_${sIdx}`;
          const respText = typeof subData === 'string' ? subData : subData?.response;
          const drawUrl = typeof subData === 'object' ? subData?.drawingDataUrl : undefined;
          if (respText) prefilledAnswers[subKey] = respText;
          if (drawUrl) prefilledDrawings[subKey] = drawUrl;
        });
      } else if (
        ans.studentResponse &&
        ans.studentResponse.trim() &&
        ans.studentResponse.trim() !== '(Sans réponse)'
      ) {
        prefilledAnswers[mainKey] = ans.studentResponse;
      }

      if (ans.drawingDataUrl) {
        prefilledDrawings[mainKey] = ans.drawingDataUrl;
      }
    });

    return { prefilledAnswers, prefilledDrawings };
  };

  // ── Sauvegarde automatique locale + synchronisation continue vers MongoDB ───
  const triggerServerAutoSave = async (force = false) => {
    if (isLockedAlreadyRef.current || isSubmittingRef.current) return;
    const curEval = evaluationRef.current;
    const curNum = (studentNumberRef.current || '').trim();
    const curName = (studentNameRef.current || '').trim();
    if (!curEval || !curNum || !curName) return;

    const payload = buildSubmissionPayload();
    if (!payload) return;

    const sig = JSON.stringify({ a: answersRef.current, d: Object.keys(drawingsRef.current).map(k => [k, drawingsRef.current[k]?.length || 0]) });
    if (!force && sig === lastSyncedPayloadSigRef.current && !isDirtyForServerRef.current) {
      return;
    }

    if (autoSaveInFlightRef.current) {
      isDirtyForServerRef.current = true;
      return;
    }

    autoSaveInFlightRef.current = true;
    isDirtyForServerRef.current = false;
    setServerAutoSaveState('saving');

    try {
      const res = await autoSaveStudentProgress(payload);
      if (res.ok) {
        lastSyncedPayloadSigRef.current = sig;
        setServerAutoSaveState('saved');
        setLastAutoSave(new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        // Si la copie a été clôturée côté serveur (ex: par l'enseignant), verrouiller proprement la session
        if (res.alreadySubmitted && res.submission) {
          setExistingSubmission(res.submission);
          setIsLockedAlready(true);
          isLockedAlreadyRef.current = true;
        }
      } else {
        isDirtyForServerRef.current = true;
        setServerAutoSaveState('offline');
      }
    } catch {
      isDirtyForServerRef.current = true;
      setServerAutoSaveState('offline');
    } finally {
      autoSaveInFlightRef.current = false;
    }
  };

  const autoSaveDraftAnswers = (
    newAnswers: Record<string, string>,
    newDrawings: Record<string, string>,
    immediateServerSync = false
  ) => {
    const curEval = evaluationRef.current || evaluation;
    const curNum = (studentNumberRef.current || studentNumber).trim();
    if (!curEval || !curNum || isLockedAlreadyRef.current) return;

    // 1. Sauvegarde locale immédiate (avec repli texte-seul si quota localStorage atteint par un dessin ou média lourd)
    try {
      const draftKey = `draft_eval_${curEval.accessCode}_${curNum}`;
      const curAttachments = designAttachmentsRef.current || [];
      const payloadStr = JSON.stringify({
        answers: newAnswers,
        drawings: newDrawings,
        designAttachments: curAttachments,
        updatedAt: new Date().toISOString(),
      });
      try {
        localStorage.setItem(draftKey, payloadStr);
      } catch {
        // Ne jamais perdre les réponses écrites ni les liens Drive même si une image/vidéo dépasse le quota localStorage
        const lightAttachments = curAttachments.map(a =>
          a.fileType === 'drive_link' ? a : { ...a, dataUrl: undefined }
        );
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            answers: newAnswers,
            drawings: {},
            designAttachments: lightAttachments,
            updatedAt: new Date().toISOString(),
          })
        );
      }
      setLastAutoSave(new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } catch {}

    // 2. Planifier l'enregistrement automatique sur MongoDB (debounce 2s ou immédiat)
    isDirtyForServerRef.current = true;
    if (autoSaveDebounceRef.current) {
      clearTimeout(autoSaveDebounceRef.current);
      autoSaveDebounceRef.current = null;
    }

    if (immediateServerSync) {
      triggerServerAutoSave(true);
    } else {
      autoSaveDebounceRef.current = setTimeout(() => {
        triggerServerAutoSave(false);
      }, 2000);
    }
  };

  // Connexion de l'élève avec code + N° inscription + Nom
  const handleValidateAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');

    const cleanCode = accessCode.trim().toUpperCase();
    let cleanNum = studentNumber.trim();
    let cleanName = studentName.trim();

    if (!cleanCode) {
      setLoginError('Veuillez saisir le code d\'accès fourni par votre enseignant.');
      return;
    }

    setIsValidating(true);
    try {
      // Vérifier d'abord si l'évaluation existe et si le code est nominatif
      const evalData = await getEvaluationByAccessCode(cleanCode);
      if (!evalData) {
        setLoginError(`Aucune évaluation trouvée pour le code "${cleanCode}". Vérifiez avec votre professeur.`);
        setIsValidating(false);
        return;
      }

      const isEvalClosed = evalData.status === 'closed';

      if (!cleanNum) {
        setLoginError('❌ Accès refusé : Veuillez saisir votre N° d\'inscription / Matricule. L\'accès est bloqué sans matricule.');
        setIsValidating(false);
        return;
      }

      // Charger la liste officielle des élèves de la classe pour vérifier le matricule
      const normGrade = normalizeGradeLabel(evalData.grade);
      const classStudents = await fetchAllStudents(normGrade);
      const enteredMat = normalizeMatricule(cleanNum);
      const baseEvalCode = evalData.accessCode.trim().toUpperCase();

      // Vérifier si le matricule saisi figure dans la liste des matricules configurés par l'enseignant pour cette évaluation
      const matchedCodeByMat = evalData.studentAccessCodes?.find(
        sc => sc.studentNumber && normalizeMatricule(sc.studentNumber) === enteredMat
      );
      const matchedRosterByMat = classStudents.find(
        s => s.studentNumber && normalizeMatricule(s.studentNumber) === enteredMat
      );

      // Si un ancien code individuel spécifique (différent du code unique de la classe) a été saisi, vérifier qu'il correspond bien à ce matricule
      const legacyIndividualCode = cleanCode !== baseEvalCode
        ? evalData.studentAccessCodes?.find(sc => sc.code.trim().toUpperCase() === cleanCode)
        : undefined;

      if (legacyIndividualCode && legacyIndividualCode.studentNumber) {
        const expectedLegacyMat = normalizeMatricule(legacyIndividualCode.studentNumber);
        if (expectedLegacyMat && expectedLegacyMat !== enteredMat) {
          setLoginError(
            `❌ Accès refusé : Le N° d'inscription / Matricule saisi ("${cleanNum}") est incorrect${legacyIndividualCode.studentName ? ` pour ${legacyIndividualCode.studentName}` : ''}. Vous devez obligatoirement écrire votre matricule exact pour avoir accès.`
          );
          setIsValidating(false);
          return;
        }
      }

      // Vérification stricte : l'élève DOIT avoir écrit un matricule valide configuré par l'enseignant (ou présent dans la liste de classe)
      if (!matchedCodeByMat && !matchedRosterByMat) {
        setLoginError(
          `❌ Accès refusé : Le N° d'inscription / Matricule "${cleanNum}" est incorrect. Seuls les élèves dont le matricule a été enregistré par l'enseignant peuvent accéder à cette évaluation.`
        );
        setIsValidating(false);
        return;
      }

      const matchedStudentRecord = matchedCodeByMat || legacyIndividualCode;

      const officialName = matchedStudentRecord?.studentName || matchedRosterByMat?.name || '';
      if (!cleanName && officialName) {
        cleanName = officialName;
        setStudentName(cleanName);
      }

      if (!cleanName) {
        setLoginError('Veuillez saisir votre nom et prénom complets.');
        setIsValidating(false);
        return;
      }

      // Réinitialiser l'état local avant vérification
      setExistingSubmission(null);
      setIsLockedAlready(false);
      setTerminatedReason(null);

      // Vérifier sur le serveur si une copie existe actuellement pour cet élève
      const prevSub = await getStudentSubmission(evalData.accessCode, cleanNum, evalData.id);
      const isRetakeAuthorized = Boolean(matchedStudentRecord && matchedStudentRecord.allowedRetake);
      const isPrevSubGraded = Boolean(prevSub && prevSub.status === 'graded');
      const isPrevSubFinalized = Boolean(prevSub && (prevSub.status === 'submitted' || prevSub.status === 'graded'));
      const isPrevSubInProgress = Boolean(prevSub && prevSub.status === 'in_progress');
      const isRecordFinalized = Boolean(
        matchedStudentRecord &&
        matchedStudentRecord.isUsed &&
        Boolean(matchedStudentRecord.submissionId) &&
        !matchedStudentRecord.allowedRetake
      );
      const isLocallyLocked = localStorage.getItem(`ib_locked_${evalData.id}_${cleanNum}`) === 'true';

      // PRIORITÉ ABSOLUE : Si la copie de l'élève a déjà été CORRIGÉE par l'enseignant (sauf réouverture explicite),
      // l'élève accède directement à sa copie corrigée complète (notes séparées par critère, commentaires et appréciation),
      // même si l'évaluation est fermée !
      if (isPrevSubGraded && prevSub && !isRetakeAuthorized) {
        setEvaluation(evalData);
        setExistingSubmission(prevSub);
        setIsLockedAlready(true);
        isLockedAlreadyRef.current = true;
        setStudentName(prevSub.studentName || cleanName);
        setStudentNumber(prevSub.studentNumber || cleanNum);
        localStorage.setItem('ib_permanent_matricule', cleanNum);
        localStorage.setItem('ib_permanent_student_name', prevSub.studentName || cleanName);
        setIsValidating(false);
        return;
      }

      // Si l'évaluation est fermée mais que l'élève a déjà remis une copie (même en attente de correction), lui permettre de la consulter
      if (isEvalClosed) {
        if (isPrevSubFinalized && prevSub) {
          setEvaluation(evalData);
          setExistingSubmission(prevSub);
          setIsLockedAlready(true);
          isLockedAlreadyRef.current = true;
          setStudentName(prevSub.studentName || cleanName);
          setStudentNumber(prevSub.studentNumber || cleanNum);
          localStorage.setItem('ib_permanent_matricule', cleanNum);
          localStorage.setItem('ib_permanent_student_name', prevSub.studentName || cleanName);
          setIsValidating(false);
          return;
        }
        setLoginError('Cette évaluation est actuellement fermée par l\'enseignant.');
        setIsValidating(false);
        return;
      }

      // CAS A : Une copie AUTO-ENREGISTRÉE en cours ('in_progress') existe sur le serveur -> reprendre exactement là où l'élève s'était arrêté !
      if (isPrevSubInProgress && prevSub && !isRetakeAuthorized) {
        const { prefilledAnswers, prefilledDrawings } = extractAnswersAndDrawingsFromSubmission(prevSub, evalData);
        let restoredDesignAttachments: DesignStudentAttachment[] = Array.isArray(prevSub.designAttachments)
          ? [...prevSub.designAttachments]
          : [];

        // Fusionner également avec un éventuel brouillon local plus récent
        try {
          const draftKey = `draft_eval_${evalData.accessCode}_${cleanNum}`;
          const savedDraft = localStorage.getItem(draftKey);
          if (savedDraft) {
            const parsed = JSON.parse(savedDraft);
            if (parsed.answers && typeof parsed.answers === 'object') {
              Object.entries(parsed.answers).forEach(([k, v]) => {
                if (typeof v === 'string' && v.trim() && !prefilledAnswers[k]?.trim()) {
                  prefilledAnswers[k] = v;
                }
              });
            }
            if (parsed.drawings && typeof parsed.drawings === 'object') {
              Object.entries(parsed.drawings).forEach(([k, v]) => {
                if (typeof v === 'string' && v && !prefilledDrawings[k]) {
                  prefilledDrawings[k] = v;
                }
              });
            }
            if (Array.isArray(parsed.designAttachments) && restoredDesignAttachments.length === 0) {
              restoredDesignAttachments = parsed.designAttachments;
            }
          }
        } catch {}

        localStorage.setItem('ib_permanent_matricule', cleanNum);
        localStorage.setItem('ib_permanent_student_name', prevSub.studentName || cleanName);
        localStorage.setItem('ib_student_session', JSON.stringify({ accessCode: evalData.accessCode, studentNumber: cleanNum, studentName: prevSub.studentName || cleanName }));

        evaluationRef.current = evalData;
        studentNumberRef.current = prevSub.studentNumber || cleanNum;
        studentNameRef.current = prevSub.studentName || cleanName;
        answersRef.current = prefilledAnswers;
        drawingsRef.current = prefilledDrawings;
        designAttachmentsRef.current = restoredDesignAttachments;
        isLockedAlreadyRef.current = false;

        setEvaluation(evalData);
        setStudentName(prevSub.studentName || cleanName);
        setStudentNumber(prevSub.studentNumber || cleanNum);
        setIsLockedAlready(false);
        setAnswers(prefilledAnswers);
        setDrawings(prefilledDrawings);
        setDesignAttachments(restoredDesignAttachments);
        setServerAutoSaveState('saved');
        setLastAutoSave(new Date(prevSub.lastAutoSavedAt || prevSub.submittedAt || Date.now()).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        hasTriggeredViolationRef.current = false;
        if (!isDesignSubject(evalData.subject)) {
          await enterFullscreen();
        }
        setIsValidating(false);
        return;
      }

      // 4. RÈGLE EXIGÉE : Si un élève a deux critères pour une évaluation et que la copie n'est pas encore corrigée,
      // l'élève pourra compléter les critères restants non encore traités.
      const evalCriteriaLetters = (evalData.assessments || []).map(a => a.criterion.toUpperCase());
      const answeredCriteriaLetters = prevSub?.answers
        ? Array.from(new Set(prevSub.answers.filter(a => a.studentResponse && a.studentResponse.trim() !== '' && a.studentResponse.trim() !== '(Sans réponse)').map(a => a.criterion.toUpperCase())))
        : [];
      const hasUnfinishedCriteria = evalCriteriaLetters.some(crit => !answeredCriteriaLetters.includes(crit));

      // Uniquement si la copie n'est PAS encore corrigée (status === 'submitted') et comporte des critères non complétés :
      if (hasUnfinishedCriteria && isPrevSubFinalized && !isPrevSubGraded && prevSub) {
        const { prefilledAnswers, prefilledDrawings } = extractAnswersAndDrawingsFromSubmission(prevSub, evalData);
        evaluationRef.current = evalData;
        studentNumberRef.current = prevSub.studentNumber || cleanNum;
        studentNameRef.current = prevSub.studentName || cleanName;
        answersRef.current = prefilledAnswers;
        drawingsRef.current = prefilledDrawings;
        isLockedAlreadyRef.current = false;

        setEvaluation(evalData);
        setStudentName(prevSub.studentName || cleanName);
        setStudentNumber(prevSub.studentNumber || cleanNum);
        setIsLockedAlready(false);
        setAnswers(prefilledAnswers);
        setDrawings(prefilledDrawings);
        // Basculer vers le premier critère à composer
        const firstPendingIdx = evalData.assessments.findIndex(a => !answeredCriteriaLetters.includes(a.criterion.toUpperCase()));
        if (firstPendingIdx >= 0) {
          setActiveCriterionIdx(firstPendingIdx);
        }
        hasTriggeredViolationRef.current = false;
        if (!isDesignSubject(evalData.subject)) {
          await enterFullscreen();
        }
        setIsValidating(false);
        return;
      }

      // RÈGLE : Si l'élève a déjà composé et transmis/clôturé pour TOUS les critères de cette évaluation :
      // Il ne peut plus refaire l'évaluation, mais il peut VOIR sa copie clôturée ou corrigée !
      if ((isPrevSubFinalized || isRecordFinalized || isLocallyLocked) && !isRetakeAuthorized) {
        let targetSub = isPrevSubFinalized ? prevSub : null;
        if (!targetSub) {
          const localSubs = getLocalSubmissions();
          targetSub = localSubs.find(
            s => (s.accessCode?.trim().toUpperCase() === cleanCode || (evalData.id && s.evaluationId === evalData.id)) &&
                 s.studentNumber?.trim().toLowerCase() === enteredMat.toLowerCase() &&
                 s.status !== 'in_progress'
          ) || null;
        }

        if (targetSub) {
          // Afficher directement la copie en mode consultation verrouillée (Vue 2)
          setEvaluation(evalData);
          setExistingSubmission(targetSub);
          setIsLockedAlready(true);
          isLockedAlreadyRef.current = true;
          setStudentName(targetSub.studentName || cleanName);
          setStudentNumber(targetSub.studentNumber || cleanNum);
          localStorage.setItem('ib_permanent_matricule', cleanNum);
          localStorage.setItem('ib_permanent_student_name', targetSub.studentName || cleanName);
          setIsValidating(false);
          return;
        }

        if (isRecordFinalized) {
          // Si le matricule a bien une soumission enregistrée mais introuvable localement :
          setLoginError(
            `🔒 Votre accès pour l'évaluation "${evalData.title}" a déjà été enregistré et clôturé.\n\nVeuillez contacter votre enseignant pour consulter votre note ou déverrouiller votre matricule.`
          );
          setIsValidating(false);
          return;
        }
      }

      // Si aucune copie finalisée n'existe sur le serveur (jamais remise ou supprimée par l'enseignant) OU si un nouveau tour est autorisé :
      // on lève tout verrou local résiduel pour permettre à l'élève de composer !
      if (!isPrevSubFinalized || isRetakeAuthorized) {
        const lockKey1 = `ib_locked_${evalData.accessCode}_${cleanNum}`;
        const lockKey2 = `ib_locked_${cleanCode}_${cleanNum}`;
        const lockKey3 = `ib_locked_${evalData.id}_${cleanNum}`;
        const wasLocallyLocked = localStorage.getItem(lockKey1) === 'true' || localStorage.getItem(lockKey2) === 'true' || localStorage.getItem(lockKey3) === 'true';

        localStorage.removeItem(lockKey1);
        localStorage.removeItem(lockKey2);
        localStorage.removeItem(lockKey3);

        // Si l'élève avait déjà remis une copie et que l'enseignant l'a supprimée (ou réouverte), repartir sur une copie neuve
        if (wasLocallyLocked || isRetakeAuthorized) {
          localStorage.removeItem(`draft_eval_${evalData.accessCode}_${cleanNum}`);
          localStorage.removeItem(`draft_eval_${cleanCode}_${cleanNum}`);
          localStorage.removeItem(`draft_eval_${evalData.id}_${cleanNum}`);
          localStorage.removeItem(`timer_${evalData.accessCode}_${cleanNum}`);
          localStorage.removeItem(`timer_end_${evalData.accessCode}_${cleanNum}`);
          answersRef.current = {};
          drawingsRef.current = {};
          setAnswers({});
          setDrawings({});
        }
      }

      // 1. Sauvegarder l'identité permanente de l'élève
      localStorage.setItem('ib_permanent_matricule', cleanNum);
      localStorage.setItem('ib_permanent_student_name', cleanName);
      localStorage.setItem('ib_student_session', JSON.stringify({ accessCode: evalData.accessCode, studentNumber: cleanNum, studentName: cleanName }));

      // 4. Charger l'évaluation et le brouillon existant
      evaluationRef.current = evalData;
      studentNumberRef.current = cleanNum;
      studentNameRef.current = cleanName;
      isLockedAlreadyRef.current = false;

      let restoredAnswers: Record<string, string> = {};
      let restoredDrawings: Record<string, string> = {};
      let restoredDesignAttachments: DesignStudentAttachment[] = [];
      const draftKey = `draft_eval_${evalData.accessCode}_${cleanNum}`;
      const savedDraft = localStorage.getItem(draftKey);
      if (savedDraft) {
        try {
          const parsed = JSON.parse(savedDraft);
          if (parsed.answers) restoredAnswers = parsed.answers;
          if (parsed.drawings) restoredDrawings = parsed.drawings;
          if (Array.isArray(parsed.designAttachments)) restoredDesignAttachments = parsed.designAttachments;
        } catch {}
      }
      answersRef.current = restoredAnswers;
      drawingsRef.current = restoredDrawings;
      designAttachmentsRef.current = restoredDesignAttachments;
      setAnswers(restoredAnswers);
      setDrawings(restoredDrawings);
      setDesignAttachments(restoredDesignAttachments);
      setEvaluation(evalData);

      // 5. Marquer atomiquement uniquement le matricule de CET élève (sans écraser les autres élèves connectés)
      if (evalData.studentAccessCodes && evalData.studentAccessCodes.length > 0) {
        const hasMatch = evalData.studentAccessCodes.some(
          sc => sc.studentNumber && normalizeMatricule(sc.studentNumber) === enteredMat
        );
        if (hasMatch) {
          evalData.studentAccessCodes = evalData.studentAccessCodes.map(sc => {
            if (sc.studentNumber && normalizeMatricule(sc.studentNumber) === enteredMat) {
              return {
                ...sc,
                studentName: sc.studentName || cleanName,
                studentNumber: sc.studentNumber || cleanNum,
                isUsed: true,
                usedAt: sc.usedAt || new Date().toISOString(),
                allowedRetake: sc.allowedRetake,
              };
            }
            return sc;
          });
          markStudentAccessUsed({
            evaluationId: evalData.id,
            accessCode: evalData.accessCode,
            studentNumber: cleanNum,
            studentName: cleanName,
            consumeRetake: false,
          }).catch(() => {});
        }
      }

      // Enregistrer immédiatement une session de brouillon 'in_progress' sur MongoDB pour zéro perte
      setTimeout(() => {
        triggerServerAutoSave(true);
      }, 400);

      // 6. Réinitialiser la surveillance et activer le mode plein écran (SAUF pour Design : aucune clôture automatique)
      hasTriggeredViolationRef.current = false;
      if (!isDesignSubject(evalData.subject)) {
        await enterFullscreen();
      }
    } catch (err: any) {
      setLoginError(err.message || 'Erreur lors de la validation du code.');
    } finally {
      setIsValidating(false);
    }
  };

  // Mise à jour de la réponse (synchronisation SYNCHRONE des refs avant setState + auto-save local & MongoDB)
  const handleResponseChange = (key: string, value: string) => {
    if (isLockedAlreadyRef.current) return;
    const next = { ...answersRef.current, [key]: value };
    answersRef.current = next;
    setAnswers(next);
    autoSaveDraftAnswers(next, drawingsRef.current);
  };

  // Insertion de symboles mathématiques, parenthèses (), accolades {}, crochets [] dans le textarea ciblé
  const handleInsertMathSymbol = (key: string, symbol: string, cursorOffset?: number) => {
    if (isLockedAlreadyRef.current) return;
    setActiveTextareaKey(key);
    const textarea = document.getElementById(`textarea_${key}`) as HTMLTextAreaElement | null;
    const current = answersRef.current[key] || '';

    let updated = current;
    let newCursorPos = current.length + symbol.length + (cursorOffset || 0);

    if (textarea && typeof textarea.selectionStart === 'number' && typeof textarea.selectionEnd === 'number') {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selectedText = current.substring(start, end);

      // Si l'élève a sélectionné du texte et clique sur ( ), { }, [ ], | |, √( ), ∛( ), on entoure la sélection !
      if (selectedText && cursorOffset === -1 && symbol.length >= 2) {
        const openPart = symbol.slice(0, symbol.length - 1);
        const closePart = symbol.slice(symbol.length - 1);
        const wrapped = `${openPart}${selectedText}${closePart}`;
        updated = current.substring(0, start) + wrapped + current.substring(end);
        newCursorPos = start + wrapped.length;
      } else {
        updated = current.substring(0, start) + symbol + current.substring(end);
        newCursorPos = start + symbol.length + (cursorOffset || 0);
      }

      setTimeout(() => {
        try {
          textarea.focus();
          textarea.setSelectionRange(newCursorPos, newCursorPos);
        } catch {}
      }, 20);
    } else {
      updated = current + symbol;
    }

    handleResponseChange(key, updated);
  };

  // Sauvegarde d'un tracé géométrique ou dessin d'art (synchronisation SYNCHRONE des refs + enregistrement serveur immédiat)
  const handleSaveDrawing = (dataUrl: string) => {
    if (!drawingModalTarget || isLockedAlreadyRef.current) return;
    const next = { ...drawingsRef.current, [drawingModalTarget]: dataUrl };
    drawingsRef.current = next;
    setDrawings(next);
    autoSaveDraftAnswers(answersRef.current, next, true);
    setDrawingModalTarget(null);
  };

  // Capture instantanée triple-sécurité (brouillon local + refs React + champs DOM en cours de frappe)
  // afin de garantir qu'aucune copie vierge ne soit jamais envoyée si l'élève a déjà saisi une réponse.
  const collectLatestAnswersAndDrawings = (): {
    mergedAnswers: Record<string, string>;
    mergedDrawings: Record<string, string>;
  } => {
    const mergedAnswers: Record<string, string> = {};
    const mergedDrawings: Record<string, string> = {};

    // 1. Socle de sécurité depuis le brouillon localStorage
    try {
      const curEval = evaluationRef.current || evaluation;
      const curNum = (studentNumberRef.current || studentNumber).trim();
      if (curEval && curNum) {
        const raw =
          localStorage.getItem(`draft_eval_${curEval.accessCode}_${curNum}`) ||
          (curEval.id ? localStorage.getItem(`draft_eval_${curEval.id}_${curNum}`) : null);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.answers && typeof parsed.answers === 'object') {
            Object.entries(parsed.answers).forEach(([k, v]) => {
              if (typeof v === 'string' && v.trim().length > 0) mergedAnswers[k] = v;
            });
          }
          if (parsed?.drawings && typeof parsed.drawings === 'object') {
            Object.entries(parsed.drawings).forEach(([k, v]) => {
              if (typeof v === 'string' && v.length > 0) mergedDrawings[k] = v;
            });
          }
        }
      }
    } catch {}

    // 2. Superposer les refs React les plus récentes (préserve le brouillon si la ref était vide/non initialisée)
    const refHasAnyAnswer = Object.values(answersRef.current || {}).some(
      v => typeof v === 'string' && v.trim().length > 0
    );
    Object.entries(answersRef.current || {}).forEach(([k, v]) => {
      if (typeof v === 'string') {
        if (refHasAnyAnswer || v.trim().length > 0 || !(k in mergedAnswers)) {
          mergedAnswers[k] = v;
        }
      }
    });
    const refHasAnyDrawing = Object.values(drawingsRef.current || {}).some(
      v => typeof v === 'string' && v.length > 0
    );
    if (refHasAnyDrawing) {
      Object.entries(drawingsRef.current || {}).forEach(([k, v]) => {
        if (typeof v === 'string' && v.length > 0) {
          mergedDrawings[k] = v;
        }
      });
    }

    // 3. Lire directement les <textarea id="textarea_..."> montés dans le DOM (capture même la dernière frappe en cours)
    try {
      if (typeof document !== 'undefined') {
        const textareas = document.querySelectorAll<HTMLTextAreaElement>('textarea[id^="textarea_"]');
        textareas.forEach(ta => {
          const key = ta.id.replace(/^textarea_/, '');
          if (key && typeof ta.value === 'string' && ta.value.trim().length > 0) {
            mergedAnswers[key] = ta.value;
          }
        });
      }
    } catch {}

    answersRef.current = mergedAnswers;
    drawingsRef.current = mergedDrawings;
    return { mergedAnswers, mergedDrawings };
  };

  // ── Calcul de l'avancement global ──────────────────────────────────────────
  const isMathSubject = /math/i.test(evaluation?.subject || '');
  const isArtSubject = /art|plastique|visuel|dessin|design/i.test(evaluation?.subject || '');

  let totalQuestionsCount = 0;
  let answeredQuestionsCount = 0;

  if (evaluation) {
    evaluation.assessments.forEach(crit => {
      (crit.exercises || []).forEach((ex, exIdx) => {
        const subQuestions = getExerciseSubQuestions(ex, crit.criterion, crit.strands);
        if (subQuestions.length > 0) {
          subQuestions.forEach((_, sIdx) => {
            totalQuestionsCount++;
            const subKey = `${crit.criterion}_${exIdx}_sub_${sIdx}`;
            if ((answers[subKey] && answers[subKey].trim().length > 0) || Boolean(drawings[subKey])) {
              answeredQuestionsCount++;
            }
          });
        } else {
          totalQuestionsCount++;
          const key = `${crit.criterion}_${exIdx}`;
          if ((answers[key] && answers[key].trim().length > 0) || Boolean(drawings[key])) {
            answeredQuestionsCount++;
          }
        }
      });
    });
  }

  // ── SÉCURITÉ DE PASSATION & PROTECTION DU PROCESSUS D'EXAMEN ──
  const isTakingExam = Boolean(evaluation && !existingSubmission && !isLockedAlready);

  // Construction du payload de soumission synchronisé avec l'état le plus récent (DOM + Refs + Brouillon)
  const buildSubmissionPayload = () => {
    const curEval = evaluationRef.current || evaluation;
    if (!curEval) return null;
    const { mergedAnswers: curAnswers, mergedDrawings: curDrawings } = collectLatestAnswersAndDrawings();
    const curNum = (studentNumberRef.current || studentNumber).trim();
    const curName = (studentNameRef.current || studentName).trim();
    const isEnSubject = isEnglishSubject(curEval.subject);

    const formattedAnswers: StudentAnswer[] = [];

    (curEval.assessments || []).forEach(crit => {
      (crit.exercises || []).forEach((ex, exIdx) => {
        const mainKey = `${crit.criterion}_${exIdx}`;
        const strand = resolveStrandForQuestion(crit.criterion, crit.strands, ex, exIdx, isEnSubject);
        const subQuestions = getExerciseSubQuestions(ex, crit.criterion, crit.strands);

        let combinedResponse = '';
        const subAnswersMap: Record<string, { response: string; drawingDataUrl?: string }> = {};

        if (subQuestions.length > 0) {
          const parts: string[] = [];
          subQuestions.forEach((sub, sIdx) => {
            const subKey = `${crit.criterion}_${exIdx}_sub_${sIdx}`;
            const subResp = curAnswers[subKey] || '';
            const subDraw = curDrawings[subKey];
            const subId = sub.id || `sub_${sIdx + 1}`;
            subAnswersMap[subId] = {
              response: subResp,
              drawingDataUrl: subDraw,
            };
            parts.push(`${sub.label} ${subResp || '(Sans réponse)'}`);
          });
          combinedResponse = parts.join('\n\n');
        } else {
          combinedResponse = curAnswers[mainKey] || '';
        }

        formattedAnswers.push({
          criterion: crit.criterion,
          exerciseIndex: exIdx,
          exerciseTitle: ex.title,
          criterionReference: ex.criterionReference,
          strandIndex: strand.roman,
          strandText: strand.description,
          questionType: ex.type || 'open',
          questionContent: ex.content,
          studentResponse: combinedResponse,
          drawingDataUrl: curDrawings[mainKey],
          subAnswers: Object.keys(subAnswersMap).length > 0 ? subAnswersMap : undefined,
        });
      });
    });

    return {
      evaluationId: curEval.id,
      accessCode: curEval.accessCode,
      studentNumber: curNum,
      studentName: curName,
      isLocked: true,
      answers: formattedAnswers,
      ...(isDesignSubject(curEval.subject) ? { designAttachments: designAttachmentsRef.current || [] } : {}),
    };
  };

  useEffect(() => {
    handleSubmitRef.current = handleSubmitEvaluation;
  });

  // ── Enregistrement automatique périodique sur le serveur toutes les 12s & dès retour réseau ──
  useEffect(() => {
    if (!isTakingExam) return;

    const interval = setInterval(() => {
      if (isDirtyForServerRef.current || !lastSyncedPayloadSigRef.current) {
        triggerServerAutoSave(false);
      }
    }, 12000);

    const handleBackOnline = () => {
      triggerServerAutoSave(true);
    };
    window.addEventListener('online', handleBackOnline);

    return () => {
      clearInterval(interval);
      window.removeEventListener('online', handleBackOnline);
      if (autoSaveDebounceRef.current) {
        clearTimeout(autoSaveDebounceRef.current);
        autoSaveDebounceRef.current = null;
      }
    };
  }, [isTakingExam]);

  // Gestion de la saisie au clavier virtuel pour tablette
  const handleVirtualInsertText = (text: string, cursorOffset = 0) => {
    if (!activeTextareaKey || isLockedAlready) return;
    const textarea = document.getElementById(`textarea_${activeTextareaKey}`) as HTMLTextAreaElement | null;
    const current = answers[activeTextareaKey] || '';
    let updated = current;
    let newCursorPos = current.length + text.length + cursorOffset;

    if (textarea && typeof textarea.selectionStart === 'number' && typeof textarea.selectionEnd === 'number') {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      updated = current.substring(0, start) + text + current.substring(end);
      newCursorPos = start + text.length + cursorOffset;

      setTimeout(() => {
        try {
          textarea.focus();
          textarea.setSelectionRange(newCursorPos, newCursorPos);
        } catch {}
      }, 10);
    } else {
      updated = current + text;
    }

    handleResponseChange(activeTextareaKey, updated);
  };

  const handleVirtualBackspace = () => {
    if (!activeTextareaKey || isLockedAlready) return;
    const textarea = document.getElementById(`textarea_${activeTextareaKey}`) as HTMLTextAreaElement | null;
    const current = answers[activeTextareaKey] || '';
    if (!current) return;

    let updated = current;
    let newCursorPos = current.length - 1;

    if (textarea && typeof textarea.selectionStart === 'number' && typeof textarea.selectionEnd === 'number') {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      if (start !== end) {
        updated = current.substring(0, start) + current.substring(end);
        newCursorPos = start;
      } else if (start > 0) {
        updated = current.substring(0, start - 1) + current.substring(end);
        newCursorPos = start - 1;
      }

      setTimeout(() => {
        try {
          textarea.focus();
          textarea.setSelectionRange(newCursorPos, newCursorPos);
        } catch {}
      }, 10);
    } else {
      updated = current.slice(0, -1);
    }

    handleResponseChange(activeTextareaKey, updated);
  };

  // ── PLEIN ÉCRAN PERSISTANT, CONFIRMATION AVANT SORTIE & ENVOI AUTO SUR FERMETURE D'ONGLET ──
  // RÈGLES :
  // - Avant toute clôture liée à une sortie de page / Échap / Retour navigateur : afficher un message de confirmation
  //   avertissant que quitter la page clôture l'examen et envoie immédiatement toutes les réponses déjà saisies.
  // - Sauf en cas de fermeture de l'onglet (pagehide/unload) : toutes les réponses déjà saisies sont envoyées
  //   automatiquement et immédiatement en soumission finale.
  useEffect(() => {
    if (!isTakingExam) return;

    const curIsDesign = isDesignSubject((evaluationRef.current || evaluation)?.subject);

    examStartTimeRef.current = Date.now();
    hasTriggeredViolationRef.current = false;
    hasBeaconSubmittedOnUnloadRef.current = false;

    // ═══════════════════════════════════════════════════════════════════════════
    // MATIÈRE DESIGN UNIQUEMENT : AUCUNE CLÔTURE AUTOMATIQUE !
    // L'élève peut quitter, changer d'onglet, fermer et reprendre à tout moment.
    // On sauvegarde simplement en brouillon ('in_progress') jusqu'à l'envoi manuel de sa copie.
    // ═══════════════════════════════════════════════════════════════════════════
    if (curIsDesign) {
      const saveDesignDraftOnly = (useBeacon = false) => {
        if (isLockedAlreadyRef.current || isSubmittingRef.current) return;
        const { mergedAnswers, mergedDrawings } = collectLatestAnswersAndDrawings();
        autoSaveDraftAnswers(mergedAnswers, mergedDrawings, false);
        const draftPayload = buildSubmissionPayload();
        if (draftPayload && draftPayload.studentNumber && draftPayload.studentName) {
          if (useBeacon) {
            sendBeaconAutoSave({ ...draftPayload, isLocked: false }, 'autosave');
          } else {
            triggerServerAutoSave(true);
          }
        }
      };

      const onVisibility = () => {
        if (document.visibilityState === 'hidden') saveDesignDraftOnly(true);
      };
      const onBlur = () => saveDesignDraftOnly(false);
      const onPageHide = () => saveDesignDraftOnly(true);

      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('blur', onBlur);
      window.addEventListener('pagehide', onPageHide);

      return () => {
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('pagehide', onPageHide);
      };
    }

    // Garde d'historique navigateur pour intercepter le bouton "Précédent" / geste retour tablette
    try {
      window.history.pushState({ ibExamGuard: true }, '', window.location.href);
    } catch {}

    // Activer immédiatement le plein écran dès le lancement de l'épreuve
    enterFullscreen();

    // Demande de confirmation avant clôture & envoi (sauvegarde instantanée des réponses saisies)
    const requestExitConfirmation = (reason: string) => {
      if (isSubmittingRef.current || isLockedAlreadyRef.current) return;
      const { mergedAnswers, mergedDrawings } = collectLatestAnswersAndDrawings();
      autoSaveDraftAnswers(mergedAnswers, mergedDrawings, true);
      if (!exitConfirmInfoRef.current) {
        setExitConfirmInfo({ reason });
      }
    };

    // Envoi automatique immédiat et définitif en cas de fermeture de l'onglet ou de la fenêtre
    const finalizeAndSendOnTabClose = () => {
      if (isLockedAlreadyRef.current || isSubmittingRef.current || hasBeaconSubmittedOnUnloadRef.current) return;
      hasBeaconSubmittedOnUnloadRef.current = true;

      const payload = buildSubmissionPayload();
      if (!payload || !payload.studentNumber || !payload.studentName) return;

      const closeReason = "Fermeture de l'onglet — Copie enregistrée et envoyée automatiquement.";
      sendBeaconAutoSave(
        {
          ...payload,
          isLocked: true,
          autoClosed: true,
          submissionReason: closeReason,
        },
        'submit'
      );

      // Verrouillage local immédiat (sans effacer la file d'attente de synchronisation)
      try {
        const cleanNum = payload.studentNumber.trim();
        const cleanCode = (payload.accessCode || '').trim().toUpperCase();
        localStorage.setItem(`ib_locked_${payload.accessCode}_${cleanNum}`, 'true');
        if (cleanCode) localStorage.setItem(`ib_locked_${cleanCode}_${cleanNum}`, 'true');
        if (payload.evaluationId) {
          localStorage.setItem(`ib_locked_${payload.evaluationId}_${cleanNum}`, 'true');
        }
        localStorage.removeItem(`timer_${payload.accessCode}_${cleanNum}`);
        localStorage.removeItem(`timer_end_${payload.accessCode}_${cleanNum}`);
      } catch {}
    };

    // 1. Suivi de l'état plein écran : si l'élève sort du plein écran, afficher la confirmation avant clôture
    const handleFullscreenChange = () => {
      const activeFs = Boolean(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      );
      setIsFullscreen(activeFs);
      if (activeFs) {
        fullscreenEngagedRef.current = true;
      } else if (
        fullscreenEngagedRef.current &&
        !isSubmittingRef.current &&
        !isLockedAlreadyRef.current &&
        document.visibilityState === 'visible'
      ) {
        requestExitConfirmation(
          "Sortie de la page / mode plein écran — Évaluation clôturée et réponses envoyées."
        );
        return;
      }
      const { mergedAnswers, mergedDrawings } = collectLatestAnswersAndDrawings();
      autoSaveDraftAnswers(mergedAnswers, mergedDrawings);
    };

    // 2. Bouton Retour navigateur / geste retour tablette : rester sur la page et afficher la confirmation
    const handlePopState = () => {
      if (isSubmittingRef.current || isLockedAlreadyRef.current) return;
      try {
        window.history.pushState({ ibExamGuard: true }, '', window.location.href);
      } catch {}
      requestExitConfirmation(
        "Tentative de quitter la page de l'examen (bouton Retour) — Évaluation clôturée et réponses envoyées."
      );
    };

    // 3. Menu contextuel : autoriser la sélection et le copier-coller dans l'évaluation
    const handleContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || (target as any).isContentEditable);
      const hasSelection = Boolean(window.getSelection()?.toString().trim());
      if (isInput || hasSelection) {
        return true;
      }
      e.preventDefault();
      return false;
    };

    // 4. Touche Échap (Escape) : fermer une sous-modale si ouverte, sinon afficher la confirmation avant clôture
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();

        // Si une sous-fenêtre outil est ouverte (zoom, calculatrice, dessin, confirmation), la fermer sans quitter l'examen
        if (zoomedDocRef.current) {
          setZoomedDoc(null);
          return;
        }
        if (isCalculatorOpenRef.current) {
          setIsCalculatorOpen(false);
          return;
        }
        if (drawingModalTargetRef.current) {
          setDrawingModalTarget(null);
          return;
        }
        if (showConfirmSubmitRef.current) {
          setShowConfirmSubmit(false);
          return;
        }
        if (exitConfirmInfoRef.current) {
          return;
        }

        if (!isSubmittingRef.current && !isLockedAlreadyRef.current) {
          requestExitConfirmation(
            "Touche Échap pressée pour quitter l'examen — Évaluation clôturée et réponses envoyées."
          );
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'x', 'a', 'C', 'V', 'X', 'A'].includes(e.key)) {
        return;
      }
      if (
        (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) ||
        (e.ctrlKey && (e.key === 'r' || e.key === 'R'))
      ) {
        e.preventDefault();
        e.stopPropagation();
        requestExitConfirmation(
          "Raccourci de sortie / actualisation — Évaluation clôturée et réponses envoyées."
        );
      }
    };

    // Maintenir le plein écran persistant au moindre clic si le navigateur attendait un geste utilisateur
    const handleEnsureFullscreen = () => {
      if (
        isSubmittingRef.current ||
        isLockedAlreadyRef.current ||
        hasTriggeredViolationRef.current ||
        exitConfirmInfoRef.current
      ) {
        return;
      }
      const activeFs = Boolean(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      );
      if (!activeFs && !fullscreenEngagedRef.current) {
        enterFullscreen();
      }
    };

    // 5. Sauvegarde continue en brouillon (local + serveur résistant à la fermeture)
    const flushAutoSaveNow = (useBeacon = false) => {
      if (isLockedAlreadyRef.current || isSubmittingRef.current) return;
      const { mergedAnswers, mergedDrawings } = collectLatestAnswersAndDrawings();
      autoSaveDraftAnswers(mergedAnswers, mergedDrawings, false);
      const draftPayload = buildSubmissionPayload();
      if (draftPayload && draftPayload.studentNumber && draftPayload.studentName) {
        if (useBeacon) {
          sendBeaconAutoSave(draftPayload, 'autosave');
        } else {
          triggerServerAutoSave(true);
        }
      }
    };

    const handleVisibilityChange = () => {
      flushAutoSaveNow(document.visibilityState === 'hidden');
    };

    const handleWindowBlur = () => {
      flushAutoSaveNow(false);
    };

    // 6. Fermeture de l'onglet : avertissement navigateur + sauvegarde immédiate, puis envoi définitif auto sur pagehide/unload
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isLockedAlreadyRef.current || isSubmittingRef.current) return;
      flushAutoSaveNow(true);
      e.preventDefault();
      e.returnValue =
        "Attention : si vous fermez cet onglet, votre examen sera clôturé et vos réponses déjà saisies seront envoyées automatiquement.";
      return e.returnValue;
    };

    const handlePageHide = () => {
      finalizeAndSendOnTabClose();
    };

    const handleUnload = () => {
      finalizeAndSendOnTabClose();
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('msfullscreenchange', handleFullscreenChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('pointerdown', handleEnsureFullscreen);
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('unload', handleUnload);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('msfullscreenchange', handleFullscreenChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('pointerdown', handleEnsureFullscreen);
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('unload', handleUnload);
    };
  }, [isTakingExam]);

  // ── Soumission de la copie (envoi manuel OU clôture automatique avec garantie serveur) ──
  const handleSubmitEvaluation = async (forceAutoSubmit = false, reason = '') => {
    const curEval = evaluationRef.current || evaluation;
    if (!curEval || isSubmittingRef.current || isLockedAlreadyRef.current) return;

    // Verrouillage synchrone immédiat anti double-déclenchement
    isSubmittingRef.current = true;
    hasTriggeredViolationRef.current = true;
    setExitConfirmInfo(null);
    if (autoSaveDebounceRef.current) {
      clearTimeout(autoSaveDebounceRef.current);
      autoSaveDebounceRef.current = null;
    }

    if (reason) {
      setTerminatedReason(reason);
    }

    setIsSubmitting(true);
    try {
      const { mergedAnswers: curAnswers, mergedDrawings: curDrawings } = collectLatestAnswersAndDrawings();
      const curNum = (studentNumberRef.current || studentNumber).trim();
      const curName = (studentNameRef.current || studentName).trim();
      const isEnSubject = isEnglishSubject(curEval.subject);

      const formattedAnswers: StudentAnswer[] = [];

      (curEval.assessments || []).forEach(crit => {
        (crit.exercises || []).forEach((ex, exIdx) => {
          const mainKey = `${crit.criterion}_${exIdx}`;
          const strand = resolveStrandForQuestion(crit.criterion, crit.strands, ex, exIdx, isEnSubject);
          const subQuestions = getExerciseSubQuestions(ex, crit.criterion, crit.strands);

          let combinedResponse = '';
          const subAnswersMap: Record<string, { response: string; drawingDataUrl?: string }> = {};

          if (subQuestions.length > 0) {
            const parts: string[] = [];
            subQuestions.forEach((sub, sIdx) => {
              const subKey = `${crit.criterion}_${exIdx}_sub_${sIdx}`;
              const subResp = curAnswers[subKey] || '';
              const subDraw = curDrawings[subKey];
              const subId = sub.id || `sub_${sIdx + 1}`;
              subAnswersMap[subId] = {
                response: subResp,
                drawingDataUrl: subDraw,
              };
              parts.push(`${sub.label} ${subResp || '(Sans réponse)'}`);
            });
            combinedResponse = parts.join('\n\n');
          } else {
            combinedResponse = curAnswers[mainKey] || '';
          }

          formattedAnswers.push({
            criterion: crit.criterion,
            exerciseIndex: exIdx,
            exerciseTitle: ex.title,
            criterionReference: ex.criterionReference,
            strandIndex: strand.roman,
            strandText: strand.description,
            questionType: ex.type || 'open',
            questionContent: ex.content,
            studentResponse: combinedResponse,
            drawingDataUrl: curDrawings[mainKey],
            subAnswers: Object.keys(subAnswersMap).length > 0 ? subAnswersMap : undefined,
          });
        });
      });

      const submissionPayload = {
        evaluationId: curEval.id,
        accessCode: curEval.accessCode,
        studentNumber: curNum,
        studentName: curName,
        isLocked: true,
        autoClosed: Boolean(forceAutoSubmit),
        submissionReason:
          reason || (forceAutoSubmit ? 'Clôture automatique de l\'évaluation' : 'Soumission manuelle par l\'élève'),
        answers: formattedAnswers,
        ...(isDesignSubject(curEval.subject) ? { designAttachments: designAttachmentsRef.current || [] } : {}),
      };

      setSubmitRetryNotice('Enregistrement sécurisé sur le serveur en cours...');
      const submitResult = await submitStudentEvaluationGuaranteed(
        submissionPayload,
        (attempt, max) => {
          setSubmitRetryNotice(`Réseau chargé — nouvelle tentative automatique (${attempt}/${max})...`);
        }
      );

      const submission = submitResult.submission;
      setSubmissionSyncStatus(submitResult.syncedToServer ? 'synced' : 'pending_retry');
      setSubmitRetryNotice(null);

      // Le verrouillage du matricule côté serveur est déjà effectué atomiquement dans /api/online-evaluations?action=submit
      // sans jamais écraser les autres élèves qui soumettent en même temps.
      const cleanNum = curNum;
      const cleanCode = curEval.accessCode.trim().toUpperCase();

      // VERROUILLAGE DÉFINITIF EN LOCAL (avec purge préalable des brouillons pour éviter tout dépassement de quota)
      try {
        localStorage.removeItem(`draft_eval_${curEval.accessCode}_${cleanNum}`);
        localStorage.removeItem(`draft_eval_${cleanCode}_${cleanNum}`);
        if (curEval.id) {
          localStorage.removeItem(`draft_eval_${curEval.id}_${cleanNum}`);
        }
        localStorage.removeItem(`timer_${curEval.accessCode}_${cleanNum}`);
        localStorage.removeItem(`timer_end_${curEval.accessCode}_${cleanNum}`);

        const lockKey = `ib_locked_${curEval.accessCode}_${cleanNum}`;
        localStorage.setItem(lockKey, 'true');
        localStorage.setItem(`ib_locked_${cleanCode}_${cleanNum}`, 'true');
        if (curEval.id) {
          localStorage.setItem(`ib_locked_${curEval.id}_${cleanNum}`, 'true');
        }
      } catch (storageErr) {
        console.warn('Avertissement stockage local lors du verrouillage:', storageErr);
      }

      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);

      // Quitter le plein écran dès la remise
      try {
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        }
      } catch {}

      isLockedAlreadyRef.current = true;
      setExistingSubmission(submission);
      setIsLockedAlready(true);
      setShowConfirmSubmit(false);
    } catch (err: any) {
      setSubmitRetryNotice(null);
      alert(`Erreur lors de la remise : ${err.message || 'Impossible de soumettre la copie'}`);
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // VUE 1 : ÉCRAN DE CONNEXION ÉLÈVE
  // ═══════════════════════════════════════════════════════════════════════════
  if (!evaluation) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-purple-950 via-slate-900 to-indigo-950 flex flex-col justify-between p-4 sm:p-6 text-white">
        <header className="flex items-center justify-between max-w-5xl mx-auto w-full py-2">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-purple-600 rounded-xl flex items-center justify-center font-black text-white shadow-lg">
              PEI
            </div>
            <div>
              <h1 className="font-bold text-sm tracking-wide text-purple-200">Évaluation Critériée en Ligne</h1>
              <p className="text-[11px] text-purple-400">Portail officiel des élèves · Baccalauréat International</p>
            </div>
          </div>
          <button
            onClick={onExit}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/20 rounded-xl text-xs font-semibold transition"
          >
            <LogOut size={14} /> Retour à l'accueil
          </button>
        </header>

        <main className="max-w-md mx-auto w-full my-8">
          <div className="bg-white text-slate-900 rounded-3xl p-6 sm:p-8 shadow-2xl border border-purple-200/20 animate-fadeIn">
            <div className="text-center mb-6">
              <div className="w-16 h-16 bg-purple-100 text-purple-700 rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-inner">
                <ShieldCheck size={32} />
              </div>
              <h2 className="text-xl font-black text-slate-800">Espace Évaluation Élève</h2>
              <p className="text-xs text-slate-500 mt-1">
                Saisissez votre code d'accès et vos identifiants d'élève pour composer
              </p>
            </div>

            {loginError && (
              <div className="mb-4 bg-rose-50 border border-rose-200 text-rose-700 p-3 rounded-xl text-xs flex items-start gap-2">
                <AlertCircle size={16} className="text-rose-600 flex-shrink-0 mt-0.5" />
                <span>{loginError}</span>
              </div>
            )}

            {previewedIsDesign ? (
              <div className="mb-4 bg-teal-50/95 border-2 border-teal-300 text-teal-950 p-4 rounded-2xl text-xs space-y-2 shadow-xs">
                <div className="flex items-center gap-2 font-black text-teal-900 text-sm">
                  <ShieldCheck size={18} className="text-teal-700 flex-shrink-0" />
                  <span>🎨 Mode Projet Design — Reprise libre sans clôture automatique</span>
                </div>
                <p className="text-[11px] leading-relaxed text-teal-900 font-medium">
                  Pour la matière <strong>Design</strong>, vous pouvez enregistrer votre travail, importer vos images et vidéos, et <strong>revenir continuer à tout moment</strong> avec ce code et votre matricule.
                </p>
                <div className="bg-white/85 p-2.5 rounded-xl border border-teal-200 text-[11px] text-teal-800 font-bold">
                  ✓ Votre évaluation ne sera clôturée et verrouillée que lorsque vous cliquerez volontairement sur « Soumettre ma copie ».
                </div>
              </div>
            ) : (
              <div className="mb-4 bg-amber-50/90 border-2 border-amber-300 text-amber-950 p-4 rounded-2xl text-xs space-y-2 shadow-xs">
                <div className="flex items-center gap-2 font-black text-amber-900 text-sm">
                  <ShieldCheck size={18} className="text-amber-700 flex-shrink-0" />
                  <span>Mode Examen Sécurisé & Plein Écran Obligatoire</span>
                </div>
                <p className="text-[11px] leading-relaxed text-amber-900 font-medium">
                  Dès que vous cliquerez sur <strong>« Commencer l'évaluation »</strong>, votre navigateur passera obligatoirement en <strong>plein écran</strong>.
                </p>
                <div className="bg-white/80 p-2.5 rounded-xl border border-amber-200 text-[11px] text-rose-700 font-bold">
                  ⚠️ Il est formellement interdit de quitter le plein écran ou d'ouvrir un autre onglet. Si vous le faites, votre examen sera <u>automatiquement terminé et remis</u>.
                </div>
              </div>
            )}

            <form onSubmit={handleValidateAccess} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                  Code d'accès de l'évaluation <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={accessCode}
                    onChange={e => setAccessCode(e.target.value.toUpperCase())}
                    placeholder="Ex: EVAL-4892"
                    className="w-full px-4 py-3 bg-purple-50/50 border-2 border-purple-200 focus:border-purple-600 rounded-xl text-base font-mono font-black text-purple-900 tracking-wider text-center focus:outline-none transition uppercase"
                    required
                    autoFocus
                  />
                </div>
                <p className="text-[11px] text-slate-400 mt-1">Fourni au tableau ou par votre enseignant</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                  N° d'inscription / Matricule obligatoire <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={studentNumber}
                  onChange={e => setStudentNumber(e.target.value)}
                  placeholder="Saisissez votre matricule exact (ex: PEI1-001)"
                  className="w-full px-4 py-2.5 bg-slate-50 border-2 border-slate-300 focus:border-purple-600 rounded-xl text-sm font-mono font-bold focus:outline-none transition"
                  required
                />
                <p className="text-[11px] text-rose-600 font-semibold mt-1">
                  🔒 Si le matricule saisi est incorrect, l'accès à l'évaluation sera refusé.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                  Nom et Prénom complets <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={studentName}
                  onChange={e => setStudentName(e.target.value)}
                  placeholder="Ex: Mohamed Yasmine"
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 focus:border-purple-600 rounded-xl text-sm focus:outline-none transition font-medium"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={isValidating}
                className="w-full mt-2 py-3.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-bold rounded-xl shadow-lg hover:shadow-xl transition flex items-center justify-center gap-2 text-sm disabled:opacity-60"
              >
                {isValidating ? (
                  <span>Vérification des identifiants…</span>
                ) : (
                  <>
                    <span>Commencer l'évaluation (45 min)</span>
                    <ChevronRight size={18} />
                  </>
                )}
              </button>
            </form>

            <div className="mt-6 pt-4 border-t border-slate-100 text-center">
              <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1">
                <span>🔒</span> Une fois soumise, votre copie est définitivement verrouillée.
              </p>
            </div>
          </div>
        </main>

        <footer className="text-center text-purple-300 text-xs py-2">
          Les Écoles Internationales Al-Kawthar · Système PEI IB
        </footer>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // VUE 2 : COPIE SOUMISE / COPIE CORRIGÉE (CONSULTATION ÉLÈVE)
  // ═══════════════════════════════════════════════════════════════════════════
  if (existingSubmission || isLockedAlready) {
    const isGraded = existingSubmission?.status === 'graded';

    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
        {/* Header */}
        <header className="bg-white border-b border-slate-200 px-6 py-4 sticky top-0 z-30 shadow-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 ${isGraded ? 'bg-emerald-600' : 'bg-purple-600'} text-white rounded-xl flex items-center justify-center font-black`}>
              PEI
            </div>
            <div>
              <h2 className="font-bold text-sm text-slate-800">{evaluation.title}</h2>
              <p className="text-xs text-slate-500">
                Élève : <strong>{existingSubmission?.studentName || studentName}</strong> · {evaluation.subject} ({evaluation.grade})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isGraded ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-900 border border-emerald-300 rounded-xl text-xs font-bold">
                <CheckCircle size={13} className="text-emerald-600" />
                <span>Copie corrigée · Consultation</span>
              </span>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold">
                  <Lock size={13} className="text-amber-700" />
                  <span>Copie transmise · En attente de correction</span>
                </span>
                <button
                  type="button"
                  disabled={isRetryingSync}
                  onClick={async () => {
                    setIsRetryingSync(true);
                    try {
                      const refreshed = await getStudentSubmission(
                        evaluation.accessCode,
                        existingSubmission?.studentNumber || studentNumber,
                        evaluation.id
                      );
                      if (refreshed) {
                        setExistingSubmission(refreshed);
                      }
                    } finally {
                      setIsRetryingSync(false);
                    }
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold rounded-lg transition disabled:opacity-60"
                  title="Vérifier si votre enseignant a déjà publié la correction"
                >
                  {isRetryingSync ? <Loader2 size={13} className="animate-spin" /> : '🔄'}
                  Actualiser ma correction
                </button>
              </>
            )}
            <button
              onClick={() => setShowPrintModal(true)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                isGraded
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <Printer size={15} /> {isGraded ? 'Imprimer / PDF ma copie corrigée' : 'Imprimer ma copie (A4)'}
            </button>
            <button
              onClick={() => {
                setEvaluation(null);
                setExistingSubmission(null);
                setIsLockedAlready(false);
                onExit();
              }}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold transition shadow-xs"
              title="Fermer la session de l'épreuve"
            >
              <LogOut size={14} /> Fermer la session
            </button>
          </div>
        </header>

        {/* Contenu copie verrouillée / corrigée */}
        <main className="max-w-4xl mx-auto w-full p-4 sm:p-6 space-y-6 flex-1">
          {/* Statut de synchronisation serveur (alerte si connexion perdue pendant l'envoi + bouton renvoi immédiat) */}
          {submissionSyncStatus === 'pending_retry' && (
            <div className="bg-orange-50 border-2 border-orange-400 rounded-2xl p-5 text-orange-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
              <div className="flex items-start gap-3">
                <AlertTriangle size={24} className="text-orange-600 flex-shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-black text-orange-900">
                    ⏳ Connexion instable — Vos réponses sont sauvegardées en sécurité et en cours d'envoi au serveur
                  </h3>
                  <p className="text-xs text-orange-800 mt-1">
                    Ne fermez pas encore cette page : le système renvoie automatiquement votre copie toutes les 5 secondes jusqu'à confirmation par le serveur.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isRetryingSync}
                onClick={async () => {
                  setIsRetryingSync(true);
                  try {
                    const res = await flushPendingSubmissions();
                    if (res.remaining === 0) {
                      setSubmissionSyncStatus('synced');
                    }
                  } finally {
                    setIsRetryingSync(false);
                  }
                }}
                className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-black shadow-xs transition flex-shrink-0 disabled:opacity-60"
              >
                {isRetryingSync ? 'Envoi en cours...' : '🔄 Renvoyer au serveur maintenant'}
              </button>
            </div>
          )}

          {submissionSyncStatus === 'synced' && !isGraded && (
            <div className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl px-5 py-3.5 text-emerald-900 flex items-center gap-3 text-xs font-bold">
              <CheckCircle size={20} className="text-emerald-600 flex-shrink-0" />
              <span>
                ✅ Copie enregistrée et confirmée sur le serveur de l'enseignant. Vous pourrez consulter votre copie corrigée ici dès la fin de la correction.
              </span>
            </div>
          )}

          {/* Notification si l'épreuve a été clôturée pour sortie d'écran / changement d'onglet */}
          {terminatedReason && (
            <div className="bg-rose-50 border-2 border-rose-300 rounded-2xl p-5 text-rose-950 flex items-start gap-4">
              <div className="w-12 h-12 bg-rose-600 text-white rounded-2xl flex items-center justify-center flex-shrink-0 shadow-md">
                <AlertCircle size={26} />
              </div>
              <div>
                <h3 className="text-base font-black text-rose-900">
                  ⚠️ Évaluation terminée et clôturée automatiquement
                </h3>
                <p className="text-xs text-rose-800 mt-1 leading-relaxed font-medium">
                  {terminatedReason}
                </p>
                <p className="text-[11px] text-rose-700 mt-1">
                  Toutes les réponses saisies jusqu'à cet instant ont été sauvegardées et transmises à l'enseignant.
                </p>
              </div>
            </div>
          )}

          <div className={`${isGraded ? 'bg-emerald-50 border-emerald-300 text-emerald-950' : 'bg-amber-50 border-amber-300 text-amber-950'} border-2 rounded-2xl p-5 flex items-start gap-4`}>
            <div className={`w-12 h-12 ${isGraded ? 'bg-emerald-600' : 'bg-amber-500'} text-white rounded-2xl flex items-center justify-center flex-shrink-0 shadow-md`}>
              {isGraded ? <Award size={26} /> : <Lock size={26} />}
            </div>
            <div>
              <h3 className="text-base font-black">
                {isGraded ? '🎉 Votre copie a été corrigée par votre enseignant' : '🔒 Copie définitivement transmise et verrouillée'}
              </h3>
              <p className={`text-xs ${isGraded ? 'text-emerald-900' : 'text-amber-800'} mt-1 leading-relaxed`}>
                {isGraded
                  ? `Consultez ci-dessous vos notes attribuées séparément pour chaque critère PEI (/8), les remarques sur chaque exercice ainsi que l'appréciation générale de votre professeur.`
                  : `Votre évaluation pour le code ${evaluation.accessCode} a été soumise avec succès. Dès que votre enseignant aura terminé la correction, vous pourrez revenir avec ce même code pour consulter votre copie corrigée.`}
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-2">
                {existingSubmission?.submittedAt && (
                  <span className={`inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${isGraded ? 'text-emerald-800 bg-emerald-100' : 'text-amber-700 bg-amber-100'}`}>
                    Remise le : {new Date(existingSubmission.submittedAt).toLocaleString('fr-FR')}
                  </span>
                )}
                {isGraded && existingSubmission?.gradedAt && (
                  <span className="inline-block text-[11px] font-semibold text-purple-800 bg-purple-100 px-2.5 py-0.5 rounded-full">
                    Corrigée le : {new Date(existingSubmission.gradedAt).toLocaleString('fr-FR')}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Tableau des notes séparées par critère si corrigé (JAMAIS de somme ni division) */}
          {isGraded && (
            <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wide">
                  📊 Résultats par critère PEI (notés séparément de 0 à 8 selon le Descripteur de réalisation)
                </h4>
                <span className="bg-purple-50 border border-purple-200 text-purple-900 px-3 py-1 rounded-xl text-[11px] font-bold">
                  Barème officiel IB : 0–8 par critère
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {evaluation.assessments.map(a => {
                  const score = existingSubmission.criteriaScores?.[a.criterion];
                  const hasScore = score !== undefined && score !== null && !Number.isNaN(Number(score));
                  const colors = CRITERION_COLORS[a.criterion] || CRITERION_COLORS.A;
                  const rubricRows = getEffectiveRubricRowsForCriterion(a, evaluation.subject, evaluation.grade);
                  const savedDesc = existingSubmission.criteriaDescriptors?.[a.criterion];
                  const matchedRow = hasScore
                    ? {
                        levelBand: savedDesc?.levelBand || findRubricRowForScore(rubricRows, Number(score), isEnglishSubject(evaluation.subject)).levelBand,
                        descriptor: savedDesc?.descriptor || findRubricRowForScore(rubricRows, Number(score), isEnglishSubject(evaluation.subject)).descriptor,
                      }
                    : null;
                  return (
                    <div key={a.criterion} className={`rounded-xl p-4 border-2 ${colors.border} ${colors.bg} space-y-2`}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`px-2 py-0.5 rounded-md ${colors.badge} text-white text-xs font-black flex-shrink-0`}>
                            Critère {a.criterion}
                          </span>
                          <p className="text-xs font-bold text-slate-800 truncate">{a.criterionName}</p>
                        </div>
                        <span className={`text-lg font-black flex-shrink-0 ${colors.text}`}>
                          {hasScore ? `${score} / ${a.maxPoints || 8}` : 'Non noté'}
                        </span>
                      </div>
                      {matchedRow && (
                        <div className="bg-white/85 rounded-lg p-2.5 border border-slate-200/80 text-[11px] text-slate-700 leading-relaxed">
                          <span className={`font-black text-[10px] uppercase block mb-0.5 ${colors.text}`}>
                            Niveau {matchedRow.levelBand} — Descripteur de réalisation atteint :
                          </span>
                          {matchedRow.descriptor}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {existingSubmission.overallFeedback && (
                <div className="mt-4 bg-purple-50/80 rounded-xl p-3.5 border border-purple-200 text-xs">
                  <span className="font-bold text-purple-900 block mb-1">💬 Appréciation de l'enseignant :</span>
                  <p className="text-slate-700 italic whitespace-pre-wrap">{existingSubmission.overallFeedback}</p>
                </div>
              )}
            </div>
          )}

          {/* Détail des réponses de l'élève */}
          {existingSubmission && existingSubmission.answers?.length > 0 && (
            <div className="space-y-4">
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wide">
                📝 Vos réponses enregistrées et descripteurs de niveau par question
              </h4>
              {existingSubmission.answers.map((ans, idx) => {
                const colors = CRITERION_COLORS[ans.criterion] || CRITERION_COLORS.A;
                const critObj = evaluation.assessments.find(a => a.criterion === ans.criterion);
                const rubricRows = getEffectiveRubricRowsForCriterion(critObj, evaluation.subject, evaluation.grade);
                const hasAnsScore = ans.score !== undefined && ans.score !== null && !Number.isNaN(Number(ans.score));
                const ansRubricMatch = hasAnsScore
                  ? {
                      levelBand: ans.levelBand || scoreToRubricBand(Number(ans.score)),
                      descriptor:
                        ans.matchedDescriptor ||
                        findRubricRowForScore(rubricRows, Number(ans.score), isEnglishSubject(evaluation.subject)).descriptor,
                    }
                  : null;
                return (
                  <div key={idx} className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className={`w-6 h-6 rounded-md ${colors.badge} text-white text-xs font-black flex items-center justify-center`}>
                          {ans.criterion}
                        </span>
                        <span className="font-bold text-sm text-slate-800">
                          <InlineMathText text={ans.exerciseTitle} />
                        </span>
                      </div>
                      {isGraded && hasAnsScore && (
                        <span className={`text-xs font-black ${colors.text} ${colors.light} px-2.5 py-1 rounded-lg border ${colors.border}`}>
                          Niveau {ans.score} / 8 (Bande {ansRubricMatch?.levelBand})
                        </span>
                      )}
                    </div>

                    {/* Descripteur de réalisation atteint pour CETTE question */}
                    {isGraded && ansRubricMatch && (
                      <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl px-3 py-2 text-[11px] text-indigo-950 leading-snug">
                        <span className="font-black text-[10px] uppercase text-indigo-800 block mb-0.5">
                          📋 Descripteur de réalisation correspondant (Critère {ans.criterion} · Niveau {ansRubricMatch.levelBand}) :
                        </span>
                        {ansRubricMatch.descriptor}
                      </div>
                    )}

                    {/* Sous-aspect principal si pas de sous-questions */}
                    {ans.strandIndex && !ans.subAnswers && (
                      <div className="text-red-600 font-bold text-xs bg-red-50/60 px-2.5 py-1 rounded border border-red-200">
                        🔴 Sous-aspect ({ans.strandIndex}) : {ans.strandText}
                      </div>
                    )}

                    <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100 leading-relaxed">
                      <RichExerciseContent content={ans.questionContent} className="text-xs sm:text-xs" />
                    </div>

                    {/* Affichage des réponses par sous-question si présentes */}
                    {ans.subAnswers && Object.keys(ans.subAnswers).length > 0 && Object.values(ans.subAnswers).some(sd => Boolean(sd?.response?.trim() || sd?.drawingDataUrl)) ? (
                      <div className="space-y-3 pt-2">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide block">
                          Détail de vos réponses par sous-question :
                        </span>
                        {Object.entries(ans.subAnswers).map(([subId, subData], subIdx) => (
                          <div key={subId} className="bg-purple-50/40 p-3.5 rounded-xl border border-purple-100 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-xs text-purple-900">
                                Sous-question {subIdx + 1})
                              </span>
                            </div>
                            <p className="text-xs text-slate-800 whitespace-pre-wrap font-mono">
                              {subData.response || '(Aucune réponse)'}
                            </p>
                            {subData.drawingDataUrl && (
                              <div className="mt-2 text-center pt-2 border-t border-purple-100">
                                <span className="text-[10px] font-bold text-slate-500 block mb-1">Tracé / Figure géométrique :</span>
                                <img
                                  src={subData.drawingDataUrl}
                                  alt="Tracé élève"
                                  className="max-h-40 max-w-full mx-auto border border-slate-200 rounded shadow-xs bg-white"
                                />
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide block mb-1">
                          Votre réponse saisie :
                        </span>
                        <p className="text-xs text-slate-800 whitespace-pre-wrap bg-purple-50/40 p-3 rounded-xl border border-purple-100 leading-relaxed font-mono">
                          {resolveMainExerciseResponseText(ans) || ans.studentResponse || '(Aucune réponse)'}
                        </p>

                        {ans.drawingDataUrl && (
                          <div className="mt-2 text-center">
                            <span className="text-[10px] font-bold text-slate-500 block mb-1">Figure géométrique / Tracé :</span>
                            <img
                              src={ans.drawingDataUrl}
                              alt="Figure élève"
                              className="max-h-48 max-w-full mx-auto border border-slate-200 rounded shadow-xs bg-white"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {isGraded && (ans.teacherComment || ans.aiFeedback) && (
                      <div className="bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl text-xs text-emerald-900">
                        <span className="font-bold block text-[10px] uppercase">Remarque du professeur :</span>
                        {ans.teacherComment || ans.aiFeedback}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* 📁 TRAVAUX DESIGN IMPORTÉS (Images, Vidéos, Documents & Liens Drive) */}
          {isDesignEval && existingSubmission?.designAttachments && existingSubmission.designAttachments.length > 0 && (
            <DesignWorkUploader
              attachments={existingSubmission.designAttachments}
              studentName={existingSubmission.studentName || studentName}
              unitNumber={getEvaluationUnitNumber(evaluation)}
              unitTitle={evaluation.unitTitle || evaluation.title}
              dossierTitle={evaluation.title}
              readOnly={true}
            />
          )}

          {/* 🎓 APPRÉCIATION GÉNÉRALE EN FIN DE COPIE (BILAN GLOBAL DE L'ÉVALUATION) */}
          {isGraded && existingSubmission?.overallFeedback && (
            <div className="bg-gradient-to-r from-purple-50 via-indigo-50 to-violet-50 rounded-2xl p-6 border-2 border-purple-300 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-black text-purple-950 uppercase tracking-wide flex items-center gap-2">
                  <span className="text-lg">🎓</span>
                  <span>Appréciation Générale & Bilan de l'Évaluation</span>
                </h4>
                <span className="text-[11px] font-bold text-purple-800 bg-white px-3 py-1 rounded-full border border-purple-200">
                  Bilan final officiel
                </span>
              </div>
              <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap font-sans bg-white/90 p-4 rounded-xl border border-purple-200 shadow-2xs">
                {existingSubmission.overallFeedback}
              </p>
            </div>
          )}
        </main>

        {showPrintModal && (
          <EvaluationPrintView
            evaluation={evaluation}
            submission={existingSubmission}
            defaultStudentName={existingSubmission?.studentName || studentName}
            onClose={() => setShowPrintModal(false)}
          />
        )}
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // VUE 3 : PASSATION EN LIGNE BIEN ORGANISÉE (AVEC CALCULATRICE, PARENTHÈSES, ACCOLADES & MISE EN PAGE)
  // ═══════════════════════════════════════════════════════════════════════════
  const layout = evaluation.layoutConfig || {};
  const effectiveDisplayMode: 'full_page' | 'tabs' | 'focus' =
    studentDisplayModeOverride || layout.displayMode || 'full_page';
  const numberingStyle = layout.numberingStyle || 'continuous';
  const spacingMode = layout.spacing || 'normal';
  const headerStyle = layout.headerStyle || 'official_ib';
  const defaultRows = layout.answerBoxRows || 4;
  const showCalculator = (evaluation.allowCalculator !== undefined
    ? evaluation.allowCalculator
    : layout.showCalculator) !== false;
  const showMathToolbar = layout.showMathToolbar !== false;
  const showStrandBadges = layout.showStrandBadges !== false;
  const showPointsPerCriterion = layout.showPointsPerCriterion !== false;
  const showSummaryNav = layout.showSummaryNav !== false;

  const isTimeCritical = secondsRemaining <= 300; // < 5 minutes

  // Calcul de la numérotation continue des exercices sur toute l'évaluation
  const getGlobalExerciseNumber = (critIdx: number, exIdx: number): number => {
    if (numberingStyle === 'by_criterion') return exIdx + 1;
    let count = 0;
    for (let c = 0; c < critIdx; c++) {
      count += evaluation.assessments[c]?.exercises?.length || 0;
    }
    return count + exIdx + 1;
  };

  // Vérifier si un exercice est entièrement répondu
  const isExerciseAnswered = (crit: typeof evaluation.assessments[0], ex: AssessmentExercise, exIdx: number): boolean => {
    const subs = getExerciseSubQuestions(ex, crit.criterion, crit.strands);
    if (subs.length > 0) {
      return subs.every((_, sIdx) => {
        const k = `${crit.criterion}_${exIdx}_sub_${sIdx}`;
        return Boolean((answers[k] && answers[k].trim().length > 0) || drawings[k]);
      });
    }
    const k = `${crit.criterion}_${exIdx}`;
    return Boolean((answers[k] && answers[k].trim().length > 0) || drawings[k]);
  };

  const safeAssessments = Array.isArray(evaluation.assessments) ? evaluation.assessments : [];

  // Liste plate de tous les exercices pour la navigation rapide et le mode Focus (1 question à la fois)
  const flatExercisesList: Array<{
    crit: typeof safeAssessments[0];
    critIdx: number;
    ex: AssessmentExercise;
    exIdx: number;
    globalNum: number;
    flatIdx: number;
    done: boolean;
  }> = [];
  safeAssessments.forEach((crit, cIdx) => {
    (crit.exercises || []).forEach((ex, eIdx) => {
      flatExercisesList.push({
        crit,
        critIdx: cIdx,
        ex,
        exIdx: eIdx,
        globalNum: getGlobalExerciseNumber(cIdx, eIdx),
        flatIdx: flatExercisesList.length,
        done: isExerciseAnswered(crit, ex, eIdx),
      });
    });
  });

  const safeFocusIdx = Math.min(Math.max(0, focusedExerciseGlobalIdx), Math.max(0, flatExercisesList.length - 1));
  const focusedItem = flatExercisesList[safeFocusIdx] || null;

  const criteriaToRender =
    effectiveDisplayMode === 'full_page'
      ? safeAssessments.map((c, idx) => ({ crit: c, critIdx: idx }))
      : effectiveDisplayMode === 'focus' && focusedItem
      ? [{ crit: focusedItem.crit, critIdx: focusedItem.critIdx }]
      : safeAssessments[activeCriterionIdx]
      ? [{ crit: safeAssessments[activeCriterionIdx], critIdx: activeCriterionIdx }]
      : safeAssessments.map((c, idx) => ({ crit: c, critIdx: idx }));

  const progressPercent = totalQuestionsCount > 0 ? Math.round((answeredQuestionsCount / totalQuestionsCount) * 100) : 0;

  return (
    <div className="fixed inset-0 z-[9999] overflow-y-auto bg-slate-100 text-slate-900 flex flex-col select-text">
      {/* 🛡️ BANNIÈRE MODE PLEIN ÉCRAN (ou BANDEAU CONTINUITÉ DESIGN SANS CLÔTURE AUTO) */}
      {isTakingExam && (
        isDesignEval ? (
          <div className="bg-gradient-to-r from-teal-800 via-teal-700 to-cyan-800 text-white px-4 py-2 flex items-center justify-between gap-3 text-[11px] shadow-sm border-b border-teal-900 flex-wrap">
            <div className="flex items-center gap-2">
              <ShieldCheck size={15} className="text-teal-200 flex-shrink-0" />
              <span>
                <strong>📐 Dossier de conception (Design — Aucune clôture automatique) :</strong> Avancez progressivement de l’idée jusqu’à l’évaluation (Critères A, B, C, D). Vos réponses, croquis et travaux importés sont sauvegardés automatiquement et classés sous votre nom. Ce dossier ne sera clôturé que lorsque vous cliquerez sur <strong>« Soumettre ma copie »</strong>.
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                const { mergedAnswers, mergedDrawings } = collectLatestAnswersAndDrawings();
                autoSaveDraftAnswers(mergedAnswers, mergedDrawings, true);
                await triggerServerAutoSave(true);
                onExit();
              }}
              className="px-3 py-1 bg-white hover:bg-teal-50 text-teal-900 font-black rounded-lg text-[11px] transition shadow-xs flex-shrink-0 inline-flex items-center gap-1"
            >
              <Save size={12} />
              <span>Sauvegarder et reprendre plus tard</span>
            </button>
          </div>
        ) : (
          <div className="bg-slate-900 text-white px-4 py-1.5 flex items-center justify-between gap-3 text-[11px] shadow-sm border-b border-slate-800">
            <div className="flex items-center gap-2">
              <ShieldCheck size={15} className="text-emerald-400 flex-shrink-0" />
              <span>
                <strong>Mode Plein Écran Sécurisé Actif :</strong> Si vous quittez la page ou appuyez sur <strong>Échap (Esc)</strong>, un message de confirmation vous préviendra que l'examen sera clôturé et vos réponses envoyées immédiatement. En cas de fermeture de l'onglet, vos réponses sont envoyées automatiquement.
              </span>
            </div>
            {!isFullscreen && (
              <button
                type="button"
                onClick={enterFullscreen}
                className="px-3 py-1 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black rounded-lg text-[11px] transition shadow-xs flex-shrink-0"
              >
                 Plein écran intégral
              </button>
            )}
          </div>
        )
      )}

      {/* ── TOP BAR STICKY AVEC CHRONO, CALCULATRICE, CLAVIER & PROGRESSION ── */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-2.5 sticky top-0 z-30 shadow-xs">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 bg-gradient-to-br from-purple-600 to-indigo-600 text-white rounded-xl flex items-center justify-center font-black flex-shrink-0 shadow">
              PEI
            </div>
            <div className="min-w-0">
              <h2 className="font-black text-sm text-slate-800 truncate">{evaluation.title}</h2>
              <p className="text-xs text-slate-500 truncate">
                Élève : <span className="font-semibold text-slate-700">{studentName}</span> (Matricule <span className="font-mono font-bold text-purple-800">{studentNumber}</span>) · {evaluation.subject} ({evaluation.grade})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 flex-shrink-0 flex-wrap">
            {/* ⌨️ BOUTON CLAVIER TABLETTE VIRTUEL */}
            <button
              type="button"
              onClick={() => setIsVirtualKeyboardOpen(!isVirtualKeyboardOpen)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black shadow-xs transition ${
                isVirtualKeyboardOpen
                  ? 'bg-purple-700 text-white ring-2 ring-purple-300'
                  : 'bg-indigo-600 hover:bg-indigo-700 text-white'
              }`}
              title="Ouvrir le clavier tablette intégré (évite que le clavier de l'écran ne masque vos réponses)"
            >
              <Keyboard size={15} />
              <span>{isVirtualKeyboardOpen ? 'Clavier Actif' : 'Clavier Tablette'}</span>
            </button>

            {/* 🧮 BOUTON CALCULATRICE SCIENTIFIQUE (si autorisée par l'enseignant) */}
            {showCalculator ? (
              <button
                type="button"
                onClick={() => setIsCalculatorOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-xs transition"
                title="Ouvrir la calculatrice scientifique"
              >
                <Calculator size={15} />
                <span>Calculatrice</span>
              </button>
            ) : (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-100 text-slate-400 rounded-xl text-xs font-bold border border-slate-200"
                title="Calculatrice non autorisée pour cette épreuve par l'enseignant"
              >
                <Calculator size={14} className="text-slate-400" />
                <span className="hidden sm:inline">Calculatrice non autorisée</span>
              </span>
            )}

            {/* Bascule Feuille complète / Par Critère / Question par Question (Focus) */}
            <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setStudentDisplayModeOverride('full_page')}
                className={`px-2.5 py-1 rounded-lg transition flex items-center gap-1 ${
                  effectiveDisplayMode === 'full_page'
                    ? 'bg-white text-purple-900 shadow-2xs font-black'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Afficher toute l'évaluation sur une seule feuille"
              >
                <List size={12} />
                <span className="hidden sm:inline">Feuille complète</span>
              </button>
              <button
                type="button"
                onClick={() => setStudentDisplayModeOverride('tabs')}
                className={`px-2.5 py-1 rounded-lg transition flex items-center gap-1 ${
                  effectiveDisplayMode === 'tabs'
                    ? 'bg-white text-purple-900 shadow-2xs font-black'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Afficher critère par critère"
              >
                <Layers size={12} />
                <span className="hidden sm:inline">Par critère</span>
              </button>
              <button
                type="button"
                onClick={() => setStudentDisplayModeOverride('focus')}
                className={`px-2.5 py-1 rounded-lg transition flex items-center gap-1 ${
                  effectiveDisplayMode === 'focus'
                    ? 'bg-purple-600 text-white shadow-2xs font-black'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Mode simplifié : afficher un seul exercice à la fois avec boutons Suivant / Précédent"
              >
                <span>🎯</span>
                <span>1 par 1 (Focus)</span>
              </button>
            </div>

            {/* ⏱️ CHRONOMÈTRE (Masqué et désactivé pour la matière Design uniquement) */}
            {isDesignEval ? (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black bg-teal-100 text-teal-900 border border-teal-300">
                <span>🎨</span>
                <span>Reprise libre</span>
              </div>
            ) : (
              <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black shadow-inner transition ${
                isTimeCritical
                  ? 'bg-rose-100 text-rose-700 border border-rose-300 animate-pulse'
                  : 'bg-purple-100 text-purple-900 border border-purple-200'
              }`}>
                <Clock size={14} className={isTimeCritical ? 'text-rose-600' : 'text-purple-600'} />
                <span>{formatTimeRemaining(secondsRemaining)}</span>
              </div>
            )}

            {/* Progression & Auto-enregistrement continu */}
            <div className="hidden md:flex items-center gap-1.5 bg-slate-100 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700">
              <CheckCircle size={14} className={answeredQuestionsCount === totalQuestionsCount && totalQuestionsCount > 0 ? 'text-green-600' : 'text-purple-600'} />
              <span>{answeredQuestionsCount} / {totalQuestionsCount}</span>
            </div>

            {lastAutoSave && (
              <div
                className={`hidden lg:flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border ${
                  serverAutoSaveState === 'offline'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                }`}
                title="Vos réponses sont enregistrées automatiquement sur le serveur"
              >
                <Save size={12} className={serverAutoSaveState === 'saving' ? 'animate-pulse text-purple-600' : 'text-emerald-600'} />
                <span>
                  {serverAutoSaveState === 'saving'
                    ? 'Sauvegarde…'
                    : serverAutoSaveState === 'offline'
                    ? `Local ${lastAutoSave}`
                    : `Auto ${lastAutoSave}`}
                </span>
              </div>
            )}

            <button
              onClick={() => setShowConfirmSubmit(true)}
              className="flex items-center gap-1.5 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl shadow transition"
            >
              <Send size={14} /> Soumettre ma copie
            </button>
          </div>
        </div>
      </header>

      {/* ── CORPS DE L'ÉVALUATION BIEN STRUCTURÉ ── */}
      <main className={`max-w-5xl mx-auto w-full p-4 sm:p-6 flex-1 flex flex-col ${
        spacingMode === 'compact' ? 'space-y-4' : spacingMode === 'spacious' ? 'space-y-8' : 'space-y-6'
      } ${isVirtualKeyboardOpen ? 'pb-80 sm:pb-96' : 'pb-16'}`}>
        {/* 1. EN-TÊTE OFFICIEL DE L'ÉPREUVE & CONSIGNES GÉNÉRALES */}
        {headerStyle === 'official_ib' ? (
          <div className="bg-white rounded-3xl border-2 border-slate-300 shadow-xs overflow-hidden">
            <div className={`text-white px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              isDesignEval
                ? 'bg-gradient-to-r from-teal-900 via-cyan-900 to-indigo-950'
                : 'bg-gradient-to-r from-slate-900 via-purple-950 to-indigo-950'
            }`}>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-black uppercase tracking-widest text-purple-200 bg-white/10 px-2.5 py-0.5 rounded-md">
                    Les Écoles Internationales Al-Kawthar · Baccalauréat International (PEI)
                  </span>
                  {isDesignEval && (
                    <span className="text-[10px] font-black uppercase tracking-widest text-teal-950 bg-teal-300 px-2.5 py-0.5 rounded-md">
                      📐 {getEvaluationDisplayTypeLabel(evaluation.subject)}
                    </span>
                  )}
                </div>
                <h1 className="text-lg sm:text-xl font-black mt-1 text-white">{evaluation.title}</h1>
              </div>
              <div className="flex items-center gap-2 flex-wrap text-xs">
                <span className="bg-white/15 px-3 py-1 rounded-xl font-bold text-purple-100">
                  📚 {evaluation.subject}
                </span>
                <span className="bg-white/15 px-3 py-1 rounded-xl font-bold text-purple-100">
                  🎓 {evaluation.grade}
                </span>
                {isDesignEval ? (
                  <span className="bg-teal-400/20 border border-teal-300/40 px-3 py-1 rounded-xl font-black text-teal-100">
                    🔄 Démarche progressive A → B → C → D
                  </span>
                ) : (
                  <span className="bg-amber-400/20 border border-amber-300/40 px-3 py-1 rounded-xl font-black text-amber-200">
                    ⏱️ {evaluation.durationMinutes || 45} min
                  </span>
                )}
                <span className="bg-white/15 px-3 py-1 rounded-xl font-bold text-emerald-200">
                  👨‍🏫 {evaluation.teacherName || 'Enseignant'}
                </span>
                {evaluation.createdAt && (
                  <span className="bg-white/15 px-3 py-1 rounded-xl font-bold text-indigo-200">
                    📅 {new Date(evaluation.createdAt).toLocaleDateString(isEn ? 'en-GB' : 'fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                  </span>
                )}
              </div>
            </div>

            {/* Parcours progressif du Dossier de conception (Critères A, B, C, D) */}
            {isDesignEval && evaluation.assessments.length > 0 && (
              <div className="px-4 sm:px-5 py-3 bg-teal-50/80 border-b border-teal-200">
                <div className="text-[10px] font-black uppercase tracking-wider text-teal-900 mb-2">
                  📐 Cycle progressif du Dossier de conception (de la recherche d’idée jusqu’à l’évaluation finale) :
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {evaluation.assessments.map((crit, cIdx) => {
                    const phaseNames: Record<string, string> = {
                      A: 'A · Recherche & Analyse',
                      B: 'B · Idées & Croquis',
                      C: 'C · Création & Prototype',
                      D: 'D · Tests & Évaluation',
                    };
                    const isCurrent = activeCriterionIdx === cIdx;
                    return (
                      <button
                        key={crit.criterion}
                        type="button"
                        onClick={() => {
                          setActiveCriterionIdx(cIdx);
                          const el = document.getElementById(`criterion-section-${crit.criterion}`);
                          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        className={`px-3 py-2 rounded-xl border text-left transition text-xs font-black ${
                          isCurrent
                            ? 'bg-teal-700 text-white border-teal-800 shadow-xs'
                            : 'bg-white text-teal-950 border-teal-200 hover:border-teal-400'
                        }`}
                      >
                        <div className="truncate">{phaseNames[crit.criterion] || `Critère ${crit.criterion}`}</div>
                        <div className={`text-[10px] font-semibold mt-0.5 ${isCurrent ? 'text-teal-100' : 'text-teal-700'}`}>
                          {(crit.exercises || []).length} tâche(s)
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="p-4 sm:p-5 bg-slate-50/70 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs border-b border-slate-200">
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">{isEn ? 'Candidate:' : 'Candidat(e) :'}</span>
                <span className="font-black text-slate-800 text-sm">{studentName}</span>
                <span className="block text-[11px] font-mono text-purple-700 font-bold mt-0.5">
                  {isEn ? 'Student ID:' : 'Matricule :'} {studentNumber}
                </span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">{isEn ? 'Assessed Criteria:' : 'Critères évalués :'}</span>
                <div className="flex items-center gap-1.5 flex-wrap mt-1">
                  {evaluation.assessments.map(a => {
                    const c = CRITERION_COLORS[a.criterion] || CRITERION_COLORS.A;
                    return (
                      <span key={a.criterion} className={`px-2 py-0.5 rounded-md text-white font-black text-[11px] ${c.badge}`}>
                        {isEn ? `Criterion ${a.criterion}` : `Critère ${a.criterion}`} ({a.maxPoints || 8} pts)
                      </span>
                    );
                  })}
                </div>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">{isEn ? 'Teacher & Date:' : 'Enseignant & Date :'}</span>
                <div className="mt-1 space-y-0.5 text-[11px] font-bold text-slate-700">
                  <div className="text-purple-900">👨‍🏫 {evaluation.teacherName || 'Enseignant'}</div>
                  {evaluation.createdAt && (
                    <div className="text-slate-500">
                      📅 {isEn ? 'Generated on' : 'Générée le'} {new Date(evaluation.createdAt).toLocaleDateString(isEn ? 'en-GB' : 'fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {(evaluation.statementOfInquiry || evaluation.instructions) && (
              <div className="p-4 sm:p-5 space-y-2.5 bg-white text-xs">
                {evaluation.statementOfInquiry && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-purple-50/70 border border-purple-200 rounded-xl p-3">
                    <div>
                      <span className="font-black uppercase text-[10px] text-purple-800 mr-2">
                        🔎 {isEn ? 'Statement of Inquiry:' : 'Énoncé de recherche :'}
                      </span>
                      <span className="italic font-semibold text-purple-950">"{evaluation.statementOfInquiry}"</span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-purple-800 flex-shrink-0">
                      {evaluation.keyConcept && <span>{isEn ? 'Key Concept:' : 'Concept :'} <strong>{evaluation.keyConcept}</strong></span>}
                      {evaluation.globalContext && <span>· {isEn ? 'Global Context:' : 'Contexte :'} <strong>{evaluation.globalContext}</strong></span>}
                    </div>
                  </div>
                )}
                {evaluation.instructions && (
                  <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 text-amber-950">
                    <span className="font-black uppercase text-[10px] text-amber-800 block mb-0.5">
                      📌 {isEn ? 'General Assessment Instructions:' : 'Consignes générales de l\'évaluation :'}
                    </span>
                    <p className="text-xs leading-relaxed whitespace-pre-wrap">{evaluation.instructions}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          evaluation.statementOfInquiry && (
            <div className="bg-gradient-to-r from-purple-900 to-indigo-900 text-white p-4 rounded-2xl shadow-xs text-xs flex flex-col md:flex-row md:items-center justify-between gap-2">
              <div>
                <span className="font-black uppercase tracking-wider text-purple-300 text-[10px] bg-purple-800/80 px-2 py-0.5 rounded mr-2">
                  Énoncé de recherche
                </span>
                <span className="italic text-purple-100 font-medium">"{evaluation.statementOfInquiry}"</span>
              </div>
              {evaluation.instructions && (
                <span className="text-purple-200 text-[11px]">{evaluation.instructions}</span>
              )}
            </div>
          )
        )}

        {/* 2. BARRE DE NAVIGATION RAPIDE & PROGRESSION DES EXERCICES (STICKY & INTERACTIVE) */}
        {showSummaryNav && flatExercisesList.length > 0 && (
          <div className="bg-white/95 backdrop-blur-md rounded-2xl p-3 sm:p-3.5 border-2 border-purple-200/80 shadow-sm sticky top-[61px] z-20 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-black text-purple-950 uppercase tracking-wider flex items-center gap-1.5">
                  <span>🧭</span>
                  <span>{isEn ? 'Quick Exercise Navigation:' : 'Accès direct aux exercices :'}</span>
                </span>
                {flatExercisesList.map(item => {
                  const colors = CRITERION_COLORS[item.crit.criterion] || CRITERION_COLORS.A;
                  const isFocused = effectiveDisplayMode === 'focus' && item.flatIdx === safeFocusIdx;
                  return (
                    <button
                      key={`${item.crit.criterion}_${item.exIdx}`}
                      type="button"
                      onClick={() => {
                        setActiveCriterionIdx(item.critIdx);
                        setFocusedExerciseGlobalIdx(item.flatIdx);
                        if (effectiveDisplayMode !== 'focus') {
                          setTimeout(() => {
                            const el = document.getElementById(`eval_ex_${item.crit.criterion}_${item.exIdx}`);
                            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }, 40);
                        }
                      }}
                      className={`px-2.5 py-1 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition ${
                        isFocused
                          ? 'bg-purple-700 border-purple-800 text-white shadow-sm ring-2 ring-purple-300'
                          : item.done
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-purple-300 hover:bg-purple-50/50'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded text-[10px] font-black text-white flex items-center justify-center ${
                          isFocused ? 'bg-white/25' : colors.badge
                        }`}
                      >
                        {item.crit.criterion}
                      </span>
                      <span>Ex. {item.globalNum}</span>
                      {item.ex.imageUrl && <span title="Contient une photo / illustration IA">🖼️</span>}
                      {item.done && (
                        <Check
                          size={12}
                          className={isFocused ? 'text-emerald-300 stroke-[3]' : 'text-emerald-600 stroke-[3]'}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 text-[11px] font-bold">
                {lastAutoSave && (
                  <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg flex items-center gap-1">
                    <Save size={11} />
                    <span>Sauvegardé à {lastAutoSave}</span>
                  </span>
                )}
                <span className="text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-lg">
                  {progressPercent}% complété ({answeredQuestionsCount}/{totalQuestionsCount})
                </span>
              </div>
            </div>

            {/* Barre visuelle de progression */}
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-purple-600 to-emerald-500 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* Navigation par critères si mode Onglets ('tabs') */}
        {effectiveDisplayMode === 'tabs' && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-slate-200">
            {evaluation.assessments.map((crit, idx) => {
              const colors = CRITERION_COLORS[crit.criterion] || CRITERION_COLORS.A;
              const critExercisesCount = crit.exercises?.length || 0;
              const isCurrent = activeCriterionIdx === idx;
              return (
                <button
                  key={crit.criterion}
                  onClick={() => setActiveCriterionIdx(idx)}
                  className={`flex items-center gap-2.5 px-4 py-2.5 rounded-xl font-bold text-xs transition border flex-shrink-0 ${
                    isCurrent
                      ? 'bg-white border-purple-500 shadow-md text-purple-900'
                      : 'bg-white/60 border-slate-200 text-slate-600 hover:bg-white hover:border-slate-300'
                  }`}
                >
                  <span className={`w-6 h-6 rounded-lg ${colors.badge} text-white text-xs font-black flex items-center justify-center`}>
                    {crit.criterion}
                  </span>
                  <span>Critère {crit.criterion} — {crit.criterionName}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-slate-100 text-slate-600">
                    {critExercisesCount} exercice(s)
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* 3. LISTE STRUCTURÉE DES CRITÈRES ET EXERCICES */}
        <div className={spacingMode === 'compact' ? 'space-y-5' : spacingMode === 'spacious' ? 'space-y-10' : 'space-y-8'}>
          {criteriaToRender.map(({ crit: activeAssessment, critIdx }) => {
            const activeColors = CRITERION_COLORS[activeAssessment.criterion] || CRITERION_COLORS.A;

            return (
              <section
                key={activeAssessment.criterion}
                className={spacingMode === 'compact' ? 'space-y-4' : 'space-y-6'}
              >
                {/* Bannière de section du Critère */}
                <div className={`rounded-2xl p-4 sm:p-5 border-2 ${activeColors.border} ${activeColors.bg} shadow-2xs`}>
                  <div className="flex items-center justify-between gap-4 flex-wrap">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-xl ${activeColors.badge} text-white font-black text-base flex items-center justify-center shadow-xs`}>
                        {activeAssessment.criterion}
                      </div>
                      <div>
                        <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded ${activeColors.light} ${activeColors.text}`}>
                          Critère {activeAssessment.criterion} · Objectif PEI
                        </span>
                        <h3 className="text-base sm:text-lg font-black text-slate-900 mt-0.5">
                          {activeAssessment.criterionName}
                        </h3>
                      </div>
                    </div>

                    {showPointsPerCriterion && (
                      <span className={`text-xs font-black px-3.5 py-1.5 rounded-xl border ${activeColors.border} bg-white ${activeColors.text}`}>
                        Barème : Niveau 1 à {activeAssessment.maxPoints || 8}
                      </span>
                    )}
                  </div>
                </div>

                {/* Exercices / Tâches du critère */}
                <div className={spacingMode === 'compact' ? 'space-y-4' : spacingMode === 'spacious' ? 'space-y-8' : 'space-y-6'}>
                  {(activeAssessment.exercises || []).map((ex, exIdx) => {
                    if (effectiveDisplayMode === 'focus' && focusedItem && (focusedItem.critIdx !== critIdx || focusedItem.exIdx !== exIdx)) {
                      return null;
                    }
                    const subQuestions = getExerciseSubQuestions(ex, activeAssessment.criterion, activeAssessment.strands);
                    const hasSubQuestions = subQuestions.length > 0;
                    const mainStrand = resolveStrandForQuestion(activeAssessment.criterion, activeAssessment.strands, ex, exIdx, isEn);
                    const exerciseNum = getGlobalExerciseNumber(critIdx, exIdx);
                    const exDone = isExerciseAnswered(activeAssessment, ex, exIdx);
                    const subQuestionsText = (ex.subQuestions || [])
                      .map(sq => stripHtmlTags(sq.content || ''))
                      .join(' ');
                    const isCustomImage = Boolean(
                      ex.imageUrl &&
                      !isMuseumPlaceholderSvg(ex.imageUrl) &&
                      (ex.imageUrl.includes('drive.google.com') ||
                       ex.imageUrl.includes('googleusercontent.com') ||
                       ex.imageUrl.startsWith('http://') ||
                       ex.imageUrl.startsWith('https://') ||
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

                    return (
                      <div
                        id={`eval_ex_${activeAssessment.criterion}_${exIdx}`}
                        key={exIdx}
                        className={`bg-white rounded-3xl ${
                          spacingMode === 'compact' ? 'p-4 sm:p-5 space-y-4' : spacingMode === 'spacious' ? 'p-7 sm:p-8 space-y-6' : 'p-6 sm:p-7 space-y-5'
                        } border-2 ${exDone ? 'border-emerald-300/80' : 'border-slate-200'} shadow-sm hover:border-purple-300 transition`}
                      >
                        {/* En-tête de l'exercice */}
                        <div className="flex items-center justify-between border-b-2 border-slate-100 pb-3.5 flex-wrap gap-2">
                          <div className="flex items-center gap-3">
                            <span className={`px-3.5 py-1.5 rounded-xl text-xs font-black text-white shadow-2xs ${activeColors.badge}`}>
                              Exercice {exerciseNum}
                            </span>
                            <h4 className="font-black text-base sm:text-lg text-slate-900">
                              <InlineMathText text={stripHtmlTags(ex.title || `Exercice ${exerciseNum}`)} />
                            </h4>
                          </div>
                          <div className="flex items-center gap-2">
                            {exDone && (
                              <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                                <Check size={12} /> Répondu
                              </span>
                            )}
                            <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg">
                              {hasSubQuestions
                                ? `${subQuestions.length} sous-questions`
                                : ex.type === 'multiple_choice'
                                ? '☑️ QCM (4 choix)'
                                : ex.type === 'true_false'
                                ? '⚖️ Vrai / Faux'
                                : ex.type === 'fill_blanks'
                                ? '🔤 Compléter les vides'
                                : ex.type === 'drawing'
                                ? '✏️ Dessin / Croquis'
                                : ex.type === 'labeling'
                                ? '🏷️ Légendes'
                                : '📝 Rédaction & Calculs'}
                            </span>
                          </div>
                        </div>

                        {/* DOCUMENT / TEXTE SUPPORT DE RÉFÉRENCE AJOUTÉ PAR L'ENSEIGNANT */}
                        {ex.documentContent && (
                          <div className="bg-amber-50/70 border-2 border-amber-200 border-l-4 border-l-amber-600 rounded-2xl p-4 sm:p-5 space-y-2 shadow-2xs">
                            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-amber-900 border-b border-amber-200/70 pb-1.5">
                              <span>📚</span>
                              <InlineMathText text={stripHtmlTags(ex.documentTitle || 'Document de référence')} />
                            </div>
                            <RichExerciseContent
                              content={ex.documentContent}
                              className="text-sm sm:text-[15px] text-slate-800 leading-relaxed font-serif"
                            />
                          </div>
                        )}

                        {/* COURBE / FIGURE / DIAGRAMME / OEUVRE D'ART STRICTEMENT LIÉE À L'EXERCICE (AVEC ZOOM PLEIN ÉCRAN) */}
                        {sanitizedVisual.imageUrl && (
                          <SafeExerciseImage
                            imageUrl={sanitizedVisual.imageUrl}
                            imageCaption={sanitizedVisual.imageCaption ? stripHtmlTags(sanitizedVisual.imageCaption) : undefined}
                            onZoom={(src, caption) => setZoomedDoc({ src, caption })}
                          />
                        )}

                        {/* LECTEUR AUDIO INTÉGRÉ (COMPRÉHENSION ORALE / MUSIQUE / DRIVE) */}
                        {ex.audioUrl && (
                          <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-3.5 space-y-2">
                            <div className="text-xs font-black text-indigo-950 flex items-center gap-2">
                              <span>🎧</span>
                              <span>{stripHtmlTags(ex.audioCaption || 'Support Audio – Écoutez attentivement le document sonore')}</span>
                            </div>
                            {extractGoogleDriveId(ex.audioUrl) ? (
                              <iframe
                                src={`https://drive.google.com/file/d/${extractGoogleDriveId(ex.audioUrl)}/preview`}
                                className="w-full h-16 rounded-xl border border-indigo-200 bg-white"
                                allow="autoplay"
                                title="Lecteur Audio"
                              />
                            ) : (
                              <audio controls src={ex.audioUrl} className="w-full h-10" />
                            )}
                          </div>
                        )}

                        {/* LECTEUR VIDÉO INTÉGRÉ (YOUTUBE / GOOGLE DRIVE / MP4) */}
                        {ex.videoUrl && (
                          <div className="bg-slate-900 rounded-2xl p-3.5 space-y-2 text-white">
                            <div className="text-xs font-black text-indigo-200 flex items-center gap-2">
                              <span>🎬</span>
                              <span>{stripHtmlTags(ex.videoCaption || 'Support Vidéo à visionner')}</span>
                            </div>
                            {(() => {
                              const driveId = extractGoogleDriveId(ex.videoUrl);
                              const ytMatch = ex.videoUrl.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
                              if (ytMatch?.[1]) {
                                return (
                                  <iframe
                                    src={`https://www.youtube.com/embed/${ytMatch[1]}`}
                                    className="w-full aspect-video rounded-xl border border-slate-700 bg-black"
                                    allowFullScreen
                                    title="Vidéo"
                                  />
                                );
                              }
                              if (driveId) {
                                return (
                                  <iframe
                                    src={`https://drive.google.com/file/d/${driveId}/preview`}
                                    className="w-full aspect-video rounded-xl border border-slate-700 bg-black"
                                    allow="autoplay"
                                    allowFullScreen
                                    title="Vidéo Google Drive"
                                  />
                                );
                              }
                              return (
                                <video controls src={ex.videoUrl} className="w-full max-h-80 rounded-xl bg-black mx-auto" />
                              );
                            })()}
                          </div>
                        )}

                        {/* Énoncé global / Contexte de l'exercice */}
                        {ex.content && (
                          <div className="bg-gradient-to-br from-slate-50 via-white to-indigo-50/30 p-4 sm:p-5 rounded-2xl border-2 border-slate-200/90 border-l-4 border-l-indigo-600 shadow-2xs space-y-2">
                            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/70">
                              <span className="text-[11px] font-black uppercase tracking-wider text-indigo-900 flex items-center gap-1.5">
                                <span>📖</span>
                                <span>{isEn ? 'Task Context & Instructions' : 'Mise en situation & Consigne'}</span>
                              </span>
                              {hasSubQuestions && (
                                <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200">
                                  {isEn ? `${subQuestions.length} structured questions below` : `${subQuestions.length} questions structurées ci-dessous`}
                                </span>
                              )}
                            </div>
                            <RichExerciseContent content={ex.content} />
                          </div>
                        )}

                        {/* MODULE INTERACTIF ÉLÈVE : TABLEAU À REMPLIR, ÉTIQUETTES À DÉPLACER OU LABORATOIRE VIRTUEL */}
                        {ex.interactiveModule && (
                          <InteractiveExerciseWidgets
                            module={ex.interactiveModule}
                            subject={evaluation.subject}
                            currentAnswer={
                              hasSubQuestions
                                ? answers[`${activeAssessment.criterion}_${exIdx}_sub_0`] || ''
                                : answers[`${activeAssessment.criterion}_${exIdx}`] || ''
                            }
                            onUpdateAnswer={newVal => {
                              const targetKey = hasSubQuestions
                                ? `${activeAssessment.criterion}_${exIdx}_sub_0`
                                : `${activeAssessment.criterion}_${exIdx}`;
                              handleResponseChange(targetKey, newVal);
                            }}
                          />
                        )}

                        {/* ═══════════════════════════════════════════════════════════
                            CAS 1 : L'EXERCICE CONTIENT DES SOUS-QUESTIONS 1), 2), 3)...
                            ═══════════════════════════════════════════════════════════ */}
                        {hasSubQuestions ? (
                          <div className="space-y-5 pt-1">
                            <div className="text-xs font-black uppercase tracking-wider text-purple-900 flex items-center gap-2 bg-purple-50 px-3 py-1.5 rounded-xl border border-purple-100 w-fit">
                              <span>📋</span>
                              <span>Questions à traiter dans l'ordre ({subQuestions.length}) :</span>
                            </div>

                            {subQuestions.map((sub, sIdx) => {
                              const subKey = `${activeAssessment.criterion}_${exIdx}_sub_${sIdx}`;
                              const subAnswer = answers[subKey] || '';
                              const subDrawing = drawings[subKey];
                              const subStrand = resolveStrandForSubQuestion(activeAssessment.criterion, activeAssessment.strands, sub, sIdx, isEn);
                              const subQType = sub.type || ex.type || 'open';

                              return (
                                <div
                                  key={sub.id || sIdx}
                                  className="bg-slate-50/60 border-2 border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-3.5 hover:border-purple-300 transition"
                                >
                                  {/* Intitulé de la sous-question */}
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-baseline gap-2.5">
                                      <span className="font-black text-sm text-white bg-purple-700 px-2.5 py-0.5 rounded-lg flex-shrink-0 shadow-2xs">
                                        {sub.label || `${sIdx + 1})`}
                                      </span>
                                      <div className="font-bold text-sm sm:text-base text-slate-900 leading-snug">
                                        <RichExerciseContent content={sub.content || `Sous-question ${sIdx + 1}`} />
                                      </div>
                                    </div>
                                    <span className="text-[11px] font-bold text-slate-500 bg-white px-2 py-0.5 rounded-md border border-slate-200 flex-shrink-0">
                                      {subQType === 'multiple_choice'
                                        ? '☑️ QCM'
                                        : subQType === 'true_false'
                                        ? '⚖️ Vrai/Faux'
                                        : subQType === 'labeling'
                                        ? '🏷️ Légendes'
                                        : subQType === 'fill_blanks'
                                        ? '🔤 Mots à compléter'
                                        : subQType === 'drawing'
                                        ? '✏️ Dessin / Croquis'
                                        : '📝 Rédaction'}
                                    </span>
                                  </div>

                                  {/* 🔴 SOUS-ASPECT INDIVIDUEL EN ROUGE */}
                                  {showStrandBadges && (
                                    <div className="text-red-600 font-bold text-xs flex items-center gap-1.5 bg-red-50 px-3 py-1.5 rounded-xl border border-red-200">
                                      <span className="text-red-700 font-black">● {subStrand.fullLabel}</span>
                                    </div>
                                  )}

                                  {/* A. QCM (TOUJOURS 4 CHOIX GARANTIS A, B, C, D) */}
                                  {subQType === 'multiple_choice' && (() => {
                                    const qcmChoices = ensureFourQcmOptions(sub.options, ex.options, isEn);
                                    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
                                    return (
                                      <div className="space-y-2 pt-1">
                                        <label className="text-xs font-bold text-slate-700 uppercase tracking-wide block">
                                          {isEn ? 'Choose the correct answer (4 choices):' : 'Choisissez la bonne réponse parmi les 4 choix :'}
                                        </label>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                          {qcmChoices.map((opt, optIdx) => {
                                            const isSelected = subAnswer === opt;
                                            return (
                                              <button
                                                type="button"
                                                key={optIdx}
                                                onClick={() => handleResponseChange(subKey, opt)}
                                                className={`p-3 rounded-xl border-2 cursor-pointer transition flex items-center gap-3 text-left ${
                                                  isSelected
                                                    ? 'bg-purple-100/90 border-purple-600 text-purple-950 font-bold shadow-xs'
                                                    : 'bg-white border-slate-200 hover:border-purple-300 text-slate-700'
                                                }`}
                                              >
                                                <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 text-[11px] font-black ${
                                                  isSelected ? 'border-purple-600 bg-purple-600 text-white' : 'border-slate-300 bg-slate-50 text-slate-600'
                                                }`}>
                                                  {letters[optIdx] || optIdx + 1}
                                                </div>
                                                <span className="text-sm flex-1">
                                                  <InlineMathText text={opt} />
                                                </span>
                                                {isSelected && <Check size={16} className="text-purple-700 flex-shrink-0" />}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    );
                                  })()}

                                  {/* A-BIS. EXERCICE DE LÉGENDES (CHAMPS NUMÉROTÉS POUR ÉCRIRE LES LÉGENDES) */}
                                  {subQType === 'labeling' && (() => {
                                    const legendPrompts = getNormalizedLegendPrompts(sub, isEn);
                                    const legendMap = parseLegendAnswerMap(subAnswer, legendPrompts);
                                    return (
                                      <div className="space-y-2.5 pt-1 bg-indigo-50/60 border-2 border-indigo-200 rounded-xl p-3.5">
                                        <label className="text-xs font-black text-indigo-950 uppercase tracking-wide flex items-center gap-1.5">
                                          <span>🏷️</span>
                                          <span>{isEn ? 'Write each label in the fields below:' : 'Écrivez vos légendes dans les emplacements prévus ci-dessous :'}</span>
                                        </label>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                          {legendPrompts.map((promptLabel, lIdx) => (
                                            <div key={lIdx} className="bg-white border border-indigo-200 rounded-xl p-2.5 space-y-1">
                                              <label className="text-[11px] font-black text-indigo-800 flex items-center gap-1.5">
                                                <span className="w-5 h-5 rounded-md bg-indigo-600 text-white flex items-center justify-center text-[10px]">
                                                  {lIdx + 1}
                                                </span>
                                                <span>{promptLabel}</span>
                                              </label>
                                              <input
                                                type="text"
                                                value={legendMap[lIdx] || ''}
                                                onChange={e => {
                                                  const nextMap = { ...legendMap, [lIdx]: e.target.value };
                                                  handleResponseChange(subKey, serializeLegendAnswerMap(nextMap, legendPrompts));
                                                }}
                                                placeholder={isEn ? `Type label ${lIdx + 1}...` : `Écrivez la légende ${lIdx + 1}...`}
                                                className="w-full px-3 py-2 bg-slate-50 focus:bg-white border border-slate-300 focus:border-indigo-500 rounded-lg text-xs font-semibold text-slate-900 outline-none"
                                              />
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    );
                                  })()}

                                  {/* A-TER. COMPLÉTER LES VIDES PAR DES MOTS DONNÉS (SOUS-QUESTION) */}
                                  {subQType === 'fill_blanks' && (() => {
                                    const wordBank = getNormalizedWordBank(sub.wordBank || ex.wordBank, sub.content || ex.content);
                                    const slotCount = countFillBlanksSlots(sub.content || ex.content, wordBank.length);
                                    const blankMap = parseFillBlanksAnswerMap(subAnswer, slotCount);
                                    const usedWords = new Set(Object.values(blankMap).map(v => v.trim().toLowerCase()).filter(Boolean));
                                    return (
                                      <div className="space-y-3 pt-1 bg-cyan-50/60 border-2 border-cyan-200 rounded-xl p-3.5">
                                        <div className="space-y-1.5">
                                          <label className="text-xs font-black text-cyan-950 uppercase tracking-wide flex items-center gap-1.5">
                                            <span>🔤</span>
                                            <span>{isEn ? 'Word Bank — Click a word to place it in the next blank:' : 'Mots donnés — Cliquez sur un mot pour le placer dans le prochain vide :'}</span>
                                          </label>
                                          <div className="flex flex-wrap gap-1.5">
                                            {wordBank.map((word, wIdx) => {
                                              const isUsed = usedWords.has(word.trim().toLowerCase());
                                              return (
                                                <button
                                                  key={wIdx}
                                                  type="button"
                                                  onClick={() => {
                                                    const firstEmpty = Array.from({ length: slotCount }, (_, i) => i).find(
                                                      i => !(blankMap[i] || '').trim()
                                                    );
                                                    const targetIdx = firstEmpty !== undefined ? firstEmpty : slotCount - 1;
                                                    const nextMap = { ...blankMap, [targetIdx]: word };
                                                    handleResponseChange(subKey, serializeFillBlanksAnswerMap(nextMap, slotCount));
                                                  }}
                                                  className={`px-2.5 py-1 rounded-lg text-xs font-black border transition ${
                                                    isUsed
                                                      ? 'bg-emerald-100 border-emerald-300 text-emerald-900 line-through opacity-75'
                                                      : 'bg-white border-cyan-300 text-cyan-950 hover:bg-cyan-100 shadow-2xs'
                                                  }`}
                                                >
                                                  {word}
                                                </button>
                                              );
                                            })}
                                          </div>
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                          {Array.from({ length: slotCount }, (_, bIdx) => (
                                            <div key={bIdx} className="bg-white border border-cyan-200 rounded-xl p-2 flex items-center gap-2">
                                              <span className="w-6 h-6 rounded-md bg-cyan-700 text-white text-[11px] font-black flex items-center justify-center flex-shrink-0">
                                                {bIdx + 1}
                                              </span>
                                              <input
                                                type="text"
                                                value={blankMap[bIdx] || ''}
                                                onChange={e => {
                                                  const nextMap = { ...blankMap, [bIdx]: e.target.value };
                                                  handleResponseChange(subKey, serializeFillBlanksAnswerMap(nextMap, slotCount));
                                                }}
                                                placeholder={isEn ? `Blank ${bIdx + 1}...` : `Mot pour le vide ${bIdx + 1}...`}
                                                className="flex-1 px-2.5 py-1.5 bg-slate-50 focus:bg-white border border-slate-200 focus:border-cyan-500 rounded-lg text-xs font-bold text-slate-900 outline-none"
                                              />
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    );
                                  })()}

                                  {/* A-QUATER. DESSIN / CROQUIS DE CONCEPTION (SOUS-QUESTION) */}
                                  {subQType === 'drawing' && (
                                    <div className="space-y-3 pt-1 bg-teal-50/70 border-2 border-teal-300 rounded-xl p-4">
                                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                        <div>
                                          <div className="text-xs font-black text-teal-950 flex items-center gap-1.5">
                                            <span>✏️</span>
                                            <span>{isEn ? 'Design Sketch / Drawing Area' : 'Espace Dessin / Croquis de conception'}</span>
                                          </div>
                                          <p className="text-[11px] text-teal-800/80">
                                            {isEn
                                              ? 'Draw your concept sketch, dimensions and labels in the interactive studio.'
                                              : 'Réalisez votre croquis de conception, schéma technique ou maquette annotée directement dans l’atelier de dessin.'}
                                          </p>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setDrawingModalTarget(subKey);
                                            setDrawingModalLabel(`Exercice ${exerciseNum} - ${sub.label || sIdx + 1}`);
                                          }}
                                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-black shadow-xs transition flex-shrink-0"
                                        >
                                          <Palette size={14} />
                                          <span>{subDrawing ? 'Modifier mon dessin' : 'Ouvrir l’atelier de dessin'}</span>
                                        </button>
                                      </div>

                                      {subDrawing ? (
                                        <div className="bg-white border-2 border-teal-200 rounded-xl p-3 text-center space-y-2">
                                          <img
                                            src={subDrawing}
                                            alt="Croquis de conception élève"
                                            className="max-h-72 max-w-full mx-auto rounded-lg border border-slate-200 bg-white"
                                          />
                                          <div className="flex items-center justify-center gap-4">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setDrawingModalTarget(subKey);
                                                setDrawingModalLabel(`Exercice ${exerciseNum} - ${sub.label || sIdx + 1}`);
                                              }}
                                              className="text-xs text-teal-700 hover:text-teal-900 font-black"
                                            >
                                              ✏️ Retoucher le dessin
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const next = { ...drawingsRef.current };
                                                delete next[subKey];
                                                drawingsRef.current = next;
                                                setDrawings(next);
                                                autoSaveDraftAnswers(answersRef.current, next, true);
                                              }}
                                              className="text-xs text-rose-600 hover:text-rose-800 font-bold"
                                            >
                                              Supprimer le dessin
                                            </button>
                                          </div>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setDrawingModalTarget(subKey);
                                            setDrawingModalLabel(`Exercice ${exerciseNum} - ${sub.label || sIdx + 1}`);
                                          }}
                                          className="w-full py-8 border-2 border-dashed border-teal-300 bg-white/80 hover:bg-white rounded-xl text-teal-800 text-xs font-bold flex flex-col items-center justify-center gap-2 transition"
                                        >
                                          <Palette size={26} className="text-teal-600" />
                                          <span>Cliquez ici pour dessiner votre croquis de conception</span>
                                        </button>
                                      )}

                                      <textarea
                                        id={`textarea_${subKey}`}
                                        value={subAnswer}
                                        onChange={e => handleResponseChange(subKey, e.target.value)}
                                        rows={2}
                                        placeholder={isEn ? 'Optional annotations, materials or dimensions explaining your sketch...' : 'Annotations, matériaux, dimensions ou explications de votre dessin (optionnel)...'}
                                        className="w-full p-2.5 bg-white border border-teal-200 focus:border-teal-500 rounded-xl text-xs outline-none"
                                      />
                                    </div>
                                  )}

                                  {/* B. VRAI OU FAUX */}
                                  {subQType === 'true_false' && (
                                    <div className="space-y-2.5 pt-1 bg-white p-3.5 rounded-xl border border-purple-200/80 shadow-2xs">
                                      <label className="text-xs font-bold text-purple-950 uppercase tracking-wide block">
                                        {isEn ? '⚖️ True or False — Select your answer:' : '⚖️ Vrai ou Faux — Indiquez votre choix :'}
                                      </label>
                                      <div className="grid grid-cols-2 gap-3 max-w-xs">
                                        {(isEn ? ['True', 'False'] : ['Vrai', 'Faux']).map(opt => {
                                          const isSelected = subAnswer.startsWith(opt);
                                          const existingJustif = subAnswer.includes(' — ') ? subAnswer.split(' — ').slice(1).join(' — ') : '';
                                          return (
                                            <button
                                              key={opt}
                                              type="button"
                                              onClick={() =>
                                                handleResponseChange(
                                                  subKey,
                                                  existingJustif ? `${opt} — ${existingJustif}` : opt
                                                )
                                              }
                                              className={`py-2.5 px-4 rounded-xl font-black text-xs border-2 transition flex items-center justify-center gap-2 ${
                                                isSelected
                                                  ? opt === 'Vrai' || opt === 'True'
                                                    ? 'bg-emerald-600 border-emerald-600 text-white shadow-md'
                                                    : 'bg-rose-600 border-rose-600 text-white shadow-md'
                                                  : 'bg-slate-50 border-slate-200 hover:border-purple-300 text-slate-700'
                                              }`}
                                            >
                                              {isSelected && <Check size={14} />}
                                              <span>{opt === 'Vrai' || opt === 'True' ? `✓ ${opt}` : `✕ ${opt}`}</span>
                                            </button>
                                          );
                                        })}
                                      </div>
                                      <input
                                        type="text"
                                        value={subAnswer.includes(' — ') ? subAnswer.split(' — ').slice(1).join(' — ') : ''}
                                        onChange={e => {
                                          const currentChoice = subAnswer.startsWith('Vrai')
                                            ? 'Vrai'
                                            : subAnswer.startsWith('Faux')
                                            ? 'Faux'
                                            : subAnswer.startsWith('True')
                                            ? 'True'
                                            : subAnswer.startsWith('False')
                                            ? 'False'
                                            : isEn
                                            ? 'True'
                                            : 'Vrai';
                                          const j = e.target.value;
                                          handleResponseChange(subKey, j ? `${currentChoice} — ${j}` : currentChoice);
                                        }}
                                        placeholder={
                                          isEn
                                            ? 'Optional: Briefly justify your choice (True/False)...'
                                            : 'Justification brève (si demandée dans la consigne)...'
                                        }
                                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 focus:border-purple-500 rounded-xl text-xs text-slate-800 outline-none"
                                      />
                                    </div>
                                  )}

                                  {/* C. RÉDACTION LIBRE AVEC PARENTHÈSES (), ACCOLADES {}, CROCHETS [], CALCULATRICE & GÉOMÉTRIE */}
                                  {subQType === 'open' && (
                                    <div className="space-y-2 pt-1">
                                      {showMathToolbar && (
                                        <MathSymbolsAndBracketsToolbar
                                          targetKey={subKey}
                                          onInsertSymbol={handleInsertMathSymbol}
                                          showCalculatorButton={showCalculator}
                                          onOpenCalculator={() => {
                                            setActiveTextareaKey(subKey);
                                            setActiveTextareaLabel(`Ex. ${exerciseNum} - ${sub.label || sIdx + 1}`);
                                            setIsCalculatorOpen(true);
                                          }}
                                          onOpenVirtualKeyboard={() => {
                                            setActiveTextareaKey(subKey);
                                            setActiveTextareaLabel(`Ex. ${exerciseNum} - ${sub.label || sIdx + 1}`);
                                            setIsVirtualKeyboardOpen(true);
                                          }}
                                          onOpenDrawingStudio={() => {
                                            setDrawingModalTarget(subKey);
                                            setDrawingModalLabel(`Exercice ${exerciseNum} - ${sub.label}`);
                                          }}
                                          isArtSubject={isArtSubject}
                                          compact
                                        />
                                      )}

                                      <textarea
                                        id={`textarea_${subKey}`}
                                        value={subAnswer}
                                        inputMode={isTabletModeNoNative ? 'none' : undefined}
                                        onFocus={() => {
                                          setActiveTextareaKey(subKey);
                                          setActiveTextareaLabel(`Ex. ${exerciseNum} - ${sub.label || sIdx + 1}`);
                                          setTimeout(() => {
                                            const el = document.getElementById(`textarea_${subKey}`);
                                            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                          }, 80);
                                        }}
                                        onChange={e => handleResponseChange(subKey, e.target.value)}
                                        placeholder={`Rédigez votre réponse ou vos calculs pour la question ${sub.label || sIdx + 1}...`}
                                        rows={sub.expectedLines || defaultRows}
                                        className="w-full p-3.5 bg-white border-2 border-slate-300 focus:border-purple-600 focus:ring-2 focus:ring-purple-200 rounded-xl text-sm outline-none transition font-sans leading-relaxed"
                                      />

                                      {subDrawing && (
                                        <div className="relative inline-block bg-white border border-slate-300 rounded-xl p-2.5 text-center mt-1 shadow-2xs">
                                          <span className="text-[10px] font-bold text-slate-600 block mb-1">
                                            {isArtSubject ? '🎨 Dessin / Croquis rattaché :' : '📐 Figure géométrique rattachée :'}
                                          </span>
                                          <img
                                            src={subDrawing}
                                            alt="Figure élève"
                                            className="max-h-40 max-w-full mx-auto border border-slate-200 rounded bg-white"
                                          />
                                          <div className="flex items-center justify-center gap-3 mt-1.5">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setDrawingModalTarget(subKey);
                                                setDrawingModalLabel(`Exercice ${exerciseNum} - ${sub.label}`);
                                              }}
                                              className="text-[11px] text-purple-600 hover:text-purple-800 font-bold"
                                            >
                                              Modifier le tracé
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const next = { ...drawingsRef.current };
                                                delete next[subKey];
                                                drawingsRef.current = next;
                                                setDrawings(next);
                                                autoSaveDraftAnswers(answersRef.current, next, true);
                                              }}
                                              className="text-[11px] text-rose-600 hover:text-rose-800 font-bold"
                                            >
                                              Supprimer
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          /* ═══════════════════════════════════════════════════════════
                              CAS 2 : QUESTION UNIQUE SANS SOUS-QUESTIONS
                              ═══════════════════════════════════════════════════════════ */
                          <div className="space-y-4">
                            {showStrandBadges && (
                              <div className="text-red-600 font-bold text-xs flex items-center gap-1.5 bg-red-50/70 px-3 py-1.5 rounded-xl border border-red-200">
                                <span className="text-red-700 font-black">● {mainStrand.fullLabel}</span>
                              </div>
                            )}

                            {/* Badge de difficulté si défini par l'enseignant */}
                            {ex.difficulty && EXERCISE_DIFFICULTY_META[ex.difficulty] && (
                              <div className="flex items-center gap-2">
                                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black border ${EXERCISE_DIFFICULTY_META[ex.difficulty].badgeClass}`}>
                                  🎯 {isEn ? EXERCISE_DIFFICULTY_META[ex.difficulty].labelEn : `Difficulté : ${EXERCISE_DIFFICULTY_META[ex.difficulty].label}`} ({EXERCISE_DIFFICULTY_META[ex.difficulty].ibLevels})
                                </span>
                              </div>
                            )}

                            {/* TYPE QCM (TOUJOURS 4 CHOIX GARANTIS A, B, C, D) */}
                            {ex.type === 'multiple_choice' && (() => {
                              const answerKey = `${activeAssessment.criterion}_${exIdx}`;
                              const currentAnswer = answers[answerKey] || '';
                              const qcmChoices = ensureFourQcmOptions(ex.options, undefined, isEn);
                              const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
                              return (
                                <div className="space-y-2.5 pt-1">
                                  <label className="text-xs font-bold text-slate-700 uppercase tracking-wide block">
                                    {isEn ? 'Select the correct answer (4 choices):' : 'Cochez la bonne réponse parmi les 4 choix :'}
                                  </label>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    {qcmChoices.map((opt, optIdx) => {
                                      const isSelected = currentAnswer === opt;
                                      return (
                                        <button
                                          type="button"
                                          key={optIdx}
                                          onClick={() => handleResponseChange(answerKey, opt)}
                                          className={`p-3.5 rounded-xl border-2 cursor-pointer transition flex items-center gap-3 text-left ${
                                            isSelected
                                              ? 'bg-purple-50 border-purple-600 text-purple-950 font-bold shadow-xs'
                                              : 'bg-white border-slate-200 hover:border-purple-200 text-slate-700'
                                          }`}
                                        >
                                          <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 text-[11px] font-black ${
                                            isSelected ? 'border-purple-600 bg-purple-600 text-white' : 'border-slate-300 bg-slate-50 text-slate-600'
                                          }`}>
                                            {letters[optIdx] || optIdx + 1}
                                          </div>
                                          <span className="text-sm flex-1">
                                            <InlineMathText text={opt} />
                                          </span>
                                          {isSelected && <Check size={16} className="text-purple-700 flex-shrink-0" />}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })()}

                            {/* TYPE LÉGENDER UN SCHÉMA (OU EXERCICE DEMANDANT DES LÉGENDES SANS MODULE INTERACTIF) */}
                            {(ex.type === 'labeling' || ((!ex.type || ex.type === 'open') && isLabelingExercise(ex) && !ex.interactiveModule)) && (() => {
                              const answerKey = `${activeAssessment.criterion}_${exIdx}`;
                              const legendPrompts = getNormalizedLegendPrompts(ex, isEn);
                              const legendMap = parseLegendAnswerMap(answers[answerKey] || '', legendPrompts);
                              return (
                                <div className="space-y-3 pt-1 bg-indigo-50/60 border-2 border-indigo-200 rounded-2xl p-4">
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <label className="text-xs font-black text-indigo-950 uppercase tracking-wide flex items-center gap-1.5">
                                      <span>🏷️</span>
                                      <span>{isEn ? 'Legend Writing Area — Complete each label:' : 'Espace réservé aux légendes — Écrivez chaque légende ci-dessous :'}</span>
                                    </label>
                                    <span className="text-[11px] font-bold text-indigo-700 bg-white px-2.5 py-0.5 rounded-full border border-indigo-200">
                                      {legendPrompts.length} {isEn ? 'labels' : 'légendes à compléter'}
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {legendPrompts.map((promptLabel, lIdx) => (
                                      <div key={lIdx} className="bg-white border border-indigo-200 rounded-xl p-3 space-y-1.5 shadow-2xs">
                                        <label className="text-xs font-black text-indigo-900 flex items-center gap-2">
                                          <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center text-[11px] flex-shrink-0">
                                            {lIdx + 1}
                                          </span>
                                          <span>{promptLabel}</span>
                                        </label>
                                        <input
                                          type="text"
                                          value={legendMap[lIdx] || ''}
                                          onChange={e => {
                                            const nextMap = { ...legendMap, [lIdx]: e.target.value };
                                            handleResponseChange(answerKey, serializeLegendAnswerMap(nextMap, legendPrompts));
                                          }}
                                          placeholder={isEn ? `Write label ${lIdx + 1} here...` : `Écrivez la légende ${lIdx + 1} ici...`}
                                          className="w-full px-3 py-2 bg-slate-50 focus:bg-white border-2 border-slate-200 focus:border-indigo-500 rounded-xl text-sm font-semibold text-slate-900 outline-none transition"
                                        />
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              );
                            })()}

                            {/* TYPE VRAI / FAUX */}
                            {ex.type === 'true_false' && (
                              <div className="space-y-3 pt-1">
                                <label className="text-xs font-bold text-slate-700 uppercase tracking-wide block">
                                  {isEn ? 'Select your answer:' : 'Indiquez votre réponse :'}
                                </label>
                                <div className="grid grid-cols-2 gap-3 max-w-md">
                                  {(isEn ? ['True', 'False'] : ['Vrai', 'Faux']).map(option => {
                                    const answerKey = `${activeAssessment.criterion}_${exIdx}`;
                                    const currentAnswer = answers[answerKey] || '';
                                    const isSelected = currentAnswer.startsWith(option);
                                    return (
                                      <button
                                        key={option}
                                        type="button"
                                        onClick={() => handleResponseChange(answerKey, option)}
                                        className={`py-3 px-4 rounded-xl font-bold text-sm border-2 transition flex items-center justify-center gap-2 ${
                                          isSelected
                                            ? 'bg-purple-600 border-purple-600 text-white shadow-md'
                                            : 'bg-white border-slate-200 hover:border-purple-300 text-slate-700'
                                        }`}
                                      >
                                        {isSelected && <Check size={16} />}
                                        <span>{option}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* TYPE COMPLÉTER LES VIDES PAR DES MOTS DONNÉS */}
                            {ex.type === 'fill_blanks' && (() => {
                              const answerKey = `${activeAssessment.criterion}_${exIdx}`;
                              const wordBank = getNormalizedWordBank(ex.wordBank, ex.content);
                              const slotCount = countFillBlanksSlots(ex.content, wordBank.length);
                              const blankMap = parseFillBlanksAnswerMap(answers[answerKey] || '', slotCount);
                              const usedWords = new Set(Object.values(blankMap).map(v => v.trim().toLowerCase()).filter(Boolean));
                              return (
                                <div className="space-y-3 pt-1 bg-cyan-50/60 border-2 border-cyan-200 rounded-2xl p-4">
                                  <div className="space-y-2">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <label className="text-xs font-black text-cyan-950 uppercase tracking-wide flex items-center gap-1.5">
                                        <span>🔤</span>
                                        <span>{isEn ? 'Word Bank — Click a word to fill the next blank:' : 'Banque de mots donnés — Cliquez sur un mot pour compléter les vides :'}</span>
                                      </label>
                                      <span className="text-[11px] font-bold text-cyan-800 bg-white px-2.5 py-0.5 rounded-full border border-cyan-200">
                                        {slotCount} {isEn ? 'blanks' : 'vides à compléter'}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                      {wordBank.map((word, wIdx) => {
                                        const isUsed = usedWords.has(word.trim().toLowerCase());
                                        return (
                                          <button
                                            key={wIdx}
                                            type="button"
                                            onClick={() => {
                                              const firstEmpty = Array.from({ length: slotCount }, (_, i) => i).find(
                                                i => !(blankMap[i] || '').trim()
                                              );
                                              const targetIdx = firstEmpty !== undefined ? firstEmpty : slotCount - 1;
                                              const nextMap = { ...blankMap, [targetIdx]: word };
                                              handleResponseChange(answerKey, serializeFillBlanksAnswerMap(nextMap, slotCount));
                                            }}
                                            className={`px-3 py-1.5 rounded-xl text-xs font-black border-2 transition ${
                                              isUsed
                                                ? 'bg-emerald-100 border-emerald-300 text-emerald-900 line-through opacity-75'
                                                : 'bg-white border-cyan-300 text-cyan-950 hover:bg-cyan-100 shadow-2xs'
                                            }`}
                                          >
                                            {word}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    {Array.from({ length: slotCount }, (_, bIdx) => (
                                      <div key={bIdx} className="bg-white border border-cyan-200 rounded-xl p-2.5 flex items-center gap-2.5 shadow-2xs">
                                        <span className="w-7 h-7 rounded-lg bg-cyan-700 text-white text-xs font-black flex items-center justify-center flex-shrink-0">
                                          {bIdx + 1}
                                        </span>
                                        <input
                                          type="text"
                                          value={blankMap[bIdx] || ''}
                                          onChange={e => {
                                            const nextMap = { ...blankMap, [bIdx]: e.target.value };
                                            handleResponseChange(answerKey, serializeFillBlanksAnswerMap(nextMap, slotCount));
                                          }}
                                          placeholder={isEn ? `Word for blank ${bIdx + 1}...` : `Mot pour le vide ${bIdx + 1}...`}
                                          className="flex-1 px-3 py-2 bg-slate-50 focus:bg-white border-2 border-slate-200 focus:border-cyan-500 rounded-xl text-sm font-bold text-slate-900 outline-none transition"
                                        />
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              );
                            })()}

                            {/* TYPE DESSIN / CROQUIS DE CONCEPTION */}
                            {ex.type === 'drawing' && (() => {
                              const answerKey = `${activeAssessment.criterion}_${exIdx}`;
                              const mainDrawing = drawings[answerKey];
                              return (
                                <div className="space-y-3 pt-1 bg-teal-50/70 border-2 border-teal-300 rounded-2xl p-4 sm:p-5">
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                    <div>
                                      <div className="text-xs font-black text-teal-950 uppercase tracking-wide flex items-center gap-1.5">
                                        <span>✏️</span>
                                        <span>{isEn ? 'Design Sketch & Drawing Studio' : 'Atelier de Dessin / Croquis de conception'}</span>
                                      </div>
                                      <p className="text-xs text-teal-800/80 mt-0.5">
                                        {isEn
                                          ? 'Sketch your concept, add labels, dimensions and colors using the interactive drawing board.'
                                          : 'Dessinez vos idées de conception, croquis annotés ou vues techniques directement sur la toile interactive.'}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDrawingModalTarget(answerKey);
                                        setDrawingModalLabel(`Exercice ${exerciseNum}`);
                                      }}
                                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-black shadow-sm transition flex-shrink-0"
                                    >
                                      <Palette size={15} />
                                      <span>{mainDrawing ? 'Modifier mon dessin' : 'Ouvrir l’atelier de dessin'}</span>
                                    </button>
                                  </div>

                                  {mainDrawing ? (
                                    <div className="bg-white border-2 border-teal-200 rounded-2xl p-3 text-center space-y-2 shadow-2xs">
                                      <img
                                        src={mainDrawing}
                                        alt="Dessin de conception élève"
                                        className="max-h-80 max-w-full mx-auto rounded-xl border border-slate-200 bg-white"
                                      />
                                      <div className="flex items-center justify-center gap-4">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setDrawingModalTarget(answerKey);
                                            setDrawingModalLabel(`Exercice ${exerciseNum}`);
                                          }}
                                          className="text-xs text-teal-700 hover:text-teal-900 font-black"
                                        >
                                          ✏️ Retoucher le dessin
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const next = { ...drawingsRef.current };
                                            delete next[answerKey];
                                            drawingsRef.current = next;
                                            setDrawings(next);
                                            autoSaveDraftAnswers(answersRef.current, next, true);
                                          }}
                                          className="text-xs text-rose-600 hover:text-rose-800 font-bold"
                                        >
                                          Supprimer le dessin
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDrawingModalTarget(answerKey);
                                        setDrawingModalLabel(`Exercice ${exerciseNum}`);
                                      }}
                                      className="w-full py-10 border-2 border-dashed border-teal-300 bg-white/85 hover:bg-white rounded-2xl text-teal-900 text-xs font-black flex flex-col items-center justify-center gap-2 transition"
                                    >
                                      <Palette size={30} className="text-teal-600" />
                                      <span>Cliquez ici pour ouvrir la feuille de dessin / croquis</span>
                                    </button>
                                  )}

                                  <textarea
                                    id={`textarea_${answerKey}`}
                                    value={answers[answerKey] || ''}
                                    onChange={e => handleResponseChange(answerKey, e.target.value)}
                                    rows={3}
                                    placeholder={isEn ? 'Explain your sketch choices, materials, dimensions or design rationale (optional)...' : 'Annotations, légendes, matériaux, dimensions ou justification de votre croquis (optionnel)...'}
                                    className="w-full p-3 bg-white border-2 border-teal-200 focus:border-teal-500 rounded-xl text-sm outline-none transition"
                                  />
                                </div>
                              );
                            })()}

                            {/* TYPE RÉDACTION LIBRE AVEC PARENTHÈSES (), ACCOLADES {}, CROCHETS [], CALCULATRICE & GÉOMÉTRIE */}
                            {(!ex.type || ex.type === 'open') && !(isLabelingExercise(ex) && !ex.interactiveModule) && (
                              <div className="space-y-2.5">
                                {showMathToolbar && (
                                  <MathSymbolsAndBracketsToolbar
                                    targetKey={`${activeAssessment.criterion}_${exIdx}`}
                                    onInsertSymbol={handleInsertMathSymbol}
                                    showCalculatorButton={showCalculator}
                                    onOpenCalculator={() => {
                                      setActiveTextareaKey(`${activeAssessment.criterion}_${exIdx}`);
                                      setActiveTextareaLabel(`Exercice ${exerciseNum}`);
                                      setIsCalculatorOpen(true);
                                    }}
                                    onOpenVirtualKeyboard={() => {
                                      setActiveTextareaKey(`${activeAssessment.criterion}_${exIdx}`);
                                      setActiveTextareaLabel(`Exercice ${exerciseNum}`);
                                      setIsVirtualKeyboardOpen(true);
                                    }}
                                    onOpenDrawingStudio={() => {
                                      setDrawingModalTarget(`${activeAssessment.criterion}_${exIdx}`);
                                      setDrawingModalLabel(`Exercice ${exerciseNum}`);
                                    }}
                                    isArtSubject={isArtSubject}
                                  />
                                )}

                                <textarea
                                  id={`textarea_${activeAssessment.criterion}_${exIdx}`}
                                  value={answers[`${activeAssessment.criterion}_${exIdx}`] || ''}
                                  inputMode={isTabletModeNoNative ? 'none' : undefined}
                                  onFocus={() => {
                                    setActiveTextareaKey(`${activeAssessment.criterion}_${exIdx}`);
                                    setActiveTextareaLabel(`Exercice ${exerciseNum}`);
                                    setTimeout(() => {
                                      const el = document.getElementById(`textarea_${activeAssessment.criterion}_${exIdx}`);
                                      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                    }, 80);
                                  }}
                                  onChange={e => handleResponseChange(`${activeAssessment.criterion}_${exIdx}`, e.target.value)}
                                  placeholder="Écrivez directement ici votre réponse rédigée, vos formules et vos calculs..."
                                  rows={ex.expectedLines || defaultRows + 1}
                                  className="w-full p-4 border-2 border-slate-300 focus:border-purple-600 focus:ring-2 focus:ring-purple-200 rounded-xl text-sm outline-none transition leading-relaxed resize-y font-sans"
                                />

                                {drawings[`${activeAssessment.criterion}_${exIdx}`] && (
                                  <div className="relative inline-block bg-slate-50 border border-slate-300 rounded-xl p-2 text-center mt-2">
                                    <span className="text-[10px] font-bold text-slate-600 block mb-1">
                                      {isArtSubject ? '🎨 Dessin / Croquis rattaché :' : '📐 Figure géométrique rattachée :'}
                                    </span>
                                    <img
                                      src={drawings[`${activeAssessment.criterion}_${exIdx}`]}
                                      alt="Tracé élève"
                                      className="max-h-48 max-w-full mx-auto border border-slate-200 rounded bg-white shadow-xs"
                                    />
                                    <div className="flex items-center justify-center gap-3 mt-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDrawingModalTarget(`${activeAssessment.criterion}_${exIdx}`);
                                          setDrawingModalLabel(`Exercice ${exerciseNum}`);
                                        }}
                                        className="text-[11px] text-purple-600 hover:text-purple-800 font-bold"
                                      >
                                        Modifier le tracé
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const next = { ...drawingsRef.current };
                                          delete next[`${activeAssessment.criterion}_${exIdx}`];
                                          drawingsRef.current = next;
                                          setDrawings(next);
                                          autoSaveDraftAnswers(answersRef.current, next, true);
                                        }}
                                        className="text-[11px] text-rose-600 hover:text-rose-800 font-bold"
                                      >
                                        Supprimer
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>

        {/* 📁 ESPACE D'IMPORT DES TRAVAUX DESIGN (Fichiers ordinateur & Drive Admin) — MATIÈRE DESIGN UNIQUEMENT */}
        {isDesignEval && (
          <DesignWorkUploader
            attachments={designAttachments}
            studentName={studentName}
            unitNumber={getEvaluationUnitNumber(evaluation)}
            unitTitle={evaluation.unitTitle || evaluation.title}
            dossierTitle={evaluation.title}
            onChange={nextList => {
              designAttachmentsRef.current = nextList;
              setDesignAttachments(nextList);
              autoSaveDraftAnswers(answersRef.current, drawingsRef.current, true);
            }}
          />
        )}

        {/* Navigation bas de page */}
        <div className="flex items-center justify-between pt-4 border-t border-slate-200">
          {effectiveDisplayMode === 'focus' && flatExercisesList.length > 0 ? (
            <div className="w-full flex items-center justify-between bg-white p-4 rounded-2xl border-2 border-purple-200 shadow-xs flex-wrap gap-3">
              <button
                type="button"
                onClick={() => {
                  const prevIdx = Math.max(0, safeFocusIdx - 1);
                  setFocusedExerciseGlobalIdx(prevIdx);
                  if (flatExercisesList[prevIdx]) {
                    setActiveCriterionIdx(flatExercisesList[prevIdx].critIdx);
                  }
                }}
                disabled={safeFocusIdx === 0}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-black text-slate-700 disabled:opacity-30 transition"
              >
                ← Exercice précédent
              </button>

              <span className="text-xs font-black text-purple-900">
                Exercice {safeFocusIdx + 1} sur {flatExercisesList.length} · ({answeredQuestionsCount}/{totalQuestionsCount} réponses)
              </span>

              {safeFocusIdx < flatExercisesList.length - 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    const nextIdx = Math.min(flatExercisesList.length - 1, safeFocusIdx + 1);
                    setFocusedExerciseGlobalIdx(nextIdx);
                    if (flatExercisesList[nextIdx]) {
                      setActiveCriterionIdx(flatExercisesList[nextIdx].critIdx);
                    }
                  }}
                  className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black shadow transition"
                >
                  Exercice suivant →
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowConfirmSubmit(true)}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-lg transition flex items-center gap-1.5"
                >
                  <Send size={14} /> Vérifier & Soumettre ma copie
                </button>
              )}
            </div>
          ) : effectiveDisplayMode === 'tabs' ? (
            <>
              <button
                onClick={() => setActiveCriterionIdx(i => Math.max(0, i - 1))}
                disabled={activeCriterionIdx === 0}
                className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 disabled:opacity-30 transition"
              >
                ← Critère précédent
              </button>

              {activeCriterionIdx < evaluation.assessments.length - 1 ? (
                <button
                  onClick={() => setActiveCriterionIdx(i => Math.min(evaluation.assessments.length - 1, i + 1))}
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold shadow transition"
                >
                  Critère suivant →
                </button>
              ) : (
                <button
                  onClick={() => setShowConfirmSubmit(true)}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-lg transition flex items-center gap-1.5"
                >
                  <Send size={14} /> Vérifier & Terminer
                </button>
              )}
            </>
          ) : (
            <div className="w-full flex items-center justify-between bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
              <div className="text-xs text-slate-600">
                Progression : <strong className="text-purple-800">{answeredQuestionsCount} / {totalQuestionsCount}</strong> question(s) répondue(s)
              </div>
              <button
                onClick={() => setShowConfirmSubmit(true)}
                className="px-6 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-xs font-black shadow-lg transition flex items-center gap-2"
              >
                <Send size={15} /> Vérifier & Soumettre ma copie
              </button>
            </div>
          )}
        </div>
      </main>

      {/* ── MODALE DE ZOOM HAUTE RÉSOLUTION POUR LES PHOTOS / DOCUMENTS D'EXERCICE ── */}
      {zoomedDoc && (
        <DocumentZoomModal
          src={zoomedDoc.src}
          caption={zoomedDoc.caption}
          onClose={() => setZoomedDoc(null)}
        />
      )}

      {/* ── MODALE CALCULATRICE SCIENTIFIQUE & STANDARD (si autorisée) ── */}
      {showCalculator && (
        <ScientificCalculatorModal
          isOpen={isCalculatorOpen}
          onClose={() => setIsCalculatorOpen(false)}
          activeTargetLabel={activeTextareaLabel}
          onInsertText={(txt) => {
            if (activeTextareaKey) {
              handleInsertMathSymbol(activeTextareaKey, txt);
            }
          }}
        />
      )}

      {/* ── MODALE GÉOMÉTRIQUE & ART (ÉQUERRE, RAPPORTEUR, COMPAS, COULEURS) ── */}
      {drawingModalTarget && (
        <GeometricDrawingModal
          isOpen={true}
          onClose={() => setDrawingModalTarget(null)}
          onSaveDrawing={handleSaveDrawing}
          initialDrawing={drawings[drawingModalTarget]}
          subject={evaluation.subject}
          questionLabel={drawingModalLabel}
        />
      )}

      {/* ── MODALE DE CONFIRMATION DE SOUMISSION ── */}
      {showConfirmSubmit && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden animate-fadeIn">
            <div className="bg-gradient-to-r from-purple-600 to-indigo-600 p-6 text-white text-center">
              <div className="w-14 h-14 bg-white/20 rounded-2xl flex items-center justify-center mx-auto mb-2">
                <Send size={28} />
              </div>
              <h3 className="text-xl font-black">Confirmer la remise définitive ?</h3>
              <p className="text-purple-100 text-xs mt-1">
                ⚠️ Une fois remise, votre copie sera verrouillée et vous ne pourrez plus la modifier.
              </p>
            </div>

            <div className="p-6 space-y-4">
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500 font-semibold">Élève :</span>
                  <span className="font-bold text-slate-800">{studentName} (Matricule {studentNumber})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-semibold">Évaluation :</span>
                  <span className="font-bold text-slate-800">{evaluation.title}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-semibold">Questions répondues :</span>
                  <span className={`font-black ${answeredQuestionsCount === totalQuestionsCount ? 'text-green-600' : 'text-amber-600'}`}>
                    {answeredQuestionsCount} sur {totalQuestionsCount}
                  </span>
                </div>
              </div>

              {answeredQuestionsCount < totalQuestionsCount && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800 flex items-start gap-2">
                  <AlertTriangle size={16} className="text-amber-600 flex-shrink-0 mt-0.5" />
                  <span>
                    Attention : Vous avez laissé <strong>{totalQuestionsCount - answeredQuestionsCount}</strong> question(s) ou sous-question(s) sans réponse.
                  </span>
                </div>
              )}

              {isSubmitting && submitRetryNotice && (
                <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 text-xs text-indigo-800 flex items-center gap-2 font-semibold animate-pulse">
                  <Loader2 size={15} className="text-indigo-600 animate-spin flex-shrink-0" />
                  <span>{submitRetryNotice}</span>
                </div>
              )}

              <div className="flex items-center gap-3 pt-2">
                <button
                  onClick={() => setShowConfirmSubmit(false)}
                  disabled={isSubmitting}
                  className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition"
                >
                  Continuer à composer
                </button>
                <button
                  onClick={() => handleSubmitEvaluation(false)}
                  disabled={isSubmitting}
                  className="flex-1 py-3 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl text-xs shadow-lg transition flex items-center justify-center gap-2"
                >
                  {isSubmitting ? 'Envoi en cours…' : 'Oui, soumettre définitivement'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODALE DE CONFIRMATION AVANT SORTIE DE LA PAGE D'EXAMEN ── */}
      {exitConfirmInfo && !isLockedAlready && (
        <div className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden animate-fadeIn border-2 border-amber-300">
            <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-rose-600 p-6 text-white text-center">
              <div className="w-14 h-14 bg-white/20 rounded-2xl flex items-center justify-center mx-auto mb-2">
                <AlertTriangle size={30} />
              </div>
              <h3 className="text-xl font-black">Attention : quitter la page de l'examen ?</h3>
              <p className="text-amber-50 text-xs mt-1.5 font-semibold leading-relaxed">
                Si vous sortez de la page de l'examen, votre évaluation sera immédiatement clôturée et toutes vos réponses déjà saisies seront enregistrées et envoyées automatiquement.
              </p>
            </div>

            <div className="p-6 space-y-4">
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950 space-y-1.5">
                <p className="font-bold flex items-center gap-1.5">
                  <ShieldCheck size={15} className="text-emerald-600 flex-shrink-0" />
                  <span>Vos réponses déjà effectuées sont sauvegardées et ne seront pas perdues.</span>
                </p>
                <p className="text-amber-800 leading-relaxed">
                  Une fois la sortie confirmée, la copie sera verrouillée et transmise à votre enseignant — vous ne pourrez plus la modifier.
                </p>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500 font-semibold">Élève :</span>
                  <span className="font-bold text-slate-800">{studentName} (Matricule {studentNumber})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-semibold">Réponses déjà saisies :</span>
                  <span className={`font-black ${answeredQuestionsCount > 0 ? 'text-emerald-700' : 'text-amber-600'}`}>
                    {answeredQuestionsCount} sur {totalQuestionsCount}
                  </span>
                </div>
              </div>

              {isSubmitting && submitRetryNotice && (
                <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 text-xs text-indigo-800 flex items-center gap-2 font-semibold animate-pulse">
                  <Loader2 size={15} className="text-indigo-600 animate-spin flex-shrink-0" />
                  <span>{submitRetryNotice}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setExitConfirmInfo(null);
                    hasTriggeredViolationRef.current = false;
                    enterFullscreen();
                  }}
                  disabled={isSubmitting}
                  className="flex-1 py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-xs shadow-md transition"
                >
                  ↩️ Rester et continuer l'examen
                </button>
                <button
                  type="button"
                  onClick={() => handleSubmitEvaluation(true, exitConfirmInfo.reason)}
                  disabled={isSubmitting}
                  className="flex-1 py-3 px-4 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs shadow transition flex items-center justify-center gap-1.5"
                >
                  {isSubmitting ? 'Enregistrement et envoi…' : '🔒 Quitter, clôturer et envoyer'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── OVERLAY ENVOI AUTOMATIQUE EN COURS ── */}
      {isSubmitting && !showConfirmSubmit && !exitConfirmInfo && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-md w-full text-center space-y-3 border border-indigo-100">
            <Loader2 size={32} className="text-indigo-600 animate-spin mx-auto" />
            <h4 className="font-black text-slate-800 text-base">Enregistrement de votre copie…</h4>
            <p className="text-xs text-slate-600 font-medium">
              {submitRetryNotice || 'Synchronisation sécurisée avec le serveur en cours. Ne fermez pas cette fenêtre.'}
            </p>
          </div>
        </div>
      )}
      {/* ⌨️ CLAVIER VIRTUEL TABLETTE INTÉGRÉ */}
      <VirtualTabletKeyboard
        isOpen={isVirtualKeyboardOpen}
        onClose={() => setIsVirtualKeyboardOpen(false)}
        activeInputKey={activeTextareaKey}
        activeInputLabel={activeTextareaLabel}
        onInsertText={handleVirtualInsertText}
        onBackspace={handleVirtualBackspace}
        isTabletModeNoNativeKeyboard={isTabletModeNoNative}
        onToggleTabletMode={setIsTabletModeNoNative}
      />
    </div>
  );
};

export default StudentEvaluationPortal;
