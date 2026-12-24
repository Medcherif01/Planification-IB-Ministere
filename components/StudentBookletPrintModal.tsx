import React, { useRef, useState, useEffect, useMemo } from 'react';
import { StudentBooklet, StudentSubjectReport } from '../types';
import {
  IB_GRADE_DESCRIPTORS,
  ATL_DESCRIPTORS,
  DEFAULT_SCHOOL_INFO,
  CURRENT_BOOKLET_SCHOOL_YEAR,
  SUBJECT_CRITERIA_NAMES,
  calculateIBFinalGrade,
  getBookletSubjectsForGrade,
} from '../services/studentBookletService';
import { isDPGrade } from '../constants';
import { convertGoogleDriveUrl } from '../services/studentRosterService';
import { X, Printer, Download, Award, ChevronLeft, ChevronRight, Layers } from 'lucide-react';

interface StudentBookletPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  booklets: StudentBooklet[]; // Un ou plusieurs livrets (si impression groupée)
  initialIndex?: number;
}

/**
 * Trois logos officiels affichés côte à côte sur la page de garde du livret scolaire
 */
export const COVER_PAGE_LOGOS = [
  {
    id: '1BcW3-fRmzOspo88-1EuuX103vN60Yw30',
    alt: 'Logo officiel 1',
    url: 'https://lh3.googleusercontent.com/d/1BcW3-fRmzOspo88-1EuuX103vN60Yw30=w1600',
    fallbackUrl: 'https://drive.google.com/thumbnail?id=1BcW3-fRmzOspo88-1EuuX103vN60Yw30&sz=w1600',
    proxyUrl: '/api/image-proxy?id=1BcW3-fRmzOspo88-1EuuX103vN60Yw30',
  },
  {
    id: '1bnCh_620Px2TPZ_l0wR3ke_ZOczucV2m',
    alt: 'Logo officiel 2',
    url: 'https://lh3.googleusercontent.com/d/1bnCh_620Px2TPZ_l0wR3ke_ZOczucV2m=w1600',
    fallbackUrl: 'https://drive.google.com/thumbnail?id=1bnCh_620Px2TPZ_l0wR3ke_ZOczucV2m&sz=w1600',
    proxyUrl: '/api/image-proxy?id=1bnCh_620Px2TPZ_l0wR3ke_ZOczucV2m',
  },
  {
    id: '1zm_-b66Pd2h-m5H4rA5hVIYEenDbfs2P',
    alt: 'Logo officiel 3',
    url: 'https://lh3.googleusercontent.com/d/1zm_-b66Pd2h-m5H4rA5hVIYEenDbfs2P=w1600',
    fallbackUrl: 'https://drive.google.com/thumbnail?id=1zm_-b66Pd2h-m5H4rA5hVIYEenDbfs2P&sz=w1600',
    proxyUrl: '/api/image-proxy?id=1zm_-b66Pd2h-m5H4rA5hVIYEenDbfs2P',
  },
] as const;

const ORDERED_SUBJECT_ENTRIES: { name: string; isRtl?: boolean; isEnglish?: boolean }[] = [
  { name: 'Langue et littérature (Français)' },
  { name: 'Acquisition de langue (اللغة العربية)', isRtl: true },
  { name: 'Acquisition de langues (Anglais)', isEnglish: true },
  { name: 'Individus et sociétés' },
  { name: 'Sciences' },
  { name: 'Mathématiques' },
  { name: 'Art visuel' },
  { name: 'Éducation physique et sportive' },
  { name: 'Design' },
];

const DP_ORDERED_SUBJECT_ENTRIES: { name: string; isRtl?: boolean; isEnglish?: boolean }[] = [
  { name: 'Langue et littérature' },
  { name: 'Acquisition de langues – Arabe', isRtl: true },
  { name: 'Acquisition de langues – Anglais', isEnglish: true },
  { name: 'Individus et sociétés' },
  { name: 'Sciences – Biologie' },
  { name: 'Sciences – Physique Chimie' },
  { name: 'Mathématiques' },
  { name: 'Éducation physique et à la santé' },
];

function getOrderedSubjectEntriesForGrade(grade?: string): { name: string; isRtl?: boolean; isEnglish?: boolean }[] {
  return isDPGrade(grade) ? DP_ORDERED_SUBJECT_ENTRIES : ORDERED_SUBJECT_ENTRIES;
}

type BookletPagePlan =
  | { kind: 'cover' }
  | { kind: 'descriptors'; pageNumber: number }
  | {
      kind: 'atl_and_subjects';
      pageNumber: number;
      includeAtlMatrix: boolean;
      subjects: { name: string; isRtl?: boolean; isEnglish?: boolean }[];
    }
  | { kind: 'summary_and_signatures'; pageNumber: number; includeSummary: boolean; includeSignatures: boolean };

function escapeHtml(str: string | undefined | null): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function normalizeDisplayTerm(term?: string): string {
  if (!term || term === '1er trimestre') return 'Semestre 1';
  if (term === '2e trimestre' || term === '3e trimestre') return 'Semestre 2';
  return term;
}

function extractArabicLicenseDigits(licenseNumber?: string): string[] {
  const digits = (licenseNumber || '٤٣٥١٤٤۰١۰٧')
    .replace(/[\s()0-9a-zA-Z]/g, '')
    .split('')
    .filter(Boolean)
    .slice(0, 10);
  return digits.length > 0 ? digits : ['٤', '٣', '٥', '١', '٤', '٤', '۰', '١', '۰', '٧'];
}

interface ResolvedSubjectMetrics {
  teacher: string;
  cA: { name: string; t1: number | string; t2: number | string; final: number | string };
  cB: { name: string; t1: number | string; t2: number | string; final: number | string };
  cC: { name: string; t1: number | string; t2: number | string; final: number | string };
  cD: { name: string; t1: number | string; t2: number | string; final: number | string };
  seuil: number | string;
  noteFinale: number | string;
  hasScores: boolean;
  observations: string;
}

function resolveSubjectMetrics(subjectName: string, report?: StudentSubjectReport): ResolvedSubjectMetrics {
  const lowerSub = subjectName.toLowerCase();
  const isArabicSub = lowerSub.includes('عربي') || lowerSub.includes('arabe') || lowerSub.includes('arabic');
  const isEnglishSub = !isArabicSub && (lowerSub.includes('anglais') || lowerSub.includes('english'));

  const defaultCriteria = SUBJECT_CRITERIA_NAMES[subjectName] || {
    A: 'Analyse',
    B: 'Organisation',
    C: 'Production',
    D: 'Utilisation de la langue',
  };
  const criteria = report?.criteria;

  const mapCrit = (key: 'A' | 'B' | 'C' | 'D') => {
    const raw = criteria?.[key];
    const finalVal = raw?.final ?? raw?.t1 ?? null;
    const t1Val = raw?.t1 ?? finalVal;
    const t2Val = raw?.t2 ?? null;
    const resolvedName =
      isArabicSub || isEnglishSub ? defaultCriteria[key] : raw?.name || defaultCriteria[key];
    return {
      name: resolvedName,
      t1: t1Val !== null && t1Val !== undefined ? t1Val : '—',
      t2: t2Val !== null && t2Val !== undefined ? t2Val : '—',
      final: finalVal !== null && finalVal !== undefined ? finalVal : '—',
      numericFinal: typeof finalVal === 'number' ? finalVal : null,
    };
  };

  const cA = mapCrit('A');
  const cB = mapCrit('B');
  const cC = mapCrit('C');
  const cD = mapCrit('D');

  const numericSum =
    (cA.numericFinal ?? 0) +
    (cB.numericFinal ?? 0) +
    (cC.numericFinal ?? 0) +
    (cD.numericFinal ?? 0);

  const hasAnyNumeric =
    cA.numericFinal !== null ||
    cB.numericFinal !== null ||
    cC.numericFinal !== null ||
    cD.numericFinal !== null;

  const seuilNum =
    typeof report?.seuil32 === 'number' && report.seuil32 > 0
      ? report.seuil32
      : hasAnyNumeric && numericSum > 0
      ? numericSum
      : null;

  const finalGradeNum =
    typeof report?.finalGrade === 'number' && report.finalGrade > 0
      ? report.finalGrade
      : seuilNum !== null
      ? calculateIBFinalGrade(seuilNum)
      : null;

  return {
    teacher: (report?.teacherName || '').trim(),
    cA: { name: cA.name, t1: cA.t1, t2: cA.t2, final: cA.final },
    cB: { name: cB.name, t1: cB.t1, t2: cB.t2, final: cB.final },
    cC: { name: cC.name, t1: cC.t1, t2: cC.t2, final: cC.final },
    cD: { name: cD.name, t1: cD.t1, t2: cD.t2, final: cD.final },
    seuil: seuilNum !== null ? seuilNum : '—',
    noteFinale: finalGradeNum !== null ? finalGradeNum : '—',
    hasScores: seuilNum !== null && finalGradeNum !== null,
    observations: (report?.observations || '').trim(),
  };
}

/**
 * Estime de façon prudente la hauteur (en mm) d'un bloc matière
 * pour garantir qu'aucun tableau ni commentaire n'est jamais coupé entre deux pages.
 */
function estimateTextHeightMm(text: string, charsPerLine: number, lineHeightMm: number, minHeightMm: number): number {
  const clean = (text || '').trim();
  if (!clean) return minHeightMm;
  const paragraphs = clean.split(/\r?\n/);
  let totalLines = 0;
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      totalLines += 0.7;
    } else {
      totalLines += Math.max(1, Math.ceil(trimmed.length / charsPerLine));
    }
  }
  return Math.max(minHeightMm, Math.ceil(totalLines * lineHeightMm) + 2);
}

function estimateSubjectBlockHeightMm(report?: StudentSubjectReport, isRtl = false): number {
  const headerAndTableMm = 56; // Bandeau matière + en-tête 2 lignes + 4 critères
  const obsHeaderAndPaddingMm = 13;
  const obsBodyMm = estimateTextHeightMm(
    report?.observations || '',
    isRtl ? 74 : 90,
    4.1,
    18
  );
  return headerAndTableMm + obsHeaderAndPaddingMm + obsBodyMm;
}

/**
 * Construit le plan de pagination dynamique du livret (A4, marges strictes 10mm = 1cm).
 * Zone imprimable : 190mm × 277mm → hauteur utile intérieure (hors en-tête/pied) : 238mm.
 * Garde le format classique 8 pages quand les commentaires sont standards,
 * et répartit automatiquement sur une page dédiée si un commentaire est très long
 * pour éviter toute coupure de tableau ou d'observation sur deux pages.
 */
export function buildBookletPages(booklet: StudentBooklet): BookletPagePlan[] {
  const MAX_CONTENT_MM = 238;
  const BLOCK_GAP_MM = 6;
  const ATL_MATRIX_MM = 84;

  const pages: BookletPagePlan[] = [
    { kind: 'cover' },
    { kind: 'descriptors', pageNumber: 1 },
  ];

  let nextPageNum = 2;

  const subjectEntries = getOrderedSubjectEntriesForGrade(booklet.grade);

  // Page 3 : Matrice ATL + Matière 1 (Français) si les deux tiennent sans risque de débordement
  const firstSubject = subjectEntries[0];
  const firstSubHeight = estimateSubjectBlockHeightMm(booklet.subjects?.[firstSubject.name], firstSubject.isRtl);

  let startIdx = 0;
  if (ATL_MATRIX_MM + BLOCK_GAP_MM + firstSubHeight <= MAX_CONTENT_MM) {
    pages.push({
      kind: 'atl_and_subjects',
      pageNumber: nextPageNum++,
      includeAtlMatrix: true,
      subjects: [firstSubject],
    });
    startIdx = 1;
  } else {
    pages.push({
      kind: 'atl_and_subjects',
      pageNumber: nextPageNum++,
      includeAtlMatrix: true,
      subjects: [],
    });
    startIdx = 0;
  }

  // Pages suivantes : regrouper par paires de 2 matières quand la hauteur totale reste <= MAX_CONTENT_MM
  let i = startIdx;
  while (i < subjectEntries.length) {
    const subA = subjectEntries[i];
    const hA = estimateSubjectBlockHeightMm(booklet.subjects?.[subA.name], subA.isRtl);

    if (i + 1 < subjectEntries.length) {
      const subB = subjectEntries[i + 1];
      const hB = estimateSubjectBlockHeightMm(booklet.subjects?.[subB.name], subB.isRtl);
      if (hA + BLOCK_GAP_MM + hB <= MAX_CONTENT_MM) {
        pages.push({
          kind: 'atl_and_subjects',
          pageNumber: nextPageNum++,
          includeAtlMatrix: false,
          subjects: [subA, subB],
        });
        i += 2;
        continue;
      }
    }

    pages.push({
      kind: 'atl_and_subjects',
      pageNumber: nextPageNum++,
      includeAtlMatrix: false,
      subjects: [subA],
    });
    i += 1;
  }

  // Dernière page : Synthèse des résultats + Signatures et commentaires
  const dirH = estimateTextHeightMm(booklet.directorComment || '', 44, 4.3, 42);
  const parH = estimateTextHeightMm(booklet.parentComment || '', 44, 4.3, 42);
  const signaturesTotalMm = 44 + Math.max(dirH, parH);
  const summaryTotalMm = 92;

  if (summaryTotalMm + BLOCK_GAP_MM + signaturesTotalMm <= MAX_CONTENT_MM) {
    pages.push({
      kind: 'summary_and_signatures',
      pageNumber: nextPageNum++,
      includeSummary: true,
      includeSignatures: true,
    });
  } else {
    pages.push({
      kind: 'summary_and_signatures',
      pageNumber: nextPageNum++,
      includeSummary: true,
      includeSignatures: false,
    });
    pages.push({
      kind: 'summary_and_signatures',
      pageNumber: nextPageNum++,
      includeSummary: false,
      includeSignatures: true,
    });
  }

  return pages;
}

/**
 * Feuille de style unifiée (écran + impression A4 avec marges exactes de 1cm / 10mm de chaque côté)
 */
const BOOKLET_PRINT_STYLES = `
  @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&family=Playfair+Display:wght@600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');

  @page {
    size: A4 portrait;
    margin: 10mm;
  }

  .bk-root, .bk-root * {
    box-sizing: border-box;
  }

  .bk-root {
    font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #0f172a;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
    color-adjust: exact !important;
  }

  /* Feuille A4 sur écran : 210mm x 297mm avec marge visuelle exacte de 10mm (1cm) de chaque côté */
  .bk-sheet {
    background: #ffffff;
    width: 210mm;
    min-height: 297mm;
    padding: 10mm;
    margin: 0 auto 24px auto;
    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.32);
    border-radius: 3px;
    position: relative;
    overflow-x: hidden;
  }

  .bk-sheet.bk-cover-sheet {
    height: 297mm;
    max-height: 297mm;
    overflow: hidden;
  }

  /* Contenu utile strictement contenu dans 190mm x 275.5mm */
  .bk-page-inner {
    width: 100%;
    max-width: 190mm;
    min-height: 275.5mm;
    display: flex;
    flex-direction: column;
    position: relative;
  }

  .bk-cover-sheet .bk-page-inner {
    height: 275.5mm;
    max-height: 275.5mm;
  }

  /* ── PAGE DE GARDE PLEINE PAGE (MODÈLE OFFICIEL AL-KAWTHAR) ── */
  .bk-cover-frame {
    flex: 1;
    height: 100%;
    border: 1.2pt solid #5b84b1;
    display: flex;
    flex-direction: column;
    background: #ffffff;
    overflow: hidden;
  }

  /* Bandeau supérieur des 3 logos côte à côte */
  .bk-cover-logos-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 3mm;
    padding: 4mm 4mm;
    background: #ffffff !important;
    border-bottom: 1pt solid #5b84b1;
    flex-shrink: 0;
  }

  .bk-logo-slot {
    flex: 1;
    height: 38mm;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0.5mm 1mm;
  }

  .bk-logo-slot img {
    max-height: 37mm;
    max-width: 100%;
    width: auto;
    height: auto;
    object-fit: contain;
    display: block;
    image-rendering: -webkit-optimize-contrast;
  }

  .bk-logo-sep {
    width: 1px;
    height: 26mm;
    background: #d0dfee;
    flex-shrink: 0;
  }

  /* Bandeau bleu clair Titre + Classe + Semestre + Licence (Row 1) */
  .bk-cover-header-band {
    background: #b5c9e2 !important;
    border-bottom: 1pt solid #5b84b1;
    padding: 5.5mm 7mm 3.5mm 7mm;
    text-align: center;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    flex-shrink: 0;
  }

  .bk-cover-title {
    font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
    font-size: 24pt;
    font-weight: 800;
    letter-spacing: 1.2px;
    color: #ffffff;
    line-height: 1.15;
    margin: 0;
    text-transform: uppercase;
  }

  .bk-cover-classe {
    font-size: 14.5pt;
    font-weight: 800;
    color: #0b5394;
    margin-top: 2mm;
    letter-spacing: 0.4px;
  }

  .bk-cover-term {
    font-size: 13pt;
    font-weight: 700;
    color: #0b5394;
    margin-top: 1mm;
  }

  .bk-cover-license-row {
    display: flex;
    justify-content: flex-start;
    align-items: center;
    gap: 4mm;
    margin-top: 4.5mm;
    direction: rtl;
    font-family: 'Cairo', 'Tahoma', sans-serif;
    color: #0b5394;
    font-size: 10pt;
    font-weight: 700;
  }

  .bk-license-pipe-digits {
    display: inline-flex;
    align-items: center;
    gap: 1.4mm;
    direction: rtl;
    font-variant-numeric: tabular-nums;
  }

  .bk-license-pipe-sep {
    opacity: 0.7;
    font-weight: 400;
  }

  /* Rangées Élève & École (2 colonnes fidèles à l'exemplaire) */
  .bk-cover-row {
    display: flex;
    width: 100%;
    border-bottom: 1pt solid #5b84b1;
  }

  .bk-cover-row.bk-row-student {
    flex: 1.18;
  }

  .bk-cover-row.bk-row-school {
    flex: 1;
    border-bottom: none;
  }

  .bk-cover-sidebar {
    width: 47mm;
    flex-shrink: 0;
    background: #b5c9e2 !important;
    border-right: 1pt solid #5b84b1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 4mm;
  }

  .bk-cover-sidebar-label {
    font-size: 22pt;
    font-weight: 800;
    color: #0066a4;
    letter-spacing: 0.4px;
    text-align: center;
  }

  .bk-cover-main {
    flex: 1;
    background: #ffffff;
    padding: 7mm 7.5mm;
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-width: 0;
  }

  .bk-cover-year-heading {
    text-align: center;
    font-size: 13.5pt;
    font-weight: 800;
    color: #0b5394;
    margin: 0 0 3.5mm 0;
    letter-spacing: 0.3px;
  }

  /* Cadre interne Élève (Photo à gauche + Informations à droite) */
  .bk-student-box {
    border: 1pt solid #5b84b1;
    display: flex;
    width: 100%;
    min-height: 66mm;
    background: #ffffff;
  }

  .bk-student-photo-pane {
    width: 46mm;
    flex-shrink: 0;
    background: #eef4fb !important;
    border-right: 1pt solid #5b84b1;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    padding: 3mm;
  }

  .bk-student-photo-pane img {
    width: 100%;
    height: 100%;
    max-height: 60mm;
    object-fit: cover;
    display: block;
    border: 0.6pt solid #94b3ce;
    background: #ffffff;
  }

  .bk-student-photo-placeholder {
    text-align: center;
    color: #0b5394;
    font-size: 9pt;
    font-weight: 600;
  }

  .bk-student-info-pane {
    flex: 1;
    padding: 6mm 6.5mm;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 6mm;
    min-width: 0;
  }

  .bk-student-line {
    font-size: 10.8pt;
    color: #0b5394;
    line-height: 1.4;
    word-break: break-word;
  }

  .bk-student-line strong {
    font-weight: 800;
    color: #0b5394;
  }

  .bk-student-line-val {
    color: #0f172a;
    font-weight: 700;
  }

  /* Informations École (Section inférieure) */
  .bk-school-list {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 5.5mm;
  }

  .bk-school-item {
    font-size: 10.5pt;
    font-weight: 700;
    color: #0b4c6f;
    line-height: 1.45;
    word-break: break-word;
  }

  .bk-school-item-label {
    font-weight: 800;
    color: #0b4c6f;
  }

  .bk-school-item-val {
    font-weight: 700;
    color: #0b4c6f;
  }

  .bk-dotted-fill {
    display: inline-block;
    min-width: 48mm;
    border-bottom: 1.2pt dotted #0b4c6f;
    vertical-align: baseline;
  }

  /* ── EN-TÊTE & PIED DE PAGE INTÉRIEURS ── */
  .bk-running-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    padding-bottom: 2.2mm;
    border-bottom: 1.2pt solid #0b2a4a;
    margin-bottom: 4.5mm;
    gap: 4mm;
  }

  .bk-running-head-left {
    font-size: 8.2pt;
    font-weight: 800;
    color: #0b2a4a;
    letter-spacing: 0.4px;
    text-transform: uppercase;
  }

  .bk-running-head-right {
    font-size: 8.2pt;
    font-weight: 600;
    color: #475569;
    text-align: right;
  }

  .bk-page-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 5.5mm;
  }

  .bk-running-foot {
    margin-top: auto;
    padding-top: 2.5mm;
    border-top: 0.75pt solid #cbd5e1;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 8pt;
    color: #475569;
  }

  .bk-page-num {
    font-weight: 700;
    color: #0b2a4a;
    font-variant-numeric: tabular-nums;
  }

  /* ── TITRES DE SECTIONS & TABLEAUX INTÉRIEURS ── */
  .bk-section-title {
    font-family: 'Playfair Display', Georgia, serif;
    font-size: 12pt;
    font-weight: 700;
    color: #0b2a4a;
    margin: 0 0 2.5mm 0;
    padding-bottom: 1.2mm;
    border-bottom: 1pt solid #b8934a;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }

  .bk-section-sub {
    font-family: 'Plus Jakarta Sans', sans-serif;
    font-size: 7.8pt;
    font-weight: 600;
    color: #64748b;
  }

  .bk-table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    font-size: 8.6pt;
    font-variant-numeric: tabular-nums;
    break-inside: avoid;
    page-break-inside: avoid;
  }

  .bk-table thead {
    display: table-header-group;
  }

  .bk-table tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }

  .bk-table th,
  .bk-table td {
    border: 0.75pt solid #8fb0cc;
    padding: 1.7mm 2.2mm;
    word-wrap: break-word;
    overflow-wrap: break-word;
    vertical-align: middle;
  }

  .bk-th-navy {
    background: #0b2a4a !important;
    color: #ffffff !important;
    font-weight: 700;
  }

  .bk-th-soft {
    background: #e6f0f8 !important;
    color: #0b2a4a !important;
    font-weight: 700;
  }

  .bk-zebra {
    background: #f8fafc !important;
  }

  .bk-cell-grade {
    background: #f1f5f9 !important;
    font-weight: 800;
    color: #0b2a4a;
    text-align: center;
  }

  .bk-cell-highlight {
    background: #e3effa !important;
    font-weight: 800;
    color: #0b2a4a;
    text-align: center;
  }

  /* ── BLOC MATIÈRE INDIVISIBLE (Tableau + Observations) ── */
  .bk-subject-block {
    border: 0.9pt solid #0b2a4a;
    background: #ffffff;
    break-inside: avoid !important;
    page-break-inside: avoid !important;
    width: 100%;
  }

  .bk-subject-bar {
    background: #0b2a4a !important;
    color: #ffffff !important;
    padding: 2mm 3.5mm;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 4mm;
  }

  .bk-subject-bar.bk-rtl {
    direction: rtl;
    font-family: 'Cairo', 'Tahoma', sans-serif;
  }

  .bk-subject-name {
    font-size: 10pt;
    font-weight: 700;
    letter-spacing: 0.2px;
  }

  .bk-subject-teacher {
    font-size: 8.4pt;
    font-weight: 500;
    color: #dbeafe;
    white-space: nowrap;
  }

  .bk-subject-table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    font-size: 8.5pt;
    font-variant-numeric: tabular-nums;
  }

  .bk-subject-table th,
  .bk-subject-table td {
    border: 0.65pt solid #8fb0cc;
    padding: 1.5mm 2mm;
    text-align: center;
    vertical-align: middle;
    word-wrap: break-word;
    overflow-wrap: break-word;
  }

  .bk-subject-table tr:first-child th {
    border-top: none;
  }

  .bk-subject-table th:first-child,
  .bk-subject-table td:first-child {
    border-left: none;
  }

  .bk-subject-table th:last-child,
  .bk-subject-table td:last-child {
    border-right: none;
  }

  .bk-obs-wrap {
    border-top: 0.75pt solid #8fb0cc;
    break-inside: avoid !important;
    page-break-inside: avoid !important;
  }

  .bk-obs-head {
    background: #e6f0f8 !important;
    color: #0b2a4a !important;
    padding: 1.2mm 3.5mm;
    font-size: 8pt;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    border-bottom: 0.6pt solid #c4d8e8;
  }

  .bk-obs-head.bk-rtl {
    direction: rtl;
    text-align: right;
    font-family: 'Cairo', 'Tahoma', sans-serif;
    text-transform: none;
    letter-spacing: 0;
    font-size: 8.5pt;
  }

  .bk-obs-body {
    padding: 2.8mm 3.5mm;
    font-size: 8.8pt;
    line-height: 1.48;
    color: #1e293b;
    min-height: 17mm;
    white-space: pre-line;
    word-break: break-word;
    overflow-wrap: anywhere;
    text-align: justify;
  }

  .bk-obs-body.bk-rtl {
    direction: rtl;
    text-align: right;
    font-family: 'Cairo', 'Tahoma', sans-serif;
    font-size: 9.2pt;
    line-height: 1.55;
  }

  .bk-obs-empty {
    font-style: italic;
    color: #94a3b8;
  }

  /* ── MODÈLE OFFICIEL ARABE RTL (اكتساب اللغة — اللغة العربية) ── */
  .bk-subject-block.bk-ar-block {
    direction: rtl;
    font-family: 'Cairo', 'Tahoma', sans-serif;
    border: 1.15pt solid #0b2a4a;
    border-radius: 2.8mm;
    overflow: hidden;
    background: #ffffff;
  }

  .bk-ar-block .bk-subject-bar {
    direction: rtl;
    background: #0b2a4a !important;
    color: #ffffff !important;
    padding: 2.3mm 4mm;
    font-family: 'Cairo', 'Tahoma', sans-serif;
  }

  .bk-ar-block .bk-subject-name {
    font-size: 11.2pt;
    font-weight: 800;
    letter-spacing: 0;
  }

  .bk-ar-block .bk-subject-teacher {
    font-size: 9.8pt;
    font-weight: 700;
    color: #ffffff !important;
    display: inline-flex;
    align-items: baseline;
    gap: 1.8mm;
  }

  .bk-ar-teacher-line {
    display: inline-block;
    width: 28mm;
    border-bottom: 0.9pt solid #ffffff;
    height: 1px;
    transform: translateY(-0.5mm);
  }

  .bk-ar-table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    direction: rtl;
    font-family: 'Cairo', 'Tahoma', sans-serif;
    font-variant-numeric: tabular-nums;
  }

  .bk-ar-table th,
  .bk-ar-table td {
    border: 0.7pt solid #0b2a4a;
    text-align: center;
    vertical-align: middle;
    word-wrap: break-word;
    overflow-wrap: break-word;
  }

  .bk-ar-table thead th {
    background: #cce2fb !important;
    color: #0b2a4a !important;
    font-size: 8.6pt;
    font-weight: 800;
    line-height: 1.32;
    padding: 2mm 1.5mm;
    border-top: none;
  }

  .bk-ar-table tbody td {
    background: #ffffff !important;
    color: #0b2a4a;
    font-size: 9.4pt;
    font-weight: 700;
    padding: 1.8mm 1.5mm;
  }

  .bk-ar-table tbody td.bk-ar-letter {
    background: #cce2fb !important;
    color: #0b2a4a !important;
    font-family: 'Plus Jakarta Sans', 'Segoe UI', sans-serif;
    font-size: 11.2pt;
    font-weight: 800;
  }

  .bk-ar-table tbody td.bk-ar-crit-name {
    font-size: 9.8pt;
    font-weight: 700;
    color: #0b2a4a;
    text-align: center;
  }

  .bk-ar-table tbody td.bk-ar-total {
    font-size: 12.5pt;
    font-weight: 800;
    color: #0b2a4a;
    background: #ffffff !important;
  }

  .bk-ar-table tbody td.bk-ar-final {
    font-size: 14pt;
    font-weight: 800;
    color: #0b2a4a;
    background: #ffffff !important;
  }

  .bk-ar-table th:first-child,
  .bk-ar-table td:first-child {
    border-right: none;
  }

  .bk-ar-table th:last-child,
  .bk-ar-table td:last-child {
    border-left: none;
  }

  .bk-ar-obs-wrap {
    border-top: none;
    break-inside: avoid !important;
    page-break-inside: avoid !important;
  }

  .bk-ar-obs-head {
    background: #cce2fb !important;
    color: #0b2a4a !important;
    padding: 1.7mm 3.8mm;
    font-size: 9.5pt;
    font-weight: 800;
    text-align: right;
    direction: rtl;
    font-family: 'Cairo', 'Tahoma', sans-serif;
    border-bottom: 0.7pt solid #0b2a4a;
  }

  .bk-ar-obs-body {
    padding: 3.2mm 4mm;
    min-height: 17mm;
    background: #ffffff !important;
    color: #0b2a4a;
    direction: rtl;
    font-family: 'Cairo', 'Tahoma', sans-serif;
    font-size: 9.4pt;
    line-height: 1.6;
    text-align: right;
    white-space: pre-line;
    word-break: break-word;
    overflow-wrap: anywhere;
  }

  .bk-ar-obs-body.bk-ar-obs-empty-wrap {
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    font-weight: 700;
    color: #0b2a4a;
    font-size: 9.5pt;
  }

  /* ── PAGE FINALE : SYNTHÈSE + SIGNATURES ── */
  .bk-sign-card {
    border: 0.9pt solid #0b2a4a;
    background: #ffffff;
    break-inside: avoid !important;
    page-break-inside: avoid !important;
  }

  .bk-sign-head {
    background: #0b2a4a !important;
    color: #ffffff !important;
    padding: 2.4mm 4mm;
    text-align: center;
    font-size: 10pt;
    font-weight: 700;
    letter-spacing: 1px;
    text-transform: uppercase;
  }

  .bk-sign-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }

  .bk-sign-col {
    padding: 4.5mm 5mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 68mm;
  }

  .bk-sign-col:first-child {
    border-right: 0.75pt solid #8fb0cc;
  }

  .bk-sign-col-title {
    background: #e6f0f8 !important;
    color: #0b2a4a !important;
    padding: 1.8mm 3mm;
    text-align: center;
    font-size: 9pt;
    font-weight: 700;
    border-bottom: 0.75pt solid #8fb0cc;
  }

  .bk-sign-col-title:first-child {
    border-right: 0.75pt solid #8fb0cc;
  }

  .bk-sign-comment {
    font-size: 9pt;
    line-height: 1.55;
    color: #1e293b;
    white-space: pre-line;
    word-break: break-word;
    margin-bottom: 6mm;
  }

  .bk-sign-stamp {
    margin-top: auto;
    padding-top: 2.5mm;
    border-top: 0.75pt dashed #94a3b8;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 8pt;
    color: #64748b;
  }

  .bk-attestation {
    font-size: 8pt;
    color: #475569;
    text-align: center;
    padding: 2.5mm 4mm;
    background: #f8fafc !important;
    border: 0.6pt solid #cbd5e1;
    line-height: 1.45;
    break-inside: avoid;
  }

  /* ── IMPRESSION STRICTE : MARGES 1cm (10mm) PAR @page, AUCUN DÉBORDEMENT ── */
  @media print {
    html, body {
      width: 190mm !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      overflow: visible !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    .booklet-modal-container {
      position: static !important;
      inset: auto !important;
      background: #ffffff !important;
      overflow: visible !important;
    }

    .booklet-scroll-area {
      overflow: visible !important;
      padding: 0 !important;
      background: #ffffff !important;
      display: block !important;
    }

    .booklet-print-document {
      max-width: 190mm !important;
      width: 190mm !important;
      margin: 0 !important;
      padding: 0 !important;
    }

    .bk-sheet {
      width: 190mm !important;
      max-width: 190mm !important;
      min-height: 275.5mm !important;
      height: auto !important;
      margin: 0 !important;
      padding: 0 !important;
      box-shadow: none !important;
      border: none !important;
      border-radius: 0 !important;
      break-after: page !important;
      page-break-after: always !important;
      overflow-x: hidden !important;
    }

    .bk-sheet.bk-cover-sheet {
      height: 275.5mm !important;
      max-height: 275.5mm !important;
      overflow: hidden !important;
    }

    .bk-sheet:last-child {
      break-after: auto !important;
      page-break-after: auto !important;
    }

    .bk-subject-block,
    .bk-table,
    .bk-table tr,
    .bk-obs-wrap,
    .bk-sign-card,
    .bk-cover-card {
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
  }
`;

function buildSummaryStats(booklet: StudentBooklet) {
  const subjectEntries = getOrderedSubjectEntriesForGrade(booklet.grade);
  const rows = subjectEntries.map(entry => {
    const m = resolveSubjectMetrics(entry.name, booklet.subjects?.[entry.name]);
    return {
      subject: entry.name,
      isRtl: Boolean(entry.isRtl),
      teacher: m.teacher || '—',
      seuil: m.seuil,
      noteFinale: m.noteFinale,
      hasScores: m.hasScores,
    };
  });

  const graded = rows.filter(r => typeof r.noteFinale === 'number') as Array<
    (typeof rows)[number] & { noteFinale: number; seuil: number }
  >;
  const avgGrade =
    graded.length > 0
      ? (graded.reduce((acc, r) => acc + r.noteFinale, 0) / graded.length).toFixed(2)
      : '—';
  const totalSeuil =
    graded.length > 0 ? graded.reduce((acc, r) => acc + (typeof r.seuil === 'number' ? r.seuil : 0), 0) : 0;

  return { rows, gradedCount: graded.length, avgGrade, totalSeuil };
}

/**
 * Génère le code HTML complet autonome et prêt pour l'impression A4 / PDF
 * avec marges exactes de 1cm de tous les côtés et 3 logos officiels côte à côte sur la couverture.
 */
export function generateBookletPrintHtml(
  bookletsToPrint: StudentBooklet[],
  options?: { autoPrint?: boolean; title?: string }
): string {
  const docTitle =
    options?.title ||
    (bookletsToPrint.length === 1
      ? `Livret_PEI_${(bookletsToPrint[0].grade || 'PEI4').replace(/\s+/g, '')}_${bookletsToPrint[0].studentName.replace(/\s+/g, '_')}`
      : `Livrets_PEI_Classe_Complete_${bookletsToPrint.length}_Eleves`);

  const allBookletsHtml = bookletsToPrint
    .map(booklet => {
      const gradeDisplay = booklet.grade || 'PEI 4';
      const isDp = isDPGrade(gradeDisplay);
      const programShort = isDp ? 'DP' : 'PEI';
      const programFull = isDp
        ? 'Programme du Diplôme (DP) du Baccalauréat International'
        : "Programme d'Éducation Intermédiaire (PEI) du Baccalauréat International";
      const bookletSubjectsList = getBookletSubjectsForGrade(gradeDisplay);
      const gradeClean = gradeDisplay.toUpperCase().replace(/\s+/g, '') || 'PEI4';
      const termLabel = normalizeDisplayTerm(booklet.term);
      const schoolYear = booklet.schoolYear || CURRENT_BOOKLET_SCHOOL_YEAR;
      const licenseDigits = extractArabicLicenseDigits(booklet.licenseNumber);
      const pages = buildBookletPages(booklet);
      const totalInteriorPages = pages.length - 1;
      const summaryStats = buildSummaryStats(booklet);

      const renderRunningHead = () => `
        <header class="bk-running-head">
          <div class="bk-running-head-left">
            ${escapeHtml(booklet.schoolName || DEFAULT_SCHOOL_INFO.name)} · Livret ${escapeHtml(gradeClean)}
          </div>
          <div class="bk-running-head-right">
            ${escapeHtml(booklet.studentName)} · ${escapeHtml(termLabel)} · ${escapeHtml(schoolYear)}
          </div>
        </header>
      `;

      const renderRunningFoot = (pageNum: number) => `
        <footer class="bk-running-foot">
          <span>${escapeHtml(booklet.studentName)} — Livret Scolaire ${programShort} (${escapeHtml(gradeDisplay)} · ${escapeHtml(schoolYear)})</span>
          <span class="bk-page-num">Page ${pageNum} / ${totalInteriorPages}</span>
        </footer>
      `;

      const renderSubjectHtml = (subjectName: string, isRtl = false, isEnglish = false) => {
        const m = resolveSubjectMetrics(subjectName, booklet.subjects?.[subjectName]);

        if (isRtl) {
          const arTeacherHtml = m.teacher
            ? `<span>الأستاذ :</span><span>${escapeHtml(m.teacher)}</span>`
            : `<span>الأستاذ :</span><span class="bk-ar-teacher-line"></span>`;

          const arRows = [
            { letter: 'A', data: m.cA },
            { letter: 'B', data: m.cB },
            { letter: 'C', data: m.cC },
            { letter: 'D', data: m.cD },
          ];

          return `
            <section class="bk-subject-block bk-ar-block" dir="rtl">
              <div class="bk-subject-bar">
                <span class="bk-subject-name">اكتساب اللغة (اللغة العربية)</span>
                <span class="bk-subject-teacher">${arTeacherHtml}</span>
              </div>
              <table class="bk-ar-table" dir="rtl">
                <colgroup>
                  <col style="width: 14mm;" />
                  <col style="width: 46mm;" />
                  <col style="width: 26mm;" />
                  <col style="width: 26mm;" />
                  <col style="width: 28mm;" />
                  <col style="width: 25mm;" />
                  <col style="width: 25mm;" />
                </colgroup>
                <thead>
                  <tr>
                    <th>المعيار</th>
                    <th>معايير التقييم<br />— الأهداف المحددة لـ IB</th>
                    <th>الفصل الدراسي<br />الأول<br />/ 8</th>
                    <th>الفصل الدراسي<br />الثاني<br />/ 8</th>
                    <th>المستوى النهائي<br />/ 8</th>
                    <th>حدّ الإسناد<br />/ 32</th>
                    <th>الدرجة النهائية<br />/ 8</th>
                  </tr>
                </thead>
                <tbody>
                  ${arRows
                    .map(
                      (row, idx) => `
                    <tr>
                      <td class="bk-ar-letter">${row.letter}</td>
                      <td class="bk-ar-crit-name">${escapeHtml(row.data.name)}</td>
                      <td>${escapeHtml(String(row.data.t1))}</td>
                      <td>${escapeHtml(String(row.data.t2))}</td>
                      <td>${escapeHtml(String(row.data.final))}</td>
                      ${
                        idx === 0
                          ? `<td rowspan="4" class="bk-ar-total">${escapeHtml(String(m.seuil))}</td>
                             <td rowspan="4" class="bk-ar-final">${escapeHtml(String(m.noteFinale))}</td>`
                          : ''
                      }
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
              <div class="bk-ar-obs-wrap">
                <div class="bk-ar-obs-head">الملاحظات التربوية</div>
                ${
                  m.observations
                    ? `<div class="bk-ar-obs-body">${escapeHtml(m.observations)}</div>`
                    : `<div class="bk-ar-obs-body bk-ar-obs-empty-wrap">لا توجد ملاحظات مسجلة لهذه المادة</div>`
                }
              </div>
            </section>
          `;
        }

        const displayTitle = isEnglish ? 'Language Acquisition (English)' : subjectName;
        const teacherLabel = isEnglish
          ? `Teacher : ${escapeHtml(m.teacher || '—')}`
          : `Enseignant(e) : ${escapeHtml(m.teacher || '—')}`;
        const criteriaHeading = isEnglish ? 'Assessment Criteria' : "Critères d'évaluation";
        const objectivesHeading = isEnglish ? 'IB Specific Objectives' : 'Objectifs spécifiques IB';
        const descriptorsHeading = isEnglish ? 'Descriptors /8' : 'Descripteurs /8';
        const finalLevelHeading = isEnglish ? 'Final Level /8' : 'Niveau final /8';
        const boundaryHeading = isEnglish ? 'Grade Boundary /32' : 'Seuil d’attribution /32';
        const finalGradeHeading = isEnglish ? 'Final Grade /8' : 'Note finale /8';
        const obsHeading = isEnglish ? 'Pedagogical Observations' : 'Observations pédagogiques';
        const obsEmptyText = isEnglish
          ? 'No observations recorded for this subject.'
          : 'Aucune observation enregistrée pour cette matière.';

        return `
          <section class="bk-subject-block">
            <div class="bk-subject-bar">
              <span class="bk-subject-name">${escapeHtml(displayTitle)}</span>
              <span class="bk-subject-teacher">${teacherLabel}</span>
            </div>
            <table class="bk-subject-table">
              <colgroup>
                <col style="width: 7mm;" />
                <col style="width: 76mm;" />
                <col style="width: 17mm;" />
                <col style="width: 17mm;" />
                <col style="width: 21mm;" />
                <col style="width: 26mm;" />
                <col style="width: 26mm;" />
              </colgroup>
              <thead>
                <tr class="bk-th-soft">
                  <th colspan="2" style="text-align: left; padding: 1.5mm 2.5mm;">${criteriaHeading}</th>
                  <th colspan="2" style="padding: 1.3mm 1mm;">${descriptorsHeading}</th>
                  <th rowspan="2" style="font-size: 7.6pt; line-height: 1.15;">${finalLevelHeading}</th>
                  <th rowspan="2" style="font-size: 7.6pt; line-height: 1.15;">${boundaryHeading}</th>
                  <th rowspan="2" style="font-size: 7.6pt; line-height: 1.15;">${finalGradeHeading}</th>
                </tr>
                <tr class="bk-th-soft" style="font-size: 7.5pt; font-weight: 600;">
                  <th colspan="2" style="text-align: left; padding: 1mm 2.5mm; font-weight: 500; color: #475569;">${objectivesHeading}</th>
                  <th style="padding: 1mm;">Sem. 1</th>
                  <th style="padding: 1mm;">Sem. 2</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td class="bk-cell-grade">A</td>
                  <td style="text-align: left; padding: 1.5mm 2.5mm; font-weight: 500;">${escapeHtml(m.cA.name)}</td>
                  <td>${escapeHtml(String(m.cA.t1))}</td>
                  <td>${escapeHtml(String(m.cA.t2))}</td>
                  <td style="font-weight: 700; color: #0b2a4a;">${escapeHtml(String(m.cA.final))}</td>
                  <td rowspan="4" style="font-size: 14pt; font-weight: 800; color: #0b2a4a; background: #f8fafc;">${escapeHtml(String(m.seuil))}</td>
                  <td rowspan="4" class="bk-cell-highlight" style="font-size: 16pt;">${escapeHtml(String(m.noteFinale))}</td>
                </tr>
                <tr class="bk-zebra">
                  <td class="bk-cell-grade">B</td>
                  <td style="text-align: left; padding: 1.5mm 2.5mm; font-weight: 500;">${escapeHtml(m.cB.name)}</td>
                  <td>${escapeHtml(String(m.cB.t1))}</td>
                  <td>${escapeHtml(String(m.cB.t2))}</td>
                  <td style="font-weight: 700; color: #0b2a4a;">${escapeHtml(String(m.cB.final))}</td>
                </tr>
                <tr>
                  <td class="bk-cell-grade">C</td>
                  <td style="text-align: left; padding: 1.5mm 2.5mm; font-weight: 500;">${escapeHtml(m.cC.name)}</td>
                  <td>${escapeHtml(String(m.cC.t1))}</td>
                  <td>${escapeHtml(String(m.cC.t2))}</td>
                  <td style="font-weight: 700; color: #0b2a4a;">${escapeHtml(String(m.cC.final))}</td>
                </tr>
                <tr class="bk-zebra">
                  <td class="bk-cell-grade">D</td>
                  <td style="text-align: left; padding: 1.5mm 2.5mm; font-weight: 500;">${escapeHtml(m.cD.name)}</td>
                  <td>${escapeHtml(String(m.cD.t1))}</td>
                  <td>${escapeHtml(String(m.cD.t2))}</td>
                  <td style="font-weight: 700; color: #0b2a4a;">${escapeHtml(String(m.cD.final))}</td>
                </tr>
              </tbody>
            </table>
            <div class="bk-obs-wrap">
              <div class="bk-obs-head">
                ${obsHeading}
              </div>
              <div class="bk-obs-body">
                ${
                  m.observations
                    ? escapeHtml(m.observations)
                    : `<span class="bk-obs-empty">${obsEmptyText}</span>`
                }
              </div>
            </div>
          </section>
        `;
      };

      const renderAtlMatrixHtml = () => `
        <section>
          <h2 class="bk-section-title">
            <span>Critères Initiaux — Compétences Approches de l'Apprentissage (ATL)</span>
            <span class="bk-section-sub">E : Excellent · A : Acquis · PA : Partiellement acquis · I : Insuffisant</span>
          </h2>
          <table class="bk-table">
            <colgroup>
              <col style="width: 75mm;" />
              <col style="width: 23mm;" />
              <col style="width: 23mm;" />
              <col style="width: 23mm;" />
              <col style="width: 23mm;" />
              <col style="width: 23mm;" />
            </colgroup>
            <thead>
              <tr class="bk-th-navy" style="text-align: center; font-size: 8.2pt;">
                <th style="text-align: left; padding-left: 3mm;">Groupes de matières</th>
                <th>Communication</th>
                <th>Collaboration</th>
                <th>Autogestion</th>
                <th>Recherche</th>
                <th>Réflexion</th>
              </tr>
            </thead>
            <tbody>
              ${bookletSubjectsList.map((sub, idx) => {
                const ratings = booklet.atlBySubject?.[sub] || {
                  communication: 'A',
                  collaboration: 'A',
                  autogestion: 'A',
                  recherche: 'A',
                  reflexion: 'A',
                };
                return `
                  <tr class="${idx % 2 === 1 ? 'bk-zebra' : ''}" style="text-align: center;">
                    <td style="text-align: left; padding-left: 3mm; font-weight: 600; color: #0f172a;">${escapeHtml(sub)}</td>
                    <td style="font-weight: 700; color: #0b2a4a;">${escapeHtml(ratings.communication || 'A')}</td>
                    <td style="font-weight: 700; color: #0b2a4a;">${escapeHtml(ratings.collaboration || 'A')}</td>
                    <td style="font-weight: 700; color: #0b2a4a;">${escapeHtml(ratings.autogestion || 'A')}</td>
                    <td style="font-weight: 700; color: #0b2a4a;">${escapeHtml(ratings.recherche || 'A')}</td>
                    <td style="font-weight: 700; color: #0b2a4a;">${escapeHtml(ratings.reflexion || 'A')}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </section>
      `;

      const renderSummaryTableHtml = () => `
        <section>
          <h2 class="bk-section-title">
            <span>Synthèse générale des résultats — ${escapeHtml(termLabel)}</span>
            <span class="bk-section-sub">Moyenne IB : ${escapeHtml(String(summaryStats.avgGrade))} / 7 (${summaryStats.gradedCount}/${summaryStats.rows.length} matières)</span>
          </h2>
          <table class="bk-table">
            <colgroup>
              <col style="width: 78mm;" />
              <col style="width: 56mm;" />
              <col style="width: 28mm;" />
              <col style="width: 28mm;" />
            </colgroup>
            <thead>
              <tr class="bk-th-navy" style="text-align: center; font-size: 8.3pt;">
                <th style="text-align: left; padding-left: 3mm;">Discipline</th>
                <th style="text-align: left; padding-left: 3mm;">Enseignant(e)</th>
                <th>Seuil /32</th>
                <th>Note finale /8</th>
              </tr>
            </thead>
            <tbody>
              ${summaryStats.rows
                .map(
                  (r, idx) => `
                <tr class="${idx % 2 === 1 ? 'bk-zebra' : ''}">
                  <td style="font-weight: 600; color: #0f172a; padding-left: 3mm;">${escapeHtml(r.subject)}</td>
                  <td style="color: #334155; padding-left: 3mm;">${escapeHtml(r.teacher)}</td>
                  <td style="text-align: center; font-weight: 700; color: #0b2a4a;">${escapeHtml(String(r.seuil))}</td>
                  <td class="bk-cell-highlight">${escapeHtml(String(r.noteFinale))}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </section>
      `;

      const renderSignaturesHtml = () => `
        <section class="bk-sign-card">
          <div class="bk-sign-head">Signatures, Visa et Commentaires</div>
          <div class="bk-sign-grid">
            <div class="bk-sign-col-title">La Direction de l'Établissement</div>
            <div class="bk-sign-col-title">Les Parents / Responsable Légal</div>
          </div>
          <div class="bk-sign-grid">
            <div class="bk-sign-col">
              <div>
                <p style="font-size: 8.2pt; font-weight: 700; color: #475569; margin: 0 0 2mm 0; text-transform: uppercase; letter-spacing: 0.4px;">
                  Appréciation et visa de la direction :
                </p>
                <div class="bk-sign-comment">
                  ${
                    booklet.directorComment
                      ? escapeHtml(booklet.directorComment)
                      : '<span style="font-style: italic; color: #94a3b8;">Espace réservé aux observations de la direction.</span>'
                  }
                </div>
              </div>
              <div class="bk-sign-stamp">
                <span>Date : ____ / ____ / 20____</span>
                <span style="font-weight: 600; color: #0b2a4a;">Cachet et signature</span>
              </div>
            </div>
            <div class="bk-sign-col">
              <div>
                <p style="font-size: 8.2pt; font-weight: 700; color: #475569; margin: 0 0 2mm 0; text-transform: uppercase; letter-spacing: 0.4px;">
                  Observations des parents :
                </p>
                <div class="bk-sign-comment">
                  ${
                    booklet.parentComment
                      ? escapeHtml(booklet.parentComment)
                      : '<span style="font-style: italic; color: #94a3b8;">Espace réservé aux remarques de la famille.</span>'
                  }
                </div>
              </div>
              <div class="bk-sign-stamp">
                <span>Date : ____ / ____ / 20____</span>
                <span style="font-weight: 600; color: #0b2a4a;">Signature des parents</span>
              </div>
            </div>
          </div>
        </section>
        <div class="bk-attestation">
          Ce livret scolaire officiel atteste les niveaux atteints par l'apprenant dans le cadre du ${programFull} — ${escapeHtml(booklet.schoolName || DEFAULT_SCHOOL_INFO.name)}.
        </div>
      `;

      return pages
        .map(plan => {
          if (plan.kind === 'cover') {
            const photoSrc = booklet.photoUrl ? convertGoogleDriveUrl(booklet.photoUrl) : '';
            const licensePipedHtml = licenseDigits
              .map(
                (d, idx) =>
                  `${idx > 0 ? '<span class="bk-license-pipe-sep">|</span>' : ''}<span>${escapeHtml(d)}</span>`
              )
              .join('');

            const logosBarHtml = COVER_PAGE_LOGOS.map(
              (logo, idx) => `
              ${idx > 0 ? '<div class="bk-logo-sep"></div>' : ''}
              <div class="bk-logo-slot">
                <img
                  src="${escapeHtml(logo.url)}"
                  alt="${escapeHtml(logo.alt)}"
                  referrerpolicy="no-referrer"
                  onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='${escapeHtml(logo.fallbackUrl)}';}else if(this.dataset.fb==='1'){this.dataset.fb='2';this.src='${escapeHtml(logo.proxyUrl)}';}"
                />
              </div>
            `
            ).join('');

            return `
              <div class="bk-sheet bk-cover-sheet">
                <div class="bk-page-inner">
                  <div class="bk-cover-frame">
                    <!-- 1. Bandeau des 3 logos officiels côte à côte -->
                    <div class="bk-cover-logos-bar">
                      ${logosBarHtml}
                    </div>

                    <!-- 2. En-tête bleu clair : LIVRET SCOLAIRE / Classe / Semestre / رقم الترخيص -->
                    <div class="bk-cover-header-band">
                      <div>
                        <h1 class="bk-cover-title">LIVRET SCOLAIRE</h1>
                        <div class="bk-cover-classe">${escapeHtml(gradeDisplay)}</div>
                        <div class="bk-cover-term">${escapeHtml(termLabel)}</div>
                      </div>
                      <div class="bk-cover-license-row">
                        <span>رقم الترخيص</span>
                        <span class="bk-license-pipe-digits">${licensePipedHtml}</span>
                      </div>
                    </div>

                    <!-- 3. Section Élève (Colonne gauche bleue + Photo à gauche / Infos à droite) -->
                    <div class="bk-cover-row bk-row-student">
                      <div class="bk-cover-sidebar">
                        <span class="bk-cover-sidebar-label">Élève</span>
                      </div>
                      <div class="bk-cover-main">
                        <div class="bk-cover-year-heading">Année scolaire : ${escapeHtml(schoolYear)}</div>
                        <div class="bk-student-box">
                          <div class="bk-student-photo-pane">
                            ${
                              photoSrc
                                ? `<img src="${escapeHtml(photoSrc)}" alt="${escapeHtml(booklet.studentName)}" referrerpolicy="no-referrer" />`
                                : `<div class="bk-student-photo-placeholder">Photo de l'élève</div>`
                            }
                          </div>
                          <div class="bk-student-info-pane">
                            <div class="bk-student-line">
                              <strong>Nom et Prénom : </strong>
                              <span class="bk-student-line-val">${escapeHtml(booklet.studentName)}</span>
                            </div>
                            <div class="bk-student-line">
                              <strong>Né(e) le : </strong>
                              <span class="bk-student-line-val">${escapeHtml(booklet.birthDate || '....... / ....... / .......')}</span>
                            </div>
                            <div class="bk-student-line">
                              <strong>Classe : </strong>
                              <span class="bk-student-line-val">${escapeHtml(gradeDisplay)}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <!-- 4. Section École (Colonne gauche bleue + Coordonnées à droite) -->
                    <div class="bk-cover-row bk-row-school">
                      <div class="bk-cover-sidebar">
                        <span class="bk-cover-sidebar-label">École</span>
                      </div>
                      <div class="bk-cover-main">
                        <div class="bk-school-list">
                          <div class="bk-school-item">
                            <span class="bk-school-item-label">Nom : </span>
                            <span class="bk-school-item-val">${escapeHtml(booklet.schoolName || DEFAULT_SCHOOL_INFO.name)}</span>
                          </div>
                          <div class="bk-school-item">
                            <span class="bk-school-item-label">Adresse : </span>
                            <span class="bk-school-item-val">${escapeHtml(booklet.schoolAddress || DEFAULT_SCHOOL_INFO.address)}</span>
                          </div>
                          <div class="bk-school-item">
                            <span class="bk-school-item-label">Tél : </span>
                            <span class="bk-school-item-val" style="font-variant-numeric: tabular-nums;">${escapeHtml(booklet.schoolPhone || DEFAULT_SCHOOL_INFO.phone)}</span>
                          </div>
                          <div class="bk-school-item">
                            <span class="bk-school-item-label">Site web : </span>
                            <span class="bk-school-item-val">${escapeHtml(booklet.schoolWebsite || DEFAULT_SCHOOL_INFO.website)}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            `;
          }

          if (plan.kind === 'descriptors') {
            return `
              <div class="bk-sheet">
                <div class="bk-page-inner">
                  ${renderRunningHead()}
                  <div class="bk-page-body">
                    <section>
                      <h2 class="bk-section-title">
                        <span>Échelle d'évaluation officielle ${isDp ? 'IB — Programme du Diplôme' : 'du PEI'} (Niveaux IB 1 à 7)</span>
                        <span class="bk-section-sub">Seuils sur 32 points</span>
                      </h2>
                      <table class="bk-table">
                        <colgroup>
                          <col style="width: 21mm;" />
                          <col style="width: 22mm;" />
                          <col style="width: 147mm;" />
                        </colgroup>
                        <thead>
                          <tr class="bk-th-navy" style="text-align: center;">
                            <th>Niveau IB</th>
                            <th>Limites /32</th>
                            <th style="text-align: left; padding-left: 3mm;">Descripteurs de niveaux</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${IB_GRADE_DESCRIPTORS.map(
                            (row, idx) => `
                            <tr class="${idx % 2 === 1 ? 'bk-zebra' : ''}">
                              <td class="bk-cell-highlight" style="font-size: 11.5pt;">${row.grade}</td>
                              <td class="bk-cell-grade">${escapeHtml(row.boundary)}</td>
                              <td style="text-align: justify; line-height: 1.42; padding: 2mm 3mm; color: #1e293b;">${escapeHtml(row.descriptor)}</td>
                            </tr>
                          `
                          ).join('')}
                        </tbody>
                      </table>
                    </section>

                    <section>
                      <h2 class="bk-section-title">
                        <span>Les approches de l’apprentissage (ATL)</span>
                        <span class="bk-section-sub">Échelle de maîtrise</span>
                      </h2>
                      <table class="bk-table">
                        <colgroup>
                          <col style="width: 16mm;" />
                          <col style="width: 44mm;" />
                          <col style="width: 130mm;" />
                        </colgroup>
                        <thead>
                          <tr class="bk-th-navy" style="text-align: center;">
                            <th>Code</th>
                            <th style="text-align: left; padding-left: 3mm;">Niveau</th>
                            <th style="text-align: left; padding-left: 3mm;">Signification</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${ATL_DESCRIPTORS.map(
                            (atl, idx) => `
                            <tr class="${idx % 2 === 1 ? 'bk-zebra' : ''}">
                              <td class="bk-cell-highlight" style="font-size: 10pt;">${escapeHtml(atl.code)}</td>
                              <td style="font-weight: 700; color: #0b2a4a; padding-left: 3mm;">${escapeHtml(atl.label)}</td>
                              <td style="line-height: 1.42; color: #334155; padding-left: 3mm;">${escapeHtml(atl.description)}</td>
                            </tr>
                          `
                          ).join('')}
                        </tbody>
                      </table>
                    </section>
                  </div>
                  ${renderRunningFoot(plan.pageNumber)}
                </div>
              </div>
            `;
          }

          if (plan.kind === 'atl_and_subjects') {
            return `
              <div class="bk-sheet">
                <div class="bk-page-inner">
                  ${renderRunningHead()}
                  <div class="bk-page-body">
                    ${plan.includeAtlMatrix ? renderAtlMatrixHtml() : ''}
                    ${plan.subjects.map(s => renderSubjectHtml(s.name, s.isRtl, s.isEnglish)).join('')}
                  </div>
                  ${renderRunningFoot(plan.pageNumber)}
                </div>
              </div>
            `;
          }

          return `
            <div class="bk-sheet">
              <div class="bk-page-inner">
                ${renderRunningHead()}
                <div class="bk-page-body">
                  ${plan.includeSummary ? renderSummaryTableHtml() : ''}
                  ${plan.includeSignatures ? renderSignaturesHtml() : ''}
                </div>
                ${renderRunningFoot(plan.pageNumber)}
              </div>
            </div>
          `;
        })
        .join('\n');
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(docTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&family=Playfair+Display:wght@600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      margin: 0;
      padding: 0;
      background: #e2e8f0;
    }
    @media screen {
      body {
        padding: 16px 0;
      }
    }
    ${BOOKLET_PRINT_STYLES}
  </style>
</head>
<body class="bk-root">
  ${allBookletsHtml}
  ${
    options?.autoPrint
      ? `<script>
        window.onload = function() {
          var imgs = Array.prototype.slice.call(document.images || []);
          var waits = imgs.map(function(img) {
            if (img.complete) return Promise.resolve();
            return new Promise(function(resolve) {
              img.addEventListener('load', resolve, { once: true });
              img.addEventListener('error', resolve, { once: true });
            });
          });
          if (document.fonts && document.fonts.ready) waits.push(document.fonts.ready);
          Promise.race([Promise.all(waits), new Promise(function(r){ setTimeout(r, 2200); })])
            .then(function() { window.focus(); window.print(); });
        };
      </script>`
      : ''
  }
</body>
</html>`;
}

export const StudentBookletPrintModal: React.FC<StudentBookletPrintModalProps> = ({
  isOpen,
  onClose,
  booklets,
  initialIndex = 0,
}) => {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [printScope, setPrintScope] = useState<'current' | 'all'>(() => {
    return booklets.length > 1 ? 'all' : 'current';
  });
  const [isPrinting, setIsPrinting] = useState(false);

  const printIframeRef = useRef<HTMLIFrameElement>(null);
  const printContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCurrentIndex(initialIndex);
    if (booklets.length > 1) {
      setPrintScope('all');
    } else {
      setPrintScope('current');
    }
  }, [initialIndex, booklets.length]);

  const currentBooklet = booklets[currentIndex] || booklets[0];

  const currentPageCount = useMemo(() => {
    if (!currentBooklet) return 8;
    return buildBookletPages(currentBooklet).length;
  }, [currentBooklet]);

  const totalClassPageCount = useMemo(() => {
    return booklets.reduce((sum, b) => sum + buildBookletPages(b).length, 0);
  }, [booklets]);

  if (!isOpen || booklets.length === 0 || !currentBooklet) return null;

  const handlePrint = (scope: 'current' | 'all' = printScope) => {
    setIsPrinting(true);
    const targetBooklets = scope === 'all' && booklets.length > 1 ? booklets : [currentBooklet];
    const gradeClean = currentBooklet.grade?.toUpperCase().replace(/\s+/g, '') || 'PEI4';
    const suggestedTitle =
      scope === 'all' && booklets.length > 1
        ? `Livrets_PEI_${gradeClean}_Classe_Complete_${booklets.length}_Eleves`
        : `Livret_PEI_${gradeClean}_${currentBooklet.studentName.replace(/\s+/g, '_')}_${normalizeDisplayTerm(currentBooklet.term).replace(/\s+/g, '_')}`;

    const originalTitle = document.title;
    document.title = suggestedTitle;

    const fullHtml = generateBookletPrintHtml(targetBooklets, { title: suggestedTitle });
    const iframe = printIframeRef.current;

    if (iframe) {
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (doc) {
        doc.open();
        doc.write(fullHtml);
        doc.close();

        const triggerPrint = () => {
          try {
            if (iframe.contentWindow) {
              iframe.contentWindow.focus();
              iframe.contentWindow.print();
            }
          } catch (e) {
            console.warn('Impression iframe repliée vers fenêtre principale:', e);
            window.print();
          } finally {
            setIsPrinting(false);
            setTimeout(() => {
              document.title = originalTitle;
            }, 3000);
          }
        };

        // Attendre le chargement complet des 3 logos, photos élèves et polices avant l'impression
        setTimeout(() => {
          const images = Array.from(doc.images || []);
          const imagePromises = images.map(img =>
            img.complete
              ? Promise.resolve()
              : new Promise<void>(resolve => {
                  img.addEventListener('load', () => resolve(), { once: true });
                  img.addEventListener('error', () => resolve(), { once: true });
                })
          );
          const fontPromise = doc.fonts?.ready ? doc.fonts.ready.catch(() => {}) : Promise.resolve();
          const timeoutPromise = new Promise<void>(resolve => setTimeout(resolve, 2500));

          Promise.race([Promise.all([...imagePromises, fontPromise]), timeoutPromise]).then(() => {
            setTimeout(triggerPrint, 120);
          });
        }, 120);

        return;
      }
    }

    window.print();
    setIsPrinting(false);
    setTimeout(() => {
      document.title = originalTitle;
    }, 3000);
  };

  const handleDownloadHtml = () => {
    const targetBooklets = printScope === 'all' && booklets.length > 1 ? booklets : [currentBooklet];
    const gradeClean = currentBooklet.grade?.toUpperCase().replace(/\s+/g, '') || 'PEI4';
    const filename =
      printScope === 'all' && booklets.length > 1
        ? `Livrets_PEI_${gradeClean}_Classe_Entiere_${booklets.length}_eleves.html`
        : `Livret_PEI_${gradeClean}_${currentBooklet.studentName.replace(/\s+/g, '_')}.html`;

    const htmlContent = generateBookletPrintHtml(targetBooklets, {
      autoPrint: false,
      title: filename.replace('.html', ''),
    });
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="booklet-modal-container fixed inset-0 bg-slate-900/85 backdrop-blur-md z-[100] flex flex-col justify-between overflow-hidden">
      {/* Barre d'actions (masquée à l'impression) */}
      <div className="bg-slate-900 text-white px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-700 shadow-lg print:hidden">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-[#0b2a4a] border border-amber-400/40 rounded-lg text-amber-300 shrink-0">
            <Award size={20} />
          </div>
          <div>
            <h2 className="font-bold text-sm md:text-base text-white flex flex-wrap items-center gap-2">
              <span>Livret Scolaire PEI Officiel — {currentPageCount} Pages A4</span>
              <span className="text-[11px] font-medium text-slate-300">
                · Marges 1 cm · Anti-coupure
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              {currentBooklet.studentName} · {currentBooklet.grade} · {currentBooklet.schoolYear || CURRENT_BOOKLET_SCHOOL_YEAR} · {normalizeDisplayTerm(currentBooklet.term)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {booklets.length > 1 && (
            <>
              <div className="flex items-center bg-slate-800 p-1 rounded-xl border border-slate-700 text-xs">
                <button
                  type="button"
                  onClick={() => setPrintScope('current')}
                  className={`px-3 py-1 rounded-lg font-medium transition whitespace-nowrap ${
                    printScope === 'current'
                      ? 'bg-blue-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  title="Imprimer uniquement le livret de l'élève affiché"
                >
                  Cet élève ({currentPageCount} p.)
                </button>
                <button
                  type="button"
                  onClick={() => setPrintScope('all')}
                  className={`px-3 py-1 rounded-lg font-medium transition flex items-center gap-1 whitespace-nowrap ${
                    printScope === 'all'
                      ? 'bg-emerald-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  title="Imprimer en continu tous les livrets de la classe"
                >
                  <Layers size={13} />
                  <span>
                    Toute la classe ({booklets.length} élèves · {totalClassPageCount} p.)
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 bg-slate-800 px-2.5 py-1 rounded-xl border border-slate-700">
                <button
                  type="button"
                  onClick={() => setCurrentIndex(prev => Math.max(0, prev - 1))}
                  disabled={currentIndex === 0}
                  className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                  title="Élève précédent"
                >
                  <ChevronLeft size={16} />
                </button>
                <select
                  value={currentIndex}
                  onChange={e => setCurrentIndex(Number(e.target.value))}
                  className="bg-slate-900 text-white text-xs px-2 py-1 rounded border border-slate-600 outline-none"
                >
                  {booklets.map((b, idx) => (
                    <option key={b.id || idx} value={idx}>
                      {idx + 1}. {b.studentName} ({b.grade})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setCurrentIndex(prev => Math.min(booklets.length - 1, prev + 1))}
                  disabled={currentIndex === booklets.length - 1}
                  className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                  title="Élève suivant"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </>
          )}

          <button
            type="button"
            onClick={handleDownloadHtml}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-xs font-semibold rounded-xl transition whitespace-nowrap"
            title="Télécharger le fichier HTML complet autonome prêt pour PDF / impression A4"
          >
            <Download size={15} />
            <span>Télécharger HTML</span>
          </button>

          <button
            type="button"
            onClick={() => handlePrint()}
            disabled={isPrinting}
            className="flex items-center gap-2 px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold rounded-xl shadow-md transition disabled:opacity-50 whitespace-nowrap"
            title="Ouvre la boîte d'impression du navigateur (format A4, marges 1 cm de chaque côté)"
          >
            <Printer size={16} />
            <span>
              {isPrinting
                ? 'Préparation...'
                : printScope === 'all' && booklets.length > 1
                ? `Imprimer Toute la Classe (${booklets.length} élèves)`
                : `Imprimer / PDF (${currentPageCount} pages)`}
            </span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition ml-1"
            title="Fermer l'aperçu"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {/* Prévisualisation fidèle A4 (1cm de marges visibles sur les 4 côtés) */}
      <div className="booklet-scroll-area flex-1 overflow-y-auto p-4 md:p-8 bg-slate-800 flex justify-center print:p-0 print:bg-white print:overflow-visible">
        <div ref={printContainerRef} className="booklet-print-document max-w-[210mm] w-full text-slate-900">
          <SingleStudentBookletView booklet={currentBooklet} />
        </div>
      </div>

      {/* Iframe caché dédié à l'impression A4 exacte */}
      <iframe
        ref={printIframeRef}
        className="print-hidden-frame"
        style={{
          position: 'fixed',
          right: '100%',
          bottom: '100%',
          width: '210mm',
          height: '297mm',
          border: 'none',
          opacity: 0,
          pointerEvents: 'none',
        }}
        title="Iframe Impression Livret"
      />

      <style>{BOOKLET_PRINT_STYLES}</style>
    </div>
  );
};

// ── Vue individuelle d'un livret complet (Strictement identique à l'export PDF/Impression) ──
export const SingleStudentBookletView: React.FC<{ booklet: StudentBooklet }> = ({ booklet }) => {
  const gradeDisplay = booklet.grade || 'PEI 4';
  const isDp = isDPGrade(gradeDisplay);
  const programShort = isDp ? 'DP' : 'PEI';
  const bookletSubjectsList = getBookletSubjectsForGrade(gradeDisplay);
  const gradeClean = gradeDisplay.toUpperCase().replace(/\s+/g, '') || 'PEI4';
  const termLabel = normalizeDisplayTerm(booklet.term);
  const schoolYear = booklet.schoolYear || CURRENT_BOOKLET_SCHOOL_YEAR;
  const licenseDigits = extractArabicLicenseDigits(booklet.licenseNumber);
  const pages = useMemo(() => buildBookletPages(booklet), [booklet]);
  const totalInteriorPages = pages.length - 1;
  const summaryStats = useMemo(() => buildSummaryStats(booklet), [booklet]);

  const photoSrc = booklet.photoUrl ? convertGoogleDriveUrl(booklet.photoUrl) : '';

  const renderRunningHead = () => (
    <header className="bk-running-head">
      <div className="bk-running-head-left">
        {booklet.schoolName || DEFAULT_SCHOOL_INFO.name} · Livret {gradeClean}
      </div>
      <div className="bk-running-head-right">
        {booklet.studentName} · {termLabel} · {schoolYear}
      </div>
    </header>
  );

  const renderRunningFoot = (pageNum: number) => (
    <footer className="bk-running-foot">
      <span>
        {booklet.studentName} — Livret Scolaire {programShort} ({gradeDisplay} · {schoolYear})
      </span>
      <span className="bk-page-num">
        Page {pageNum} / {totalInteriorPages}
      </span>
    </footer>
  );

  return (
    <div className="bk-root">
      {pages.map((plan, pageIdx) => {
        if (plan.kind === 'cover') {
          return (
            <div key={`cover-${pageIdx}`} className="bk-sheet bk-cover-sheet">
              <div className="bk-page-inner">
                <div className="bk-cover-frame">
                  {/* 1. Bandeau des 3 logos officiels côte à côte */}
                  <div className="bk-cover-logos-bar">
                    {COVER_PAGE_LOGOS.map((logo, idx) => (
                      <React.Fragment key={logo.id}>
                        {idx > 0 && <div className="bk-logo-sep" />}
                        <div className="bk-logo-slot">
                          <img
                            src={logo.url}
                            alt={logo.alt}
                            referrerPolicy="no-referrer"
                            onError={e => {
                              const img = e.currentTarget;
                              if (!img.dataset.fb) {
                                img.dataset.fb = '1';
                                img.src = logo.fallbackUrl;
                              } else if (img.dataset.fb === '1') {
                                img.dataset.fb = '2';
                                img.src = logo.proxyUrl;
                              }
                            }}
                          />
                        </div>
                      </React.Fragment>
                    ))}
                  </div>

                  {/* 2. En-tête bleu clair : LIVRET SCOLAIRE / Classe / Semestre / رقم الترخيص */}
                  <div className="bk-cover-header-band">
                    <div>
                      <h1 className="bk-cover-title">LIVRET SCOLAIRE</h1>
                      <div className="bk-cover-classe">{gradeDisplay}</div>
                      <div className="bk-cover-term">{termLabel}</div>
                    </div>
                    <div className="bk-cover-license-row">
                      <span>رقم الترخيص</span>
                      <span className="bk-license-pipe-digits">
                        {licenseDigits.map((digit, idx) => (
                          <React.Fragment key={idx}>
                            {idx > 0 && <span className="bk-license-pipe-sep">|</span>}
                            <span>{digit}</span>
                          </React.Fragment>
                        ))}
                      </span>
                    </div>
                  </div>

                  {/* 3. Section Élève (Colonne gauche bleue + Photo à gauche / Infos à droite) */}
                  <div className="bk-cover-row bk-row-student">
                    <div className="bk-cover-sidebar">
                      <span className="bk-cover-sidebar-label">Élève</span>
                    </div>
                    <div className="bk-cover-main">
                      <div className="bk-cover-year-heading">Année scolaire : {schoolYear}</div>
                      <div className="bk-student-box">
                        <div className="bk-student-photo-pane">
                          {photoSrc ? (
                            <img
                              src={photoSrc}
                              alt={booklet.studentName}
                              referrerPolicy="no-referrer"
                              onError={e => {
                                const match = booklet.photoUrl?.match(
                                  /(?:drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=|thumbnail\?id=)|lh3\.googleusercontent\.com\/d\/)([a-zA-Z0-9_-]{20,})/i
                                );
                                if (match && match[1]) {
                                  const fallbackUrl = `https://drive.google.com/thumbnail?id=${match[1]}&sz=w1000`;
                                  if (e.currentTarget.src !== fallbackUrl) {
                                    e.currentTarget.src = fallbackUrl;
                                    return;
                                  }
                                }
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          ) : (
                            <div className="bk-student-photo-placeholder">Photo de l'élève</div>
                          )}
                        </div>
                        <div className="bk-student-info-pane">
                          <div className="bk-student-line">
                            <strong>Nom et Prénom : </strong>
                            <span className="bk-student-line-val">{booklet.studentName}</span>
                          </div>
                          <div className="bk-student-line">
                            <strong>Né(e) le : </strong>
                            <span className="bk-student-line-val">
                              {booklet.birthDate || '....... / ....... / .......'}
                            </span>
                          </div>
                          <div className="bk-student-line">
                            <strong>Classe : </strong>
                            <span className="bk-student-line-val">{gradeDisplay}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 4. Section École (Colonne gauche bleue + Coordonnées à droite) */}
                  <div className="bk-cover-row bk-row-school">
                    <div className="bk-cover-sidebar">
                      <span className="bk-cover-sidebar-label">École</span>
                    </div>
                    <div className="bk-cover-main">
                      <div className="bk-school-list">
                        <div className="bk-school-item">
                          <span className="bk-school-item-label">Nom : </span>
                          <span className="bk-school-item-val">
                            {booklet.schoolName || DEFAULT_SCHOOL_INFO.name}
                          </span>
                        </div>
                        <div className="bk-school-item">
                          <span className="bk-school-item-label">Adresse : </span>
                          <span className="bk-school-item-val">
                            {booklet.schoolAddress || DEFAULT_SCHOOL_INFO.address}
                          </span>
                        </div>
                        <div className="bk-school-item">
                          <span className="bk-school-item-label">Tél : </span>
                          <span className="bk-school-item-val" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {booklet.schoolPhone || DEFAULT_SCHOOL_INFO.phone}
                          </span>
                        </div>
                        <div className="bk-school-item">
                          <span className="bk-school-item-label">Site web : </span>
                          <span className="bk-school-item-val">
                            {booklet.schoolWebsite || DEFAULT_SCHOOL_INFO.website}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        }

        if (plan.kind === 'descriptors') {
          return (
            <div key={`desc-${pageIdx}`} className="bk-sheet">
              <div className="bk-page-inner">
                {renderRunningHead()}
                <div className="bk-page-body">
                  <section>
                    <h2 className="bk-section-title">
                      <span>Échelle d'évaluation officielle {isDp ? 'IB — Programme du Diplôme' : 'du PEI'} (Niveaux IB 1 à 7)</span>
                      <span className="bk-section-sub">Seuils sur 32 points</span>
                    </h2>
                    <table className="bk-table">
                      <colgroup>
                        <col style={{ width: '21mm' }} />
                        <col style={{ width: '22mm' }} />
                        <col style={{ width: '147mm' }} />
                      </colgroup>
                      <thead>
                        <tr className="bk-th-navy" style={{ textAlign: 'center' }}>
                          <th>Niveau IB</th>
                          <th>Limites /32</th>
                          <th style={{ textAlign: 'left', paddingLeft: '3mm' }}>Descripteurs de niveaux</th>
                        </tr>
                      </thead>
                      <tbody>
                        {IB_GRADE_DESCRIPTORS.map((row, idx) => (
                          <tr key={row.grade} className={idx % 2 === 1 ? 'bk-zebra' : ''}>
                            <td className="bk-cell-highlight" style={{ fontSize: '11.5pt' }}>
                              {row.grade}
                            </td>
                            <td className="bk-cell-grade">{row.boundary}</td>
                            <td style={{ textAlign: 'justify', lineHeight: 1.42, padding: '2mm 3mm', color: '#1e293b' }}>
                              {row.descriptor}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>

                  <section>
                    <h2 className="bk-section-title">
                      <span>Les approches de l’apprentissage (ATL)</span>
                      <span className="bk-section-sub">Échelle de maîtrise</span>
                    </h2>
                    <table className="bk-table">
                      <colgroup>
                        <col style={{ width: '16mm' }} />
                        <col style={{ width: '44mm' }} />
                        <col style={{ width: '130mm' }} />
                      </colgroup>
                      <thead>
                        <tr className="bk-th-navy" style={{ textAlign: 'center' }}>
                          <th>Code</th>
                          <th style={{ textAlign: 'left', paddingLeft: '3mm' }}>Niveau</th>
                          <th style={{ textAlign: 'left', paddingLeft: '3mm' }}>Signification</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ATL_DESCRIPTORS.map((atl, idx) => (
                          <tr key={atl.code} className={idx % 2 === 1 ? 'bk-zebra' : ''}>
                            <td className="bk-cell-highlight" style={{ fontSize: '10pt' }}>
                              {atl.code}
                            </td>
                            <td style={{ fontWeight: 700, color: '#0b2a4a', paddingLeft: '3mm' }}>{atl.label}</td>
                            <td style={{ lineHeight: 1.42, color: '#334155', paddingLeft: '3mm' }}>{atl.description}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                </div>
                {renderRunningFoot(plan.pageNumber)}
              </div>
            </div>
          );
        }

        if (plan.kind === 'atl_and_subjects') {
          return (
            <div key={`subpage-${pageIdx}`} className="bk-sheet">
              <div className="bk-page-inner">
                {renderRunningHead()}
                <div className="bk-page-body">
                  {plan.includeAtlMatrix && (
                    <section>
                      <h2 className="bk-section-title">
                        <span>Critères Initiaux — Compétences Approches de l'Apprentissage (ATL)</span>
                        <span className="bk-section-sub">
                          E : Excellent · A : Acquis · PA : Partiellement acquis · I : Insuffisant
                        </span>
                      </h2>
                      <table className="bk-table">
                        <colgroup>
                          <col style={{ width: '75mm' }} />
                          <col style={{ width: '23mm' }} />
                          <col style={{ width: '23mm' }} />
                          <col style={{ width: '23mm' }} />
                          <col style={{ width: '23mm' }} />
                          <col style={{ width: '23mm' }} />
                        </colgroup>
                        <thead>
                          <tr className="bk-th-navy" style={{ textAlign: 'center', fontSize: '8.2pt' }}>
                            <th style={{ textAlign: 'left', paddingLeft: '3mm' }}>Groupes de matières</th>
                            <th>Communication</th>
                            <th>Collaboration</th>
                            <th>Autogestion</th>
                            <th>Recherche</th>
                            <th>Réflexion</th>
                          </tr>
                        </thead>
                        <tbody>
                          {bookletSubjectsList.map((sub, idx) => {
                            const ratings = booklet.atlBySubject?.[sub] || {
                              communication: 'A',
                              collaboration: 'A',
                              autogestion: 'A',
                              recherche: 'A',
                              reflexion: 'A',
                            };
                            return (
                              <tr key={sub} className={idx % 2 === 1 ? 'bk-zebra' : ''} style={{ textAlign: 'center' }}>
                                <td style={{ textAlign: 'left', paddingLeft: '3mm', fontWeight: 600, color: '#0f172a' }}>
                                  {sub}
                                </td>
                                <td style={{ fontWeight: 700, color: '#0b2a4a' }}>{ratings.communication || 'A'}</td>
                                <td style={{ fontWeight: 700, color: '#0b2a4a' }}>{ratings.collaboration || 'A'}</td>
                                <td style={{ fontWeight: 700, color: '#0b2a4a' }}>{ratings.autogestion || 'A'}</td>
                                <td style={{ fontWeight: 700, color: '#0b2a4a' }}>{ratings.recherche || 'A'}</td>
                                <td style={{ fontWeight: 700, color: '#0b2a4a' }}>{ratings.reflexion || 'A'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </section>
                  )}

                  {plan.subjects.map(subEntry => (
                    <SubjectEvaluationBlock
                      key={subEntry.name}
                      subjectName={subEntry.name}
                      report={booklet.subjects?.[subEntry.name]}
                      isRtl={subEntry.isRtl}
                      isEnglish={subEntry.isEnglish}
                    />
                  ))}
                </div>
                {renderRunningFoot(plan.pageNumber)}
              </div>
            </div>
          );
        }

        return (
          <div key={`final-${pageIdx}`} className="bk-sheet">
            <div className="bk-page-inner">
              {renderRunningHead()}
              <div className="bk-page-body">
                {plan.includeSummary && (
                  <section>
                    <h2 className="bk-section-title">
                      <span>Synthèse générale des résultats — {termLabel}</span>
                      <span className="bk-section-sub">
                        Moyenne IB : {summaryStats.avgGrade} / 7 ({summaryStats.gradedCount}/{summaryStats.rows.length} matières)
                      </span>
                    </h2>
                    <table className="bk-table">
                      <colgroup>
                        <col style={{ width: '78mm' }} />
                        <col style={{ width: '56mm' }} />
                        <col style={{ width: '28mm' }} />
                        <col style={{ width: '28mm' }} />
                      </colgroup>
                      <thead>
                        <tr className="bk-th-navy" style={{ textAlign: 'center', fontSize: '8.3pt' }}>
                          <th style={{ textAlign: 'left', paddingLeft: '3mm' }}>Discipline</th>
                          <th style={{ textAlign: 'left', paddingLeft: '3mm' }}>Enseignant(e)</th>
                          <th>Seuil /32</th>
                          <th>Note finale /8</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summaryStats.rows.map((r, idx) => (
                          <tr key={r.subject} className={idx % 2 === 1 ? 'bk-zebra' : ''}>
                            <td style={{ fontWeight: 600, color: '#0f172a', paddingLeft: '3mm' }}>{r.subject}</td>
                            <td style={{ color: '#334155', paddingLeft: '3mm' }}>{r.teacher}</td>
                            <td style={{ textAlign: 'center', fontWeight: 700, color: '#0b2a4a' }}>{r.seuil}</td>
                            <td className="bk-cell-highlight">{r.noteFinale}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                )}

                {plan.includeSignatures && (
                  <>
                    <section className="bk-sign-card">
                      <div className="bk-sign-head">Signatures, Visa et Commentaires</div>
                      <div className="bk-sign-grid">
                        <div className="bk-sign-col-title">La Direction de l'Établissement</div>
                        <div className="bk-sign-col-title">Les Parents / Responsable Légal</div>
                      </div>
                      <div className="bk-sign-grid">
                        <div className="bk-sign-col">
                          <div>
                            <p
                              style={{
                                fontSize: '8.2pt',
                                fontWeight: 700,
                                color: '#475569',
                                margin: '0 0 2mm 0',
                                textTransform: 'uppercase',
                                letterSpacing: '0.4px',
                              }}
                            >
                              Appréciation et visa de la direction :
                            </p>
                            <div className="bk-sign-comment">
                              {booklet.directorComment ? (
                                booklet.directorComment
                              ) : (
                                <span style={{ fontStyle: 'italic', color: '#94a3b8' }}>
                                  Espace réservé aux observations de la direction.
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="bk-sign-stamp">
                            <span>Date : ____ / ____ / 20____</span>
                            <span style={{ fontWeight: 600, color: '#0b2a4a' }}>Cachet et signature</span>
                          </div>
                        </div>

                        <div className="bk-sign-col">
                          <div>
                            <p
                              style={{
                                fontSize: '8.2pt',
                                fontWeight: 700,
                                color: '#475569',
                                margin: '0 0 2mm 0',
                                textTransform: 'uppercase',
                                letterSpacing: '0.4px',
                              }}
                            >
                              Observations des parents :
                            </p>
                            <div className="bk-sign-comment">
                              {booklet.parentComment ? (
                                booklet.parentComment
                              ) : (
                                <span style={{ fontStyle: 'italic', color: '#94a3b8' }}>
                                  Espace réservé aux remarques de la famille.
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="bk-sign-stamp">
                            <span>Date : ____ / ____ / 20____</span>
                            <span style={{ fontWeight: 600, color: '#0b2a4a' }}>Signature des parents</span>
                          </div>
                        </div>
                      </div>
                    </section>

                    <div className="bk-attestation">
                      Ce livret scolaire officiel atteste les niveaux atteints par l'apprenant dans le cadre du{' '}
                      {isDp
                        ? 'Programme du Diplôme (DP) du Baccalauréat International'
                        : "Programme d'Éducation Intermédiaire (PEI) du Baccalauréat International"}{' '}
                      — {booklet.schoolName || DEFAULT_SCHOOL_INFO.name}.
                    </div>
                  </>
                )}
              </div>
              {renderRunningFoot(plan.pageNumber)}
            </div>
          </div>
        );
      })}
    </div>
  );
};

// ── Sous-composant : Bloc indivisible d'une matière (Tableau + Observations) ──
const SubjectEvaluationBlock: React.FC<{
  subjectName: string;
  report?: StudentSubjectReport;
  isRtl?: boolean;
  isEnglish?: boolean;
}> = ({ subjectName, report, isRtl = false, isEnglish = false }) => {
  const m = resolveSubjectMetrics(subjectName, report);

  const critRows: Array<{ letter: 'A' | 'B' | 'C' | 'D'; data: typeof m.cA; zebra: boolean }> = [
    { letter: 'A', data: m.cA, zebra: false },
    { letter: 'B', data: m.cB, zebra: true },
    { letter: 'C', data: m.cC, zebra: false },
    { letter: 'D', data: m.cD, zebra: true },
  ];

  if (isRtl) {
    return (
      <section className="bk-subject-block bk-ar-block" dir="rtl">
        <div className="bk-subject-bar">
          <span className="bk-subject-name">اكتساب اللغة (اللغة العربية)</span>
          <span className="bk-subject-teacher">
            <span>الأستاذ :</span>
            {m.teacher ? <span>{m.teacher}</span> : <span className="bk-ar-teacher-line" />}
          </span>
        </div>

        <table className="bk-ar-table" dir="rtl">
          <colgroup>
            <col style={{ width: '14mm' }} />
            <col style={{ width: '46mm' }} />
            <col style={{ width: '26mm' }} />
            <col style={{ width: '26mm' }} />
            <col style={{ width: '28mm' }} />
            <col style={{ width: '25mm' }} />
            <col style={{ width: '25mm' }} />
          </colgroup>
          <thead>
            <tr>
              <th>المعيار</th>
              <th>
                معايير التقييم
                <br />— الأهداف المحددة لـ IB
              </th>
              <th>
                الفصل الدراسي
                <br />
                الأول
                <br />/ 8
              </th>
              <th>
                الفصل الدراسي
                <br />
                الثاني
                <br />/ 8
              </th>
              <th>
                المستوى النهائي
                <br />/ 8
              </th>
              <th>
                حدّ الإسناد
                <br />/ 32
              </th>
              <th>
                الدرجة النهائية
                <br />/ 8
              </th>
            </tr>
          </thead>
          <tbody>
            {critRows.map((row, idx) => (
              <tr key={row.letter}>
                <td className="bk-ar-letter">{row.letter}</td>
                <td className="bk-ar-crit-name">{row.data.name}</td>
                <td>{row.data.t1}</td>
                <td>{row.data.t2}</td>
                <td>{row.data.final}</td>
                {idx === 0 && (
                  <>
                    <td rowSpan={4} className="bk-ar-total">
                      {m.seuil}
                    </td>
                    <td rowSpan={4} className="bk-ar-final">
                      {m.noteFinale}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>

        <div className="bk-ar-obs-wrap">
          <div className="bk-ar-obs-head">الملاحظات التربوية</div>
          {m.observations ? (
            <div className="bk-ar-obs-body">{m.observations}</div>
          ) : (
            <div className="bk-ar-obs-body bk-ar-obs-empty-wrap">لا توجد ملاحظات مسجلة لهذه المادة</div>
          )}
        </div>
      </section>
    );
  }

  const displayTitle = isEnglish ? 'Language Acquisition (English)' : subjectName;
  const teacherLabel = isEnglish
    ? `Teacher : ${m.teacher || '—'}`
    : `Enseignant(e) : ${m.teacher || '—'}`;
  const criteriaHeading = isEnglish ? 'Assessment Criteria' : "Critères d'évaluation";
  const objectivesHeading = isEnglish ? 'IB Specific Objectives' : 'Objectifs spécifiques IB';
  const descriptorsHeading = isEnglish ? 'Descriptors /8' : 'Descripteurs /8';
  const finalLevelHeading = isEnglish ? 'Final Level /8' : 'Niveau final /8';
  const boundaryHeading = isEnglish ? 'Grade Boundary /32' : 'Seuil d’attribution /32';
  const finalGradeHeading = isEnglish ? 'Final Grade /8' : 'Note finale /8';
  const obsHeading = isEnglish ? 'Pedagogical Observations' : 'Observations pédagogiques';
  const obsEmptyText = isEnglish
    ? 'No observations recorded for this subject.'
    : 'Aucune observation enregistrée pour cette matière.';

  return (
    <section className="bk-subject-block">
      <div className="bk-subject-bar">
        <span className="bk-subject-name">{displayTitle}</span>
        <span className="bk-subject-teacher">{teacherLabel}</span>
      </div>

      <table className="bk-subject-table">
        <colgroup>
          <col style={{ width: '7mm' }} />
          <col style={{ width: '76mm' }} />
          <col style={{ width: '17mm' }} />
          <col style={{ width: '17mm' }} />
          <col style={{ width: '21mm' }} />
          <col style={{ width: '26mm' }} />
          <col style={{ width: '26mm' }} />
        </colgroup>
        <thead>
          <tr className="bk-th-soft">
            <th colSpan={2} style={{ textAlign: 'left', padding: '1.5mm 2.5mm' }}>
              {criteriaHeading}
            </th>
            <th colSpan={2} style={{ padding: '1.3mm 1mm' }}>
              {descriptorsHeading}
            </th>
            <th rowSpan={2} style={{ fontSize: '7.6pt', lineHeight: 1.15 }}>
              {finalLevelHeading}
            </th>
            <th rowSpan={2} style={{ fontSize: '7.6pt', lineHeight: 1.15 }}>
              {boundaryHeading}
            </th>
            <th rowSpan={2} style={{ fontSize: '7.6pt', lineHeight: 1.15 }}>
              {finalGradeHeading}
            </th>
          </tr>
          <tr className="bk-th-soft" style={{ fontSize: '7.5pt', fontWeight: 600 }}>
            <th
              colSpan={2}
              style={{
                textAlign: 'left',
                padding: '1mm 2.5mm',
                fontWeight: 500,
                color: '#475569',
              }}
            >
              {objectivesHeading}
            </th>
            <th style={{ padding: '1mm' }}>Sem. 1</th>
            <th style={{ padding: '1mm' }}>Sem. 2</th>
          </tr>
        </thead>
        <tbody>
          {critRows.map((row, idx) => (
            <tr key={row.letter} className={row.zebra ? 'bk-zebra' : ''}>
              <td className="bk-cell-grade">{row.letter}</td>
              <td
                style={{
                  textAlign: 'left',
                  padding: '1.5mm 2.5mm',
                  fontWeight: 500,
                }}
              >
                {row.data.name}
              </td>
              <td>{row.data.t1}</td>
              <td>{row.data.t2}</td>
              <td style={{ fontWeight: 700, color: '#0b2a4a' }}>{row.data.final}</td>
              {idx === 0 && (
                <>
                  <td
                    rowSpan={4}
                    style={{
                      fontSize: '14pt',
                      fontWeight: 800,
                      color: '#0b2a4a',
                      background: '#f8fafc',
                    }}
                  >
                    {m.seuil}
                  </td>
                  <td rowSpan={4} className="bk-cell-highlight" style={{ fontSize: '16pt' }}>
                    {m.noteFinale}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="bk-obs-wrap">
        <div className="bk-obs-head">{obsHeading}</div>
        <div className="bk-obs-body">
          {m.observations ? (
            m.observations
          ) : (
            <span className="bk-obs-empty">{obsEmptyText}</span>
          )}
        </div>
      </div>
    </section>
  );
};
