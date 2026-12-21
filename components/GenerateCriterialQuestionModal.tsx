import React, { useState, useEffect } from 'react';
import {
  X,
  Sparkles,
  Loader2,
  Check,
  AlertCircle,
  RefreshCw,
  Edit3,
  Image as ImageIcon,
  Lock,
} from 'lucide-react';
import { AssessmentExercise } from '../types';
import {
  GenerateQuestionOptions,
  QUESTION_TYPES,
  isEnglishSubject,
  generateCriterialQuestion,
} from '../services/criterialQuestionGeneratorService';
import {
  NANO_BANANA_VISUAL_STYLES,
  NanoBananaVisualStyle,
  generateDiagramOrMapWithGeminiAI,
} from '../services/educationalDiagramService';
import FillBlanksDragTextWidget, {
  hasInlineBlankPlaceholders,
} from './FillBlanksDragTextWidget';

interface GenerateCriterialQuestionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddQuestion: (question: AssessmentExercise) => void;
  onReplaceQuestion?: (index: number, question: AssessmentExercise) => void;
  targetQuestionIndex?: number | null;
  existingExercise?: AssessmentExercise | null;
  initialQuestionType?: GenerateQuestionOptions['questionType'];
  subject: string;
  gradeLevel: string;
  criterion: string;
  criterionName?: string;
  availableStrands?: string[];
  unitTitle?: string;
  statementOfInquiry?: string;
  chapters?: string;
  keyConcept?: string;
  relatedConcepts?: string[];
  existingQuestionsCount?: number;
  initialStrandIndex?: string;
}

const GenerateCriterialQuestionModal: React.FC<GenerateCriterialQuestionModalProps> = ({
  isOpen,
  onClose,
  onAddQuestion,
  onReplaceQuestion,
  targetQuestionIndex = null,
  existingExercise = null,
  initialQuestionType,
  subject,
  gradeLevel,
  criterion,
  criterionName,
  availableStrands = [],
  unitTitle,
  statementOfInquiry,
  chapters,
  keyConcept,
  relatedConcepts,
  existingQuestionsCount = 0,
  initialStrandIndex = 'i',
}) => {
  const isEn = isEnglishSubject(subject);
  const isReplaceMode = targetQuestionIndex !== null && targetQuestionIndex !== undefined;

  const existingSubs =
    isReplaceMode &&
    existingExercise?.subQuestions &&
    existingExercise.subQuestions.length > 0
      ? existingExercise.subQuestions
      : [];
  const preservedSubCount = existingSubs.length;

  const inferredExistingType: GenerateQuestionOptions['questionType'] =
    existingExercise?.interactiveModule?.type === 'table'
      ? 'table'
      : initialQuestionType || 'multiple_choice';

  // Form states
  const [selectedType, setSelectedType] = useState<GenerateQuestionOptions['questionType']>(
    preservedSubCount > 0 ? 'subquestions' : inferredExistingType
  );
  const [subQuestionsCount, setSubQuestionsCount] = useState<number>(preservedSubCount || 3);
  const [selectedStrandIndex, setSelectedStrandIndex] = useState<string>(initialStrandIndex || 'i');
  const [difficulty, setDifficulty] = useState<'facile' | 'moyen' | 'difficile' | 'approfondi'>(
    'moyen'
  );
  const [customGuidance, setCustomGuidance] = useState('');
  const [generateNanoBananaPhoto, setGenerateNanoBananaPhoto] = useState<boolean>(true);
  const [visualStyle, setVisualStyle] = useState<NanoBananaVisualStyle>('auto');
  const [isRegeneratingPhoto, setIsRegeneratingPhoto] = useState<boolean>(false);

  // Generation status & result
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedQuestion, setGeneratedQuestion] = useState<AssessmentExercise | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Editable preview & test drag-and-drop state
  const [isEditingPreview, setIsEditingPreview] = useState(false);
  const [previewFillAnswer, setPreviewFillAnswer] = useState('');

  useEffect(() => {
    if (isOpen) {
      setSelectedStrandIndex(initialStrandIndex || 'i');
      if (preservedSubCount > 0) {
        setSelectedType('subquestions');
        setSubQuestionsCount(preservedSubCount);
      } else {
        setSelectedType(
          existingExercise?.interactiveModule?.type === 'table' && !initialQuestionType
            ? 'table'
            : initialQuestionType || 'multiple_choice'
        );
        setSubQuestionsCount(3);
      }
      setGeneratedQuestion(null);
      setErrorMessage(null);
      setIsEditingPreview(false);
      setPreviewFillAnswer('');
      setCustomGuidance('');
      setGenerateNanoBananaPhoto(true);
      setVisualStyle('auto');
    }
  }, [isOpen, initialStrandIndex, initialQuestionType, targetQuestionIndex, preservedSubCount, existingExercise]);

  if (!isOpen) return null;

  // Extraire le texte du sous-aspect sélectionné
  const currentStrandText =
    availableStrands
      .find(s => {
        const clean = s.trim().toLowerCase();
        return clean.startsWith(`${selectedStrandIndex}.`) || clean.startsWith(`${selectedStrandIndex})`);
      })
      ?.replace(/^[ivx]+[\.\)]\s*/i, '') || '';

  const handleGenerate = async () => {
    setIsGenerating(true);
    setErrorMessage(null);
    setGeneratedQuestion(null);
    setIsEditingPreview(false);
    setPreviewFillAnswer('');

    try {
      const q = await generateCriterialQuestion({
        subject,
        gradeLevel,
        unitTitle,
        statementOfInquiry,
        chapters,
        keyConcept,
        relatedConcepts,
        criterion,
        criterionName,
        strandIndex: selectedStrandIndex,
        strandText: currentStrandText,
        availableStrands,
        questionType: preservedSubCount > 0 ? 'subquestions' : selectedType,
        subQuestionsCount:
          preservedSubCount > 0
            ? preservedSubCount
            : selectedType === 'subquestions'
            ? subQuestionsCount
            : undefined,
        existingSubQuestions: preservedSubCount > 0 ? existingSubs : undefined,
        difficulty,
        customGuidance: customGuidance.trim() || undefined,
        taskNumber: isReplaceMode ? targetQuestionIndex! + 1 : existingQuestionsCount + 1,
        generateNanoBananaPhoto,
        visualStyle,
      });

      setGeneratedQuestion(q);
    } catch (err: any) {
      setErrorMessage(
        err.message || (isEn ? 'Failed to generate question.' : 'Erreur lors de la génération.')
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRegenerateNanoPhotoOnly = async () => {
    if (!generatedQuestion) return;
    setIsRegeneratingPhoto(true);
    try {
      const res = await generateDiagramOrMapWithGeminiAI({
        subject,
        gradeLevel,
        unitTitle,
        exerciseTitle: generatedQuestion.title,
        exerciseContent: generatedQuestion.content,
        customPrompt: customGuidance.trim() || generatedQuestion.imageCaption,
        visualStyle,
      });
      if (res?.imageUrl) {
        setGeneratedQuestion({
          ...generatedQuestion,
          imageUrl: res.imageUrl,
          imageCaption: res.imageCaption,
        });
      }
    } catch (e) {
      console.warn('Erreur régénération photo Nano Banana:', e);
    } finally {
      setIsRegeneratingPhoto(false);
    }
  };

  const handleConfirmAdd = () => {
    if (!generatedQuestion) return;
    if (
      isReplaceMode &&
      onReplaceQuestion &&
      targetQuestionIndex !== null &&
      targetQuestionIndex !== undefined
    ) {
      onReplaceQuestion(targetQuestionIndex, generatedQuestion);
    } else {
      onAddQuestion(generatedQuestion);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden animate-fadeIn my-auto border border-slate-200">
        {/* Header */}
        <div className="bg-gradient-to-r from-purple-700 via-indigo-700 to-purple-800 p-5 text-white flex items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white/20 rounded-2xl flex items-center justify-center text-white shadow-inner">
              <Sparkles size={22} className="text-yellow-300 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-extrabold tracking-wide">
                  {isReplaceMode
                    ? isEn
                      ? `Generate / Replace Question ${targetQuestionIndex! + 1} with AI`
                      : `Générer / Remplacer la Question ${targetQuestionIndex! + 1} par IA`
                    : isEn
                    ? 'Generate New Assessment Question (AI)'
                    : "Générer une nouvelle question avec l'IA"}
                </h3>
                {isEn && (
                  <span className="text-[10px] bg-emerald-500/90 text-white font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">
                    🇬🇧 English Only
                  </span>
                )}
              </div>
              <p className="text-xs text-purple-200 mt-0.5">
                {isEn
                  ? `Criterion ${criterion}: ${criterionName || ''} · ${subject} (${gradeLevel})`
                  : `Critère ${criterion} : ${criterionName || ''} · ${subject} (${gradeLevel})`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-white/70 hover:text-white rounded-xl hover:bg-white/10 transition"
          >
            <X size={20} />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {/* Bandeau de conservation exacte du nombre de sous-questions en mode Remplacement */}
          {preservedSubCount > 0 && (
            <div className="p-3.5 bg-indigo-50 border-2 border-indigo-300 rounded-2xl flex items-start gap-3 text-xs text-indigo-950">
              <Lock size={16} className="text-indigo-700 flex-shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-black">
                  {isEn
                    ? `Exact sub-questions count preserved: ${preservedSubCount} sub-questions`
                    : `Conservation exacte des sous-questions : cet exercice comporte ${preservedSubCount} sous-questions`}
                </p>
                <p className="text-[11px] text-indigo-800 leading-relaxed">
                  {isEn
                    ? `Regenerating or replacing this task will strictly keep all ${preservedSubCount} sub-questions (${existingSubs
                        .map(s => s.label)
                        .join(', ')}) and their official IB strands.`
                    : `La régénération ou le remplacement par IA conservera exactement ${preservedSubCount} sous-questions (${existingSubs
                        .map(s => `${s.label} aspect ${s.strandIndex || 'i'}`)
                        .join(' · ')}) ainsi que leurs aspects IB.`}
                </p>
              </div>
            </div>
          )}

          {/* Étape 1 : Choisir la nature / type de question */}
          <div>
            <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-2">
              1. {isEn ? 'Question Type / Nature' : 'Nature de la question à générer'}{' '}
              <span className="text-red-500">*</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {QUESTION_TYPES.map(type => {
                const isSelected = selectedType === type.id;
                const isLockedOut = preservedSubCount > 0 && type.id !== 'subquestions';
                return (
                  <button
                    key={type.id}
                    type="button"
                    disabled={isLockedOut}
                    onClick={() => setSelectedType(type.id)}
                    className={`p-3 rounded-2xl border-2 text-left transition flex items-start gap-2.5 ${
                      isSelected
                        ? 'border-purple-600 bg-purple-50/80 shadow-sm text-purple-950 ring-2 ring-purple-400/30'
                        : isLockedOut
                        ? 'border-slate-100 bg-slate-50 text-slate-400 opacity-50 cursor-not-allowed'
                        : 'border-slate-200 hover:border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    <span className="text-lg flex-shrink-0 mt-0.5">{type.icon}</span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">
                        {isEn ? type.labelEn : type.labelFr}
                      </div>
                      <div className="text-[10px] text-slate-500 line-clamp-2 mt-0.5">
                        {isEn ? type.descEn : type.descFr}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Sélecteur du nombre exact de sous-questions quand on crée un exercice à sous-questions */}
            {selectedType === 'subquestions' && preservedSubCount === 0 && (
              <div className="mt-3 p-3.5 bg-purple-50 border border-purple-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <span className="text-xs font-black text-purple-950 block">
                    🔢 {isEn ? 'Number of sub-questions to generate' : 'Nombre de sous-questions à créer'}
                  </span>
                  <span className="text-[11px] text-purple-800/80">
                    {isEn
                      ? 'Each sub-question will be linked to a progressive IB strand (i, ii, iii, iv).'
                      : 'Chaque sous-question sera liée automatiquement à un sous-aspect du critère (i, ii, iii, iv).'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[2, 3, 4, 5, 6].map(count => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => setSubQuestionsCount(count)}
                      className={`w-9 h-9 rounded-xl text-xs font-black border-2 transition ${
                        subQuestionsCount === count
                          ? 'bg-purple-600 text-white border-purple-700 shadow-sm'
                          : 'bg-white text-purple-900 border-purple-200 hover:border-purple-400'
                      }`}
                    >
                      {count}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Étape 2 : Sous-aspect ciblé (Strand) */}
          <div>
            <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-2">
              2.{' '}
              {isEn
                ? `Targeted Strand (Criterion ${criterion})`
                : `Sous-aspect ciblé (Critère ${criterion})`}{' '}
              <span className="text-red-500">*</span>
            </label>
            <div className="space-y-2">
              {availableStrands.length > 0 ? (
                availableStrands.map((strand, idx) => {
                  const romanNumerals = ['i', 'ii', 'iii', 'iv', 'v'];
                  const roman = romanNumerals[idx] || `${idx + 1}`;
                  const isSelected = selectedStrandIndex === roman;
                  const cleanText = strand.replace(/^[ivx]+[\.\)]\s*/i, '');

                  return (
                    <label
                      key={idx}
                      onClick={() => setSelectedStrandIndex(roman)}
                      className={`flex items-start gap-3 p-3 rounded-xl border-2 cursor-pointer transition ${
                        isSelected
                          ? 'border-purple-600 bg-purple-50/70 text-purple-950 font-semibold'
                          : 'border-slate-200 hover:border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="strand"
                        checked={isSelected}
                        onChange={() => setSelectedStrandIndex(roman)}
                        className="mt-1 text-purple-600 focus:ring-purple-500"
                      />
                      <div className="text-xs leading-relaxed flex-1">
                        <span className="font-bold uppercase text-purple-700 mr-1.5">
                          {isEn ? `Aspect ${roman}.` : `Sous-aspect ${roman}.`}
                        </span>
                        {cleanText}
                      </div>
                    </label>
                  );
                })
              ) : (
                <div className="grid grid-cols-4 gap-2">
                  {['i', 'ii', 'iii', 'iv'].map(r => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setSelectedStrandIndex(r)}
                      className={`py-2 px-3 rounded-xl border-2 text-center text-xs font-bold transition ${
                        selectedStrandIndex === r
                          ? 'border-purple-600 bg-purple-50 text-purple-900'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      Aspect {r}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Étape 3 : Options complémentaires (Difficulté & Consigne libre) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {isEn ? 'Difficulty Level' : 'Niveau de difficulté'}
              </label>
              <select
                value={difficulty}
                onChange={e => setDifficulty(e.target.value as any)}
                className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-purple-400"
              >
                <option value="facile">{isEn ? 'Foundation / Easy' : 'Accessible / Facile'}</option>
                <option value="moyen">{isEn ? 'Standard / Medium' : 'Standard / Niveau attendu'}</option>
                <option value="difficile">{isEn ? 'Challenging / Difficult' : 'Difficile / Approfondi'}</option>
                <option value="approfondi">{isEn ? 'Advanced / Extension' : 'Excellence / Différenciation +'}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                {isEn ? 'Specific focus or topic (optional)' : 'Orientation ou notion spécifique (optionnel)'}
              </label>
              <input
                type="text"
                value={customGuidance}
                onChange={e => setCustomGuidance(e.target.value)}
                placeholder={
                  isEn
                    ? 'e.g. Focus on paragraph structure, environmental theme...'
                    : 'ex: Insister sur les fractions, inclure un piège classique...'
                }
                className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-purple-400"
              />
            </div>

            {/* Option Photo IA Contextuelle Nano Banana */}
            <div className="sm:col-span-2 pt-2 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={generateNanoBananaPhoto}
                  onChange={e => setGenerateNanoBananaPhoto(e.target.checked)}
                  className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500"
                />
                <div>
                  <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                    <span>
                      🍌{' '}
                      {isEn
                        ? 'Generate Contextual AI Photo (Nano Banana)'
                        : 'Générer une photo IA contextuelle (Nano Banana) liée à l’exercice'}
                    </span>
                  </span>
                  <p className="text-[10px] text-slate-500">
                    {isEn
                      ? 'Creates a rich, exercise-specific illustration or realistic photo matching the exact scenario'
                      : 'Crée une vraie photo ou illustration détaillée en relation directe avec la mise en situation de l’exercice'}
                  </p>
                </div>
              </label>

              {generateNanoBananaPhoto && (
                <select
                  value={visualStyle}
                  onChange={e => setVisualStyle(e.target.value as NanoBananaVisualStyle)}
                  className="p-2 bg-amber-50 border border-amber-300 text-amber-950 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {NANO_BANANA_VISUAL_STYLES.map(st => (
                    <option key={st.id} value={st.id}>
                      {st.badge} — {isEn ? st.labelEn : st.labelFr}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Erreur éventuelle */}
          {errorMessage && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center gap-2">
              <AlertCircle size={16} className="text-rose-500 flex-shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Bouton de génération */}
          {!generatedQuestion && (
            <div className="pt-2">
              <button
                type="button"
                onClick={handleGenerate}
                disabled={isGenerating}
                className="w-full py-3 px-6 bg-gradient-to-r from-purple-600 via-indigo-600 to-purple-700 hover:from-purple-700 hover:to-indigo-800 text-white font-bold rounded-2xl shadow-lg transition flex items-center justify-center gap-2.5 disabled:opacity-50 disabled:cursor-not-allowed text-sm"
              >
                {isGenerating ? (
                  <>
                    <Loader2 size={18} className="animate-spin text-white" />
                    <span>
                      {isEn
                        ? 'Generating question & Nano Banana photo...'
                        : 'Génération de la question et de la photo Nano Banana…'}
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles size={18} className="text-yellow-300" />
                    <span>
                      {preservedSubCount > 0
                        ? isEn
                          ? `Regenerate (${preservedSubCount} sub-questions preserved)`
                          : `Régénérer en conservant exactement ${preservedSubCount} sous-questions`
                        : selectedType === 'subquestions'
                        ? isEn
                          ? `Generate Exercise with ${subQuestionsCount} Sub-questions`
                          : `Générer un exercice à ${subQuestionsCount} sous-questions`
                        : isEn
                        ? 'Generate Question Now'
                        : 'Générer la question maintenant'}
                    </span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Aperçu de la question générée */}
          {generatedQuestion && (
            <div className="border-2 border-emerald-300 bg-emerald-50/40 rounded-2xl p-5 space-y-4 animate-fadeIn">
              <div className="flex items-center justify-between pb-2 border-b border-emerald-200 flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <span className="p-1 bg-emerald-600 text-white rounded-lg text-xs">✔</span>
                  <span className="text-xs font-extrabold uppercase text-emerald-900 tracking-wider">
                    {isEn ? 'Generated Question Preview' : 'Aperçu de la question générée'}
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleRegenerateNanoPhotoOnly}
                    disabled={isRegeneratingPhoto}
                    className="flex items-center gap-1 text-xs text-amber-900 bg-amber-100 hover:bg-amber-200 font-bold px-2.5 py-1 border border-amber-300 rounded-lg transition disabled:opacity-50"
                  >
                    <ImageIcon size={12} className={isRegeneratingPhoto ? 'animate-spin' : ''} />
                    <span>{isRegeneratingPhoto ? 'Nano Banana...' : '🍌 Nouvelle Photo IA'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingPreview(v => !v)}
                    className="flex items-center gap-1 text-xs text-emerald-800 hover:text-emerald-950 font-semibold px-2 py-1 bg-white border border-emerald-200 rounded-lg"
                  >
                    <Edit3 size={12} />
                    <span>
                      {isEditingPreview
                        ? isEn
                          ? 'Done Editing'
                          : 'Terminer édition'
                        : isEn
                        ? 'Edit Text'
                        : 'Modifier'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={isGenerating}
                    className="flex items-center gap-1 text-xs text-purple-700 hover:text-purple-900 font-semibold px-2 py-1 bg-white border border-purple-200 rounded-lg"
                  >
                    <RefreshCw size={12} className={isGenerating ? 'animate-spin' : ''} />
                    <span>{isEn ? 'Regenerate' : 'Régénérer'}</span>
                  </button>
                </div>
              </div>

              {/* Aperçu de la Photo IA Nano Banana générée */}
              {generatedQuestion.imageUrl && (
                <div className="bg-white p-3 rounded-2xl border border-amber-200 shadow-2xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                      🍌{' '}
                      {isEn
                        ? 'Contextual Exercise Photo (Nano Banana)'
                        : 'Photo / Illustration en relation avec l’exercice (Nano Banana)'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setGeneratedQuestion({
                          ...generatedQuestion,
                          imageUrl: undefined,
                          imageCaption: undefined,
                        })
                      }
                      className="text-[11px] text-rose-600 hover:text-rose-800 font-bold"
                    >
                      {isEn ? 'Remove image' : 'Retirer l’image'}
                    </button>
                  </div>
                  <div className="flex justify-center bg-slate-50 rounded-xl p-2 border border-slate-100">
                    <img
                      src={generatedQuestion.imageUrl}
                      alt={generatedQuestion.imageCaption || generatedQuestion.title}
                      className="max-h-56 w-auto object-contain rounded-lg"
                    />
                  </div>
                  {generatedQuestion.imageCaption && (
                    <p className="text-[11px] text-center text-slate-600 italic font-medium">
                      {generatedQuestion.imageCaption}
                    </p>
                  )}
                </div>
              )}

              {/* Titre */}
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  {isEn ? 'Task Title' : 'Titre de la tâche'}
                </label>
                {isEditingPreview ? (
                  <input
                    type="text"
                    value={generatedQuestion.title}
                    onChange={e =>
                      setGeneratedQuestion({ ...generatedQuestion, title: e.target.value })
                    }
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                  />
                ) : (
                  <div className="text-sm font-bold text-slate-900 bg-white p-2.5 rounded-xl border border-slate-200">
                    {generatedQuestion.title}
                  </div>
                )}
              </div>

              {/* Énoncé (ou aperçu interactif Glisser-Déposer si texte à trous) */}
              {!isEditingPreview &&
              generatedQuestion.type === 'fill_blanks' &&
              hasInlineBlankPlaceholders(generatedQuestion.content) ? (
                <div>
                  <label className="block text-[11px] font-bold text-indigo-700 uppercase mb-1.5">
                    🔤{' '}
                    {isEn
                      ? 'Interactive Drag-and-Drop Text Preview (Try dragging labels!)'
                      : 'Aperçu interactif : Glisser les étiquettes dans le texte (testable)'}
                  </label>
                  <FillBlanksDragTextWidget
                    content={generatedQuestion.content}
                    wordBank={generatedQuestion.wordBank || []}
                    currentAnswer={previewFillAnswer}
                    onChangeAnswer={setPreviewFillAnswer}
                    isEn={isEn}
                    compact
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    {isEn ? 'Prompt / Question Content' : 'Énoncé / Consigne'}
                  </label>
                  {isEditingPreview ? (
                    <textarea
                      rows={4}
                      value={generatedQuestion.content}
                      onChange={e =>
                        setGeneratedQuestion({ ...generatedQuestion, content: e.target.value })
                      }
                      className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs"
                    />
                  ) : (
                    <div
                      className="text-xs text-slate-800 bg-white p-3 rounded-xl border border-slate-200 leading-relaxed prose prose-xs max-w-none"
                      dangerouslySetInnerHTML={{ __html: generatedQuestion.content }}
                    />
                  )}
                </div>
              )}

              {/* Options QCM */}
              {generatedQuestion.type === 'multiple_choice' && generatedQuestion.options && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    {isEn ? 'Multiple Choice Options (4 choices)' : 'Propositions du QCM (4 choix)'}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {generatedQuestion.options.map((opt, i) => (
                      <div
                        key={i}
                        className={`p-2.5 rounded-xl text-xs border flex items-center gap-2 ${
                          generatedQuestion.correctAnswer === opt
                            ? 'bg-emerald-100 border-emerald-400 font-bold text-emerald-900'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        <span className="w-5 h-5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold flex items-center justify-center">
                          {String.fromCharCode(65 + i)}
                        </span>
                        <span>{opt}</span>
                        {generatedQuestion.correctAnswer === opt && (
                          <span className="ml-auto text-[10px] text-emerald-700 font-bold">
                            ✔ {isEn ? 'Correct' : 'Bonne réponse'}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Édition ou affichage de la banque de mots (fill_blanks) */}
              {generatedQuestion.type === 'fill_blanks' &&
                (isEditingPreview || !hasInlineBlankPlaceholders(generatedQuestion.content)) && (
                  <div className="p-3 bg-white rounded-xl border border-indigo-200 space-y-1.5">
                    <span className="text-[11px] font-bold text-indigo-800 uppercase block">
                      🔤{' '}
                      {isEn
                        ? 'Word Labels (comma-separated)'
                        : 'Étiquettes de mots à glisser (séparées par des virgules)'}
                    </span>
                    {isEditingPreview ? (
                      <input
                        type="text"
                        value={(generatedQuestion.wordBank || []).join(', ')}
                        onChange={e =>
                          setGeneratedQuestion({
                            ...generatedQuestion,
                            wordBank: e.target.value
                              .split(/[,;\n]+/)
                              .map(s => s.trim())
                              .filter(Boolean),
                          })
                        }
                        className="w-full p-2 bg-white border border-indigo-300 rounded-lg text-xs font-medium"
                      />
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {(generatedQuestion.wordBank || []).map((w, idx) => (
                          <span
                            key={idx}
                            className="px-2.5 py-1 bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-lg text-xs font-bold"
                          >
                            {w}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

              {/* Aperçu du tableau interactif à remplir généré automatiquement */}
              {generatedQuestion.interactiveModule?.type === 'table' &&
                generatedQuestion.interactiveModule.tableHeaders &&
                generatedQuestion.interactiveModule.tableRows && (
                  <div className="p-3 bg-white rounded-xl border-2 border-indigo-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-black text-indigo-800 uppercase">
                        📊{' '}
                        {generatedQuestion.interactiveModule.title ||
                          (isEn ? 'Auto-Generated Fillable Table' : 'Tableau interactif à remplir')}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                        {isEn ? 'Editable by student' : "Complétable par l'élève"}
                      </span>
                    </div>
                    {generatedQuestion.interactiveModule.instructions && (
                      <p className="text-[11px] text-slate-600 italic">
                        {generatedQuestion.interactiveModule.instructions}
                      </p>
                    )}
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-indigo-50">
                            {generatedQuestion.interactiveModule.tableHeaders.map((h, i) => (
                              <th
                                key={i}
                                className="p-2 text-left font-bold text-indigo-950 border-b border-r last:border-r-0 border-slate-200"
                              >
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {generatedQuestion.interactiveModule.tableRows.map((row, rIdx) => (
                            <tr key={rIdx} className="border-b last:border-b-0 border-slate-200">
                              {row.map((cell, cIdx) => {
                                const isStudentCell =
                                  !cell ||
                                  cell.trim() === '[...]' ||
                                  /^_{2,}$/.test(cell.trim());
                                return (
                                  <td
                                    key={cIdx}
                                    className={`p-2 border-r last:border-r-0 border-slate-200 ${
                                      isStudentCell
                                        ? 'bg-amber-50/70 text-amber-800 italic font-semibold'
                                        : 'bg-white text-slate-800 font-medium'
                                    }`}
                                  >
                                    {isStudentCell
                                      ? isEn
                                        ? '[Student to complete]'
                                        : '[À compléter par l’élève]'
                                      : cell}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

              {/* Dessin / Croquis de conception */}
              {generatedQuestion.type === 'drawing' && (
                <div className="p-3 bg-teal-50 rounded-xl border border-teal-200 text-xs text-teal-900 font-semibold">
                  ✏️{' '}
                  {isEn
                    ? 'Interactive drawing / design sketch studio will be displayed directly to the student.'
                    : "L'atelier interactif de dessin / croquis de conception sera affiché directement pour l'élève."}
                </div>
              )}

              {/* Légendes (labeling) */}
              {generatedQuestion.type === 'labeling' &&
                generatedQuestion.legendPrompts &&
                generatedQuestion.legendPrompts.length > 0 && (
                  <div className="p-3 bg-white rounded-xl border border-amber-200 space-y-1.5">
                    <span className="text-[11px] font-bold text-amber-800 uppercase block">
                      🏷️ {isEn ? 'Labeling Slots' : 'Emplacements de légendes'}
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {generatedQuestion.legendPrompts.map((lp, idx) => (
                        <div
                          key={idx}
                          className="px-2.5 py-1.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950 font-semibold"
                        >
                          {idx + 1}. {lp}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              {/* Vrai ou Faux */}
              {generatedQuestion.type === 'true_false' && (
                <div className="p-3 bg-white rounded-xl border border-slate-200 text-xs flex items-center justify-between">
                  <span className="font-semibold text-slate-700">
                    {isEn ? 'Expected Answer:' : 'Réponse attendue :'}
                  </span>
                  <span className="font-bold px-3 py-1 bg-emerald-100 text-emerald-800 rounded-lg">
                    {generatedQuestion.correctAnswer || (isEn ? 'True' : 'Vrai')}
                  </span>
                </div>
              )}

              {/* Sous-questions */}
              {generatedQuestion.subQuestions && generatedQuestion.subQuestions.length > 0 && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    {isEn
                      ? `Structured Sub-questions (${generatedQuestion.subQuestions.length})`
                      : `Sous-questions structurées (${generatedQuestion.subQuestions.length})`}
                  </label>
                  <div className="space-y-2">
                    {generatedQuestion.subQuestions.map((sq, i) => (
                      <div key={i} className="p-2.5 bg-white rounded-xl border border-slate-200 text-xs">
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <span className="font-bold text-purple-700">{sq.label}</span>
                          <span className="text-[10px] bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded font-bold">
                            aspect {sq.strandIndex}
                          </span>
                          {sq.type && sq.type !== 'open' && (
                            <span className="text-[10px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded font-bold">
                              {sq.type}
                            </span>
                          )}
                        </div>
                        <div
                          className="text-slate-800"
                          dangerouslySetInnerHTML={{ __html: sq.content }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Corrigé type */}
              {generatedQuestion.answer && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    {isEn ? 'Model Answer & Marking Guide' : 'Corrigé type & Critères attendus'}
                  </label>
                  <div
                    className="text-xs text-slate-700 bg-white/80 p-3 rounded-xl border border-slate-200 leading-relaxed"
                    dangerouslySetInnerHTML={{ __html: generatedQuestion.answer }}
                  />
                </div>
              )}

              {/* Bouton d'ajout final */}
              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={handleConfirmAdd}
                  className="flex-1 py-3 px-5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl shadow-lg transition flex items-center justify-center gap-2 text-sm"
                >
                  <Check size={18} />
                  <span>
                    {isReplaceMode
                      ? isEn
                        ? `Replace Question ${targetQuestionIndex! + 1} in Criterion ${criterion}`
                        : `Valider et remplacer la Question ${targetQuestionIndex! + 1} (Critère ${criterion})`
                      : isEn
                      ? `Add this Question to Criterion ${criterion}`
                      : `Valider et ajouter au Critère ${criterion}`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition"
          >
            {isEn ? 'Cancel' : 'Annuler'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default GenerateCriterialQuestionModal;
