import React, { useMemo, useState } from 'react';
import { GripVertical, RotateCcw, X, CheckCircle2, Sparkles } from 'lucide-react';
import {
  cleanFillBlanksContent,
  countFillBlanksSlots,
  parseFillBlanksAnswerMap,
  serializeFillBlanksAnswerMap,
} from '../services/evaluationAiOptimizerService';

export const INLINE_BLANK_REGEX =
  /_{2,}|\[\s*[-–—_.]*\s*\]|\(\s*\.{2,}\s*\)|\.{4,}|\[\d+\]|(?:^|\s)_(?=\s|[.,;:!?)]|$)/g;

export function hasInlineBlankPlaceholders(content?: string): boolean {
  if (!content) return false;
  const plain = cleanFillBlanksContent(content).replace(/<[^>]+>/g, ' ');
  return new RegExp(INLINE_BLANK_REGEX.source).test(plain);
}

/**
 * Remplace les marqueurs de mots manquants (___, [...], _, etc.) par des pointillés rouges
 * bien espacés et lisibles (pour l'impression ou l'affichage statique d'un texte à trous).
 */
export function formatFillBlanksHtmlWithRedDots(html?: string): string {
  if (!html) return '';
  const cleaned = cleanFillBlanksContent(html);
  const tokens = cleaned.split(/(<[^>]+>)/g);
  return tokens
    .map(tok => {
      if (tok.startsWith('<')) return tok;
      return tok.replace(
        new RegExp(INLINE_BLANK_REGEX.source, 'g'),
        match => {
          const leadingSpace = /^\s/.test(match) ? match[0] : '';
          return `${leadingSpace}<span class="inline-block min-w-[140px] px-2 mx-1 text-center text-red-600 font-black tracking-[0.2em] border-b-2 border-dotted border-red-500">..................</span>`;
        }
      );
    })
    .join('');
}

interface FillBlanksDragTextWidgetProps {
  content: string;
  wordBank: string[];
  currentAnswer: string;
  onChangeAnswer: (val: string) => void;
  isEn?: boolean;
  readOnly?: boolean;
  compact?: boolean;
}

interface DragPayload {
  word: string;
  fromSlot?: number;
}

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'sup',
  'sub',
  'span',
  'div',
  'ul',
  'ol',
  'li',
  'blockquote',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'code',
  'h3',
  'h4',
  'hr',
]);

function normalizeContentToHtml(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/<[a-z][\s\S]*>/i.test(trimmed)) {
    return trimmed;
  }
  return trimmed
    .split(/\n{2,}/)
    .map(para => `<p>${para.replace(/\n/g, '<br />')}</p>`)
    .join('');
}

const FillBlanksDragTextWidget: React.FC<FillBlanksDragTextWidgetProps> = ({
  content,
  wordBank,
  currentAnswer,
  onChangeAnswer,
  isEn = false,
  readOnly = false,
  compact = false,
}) => {
  const [selectedWord, setSelectedWord] = useState<string | null>(null);
  const [selectedFromSlot, setSelectedFromSlot] = useState<number | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<number | null>(null);
  const [dragPayload, setDragPayload] = useState<DragPayload | null>(null);
  const [isDraggingOverBank, setIsDraggingOverBank] = useState(false);

  const cleanedContent = useMemo(() => cleanFillBlanksContent(content), [content]);

  const cleanWordBank = useMemo(
    () => (Array.isArray(wordBank) ? wordBank.map(w => String(w || '').trim()).filter(Boolean) : []),
    [wordBank]
  );

  const inlineDetected = useMemo(() => hasInlineBlankPlaceholders(cleanedContent), [cleanedContent]);

  const slotCount = useMemo(
    () => countFillBlanksSlots(cleanedContent, cleanWordBank.length || 4),
    [cleanedContent, cleanWordBank.length]
  );

  const answerMap = useMemo(
    () => parseFillBlanksAnswerMap(currentAnswer || '', slotCount),
    [currentAnswer, slotCount]
  );

  const filledCount = useMemo(() => {
    let count = 0;
    for (let i = 0; i < slotCount; i++) {
      if ((answerMap[i] || '').trim()) count++;
    }
    return count;
  }, [answerMap, slotCount]);

  // Calcule quelles occurrences des étiquettes de la banque sont déjà placées dans le texte
  const usedBankIndices = useMemo(() => {
    const placedCounts: Record<string, number> = {};
    for (let i = 0; i < slotCount; i++) {
      const val = (answerMap[i] || '').trim().toLowerCase();
      if (val) {
        placedCounts[val] = (placedCounts[val] || 0) + 1;
      }
    }
    const used = new Set<number>();
    const consumed: Record<string, number> = {};
    cleanWordBank.forEach((word, idx) => {
      const key = word.toLowerCase();
      const alreadyConsumed = consumed[key] || 0;
      if (alreadyConsumed < (placedCounts[key] || 0)) {
        used.add(idx);
        consumed[key] = alreadyConsumed + 1;
      }
    });
    return used;
  }, [answerMap, cleanWordBank, slotCount]);

  const commitAnswerMap = (nextMap: Record<number, string>) => {
    if (readOnly) return;
    onChangeAnswer(serializeFillBlanksAnswerMap(nextMap, slotCount, isEn));
  };

  const placeWordInSlot = (slotIdx: number, word: string, fromSlot?: number) => {
    if (readOnly || !word.trim()) return;
    const nextMap: Record<number, string> = { ...answerMap };
    const existingTarget = (nextMap[slotIdx] || '').trim();

    if (typeof fromSlot === 'number' && fromSlot >= 0) {
      if (fromSlot === slotIdx) {
        setSelectedWord(null);
        setSelectedFromSlot(null);
        return;
      }
      // Échange si le trou cible contenait déjà une étiquette
      if (existingTarget) {
        nextMap[fromSlot] = existingTarget;
      } else {
        delete nextMap[fromSlot];
      }
    }

    nextMap[slotIdx] = word.trim();
    commitAnswerMap(nextMap);
    setSelectedWord(null);
    setSelectedFromSlot(null);
  };

  const removeWordFromSlot = (slotIdx: number) => {
    if (readOnly) return;
    if (!answerMap[slotIdx]) return;
    const nextMap: Record<number, string> = { ...answerMap };
    delete nextMap[slotIdx];
    commitAnswerMap(nextMap);
    if (selectedFromSlot === slotIdx) {
      setSelectedWord(null);
      setSelectedFromSlot(null);
    }
  };

  const handleResetAll = () => {
    if (readOnly) return;
    setSelectedWord(null);
    setSelectedFromSlot(null);
    onChangeAnswer('');
  };

  const handleBankChipClick = (word: string, isUsed: boolean) => {
    if (readOnly || isUsed) return;
    if (selectedWord === word && selectedFromSlot === null) {
      setSelectedWord(null);
      return;
    }
    setSelectedWord(word);
    setSelectedFromSlot(null);
  };

  const handleSlotClick = (slotIdx: number) => {
    if (readOnly) return;
    const existing = (answerMap[slotIdx] || '').trim();

    if (selectedWord) {
      placeWordInSlot(slotIdx, selectedWord, selectedFromSlot ?? undefined);
      return;
    }

    if (existing) {
      // Permet de sélectionner une étiquette déjà posée pour la déplacer ailleurs d'un second clic
      setSelectedWord(existing);
      setSelectedFromSlot(slotIdx);
    }
  };

  const handleDragStartFromBank = (e: React.DragEvent, word: string) => {
    if (readOnly) return;
    const payload: DragPayload = { word };
    setDragPayload(payload);
    setSelectedWord(word);
    setSelectedFromSlot(null);
    try {
      e.dataTransfer.setData('application/json', JSON.stringify(payload));
      e.dataTransfer.setData('text/plain', word);
      e.dataTransfer.effectAllowed = 'move';
    } catch {
      // ignore dataTransfer restrictions
    }
  };

  const handleDragStartFromSlot = (e: React.DragEvent, slotIdx: number, word: string) => {
    if (readOnly) return;
    const payload: DragPayload = { word, fromSlot: slotIdx };
    setDragPayload(payload);
    setSelectedWord(word);
    setSelectedFromSlot(slotIdx);
    try {
      e.dataTransfer.setData('application/json', JSON.stringify(payload));
      e.dataTransfer.setData('text/plain', word);
      e.dataTransfer.effectAllowed = 'move';
    } catch {
      // ignore
    }
  };

  const readDropPayload = (e: React.DragEvent): DragPayload | null => {
    try {
      const jsonStr = e.dataTransfer.getData('application/json');
      if (jsonStr) {
        const parsed = JSON.parse(jsonStr);
        if (parsed && typeof parsed.word === 'string') {
          return parsed;
        }
      }
      const plain = e.dataTransfer.getData('text/plain');
      if (plain && plain.trim()) {
        return { word: plain.trim() };
      }
    } catch {
      // fallback to React state
    }
    return dragPayload;
  };

  const handleDropOnSlot = (e: React.DragEvent, slotIdx: number) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverSlot(null);
    if (readOnly) return;
    const payload = readDropPayload(e);
    if (payload?.word) {
      placeWordInSlot(slotIdx, payload.word, payload.fromSlot);
    }
    setDragPayload(null);
  };

  const handleDropOnBank = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOverBank(false);
    if (readOnly) return;
    const payload = readDropPayload(e);
    if (payload && typeof payload.fromSlot === 'number') {
      removeWordFromSlot(payload.fromSlot);
    }
    setDragPayload(null);
  };

  const handleDragEnd = () => {
    setDragOverSlot(null);
    setIsDraggingOverBank(false);
    setDragPayload(null);
  };

  const renderInlineSlot = (slotIdx: number, key: string) => {
    const placedWord = (answerMap[slotIdx] || '').trim();
    const isOver = dragOverSlot === slotIdx;
    const isSelectedOrigin = selectedFromSlot === slotIdx;
    const isWaitingForPlacement = !readOnly && !!selectedWord && selectedFromSlot !== slotIdx;

    if (placedWord) {
      return (
        <span
          key={key}
          draggable={!readOnly}
          onDragStart={e => handleDragStartFromSlot(e, slotIdx, placedWord)}
          onDragEnd={handleDragEnd}
          onDragOver={e => {
            if (readOnly) return;
            e.preventDefault();
            if (dragOverSlot !== slotIdx) setDragOverSlot(slotIdx);
          }}
          onDragLeave={() => {
            if (dragOverSlot === slotIdx) setDragOverSlot(null);
          }}
          onDrop={e => handleDropOnSlot(e, slotIdx)}
          onClick={() => handleSlotClick(slotIdx)}
          title={
            readOnly
              ? placedWord
              : isEn
              ? 'Drag to move, click × to return to word bank'
              : 'Glisser pour déplacer ou cliquer sur × pour retirer'
          }
          className={`inline-flex items-center gap-1 align-baseline mx-1 my-0.5 px-2.5 py-0.5 rounded-lg border-2 font-bold transition-all select-none ${
            compact ? 'text-xs' : 'text-sm'
          } ${
            isOver
              ? 'bg-amber-100 border-amber-500 text-amber-950 scale-105 shadow-md'
              : isSelectedOrigin
              ? 'bg-purple-100 border-purple-600 text-purple-950 ring-2 ring-purple-300'
              : 'bg-indigo-600 border-indigo-700 text-white shadow-xs'
          } ${readOnly ? 'cursor-default' : 'cursor-grab active:cursor-grabbing hover:bg-indigo-700'}`}
        >
          {!readOnly && <GripVertical size={12} className="opacity-75 flex-shrink-0" />}
          <span>{placedWord}</span>
          {!readOnly && (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                removeWordFromSlot(slotIdx);
              }}
              aria-label={isEn ? 'Remove word' : 'Retirer le mot'}
              className="ml-0.5 rounded-full p-0.5 hover:bg-white/25 transition"
            >
              <X size={11} />
            </button>
          )}
        </span>
      );
    }

    return (
      <span
        key={key}
        role={readOnly ? undefined : 'button'}
        tabIndex={readOnly ? undefined : 0}
        onKeyDown={e => {
          if (!readOnly && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            handleSlotClick(slotIdx);
          }
        }}
        onDragOver={e => {
          if (readOnly) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (dragOverSlot !== slotIdx) setDragOverSlot(slotIdx);
        }}
        onDragLeave={() => {
          if (dragOverSlot === slotIdx) setDragOverSlot(null);
        }}
        onDrop={e => handleDropOnSlot(e, slotIdx)}
        onClick={() => handleSlotClick(slotIdx)}
        className={`inline-flex items-center justify-center gap-1.5 align-baseline mx-1.5 my-1 rounded-xl border-2 border-dotted font-bold transition-all select-none ${
          compact ? 'min-w-[145px] px-3 py-0.5 text-xs' : 'min-w-[170px] sm:min-w-[195px] px-3.5 py-1 text-xs sm:text-sm'
        } ${
          isOver
            ? 'bg-red-100 border-red-600 text-red-800 scale-105 shadow-md'
            : isWaitingForPlacement
            ? 'bg-amber-50 border-red-500 text-red-700 animate-pulse cursor-pointer hover:bg-red-50'
            : 'bg-red-50/60 border-red-400 text-red-600 hover:border-red-600 hover:bg-red-50'
        } ${readOnly ? 'cursor-default' : 'cursor-pointer'}`}
      >
        {isOver ? (
          <span className="font-extrabold tracking-normal">
            {isEn ? 'Drop word here' : 'Déposer ici'}
          </span>
        ) : isWaitingForPlacement ? (
          <span className="font-extrabold tracking-normal">
            {isEn ? `Place here (${slotIdx + 1})` : `Placer ici (${slotIdx + 1})`}
          </span>
        ) : (
          <>
            <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-red-600 text-white text-[10px] font-black flex-shrink-0">
              {slotIdx + 1}
            </span>
            <span className="text-red-600 font-black tracking-[0.18em] leading-none">
              ..................
            </span>
          </>
        )}
      </span>
    );
  };

  // Convertit le HTML de l'énoncé en nœuds React en remplaçant chaque trou par une zone de dépôt inline
  const renderedInlineText = useMemo(() => {
    if (!inlineDetected || typeof window === 'undefined' || typeof DOMParser === 'undefined') {
      return null;
    }

    const html = normalizeContentToHtml(cleanedContent);
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return null;

    let currentSlot = 0;

    const transformNode = (node: ChildNode, pathKey: string): React.ReactNode => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || '';
        const regex = new RegExp(INLINE_BLANK_REGEX.source, 'g');
        const parts: React.ReactNode[] = [];
        let lastIndex = 0;
        let match: RegExpExecArray | null;
        let matchNum = 0;

        while ((match = regex.exec(text)) !== null) {
          const leadingSpaceMatch = /^\s/.exec(match[0]);
          const leadingLen = leadingSpaceMatch ? leadingSpaceMatch[0].length : 0;
          const slotStart = match.index + leadingLen;
          if (slotStart > lastIndex) {
            parts.push(text.slice(lastIndex, slotStart));
          }
          if (currentSlot < 12) {
            const assignedSlot = currentSlot;
            currentSlot++;
            parts.push(renderInlineSlot(assignedSlot, `${pathKey}-slot-${assignedSlot}-${matchNum}`));
          } else {
            parts.push(match[0].slice(leadingLen));
          }
          lastIndex = match.index + match[0].length;
          matchNum++;
        }

        if (lastIndex < text.length) {
          parts.push(text.slice(lastIndex));
        }

        return parts.length > 0 ? parts : text;
      }

      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        const tag = el.tagName.toLowerCase();
        if (tag === 'script' || tag === 'style' || tag === 'iframe') return null;

        const children = Array.from(el.childNodes).map((child, idx) =>
          transformNode(child, `${pathKey}-${idx}`)
        );

        if (tag === 'br') return <br key={pathKey} />;
        if (tag === 'hr') return <hr key={pathKey} className="my-2 border-slate-200" />;

        if (!ALLOWED_TAGS.has(tag)) {
          return <React.Fragment key={pathKey}>{children}</React.Fragment>;
        }

        const extraClass =
          tag === 'p'
            ? 'mb-3 last:mb-0 leading-10'
            : tag === 'ul'
            ? 'list-disc pl-5 my-2 space-y-1.5'
            : tag === 'ol'
            ? 'list-decimal pl-5 my-2 space-y-1.5'
            : tag === 'table'
            ? 'w-full border-collapse my-2 text-xs border border-slate-300'
            : tag === 'th'
            ? 'border border-slate-300 bg-slate-100 px-2 py-1 text-left font-bold'
            : tag === 'td'
            ? 'border border-slate-300 px-2 py-1'
            : undefined;

        return React.createElement(tag, { key: pathKey, className: extraClass }, children);
      }

      return null;
    };

    return Array.from(root.childNodes).map((child, idx) => transformNode(child, `n-${idx}`));
  }, [cleanedContent, inlineDetected, answerMap, dragOverSlot, selectedWord, selectedFromSlot, readOnly, compact, isEn]);

  const allCompleted = slotCount > 0 && filledCount >= slotCount;

  return (
    <div className={`space-y-3 ${compact ? '' : 'my-1'}`}>
      {/* Bandeau d'étiquettes à glisser-déposer */}
      <div
        onDragOver={e => {
          if (readOnly) return;
          e.preventDefault();
          setIsDraggingOverBank(true);
        }}
        onDragLeave={() => setIsDraggingOverBank(false)}
        onDrop={handleDropOnBank}
        className={`rounded-2xl border-2 transition-colors ${
          compact ? 'p-3' : 'p-4'
        } ${
          isDraggingOverBank
            ? 'bg-rose-50 border-rose-300'
            : 'bg-indigo-50/75 border-indigo-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase tracking-wider text-indigo-800">
              <Sparkles size={13} className="text-indigo-600" />
              {isEn ? 'Word labels to drag into the text' : 'Étiquettes de mots à glisser dans le texte'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                allCompleted
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                  : 'bg-white text-indigo-700 border-indigo-200'
              }`}
            >
              {allCompleted && <CheckCircle2 size={12} />}
              {filledCount} / {slotCount} {isEn ? 'placed' : 'placés'}
            </span>
            {!readOnly && filledCount > 0 && (
              <button
                type="button"
                onClick={handleResetAll}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-rose-700 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 px-2.5 py-0.5 rounded-full transition"
              >
                <RotateCcw size={11} />
                {isEn ? 'Reset' : 'Réinitialiser'}
              </button>
            )}
          </div>
        </div>

        {cleanWordBank.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {cleanWordBank.map((word, idx) => {
              const isUsed = usedBankIndices.has(idx);
              const isSelected = !isUsed && selectedWord === word && selectedFromSlot === null;
              return (
                <button
                  key={`${word}-${idx}`}
                  type="button"
                  draggable={!readOnly && !isUsed}
                  disabled={readOnly || isUsed}
                  onDragStart={e => handleDragStartFromBank(e, word)}
                  onDragEnd={handleDragEnd}
                  onClick={() => handleBankChipClick(word, isUsed)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border-2 font-bold transition-all select-none ${
                    compact ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-sm'
                  } ${
                    isUsed
                      ? 'bg-slate-100 border-slate-200 text-slate-400 line-through opacity-55 cursor-not-allowed'
                      : isSelected
                      ? 'bg-amber-400 border-amber-600 text-slate-950 shadow-md -translate-y-0.5 ring-2 ring-amber-200'
                      : 'bg-white border-indigo-300 text-indigo-950 shadow-2xs hover:border-indigo-500 hover:bg-indigo-600 hover:text-white cursor-grab active:cursor-grabbing'
                  }`}
                >
                  {!isUsed && !readOnly && <GripVertical size={13} className="opacity-60 flex-shrink-0" />}
                  <span>{word}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-xs italic text-indigo-700">
            {isEn
              ? 'No word labels configured yet.'
              : 'Aucune étiquette de mot configurée pour le moment.'}
          </p>
        )}

        {!readOnly && (
          <p className="mt-2.5 text-[11px] font-medium text-indigo-700/90">
            {selectedWord
              ? isEn
                ? `Selected label: "${selectedWord}" — click any blank space in the text below to place it.`
                : `Étiquette sélectionnée : « ${selectedWord} » — cliquez sur l'emplacement convenable dans le texte ci-dessous.`
              : isEn
              ? 'Drag each word label into the right blank inside the text (or tap a label then tap a blank).'
              : 'Glissez chaque étiquette dans le bon emplacement du texte (ou cliquez sur une étiquette puis sur un emplacement).'}
          </p>
        )}
      </div>

      {/* Texte à compléter avec zones de dépôt intégrées dans le texte */}
      {inlineDetected && renderedInlineText ? (
        <div
          className={`bg-white rounded-2xl border-2 transition-colors ${
            allCompleted ? 'border-emerald-300' : 'border-slate-200'
          } ${compact ? 'p-3.5 text-sm' : 'p-5 text-base'} text-slate-800 leading-8 shadow-2xs`}
        >
          {renderedInlineText}
        </div>
      ) : (
        /* Repli si le texte ne contient pas encore de marqueurs ___ */
        <div className="bg-white rounded-2xl border-2 border-slate-200 p-4 space-y-3">
          {cleanedContent && (
            <div
              className="text-sm text-slate-800 leading-relaxed prose prose-sm max-w-none"
              dangerouslySetInnerHTML={{ __html: normalizeContentToHtml(cleanedContent) }}
            />
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
            {Array.from({ length: slotCount }).map((_, idx) => (
              <div
                key={idx}
                className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200"
              >
                <span className="text-xs font-extrabold text-indigo-700 whitespace-nowrap">
                  {isEn ? `Blank ${idx + 1}:` : `Emplacement ${idx + 1} :`}
                </span>
                <div className="flex-1">{renderInlineSlot(idx, `fallback-slot-${idx}`)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default FillBlanksDragTextWidget;
