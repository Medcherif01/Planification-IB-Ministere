import { AssessmentData, AssessmentExercise, AssessmentSubQuestion, InteractiveExerciseModule, UnitPlan } from '../types';
import {
  stripHtmlTags,
  detectAndAttachEducationalDiagram,
  generateDiagramOrMapWithGeminiAI,
  shouldExerciseHaveVisual,
  sanitizeExerciseVisualsForDisplay,
} from './educationalDiagramService';
import { resolveArtworkOrImage } from './artworkService';
import { getCriteriaSync, isLanguageAcquisitionSubject } from './ibCriteriaService';
import { formatMathAndScienceToHtml } from './mathScientificFormatter';

/**
 * Convertit les tableaux au format Markdown (| entête 1 | entête 2 |) en balises HTML <table> propres.
 */
function convertMarkdownTablesToHtml(text: string): string {
  const lines = text.split('\n');
  const result: string[] = [];
  let tableLines: string[] = [];

  const flushTable = () => {
    if (tableLines.length >= 2) {
      const sepIndex = tableLines.findIndex(l => /^\s*\|?\s*[-:]+[-|\s:]*\|\s*$/.test(l));
      let headerLines: string[] = [];
      let bodyLines: string[] = [];

      if (sepIndex > 0) {
        headerLines = tableLines.slice(0, sepIndex);
        bodyLines = tableLines.slice(sepIndex + 1);
      } else {
        headerLines = [tableLines[0]];
        bodyLines = tableLines.slice(1);
      }

      const parseCells = (row: string) => {
        return row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map(c => c.trim());
      };

      let tableHtml = '<div class="table-container my-3 overflow-x-auto"><table class="eval-table w-full border-collapse rounded-xl overflow-hidden shadow-2xs">';
      if (headerLines.length > 0) {
        tableHtml += '<thead class="bg-slate-100 font-bold text-slate-900 border-b border-slate-300">';
        for (const hr of headerLines) {
          const cells = parseCells(hr);
          tableHtml += '<tr>' + cells.map(c => `<th class="p-2.5 border border-slate-300 text-left">${c}</th>`).join('') + '</tr>';
        }
        tableHtml += '</thead>';
      }

      tableHtml += '<tbody class="divide-y divide-slate-200">';
      for (const br of bodyLines) {
        const cells = parseCells(br);
        if (cells.length > 0 && cells.some(c => c.length > 0)) {
          tableHtml += '<tr>' + cells.map(c => `<td class="p-2.5 border border-slate-300 text-slate-800">${c}</td>`).join('') + '</tr>';
        }
      }
      tableHtml += '</tbody></table></div>';
      result.push(tableHtml);
    } else {
      result.push(...tableLines);
    }
    tableLines = [];
  };

  for (const line of lines) {
    if (/^\s*\|.*\|\s*$/.test(line)) {
      tableLines.push(line);
    } else {
      if (tableLines.length > 0) {
        flushTable();
      }
      result.push(line);
    }
  }
  if (tableLines.length > 0) {
    flushTable();
  }

  return result.join('\n');
}

/**
 * Détecte et reconstruit automatiquement les tableaux dont les colonnes ou en-têtes ont été
 * comprimés ou écrasés par d'anciens nettoyages (ex: Screenshot AnnéeTempérature... 197027.5450)
 */
function reconstructSquishedAndRawTables(text: string): string {
  let str = text;

  // 1. Détection du cas spécifique de tableau météo/climat/sciences comprimé (ex: AnnéeTempérature...)
  const squishedClimateHeader = /Ann[eé]e\s*Temp[eé]rature(?:\s*moyenne(?:\s*annuelle)?)?\s*(?:\(°C\))?\s*Pr[eé]cipitations?(?:\s*annuelles?)?\s*(?:\(mm\))?/i;
  if (squishedClimateHeader.test(str)) {
    const lines = str.split('\n');
    const newLines: string[] = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (squishedClimateHeader.test(line)) {
        const rows: { year: string; temp: string; rain: string }[] = [];
        let j = i + 1;
        while (j < lines.length) {
          const rowLine = lines[j].trim();
          const squishedMatch = rowLine.match(/^((?:19|20)\d{2})\s*(\d{1,2}(?:\.\d+)?)\s*(\d{2,4})$/);
          const spacedMatch = rowLine.match(/^((?:19|20)\d{2})[\s\t]+(\d{1,2}(?:\.\d+)?(?:°C)?)[\s\t]+(\d{2,4}(?:mm)?)$/);
          
          if (squishedMatch) {
            rows.push({ year: squishedMatch[1], temp: squishedMatch[2], rain: squishedMatch[3] });
            j++;
          } else if (spacedMatch) {
            rows.push({ year: spacedMatch[1], temp: spacedMatch[2].replace('°C', ''), rain: spacedMatch[3].replace('mm', '') });
            j++;
          } else {
            break;
          }
        }

        if (rows.length >= 2) {
          const tableHtml = `<div class="table-container my-3 overflow-x-auto"><table class="eval-table w-full border-collapse rounded-xl overflow-hidden shadow-2xs border border-slate-300 bg-white text-xs sm:text-sm">
<thead class="bg-gradient-to-r from-slate-100 to-slate-50 font-bold text-slate-900 border-b border-slate-300">
  <tr>
    <th class="p-2.5 border border-slate-300 text-left font-bold text-slate-900 bg-slate-100">Année</th>
    <th class="p-2.5 border border-slate-300 text-left font-bold text-purple-900 bg-purple-50/50">Température moyenne annuelle (°C)</th>
    <th class="p-2.5 border border-slate-300 text-left font-bold text-blue-900 bg-blue-50/50">Précipitations annuelles (mm)</th>
  </tr>
</thead>
<tbody class="divide-y divide-slate-200">
  ${rows.map(r => `<tr class="hover:bg-purple-50/30">
    <td class="p-2.5 border border-slate-300 font-mono font-bold text-slate-900">${r.year}</td>
    <td class="p-2.5 border border-slate-300 font-mono text-purple-900 font-semibold">${r.temp} °C</td>
    <td class="p-2.5 border border-slate-300 font-mono text-blue-900 font-semibold">${r.rain} mm</td>
  </tr>`).join('\n  ')}
</tbody>
</table></div>`;
          newLines.push(tableHtml);
          i = j;
          continue;
        }
      }
      newLines.push(line);
      i++;
    }
    str = newLines.join('\n');
  }

  // 2. Détection des lignes tabulées ou séparées par 2+ espaces consécutifs formant un tableau
  if (!/<table[\s>]/i.test(str)) {
    const rawLines = str.split('\n');
    const processed: string[] = [];
    let tableBuffer: string[][] = [];

    const flushTableBuffer = () => {
      if (tableBuffer.length >= 2) {
        const header = tableBuffer[0];
        const body = tableBuffer.slice(1);
        let tableHtml = '<div class="table-container my-3 overflow-x-auto"><table class="eval-table w-full border-collapse rounded-xl overflow-hidden shadow-2xs border border-slate-300 bg-white text-xs sm:text-sm">';
        tableHtml += '<thead class="bg-slate-100 font-bold text-slate-900 border-b border-slate-300"><tr>';
        for (const col of header) {
          tableHtml += `<th class="p-2.5 border border-slate-300 text-left font-bold text-slate-900">${col}</th>`;
        }
        tableHtml += '</tr></thead><tbody class="divide-y divide-slate-200">';
        for (const row of body) {
          tableHtml += '<tr class="hover:bg-purple-50/30">';
          for (let c = 0; c < header.length; c++) {
            tableHtml += `<td class="p-2.5 border border-slate-300 text-slate-800">${row[c] || ''}</td>`;
          }
          tableHtml += '</tr>';
        }
        tableHtml += '</tbody></table></div>';
        processed.push(tableHtml);
      } else {
        for (const b of tableBuffer) {
          processed.push(b.join('  '));
        }
      }
      tableBuffer = [];
    };

    for (const l of rawLines) {
      const trimmed = l.trim();
      if (!trimmed || trimmed.startsWith('<') || trimmed.startsWith('|')) {
        if (tableBuffer.length > 0) flushTableBuffer();
        processed.push(l);
        continue;
      }
      const cols = trimmed.split(/\t|\s{2,}/).map(s => s.trim()).filter(Boolean);
      if (cols.length >= 2 && cols.length <= 7) {
        if (tableBuffer.length === 0 || tableBuffer[0].length === cols.length) {
          tableBuffer.push(cols);
          continue;
        }
      }
      if (tableBuffer.length > 0) flushTableBuffer();
      processed.push(l);
    }
    if (tableBuffer.length > 0) flushTableBuffer();
    str = processed.join('\n');
  }

  return str;
}

/**
 * Convertit tous les symboles Markdown (**gras**, *italique*, __souligné__, ### titres, `code`)
 * en balises HTML sémantiques propres (<strong>, <em>, <code>) et élimine tout symbole résiduel.
 */
function convertMarkdownInlineToHtml(text: string): string {
  // Protéger les trous de texte à compléter (___, ____, etc.) contre la conversion Markdown "__gras__"
  const BLANK_SENTINEL = '@@FILLBLANKSLOT@@';
  const protectedText = text.replace(/_{3,}/g, BLANK_SENTINEL);
  return protectedText
    .replace(/```[a-z]*\n?([\s\S]*?)```/gi, '<pre><code>$1</code></pre>')
    .replace(/(?:^|<p>|<br\s*\/?>|\n)\s*#{1,6}\s+([^<\n]+)/gi, '<p><strong>$1</strong></p>')
    .replace(/\*\*\*([\s\S]+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__([\s\S]+?)__/g, '<strong>$1</strong>')
    .replace(/(^|[\s(>])\*([^*\n]+)\*(?=[\s.,;:!?)<]|$)/g, '$1<em>$2</em>')
    .replace(/(^|\n|<br\s*\/?>|<p>)\s*\*\s+/gi, '$1• ')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*/g, '')
    .replace(/__/g, '')
    .replace(/#{2,6}\s*/g, '')
    .split(BLANK_SENTINEL)
    .join('___');
}

/**
 * Met automatiquement en gras (<strong>) tous les verbes d'action et mots-clés de consigne IB MYP
 * (français et anglais) lorsqu'ils ne sont pas déjà à l'intérieur d'une balise <strong> ou <b>.
 */
function highlightCommandTermsInHtml(html: string): string {
  if (!html) return '';
  const COMMAND_TERMS_PATTERN = new RegExp(
    '(^|[\\s(>«"\\\'•\\-:\\.;!?])(' +
      'En\\s+d[ée]duire|Vrai\\s+ou\\s+Faux|Vrai\\s*\\/\\s*Faux|True\\s+or\\s+False|True\\s*\\/\\s*False|' +
      'Calculer|Calculez|Calcule|D[ée]terminer|D[ée]terminez|D[ée]termine|Justifier|Justifiez|Justifie|' +
      'Expliquer|Expliquez|Explique|Analyser|Analysez|Analyse|Comparer|Comparez|Compare|' +
      'D[ée]crire|D[ée]crivez|D[ée]cris|Identifier|Identifiez|Identifie|D[ée]montrer|D[ée]montrez|D[ée]montre|' +
      'Montrer|Montrez|Montre|R[ée]soudre|R[ée]solvez|R[ée]sous|D[ée]duire|D[ée]duisez|D[ée]duis|' +
      'Interpr[ée]ter|Interpr[ée]tez|Interpr[èe]te|L[ée]gender|L[ée]gendez|L[ée]gende|Classer|Classez|Classe|' +
      'Nommer|Nommez|Nomme|[ÉE]valuer|[ÉE]valuez|[ÉE]value|Discuter|Discutez|Discute|' +
      'Formuler|Formulez|Formule|Tracer|Tracez|Trace|Repr[ée]senter|Repr[ée]sentez|Repr[ée]sente|' +
      'Indiquer|Indiquez|Indique|Citer|Citez|Cite|Synth[ée]tiser|Synth[ée]tisez|Synth[ée]tise|' +
      'Argumenter|Argumentez|Argumente|V[ée]rifier|V[ée]rifiez|V[ée]rifie|Compl[ée]ter|Compl[ée]tez|Compl[èe]te|' +
      'Associer|Associez|Associe|Cocher|Cochez|Coche|Relier|Reliez|Relie|Placer|Placez|Place|' +
      'D[ée]finir|D[ée]finissez|D[ée]finis|R[ée]diger|R[ée]digez|R[ée]dige|Proposer|Proposez|Propose|' +
      'Pr[ée]ciser|Pr[ée]cisez|Pr[ée]cise|Exprimer|Exprimez|Exprime|Construire|Construisez|Construis|' +
      'Simplifier|Simplifiez|Factoriser|Factorisez|D[ée]velopper|D[ée]veloppez|Mesurer|Mesurez|' +
      'Calculate|Determine|Justify|Explain|Analyze|Analyse|Compare|Contrast|Describe|Identify|' +
      'Demonstrate|Solve|Deduce|Interpret|Label|Classify|State|Evaluate|Discuss|Formulate|' +
      'Plot|Sketch|Draw|Outline|Summarize|Summarise|Argue|Verify|Complete|Match|Select|Define' +
    ')(?=[\\s.,;:!?)»"\\\'<]|$)',
    'gi'
  );

  const tokens = html.split(/(<[^>]+>)/g);
  let boldDepth = 0;

  return tokens
    .map(token => {
      if (token.startsWith('<')) {
        if (/^<(?:strong|b|th|code)\b/i.test(token) && !/\/>$/.test(token)) {
          boldDepth++;
        } else if (/^<\/(?:strong|b|th|code)\b/i.test(token)) {
          boldDepth = Math.max(0, boldDepth - 1);
        }
        return token;
      }
      if (boldDepth > 0 || !token.trim()) {
        return token;
      }
      return token.replace(COMMAND_TERMS_PATTERN, '$1<strong>$2</strong>');
    })
    .join('');
}

/**
 * Nettoie, structure et sécurise le format HTML professionnel généré par l'IA ou saisi par l'enseignant.
 * Conserve et valorise les balises sémantiques valides (<p>, <strong>, <b>, <em>, <i>, <ul>, <ol>, <li>, <table>, <thead>, <tbody>, <tr>, <th>, <td>, <br>, <code>, <blockquote>).
 * Convertit systématiquement le Markdown (**gras**, *italique*, ###, tableaux) en HTML propre sans aucun symbole brut,
 * et met automatiquement les mots-clés de consigne (verbes d'action IB) en gras.
 */
export function formatProfessionalHtml(content?: string): string {
  if (!content) return '';
  let str = content.trim();

  // Si c'est du HTML encodé sous forme d'entités (&lt;p&gt;...), le décoder d'abord
  if (str.includes('&lt;') && str.includes('&gt;')) {
    str = str
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/&amp;/gi, '&');
  }

  // Sécurité : supprimer les balises de script ou dangereuses
  str = str
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/on\w+="[^"]*"/gi, '')
    .replace(/on\w+='[^']*'/gi, '');

  // Supprimer les classes polluantes résiduelles du type class="mb-2" pour un HTML propre et sémantique
  str = str
    .replace(/\sclass="[^"]*"/gi, '')
    .replace(/\sstyle="[^"]*"/gi, '');

  // Reconstruire les tableaux compressés ou textuels bruts (Screenshot climat & sciences)
  str = reconstructSquishedAndRawTables(str);

  // Conversion des tableaux markdown éventuels en balises HTML
  if (str.includes('|') && str.includes('\n')) {
    str = convertMarkdownTablesToHtml(str);
  }

  // Protéger les multiplications numériques (ex: 3 * 10^8) avant le passage Markdown italique (*...*)
  str = str.replace(/(\d|\))\s*\*\s*(\d|\()/g, '$1 × $2');

  // Conversion systématique des symboles Markdown (**gras**, *italique*, ###) en balises HTML propres
  str = convertMarkdownInlineToHtml(str);

  // Mise en valeur automatique des intitulés structurants s'ils ne sont pas déjà en gras
  str = str.replace(
    /(^|<p>|<br\s*\/?>|\n)\s*(Mise en situation|Contexte|Consigne|Instructions?|Données|Document(?:\s+\d+)?|Hypothèse|Problématique|Rappel|Affirmation)\s*:/gi,
    '$1<strong>$2 :</strong>'
  );

  // Vérifier si le contenu contient déjà des balises de blocs HTML
  const hasSemanticTags = /<(?:p|ul|ol|li|table|div|blockquote|h[1-6])[\s>]/i.test(str);

  if (!hasSemanticTags) {
    // Si c'est du texte brut, le convertir en paragraphes et listes HTML soignés
    const paragraphs = str.split(/\n\s*\n/).filter(Boolean);
    if (paragraphs.length > 0) {
      str = paragraphs
        .map(p => {
          const lines = p.split('\n').map(l => l.trim()).filter(Boolean);
          if (lines.length === 0) return '';
          if (lines.length > 1 && lines.every(l => l.startsWith('•') || l.startsWith('- ') || l.startsWith('* '))) {
            const listItems = lines.map(l => `<li>${l.replace(/^[•\-*]\s*/, '').trim()}</li>`).join('');
            return `<ul>${listItems}</ul>`;
          }
          return `<p>${lines.join('<br/>')}</p>`;
        })
        .join('');
    } else {
      str = `<p>${str}</p>`;
    }
  }

  // Mettre automatiquement en gras les mots-clés de consigne IB (Calculer, Justifier, Expliquer, Déterminer...)
  str = highlightCommandTermsInHtml(str);

  // Formatage rigoureux des expressions mathématiques et scientifiques (fractions, racines, exposants, indices, chimie)
  // Exécuté APRÈS le nettoyage des attributs class/style pour préserver .math-frac, .math-sqrt, <sup>, <sub>
  str = formatMathAndScienceToHtml(str);

  return str.trim();
}


interface OptimizeEvaluationParams {
  subject: string;
  gradeLevel: string;
  unitTitle: string;
  semester?: string;
  statementOfInquiry?: string;
  keyConcept?: string;
  relatedConcepts?: string[];
  globalContext?: string;
  chapters?: string;
  existingAssessments: AssessmentData[];
  targetCriteria?: string[]; // e.g. ['A', 'B'] or all
  customInstructions?: string;
  insertVisualDiagrams?: boolean;
}

// Nettoyage sécurisé du JSON retourné par Gemini
function cleanJsonText(raw: string): string {
  if (!raw) return '[]';
  let s = raw.trim();
  // Retirer les balises markdown ```json ... ```
  s = s.replace(/^```(?:json)?\s*/i, '');
  s = s.replace(/\s*```$/i, '');
  
  // Extraire le tableau JSON [...] s'il est entouré de texte
  const firstBracket = s.indexOf('[');
  const lastBracket = s.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket !== -1 && lastBracket > firstBracket) {
    return s.substring(firstBracket, lastBracket + 1);
  }
  return s;
}

/**
 * Optimise, restructure et convertit une évaluation critériée existante avec l'IA Gemini :
 * 1. Conserve le fond pédagogique de l'unité et les critères choisis.
 * 2. Élimine impérativement les questions doublons, redondantes ou répétées.
 * 3. Corrige ou supprime les questions illogiques, imprécises ou confuses.
 * 4. Ordonne les questions de façon logique et progressive (du simple au complexe, strand par strand).
 * 5. Formate chaque énoncé en HTML professionnel, clair et aéré (<p>, <strong>, <ul>, <table>, <code>, etc.).
 * 6. Assure une passation en ligne claire, pratique et motivante pour l'élève.
 */
export async function optimizeEvaluationWithAI(params: OptimizeEvaluationParams): Promise<AssessmentData[]> {
  const {
    subject,
    gradeLevel,
    unitTitle,
    statementOfInquiry,
    keyConcept,
    relatedConcepts,
    globalContext,
    chapters,
    existingAssessments,
    targetCriteria,
    customInstructions,
    insertVisualDiagrams = true
  } = params;

  // Filtrer les évaluations ciblées
  const filteredExisting = targetCriteria && targetCriteria.length > 0
    ? existingAssessments.filter(a => targetCriteria.includes(a.criterion))
    : existingAssessments;

  if (filteredExisting.length === 0) {
    return existingAssessments;
  }

  const isEn = isLanguageAcquisitionSubject(subject) || /english|anglais|acquisition/i.test(subject);
  const savedCriteriaConfig = getCriteriaSync(subject, gradeLevel);

  // Préparation du résumé des évaluations existantes à optimiser en injectant les objectifs IB sauvegardés par les enseignants
  const existingSummary = filteredExisting.map(crit => {
    const savedCrit = savedCriteriaConfig?.criteria?.find(c => c.criterion === crit.criterion);
    const officialCriterionName = savedCrit?.criterionName || crit.criterionName || (isEn ? `Criterion ${crit.criterion}` : `Critère ${crit.criterion}`);
    const officialStrands = savedCrit?.strands?.length
      ? [...savedCrit.strands]
      : crit.strands;

    return {
      criterion: crit.criterion,
      criterionName: officialCriterionName,
      maxPoints: crit.maxPoints || 8,
      strands: officialStrands,
      exercises: (crit.exercises || []).map((ex, idx) => ({
        index: idx + 1,
        title: ex.title,
        content: ex.content,
        type: ex.type || 'open',
        strandIndex: ex.strandIndex,
        strandText: ex.strandText,
        options: ex.options,
        correctAnswer: ex.correctAnswer,
        subQuestions: ex.subQuestions?.map(sq => ({
          label: sq.label,
          content: sq.content,
          strandIndex: sq.strandIndex,
          type: sq.type
        }))
      }))
    };
  });

  const systemInstruction = `
Tu es un inspecteur et expert international du Programme d'Éducation Intermédiaire (PEI / MYP) de l'IB.
Ta mission est de RESTRUCTURER, PURIFIER, OPTIMISER et REFORMULER l'évaluation critériée existante pour une unité donnée, en respectant STRICTEMENT les objectifs spécifiques de l'IB enregistrés par l'enseignant.

DIRECTIVES CRITIQUES :
${isEn ? `0. LANGUAGE REQUIREMENT (100% ENGLISH MANDATORY):
   - Because this subject is Language Acquisition (English), EVERY SINGLE WORD of the output (criterionName, strands, rubricRows descriptors, exercise titles like "Task 1: ...", content, instructions, subQuestions, options, and model answers) MUST BE WRITTEN 100% IN ENGLISH. Never use French words like "Tâche", "Critère", "Mise en situation", or "Consigne". Use "Task", "Criterion", "Context", "Instructions".` : ''}
1. SUPPRESSION IMPÉRATIVE DES DOUBLONS ET RÉPÉTITIONS :
   - Analyse minutieusement toutes les questions fournies.
   - Si deux questions évaluent la même compétence ou notion de façon redondante, fusionne-les ou SUPPRIME la moins bonne.
   - AUCUNE répétition de question ou d'énoncé presque identique ne doit subsister.

2. CORRECTION DES QUESTIONS ILLOGIQUES OU IMPRÉCISES :
   - Si une question manque de données nécessaires à sa résolution, ajoute les données claires et cohérentes.
   - Si une question est illogique ou trop vague, réécris-la avec rigueur et clarté.
   - Les consignes doivent être explicites et utiliser des termes directifs IB précis (${isEn ? 'e.g. Identify, Determine, Explain, Justify, Evaluate, Analyze, Compare' : 'ex: Identifier, Déterminer, Calculer, Expliquer, Justifier, Évaluer, Comparer'}).

3. RESPECT STRICT DES OBJECTIFS SPÉCIFIQUES DE L'IB ENREGISTRÉS :
   - Conserve intégralement les intitulés officiels des critères ("criterionName") et les sous-aspects ("strands" i, ii, iii, iv) fournis dans l'entrée.
   - Ordonne les questions de manière fluide et progressive (du niveau 1-2 au niveau 7-8).
   - Chaque question ou sous-question doit être expressément alignée avec un sous-aspect officiel du critère (aspect i, ii, iii, iv).
   - Pour un critère donné, prévois 2 à 4 tâches/exercices majeurs bien construits (ou 1 tâche progressive à 3-4 sous-questions).

4. FORMAT HTML SOIGNÉ ET PROFESSIONNEL AVEC TABLEAUX (<p>, <strong>, <ul>, <table>...) :
   - Rédige chaque énoncé, mise en situation et consigne dans un format HTML propre, moderne et structuré.
   - Utilise judicieusement les balises sémantiques :
     * <p> pour séparer chaque paragraphe de manière aérée.
     * <strong> pour mettre en relief les termes directifs IB et données clés.
     * <ul> et <li> pour les listes de données chiffrées, hypothèses ou consignes par étapes.
     * <table> avec <thead>, <tbody>, <tr>, <th>, <td> pour les tableaux de données, textes supports ou tableaux comparatifs.
   - Le balisage doit être du HTML pur et propre (sans classes polluantes comme class="mb-2", sans styles inline).
   - ÉCRITURE MATHÉMATIQUE ET SCIENTIFIQUE RIGOUREUSE (ZÉRO SYMBOLE LATEX BRUT) : N'écris JAMAIS de délimiteurs bruts $...$, $$...$$, \\(...\\), \\[...\\] ni de commandes brutes comme \\frac, \\times, \\sqrt, ^, _ dans le texte visible. Utilise TOUJOURS une écriture mathématique et scientifique HTML/Unicode propre : <sup>2</sup>, <sup>−3</sup>, <sub>2</sub> (ex: x<sup>2</sup>, 10<sup>−3</sup>, H<sub>2</sub>O, CO<sub>2</sub>, m·s<sup>−2</sup>, ×, ÷, ≤, ≥, ≠, ≈, √, π, Δ, →).

5. COURBES, FIGURES, SCHÉMAS & DIAGRAMMES SUR-MESURE (EXIGENCE STRICTE DE COMPATIBILITÉ) :
   - RÈGLE ESSENTIELLE : Si et seulement si un exercice exploite ou fait référence à un schéma, une figure géométrique ou une courbe, LA FIGURE DOIT ÊTRE ENTIÈREMENT ET STRICTEMENT COMPATIBLE avec le texte de l'exercice.
   - N'invente JAMAIS de figure déconnectée ou contradictoire avec l'énoncé.
   - Si la question se résout sans nécessiter de dessin, laisse "imageUrl" et "imageCaption" VIDES ("").

6. VARIÉTÉ ET PRATICITÉ DES QUESTIONS :
   - Utilise une alternance équilibrée de :
     * Sous-questions progressives 1), 2), 3) ciblant chacune un sous-aspect.
     * Questions à choix multiples (QCM) stimulantes avec 4 propositions bien distinctes (A, B, C, D) et une seule bonne réponse argumentée.
     * Questions vrai/faux (${isEn ? 'True / False' : 'Vrai / Faux'}) avec justification.
     * Questions de rédaction ou résolution méthodique avec espace de réponse structuré.

7. CORRIGÉS DÉTAILLÉS POUR CHAQUE QUESTION :
   - Rédige pour chaque tâche le corrigé type complet ("answer") avec les éléments de réponse attendus et les critères de notation IB.

8. CONSERVATION DE LA MATIÈRE ET DE L'UNITÉ :
   - Conserve scrupuleusement la matière ("${subject}"), le niveau scolaire ("${gradeLevel}") et le thème de l'unité ("${unitTitle}").
   - Langue de rédaction : ${isEn ? '100% English (strictly no French)' : 'Français soigné et irréprochable'}.
`.trim();

  const userPrompt = `
Transforme et optimise l'évaluation critériée existante suivante pour l'unité :
- Matière : ${subject}
- Niveau : ${gradeLevel}
- Titre de l'unité : "${unitTitle}"
- Énoncé de recherche : "${statementOfInquiry || ''}"
- Concept clé : "${keyConcept || ''}"
- Concepts connexes : ${(relatedConcepts || []).join(', ')}
- Contexte mondial : "${globalContext || ''}"
- Chapitres / Notions : "${chapters || ''}"
${customInstructions ? `- Instruction particulière de l'enseignant : "${customInstructions}"` : ''}

Voici l'évaluation existante brute à restructurer, purger des doublons et rédiger en format HTML professionnel (<p>, <strong>, <ul>, <table>...) tout en respectant strictement les objectifs spécifiques IB fournis :
${JSON.stringify(existingSummary, null, 2)}

FORMAT DE SORTIE ATTENDU :
Retourne UNIQUEMENT un tableau JSON valide [ { ... }, { ... } ] où chaque élément est un objet de critère respectant ce schéma strict :
[
  {
    "criterion": "A",
    "criterionName": "${isEn ? 'Listening / Comprehending spoken and visual text' : 'Connaissances et compréhension'}",
    "maxPoints": 8,
    "strands": [
      "${isEn ? 'i. Identify explicit and implicit information (facts, opinions, messages and supporting details)' : 'i. Sélectionner les concepts et techniques appropriés'}",
      "${isEn ? 'ii. Analyze conventions and connections' : 'ii. Appliquer les méthodes pour résoudre des problèmes'}"
    ],
    "rubricRows": [
      { "level": "1-2", "descriptor": "..." },
      { "level": "3-4", "descriptor": "..." },
      { "level": "5-6", "descriptor": "..." },
      { "level": "7-8", "descriptor": "..." }
    ],
    "exercises": [
      {
        "title": "${isEn ? 'Task 1: [Explicit Title]' : 'Tâche 1 : [Titre explicite]'}",
        "content": "${isEn ? '<p><strong>Context:</strong> [Structured context]</p><p><strong>Instructions:</strong> [Clear instruction with IB command terms]</p>' : '<p><strong>Mise en situation :</strong> [Contexte concret structuré]</p><p><strong>Consigne :</strong> [Consigne claire avec termes directifs IB]</p>'}",
        "criterionReference": "${isEn ? 'Criterion A: i.' : 'Critère A : i.'}",
        "strandIndex": "i",
        "strandText": "...",
        "type": "open",
        "answer": "<p>[${isEn ? 'Detailed model answer and marking scheme' : 'Corrigé type détaillé pour le professeur avec étapes et justification'}]</p>",
        "imageUrl": "",
        "imageCaption": "",
        "subQuestions": [
          {
            "id": "sub_1",
            "label": "1)",
            "content": "<p><strong>${isEn ? 'Identify' : 'Calculer'}</strong> ...</p>",
            "strandIndex": "i",
            "strandText": "...",
            "type": "open"
          }
        ]
      }
    ]
  }
]
`.trim();

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120_000); // 2 minutes max

    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: userPrompt,
        systemInstruction,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.5,
        },
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `Erreur serveur (${res.status})`);
    }

    const data = await res.json();
    const rawText = data?.text || '';
    const cleaned = cleanJsonText(rawText);
    const parsed = JSON.parse(cleaned);

    if (Array.isArray(parsed) && parsed.length > 0) {
      // Nettoyage et formatage HTML professionnel soigné, respect strict des objectifs IB sauvegardés
      const validated: AssessmentData[] = parsed.map((item: any, idx: number) => {
        const original = filteredExisting.find(o => o.criterion === item.criterion) || filteredExisting[idx];
        const critCode = (item.criterion || original?.criterion || 'A') as 'A' | 'B' | 'C' | 'D';
        const savedCrit = savedCriteriaConfig?.criteria?.find(c => c.criterion === critCode);

        const officialCriterionName = savedCrit?.criterionName
          || item.criterionName
          || original?.criterionName
          || (isEn ? `Criterion ${critCode}` : `Critère ${critCode}`);

        const officialStrands = savedCrit?.strands?.length
          ? [...savedCrit.strands]
          : (Array.isArray(item.strands) && item.strands.length > 0 ? item.strands : original?.strands || []);

        const officialRubricRows = Array.isArray(item.rubricRows) && item.rubricRows.length > 0
          ? item.rubricRows
          : (original?.rubricRows && original.rubricRows.length > 0
              ? original.rubricRows
              : [
                  { level: '0', descriptor: isEn ? 'The student does not reach a standard described by any of the descriptors below.' : "L'élève n'atteint aucun des niveaux décrits ci-dessous." },
                  { level: '1-2', descriptor: officialStrands.map(s => `${s} (${isEn ? 'limited level' : 'niveau limité'})`).join(' ; ') },
                  { level: '3-4', descriptor: officialStrands.map(s => `${s} (${isEn ? 'adequate level' : 'niveau satisfaisant'})`).join(' ; ') },
                  { level: '5-6', descriptor: officialStrands.map(s => `${s} (${isEn ? 'substantial level' : 'niveau substantiel'})`).join(' ; ') },
                  { level: '7-8', descriptor: officialStrands.map(s => `${s} (${isEn ? 'excellent level' : 'niveau excellent'})`).join(' ; ') },
                ]);

        return {
          criterion: critCode,
          criterionName: stripHtmlTags(officialCriterionName),
          maxPoints: typeof item.maxPoints === 'number' ? item.maxPoints : 8,
          strands: officialStrands.map((s: string) => stripHtmlTags(s)),
          rubricRows: officialRubricRows.map((r: any) => ({
            level: stripHtmlTags(String(r.level || '')),
            descriptor: stripHtmlTags(String(r.descriptor || '')),
          })),
          exercises: (Array.isArray(item.exercises) && item.exercises.length > 0 ? item.exercises : original?.exercises || []).map((ex: any, eIdx: number) => {
            const rawTitle = stripHtmlTags(ex.title) || (isEn ? `Task ${eIdx + 1}` : `Tâche ${eIdx + 1}`);
            const cleanTitle = isEn ? rawTitle.replace(/^Tâche\s+/i, 'Task ').replace(/^Exercice\s+/i, 'Task ') : rawTitle;
            const cleanContent = formatProfessionalHtml(ex.content) || `<p>${cleanTitle}</p>`;
            const cleanAnswer = ex.answer ? formatProfessionalHtml(ex.answer) : undefined;
            const subQuestionsText = Array.isArray(ex.subQuestions)
              ? ex.subQuestions.map((sq: any) => stripHtmlTags(sq.content || '')).join(' ')
              : '';

            const sanitizedVisual = insertVisualDiagrams
              ? sanitizeExerciseVisualsForDisplay({
                  subject,
                  unitTitle,
                  exerciseTitle: cleanTitle,
                  exerciseContent: cleanContent,
                  subQuestionsText,
                  imageUrl: ex.imageUrl,
                  imageCaption: ex.imageCaption,
                })
              : { imageUrl: undefined, imageCaption: undefined };

            const sIdx = ex.strandIndex || 'i';
            const matchedSavedStrand = savedCrit?.strands?.find(s => s.toLowerCase().startsWith(`${sIdx.toLowerCase()}.`));
            const officialStrandText = stripHtmlTags(matchedSavedStrand?.replace(/^[ivx]+[\.\)]\s*/i, '') || ex.strandText || '');

            return {
              title: cleanTitle,
              content: cleanContent,
              imageUrl: sanitizedVisual.imageUrl,
              imageCaption: sanitizedVisual.imageCaption,
              criterionReference: ex.criterionReference
                ? (isEn ? stripHtmlTags(String(ex.criterionReference)).replace(/^Critère/i, 'Criterion') : stripHtmlTags(String(ex.criterionReference)))
                : (isEn ? `Criterion ${critCode}: ${sIdx}.` : `Critère ${critCode} : ${sIdx}.`),
              strandIndex: sIdx,
              strandText: officialStrandText,
              type: ex.type || 'open',
              options: Array.isArray(ex.options) ? ex.options.map((o: any) => stripHtmlTags(String(o))) : undefined,
              correctAnswer: ex.correctAnswer ? stripHtmlTags(String(ex.correctAnswer)) : undefined,
              answer: cleanAnswer,
              subQuestions: Array.isArray(ex.subQuestions) && ex.subQuestions.length > 0
                ? ex.subQuestions.map((sq: any, sqIdx: number) => {
                    const sqStrand = sq.strandIndex || 'i';
                    const matchedSqStrand = savedCrit?.strands?.find(s => s.toLowerCase().startsWith(`${sqStrand.toLowerCase()}.`));
                    return {
                      id: sq.id || `sub_${sqIdx + 1}`,
                      label: stripHtmlTags(sq.label) || `${sqIdx + 1})`,
                      content: formatProfessionalHtml(sq.content) || '',
                      strandIndex: sqStrand,
                      strandText: stripHtmlTags(matchedSqStrand?.replace(/^[ivx]+[\.\)]\s*/i, '') || sq.strandText || ''),
                      type: sq.type || 'open',
                      options: Array.isArray(sq.options) ? sq.options.map((o: any) => stripHtmlTags(String(o))) : undefined,
                      correctAnswer: sq.correctAnswer ? stripHtmlTags(String(sq.correctAnswer)) : undefined,
                    };
                  })
                : undefined,
            };
          }),
        };
      });

      // Enrichissement visuel : générer UNIQUEMENT pour les exercices qui requièrent une courbe, figure, diagramme, schéma à légender ou œuvre d'art
      if (insertVisualDiagrams) {
        const nanoTargets: Array<{ cIdx: number; eIdx: number }> = [];
        validated.forEach((crit, cIdx) => {
          crit.exercises.forEach((ex, eIdx) => {
            const subText = Array.isArray(ex.subQuestions)
              ? ex.subQuestions.map(sq => sq.content || '').join(' ')
              : '';
            const hasPedagogicalVisual = Boolean(ex.imageUrl && ex.imageUrl.startsWith('data:image/'));
            if (!hasPedagogicalVisual && shouldExerciseHaveVisual(subject, ex.title, `${ex.content} ${subText}`)) {
              nanoTargets.push({ cIdx, eIdx });
            }
          });
        });

        const selectedTargets = nanoTargets.slice(0, 6);
        await Promise.all(
          selectedTargets.map(async ({ cIdx, eIdx }) => {
            const ex = validated[cIdx].exercises[eIdx];
            try {
              const generated = await generateDiagramOrMapWithGeminiAI({
                subject,
                gradeLevel,
                unitTitle,
                exerciseTitle: ex.title,
                exerciseContent: ex.content,
                visualStyle: 'auto',
              });
              if (generated?.imageUrl) {
                validated[cIdx].exercises[eIdx].imageUrl = generated.imageUrl;
                validated[cIdx].exercises[eIdx].imageCaption = generated.imageCaption;
              }
            } catch {
              // Conserver le schéma existant en cas d'erreur
            }
          })
        );
      }

      return autoEnrichAssessmentsWithLabelsAndTrueFalse(validated, subject, unitTitle);
    }
    return sanitizeAndFormatLocalAssessments(filteredExisting, subject, unitTitle, gradeLevel);
  } catch (error) {
    console.warn('optimizeEvaluationWithAI: Erreur lors de l\'appel API, utilisation du repli structuré local:', error);
    return sanitizeAndFormatLocalAssessments(filteredExisting, subject, unitTitle, gradeLevel);
  }
}

function isTrueFalseQuestionText(text: string): boolean {
  const plain = stripHtmlTags(text || '');
  return /\b(vrai\s+ou\s+faux|vrai\s*\/\s*faux|true\s+or\s+false|true\s*\/\s*false|affirmation\s+(?:suivante\s+)?est\s+vraie\s+ou\s+fausse|indiquer\s+si\s+l'affirmation|r[ée]pondre\s+par\s+vrai\s+ou\s+faux)\b/i.test(plain);
}

function needsDragLabelsActivity(text: string): boolean {
  const plain = stripHtmlTags(text || '');
  return /\b(l[ée]gender|l[ée]gendez|[ée]tiquette|[ée]tiquettes|associer|associez|relier|reliez|replacer\s+les\s+(?:termes|[ée]tiquettes)|compl[ée]ter\s+le\s+sch[ée]ma|placer\s+sur\s+(?:la\s+figure|le\s+sch[ée]ma)|label\s+the|match\s+the|drag\s+and\s+drop|place\s+the\s+labels)\b/i.test(plain);
}

/**
 * Construit un module d'étiquettes interactives (drag_labels) contextualisé à l'exercice, la matière et l'unité.
 */
export function buildContextualDragLabelsModule(
  ex: AssessmentExercise,
  subject: string = '',
  unitTitle: string = ''
): InteractiveExerciseModule {
  const isEn = isLanguageAcquisitionSubject(subject) || /english|anglais|acquisition/i.test(subject);
  const s = (subject || '').toLowerCase();
  const fullText = stripHtmlTags(`${ex.title || ''} ${ex.content || ''} ${ex.answer || ''} ${unitTitle || ''}`);

  // Extraire les termes en gras de l'énoncé ou du corrigé s'ils existent
  const boldMatches = Array.from(
    `${ex.content || ''} ${ex.answer || ''}`.matchAll(/<(?:strong|b)>([^<]{3,38})<\/(?:strong|b)>/gi)
  )
    .map(m => stripHtmlTags(m[1]).replace(/[:.;!?]+$/, '').trim())
    .filter(
      w =>
        w.length >= 3 &&
        w.length <= 36 &&
        !/^(mise en situation|contexte|consigne|instructions?|données|document|rappel|affirmation|calculer|déterminer|justifier|expliquer|identifier|analyser|comparer|décrire|vrai ou faux|true or false)$/i.test(w)
    );

  const uniqueTerms = Array.from(new Set(boldMatches)).slice(0, 4);

  if (uniqueTerms.length >= 3) {
    return {
      type: 'drag_labels',
      title: isEn ? 'Interactive Concept & Label Matching' : 'Étiquettes des notions clés à associer',
      instructions: isEn
        ? 'Click or drag each key term label to its corresponding analytical step or definition below.'
        : 'Glissez-déposez chaque étiquette (ou cliquez sur une étiquette puis sur l\'emplacement correspondant) pour structurer votre réponse.',
      labels: uniqueTerms,
      dropZones: uniqueTerms.slice(0, 3).map((term, idx) => ({
        id: `zone_${idx + 1}`,
        prompt: isEn
          ? `${idx + 1}. Key element #${idx + 1} identified in this task`
          : `${idx + 1}. Notion ou étape clé n°${idx + 1} mobilisée dans l'exercice`,
        correctLabel: term,
      })),
    };
  }

  if (s.includes('math')) {
    const isGeo = /triangle|cercle|angle|vecteur|droite|segment|pythagore|thal[èe]s|figure/i.test(fullText);
    const labels = isGeo
      ? ['Hypoténuse / Segment principal', 'Relation géométrique (Théorème)', 'Calcul de la longueur / angle', 'Conclusion avec unité']
      : ['Données & Inconnue (x)', 'Formule / Équation mathématique', 'Développement & Calcul', 'Résultat final vérifié'];
    return {
      type: 'drag_labels',
      title: 'Étiquettes méthodologiques & Repères à associer',
      instructions: 'Associez chaque étiquette à l\'étape correspondante de la résolution mathématique :',
      labels,
      dropZones: [
        { id: 'zone_1', prompt: '1. Identification des données de départ sur la figure / l\'énoncé', correctLabel: labels[0] },
        { id: 'zone_2', prompt: '2. Propriété, théorème ou modèle algébrique appliqué', correctLabel: labels[1] },
        { id: 'zone_3', prompt: '3. Validation et interprétation du résultat final', correctLabel: labels[3] },
      ],
    };
  }

  if (s.includes('science') || s.includes('physique') || s.includes('chimie') || s.includes('biologie') || s.includes('svt')) {
    const labels = ['Variable indépendante (Cause)', 'Variable dépendante (Effet mesuré)', 'Hypothèse scientifique testable', 'Interprétation & Conclusion'];
    return {
      type: 'drag_labels',
      title: 'Étiquettes scientifiques à placer et associer',
      instructions: 'Glissez ou cliquez sur chaque étiquette scientifique pour l\'associer au bon repère de l\'étude :',
      labels,
      dropZones: [
        { id: 'zone_1', prompt: '1. Facteur modifié ou contrôlé lors de l\'observation / expérience', correctLabel: labels[0] },
        { id: 'zone_2', prompt: '2. Grandeur mesurée ou phénomène observé sur le graphique / document', correctLabel: labels[1] },
        { id: 'zone_3', prompt: '3. Validation expérimentale et conclusion scientifique', correctLabel: labels[3] },
      ],
    };
  }

  if (s.includes('individu') || s.includes('soci') || s.includes('histoire') || s.includes('géo') || s.includes('éco')) {
    const labels = ['Facteur historique / spatial', 'Acteurs & Enjeux économiques/sociaux', 'Conséquence à court et long terme', 'Synthèse argumentée'];
    return {
      type: 'drag_labels',
      title: 'Étiquettes d\'analyse documentaire (Individus et Sociétés)',
      instructions: 'Associez chaque étiquette au repère d\'analyse correspondant :',
      labels,
      dropZones: [
        { id: 'zone_1', prompt: '1. Origine ou contexte spatiotemporel du document étudié', correctLabel: labels[0] },
        { id: 'zone_2', prompt: '2. Dynamique principale et acteurs impliqués', correctLabel: labels[1] },
        { id: 'zone_3', prompt: '3. Impact global et mise en perspective', correctLabel: labels[2] },
      ],
    };
  }

  const labels = isEn
    ? ['Main Concept / Thesis', 'Supporting Evidence from Text', 'Critical Analysis & Structure', 'justified Conclusion']
    : ['Idée directrice / Concept clé', 'Indice ou procédé relevé dans le support', 'Interprétation & Mise en relation', 'Bilan synthétique justifié'];
  return {
    type: 'drag_labels',
    title: isEn ? 'Interactive Labels to Match' : 'Étiquettes de repérage et d\'analyse à associer',
    instructions: isEn
      ? 'Click or drag each label to match it with the corresponding analytical prompt below.'
      : 'Glissez ou cliquez sur chaque étiquette pour la placer face au repère correspondant :',
    labels,
    dropZones: [
      { id: 'zone_1', prompt: isEn ? '1. Primary element identified in the stimulus' : '1. Premier repère identifié dans le support d\'étude', correctLabel: labels[0] },
      { id: 'zone_2', prompt: isEn ? '2. Textual or visual evidence supporting the analysis' : '2. Justification ou indice précis tiré de l\'énoncé', correctLabel: labels[1] },
      { id: 'zone_3', prompt: isEn ? '3. Synthesis and reasoned interpretation' : '3. Interprétation globale et conclusion', correctLabel: labels[3] },
    ],
  };
}

/**
 * Structure automatiquement un exercice :
 * 1. Sépare proprement la mise en situation / le document support (`content`) des sous-questions (`subQuestions` 1), 2), a), b))
 *    afin d'éviter toute répétition des questions dans l'encadré d'énoncé et de bien mettre chaque question et sous-question en place.
 * 2. Détecte automatiquement les questions Vrai/Faux (`true_false`) et les activités d'étiquettes (`drag_labels`).
 */
export function autoStructureExerciseAndInteractiveTypes(
  ex: AssessmentExercise,
  criterionLetter: string,
  strands: string[] = [],
  subject: string = '',
  unitTitle: string = '',
  exIdx: number = 0
): AssessmentExercise {
  const isEn = isLanguageAcquisitionSubject(subject) || /english|anglais|acquisition/i.test(subject);
  const romanNumerals = ['i', 'ii', 'iii', 'iv', 'v'];

  const resolveStrandMeta = (idx: number, explicitRoman?: string, explicitText?: string) => {
    const r = (explicitRoman || romanNumerals[idx % romanNumerals.length] || 'i').toLowerCase();
    const matched = (strands || []).find(
      s => s.toLowerCase().trim().startsWith(`${r}.`) || s.toLowerCase().trim().startsWith(`${r})`)
    );
    const desc = stripHtmlTags(matched ? matched.replace(/^[ivx]+[\.\)]\s*/i, '') : explicitText || '');
    return { strandIndex: r, strandText: desc };
  };

  let rawContent = ex.content || '';
  let subQuestions: AssessmentSubQuestion[] | undefined =
    Array.isArray(ex.subQuestions) && ex.subQuestions.length > 0
      ? ex.subQuestions.map((sq, sqIdx) => {
          const meta = resolveStrandMeta(sqIdx, sq.strandIndex, sq.strandText);
          const formattedSqContent = formatProfessionalHtml(sq.content || '');
          const detectedType = sq.type && sq.type !== 'open'
            ? sq.type
            : isTrueFalseQuestionText(formattedSqContent)
            ? 'true_false'
            : 'open';
          return {
            ...sq,
            id: sq.id || `sub_${sqIdx + 1}`,
            label: stripHtmlTags(sq.label || `${sqIdx + 1})`),
            content: formattedSqContent,
            strandIndex: meta.strandIndex,
            strandText: meta.strandText,
            type: detectedType,
            options: detectedType === 'multiple_choice'
              ? ensureFourQcmOptions(sq.options ? sq.options.map(o => stripHtmlTags(o)) : undefined, undefined, isEn)
              : sq.options
              ? sq.options.map(o => stripHtmlTags(o))
              : undefined,
            legendPrompts: Array.isArray(sq.legendPrompts)
              ? sq.legendPrompts.map(p => stripHtmlTags(p)).filter(Boolean)
              : undefined,
          };
        })
      : undefined;

  // Convertir le HTML en lignes logiques pour détecter des sous-questions intégrées 1), 2), a), b)
  const textWithLineBreaks = rawContent
    .replace(/<\/p>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<\/div>/gi, '\n');
  const rawLines = textWithLineBreaks
    .split('\n')
    .map(l => stripHtmlTags(l).trim())
    .filter(Boolean);

  const subQRegex = /^(?:question\s*\d+\s*[:\.\-\)]|\d+[\)\.]|[a-d][\)\.])\s+(.+)/i;

  const isExplicitNonOpenType =
    ex.type === 'multiple_choice' ||
    ex.type === 'true_false' ||
    ex.type === 'labeling' ||
    ex.type === 'fill_blanks' ||
    ex.type === 'drawing';

  if ((!subQuestions || subQuestions.length === 0) && !isExplicitNonOpenType) {
    // Vérifier si l'énoncé contient au moins 2 sous-questions numérotées/lettrées (ex: 1) ... 2) ... ou a) ... b) ...)
    const matchingLines = rawLines.filter(l => subQRegex.test(l));
    if (matchingLines.length >= 2) {
      const introLines: string[] = [];
      const extracted: { label: string; text: string }[] = [];

      for (const line of rawLines) {
        const m = line.match(/^((?:question\s*\d+\s*[:\.\-\)]|\d+[\)\.]|[a-d][\)\.]))\s+(.+)/i);
        if (m) {
          const cleanLabel = m[1].replace(/\s+/g, ' ').trim();
          extracted.push({
            label: cleanLabel.endsWith(')') || cleanLabel.endsWith('.') || cleanLabel.endsWith(':') ? cleanLabel : `${cleanLabel})`,
            text: m[2].trim(),
          });
        } else if (extracted.length === 0) {
          introLines.push(line);
        } else {
          // Rattaché à la sous-question précédente
          extracted[extracted.length - 1].text += ` ${line}`;
        }
      }

      if (extracted.length >= 2) {
        subQuestions = extracted.map((item, sIdx) => {
          const meta = resolveStrandMeta(sIdx);
          const formattedQ = formatProfessionalHtml(item.text);
          return {
            id: `sub_${sIdx + 1}`,
            label: item.label,
            content: formattedQ,
            strandIndex: meta.strandIndex,
            strandText: meta.strandText,
            type: isTrueFalseQuestionText(formattedQ) ? 'true_false' : 'open',
          };
        });

        rawContent =
          introLines.length > 0
            ? introLines.join('\n\n')
            : isEn
            ? `<p><strong>Instructions:</strong> <strong>Analyze</strong> the context and <strong>answer</strong> each sub-question below methodically.</p>`
            : `<p><strong>Consigne :</strong> <strong>Analyser</strong> les données de l'exercice et <strong>répondre</strong> méthodiquement aux sous-questions ci-dessous.</p>`;
      }
    }
  } else {
    // Si subQuestions existe déjà, nettoyer `rawContent` pour retirer les lignes 1) ... 2) ... dupliquées
    const filteredIntroLines = rawLines.filter(line => !subQRegex.test(line));
    if (filteredIntroLines.length > 0 && filteredIntroLines.length < rawLines.length) {
      rawContent = filteredIntroLines.join('\n\n');
    }
  }

  const formattedContent = formatProfessionalHtml(rawContent);
  const allSubText = (subQuestions || []).map(sq => sq.content).join(' ');
  const combinedText = `${ex.title || ''} ${formattedContent} ${allSubText}`;

  const detectedMainType =
    ex.type && ex.type !== 'open'
      ? ex.type
      : (!subQuestions || subQuestions.length === 0) && isTrueFalseQuestionText(formattedContent)
      ? 'true_false'
      : (!subQuestions || subQuestions.length === 0) && isLabelingExercise({ title: ex.title, content: formattedContent, legendPrompts: ex.legendPrompts })
      ? 'labeling'
      : ex.type || 'open';

  // Ne plus injecter automatiquement de bloc "étiquettes" (drag_labels) non demandé par l'enseignant
  const interactiveModule = ex.interactiveModule;

  const mainStrandMeta = resolveStrandMeta(exIdx, ex.strandIndex, ex.strandText);

  return {
    ...ex,
    content: formattedContent,
    strandIndex: mainStrandMeta.strandIndex,
    strandText: mainStrandMeta.strandText,
    type: detectedMainType,
    options:
      detectedMainType === 'multiple_choice'
        ? ensureFourQcmOptions(ex.options ? ex.options.map(o => stripHtmlTags(o)) : undefined, undefined, isEn)
        : ex.options,
    legendPrompts:
      Array.isArray(ex.legendPrompts) && ex.legendPrompts.length > 0
        ? ex.legendPrompts.map(p => stripHtmlTags(p)).filter(Boolean)
        : detectedMainType === 'labeling'
        ? getNormalizedLegendPrompts({ title: ex.title, content: formattedContent }, isEn)
        : undefined,
    interactiveModule,
    subQuestions,
  };
}

/**
 * Enrichit automatiquement l'évaluation lorsque cela est nécessaire :
 * - Garantit que les exercices qui demandent de légender/associer/classer (ou le 1er exercice de connaissances si aucun n'existe)
 *   disposent d'étiquettes mobiles interactives (`drag_labels`) si pertinent.
 * - Garantit la présence d'au moins une question/sous-question interactive Vrai / Faux (`true_false`) si l'évaluation n'en comporte aucune.
 */
export function autoEnrichAssessmentsWithLabelsAndTrueFalse(
  assessments: AssessmentData[],
  subject: string = '',
  unitTitle: string = ''
): AssessmentData[] {
  if (!Array.isArray(assessments) || assessments.length === 0) return assessments;
  const isEn = isLanguageAcquisitionSubject(subject) || /english|anglais|acquisition/i.test(subject);

  // 1. Structurer chaque exercice individuellement
  const structured = assessments.map(crit => ({
    ...crit,
    exercises: (crit.exercises || []).map((ex, exIdx) =>
      autoStructureExerciseAndInteractiveTypes(ex, crit.criterion, crit.strands || [], subject, unitTitle, exIdx)
    ),
  }));

  // 2. Vérifier si l'évaluation possède déjà une question Vrai/Faux
  let hasAnyTrueFalse = false;

  structured.forEach(crit => {
    (crit.exercises || []).forEach(ex => {
      if (ex.type === 'true_false') hasAnyTrueFalse = true;
      (ex.subQuestions || []).forEach(sq => {
        if (sq.type === 'true_false') hasAnyTrueFalse = true;
      });
    });
  });

  // Note: On n'attache plus automatiquement d'étiquettes mobiles (drag_labels) au début de l'examen.

  // 3. Si aucune question Vrai/Faux n'est présente dans toute l'évaluation, ajouter une sous-question de vérification Vrai/Faux
  if (!hasAnyTrueFalse && structured[0]?.exercises?.length > 0) {
    const firstCrit = structured[0];
    const targetEx = firstCrit.exercises[0];
    if (targetEx) {
      const existingSubs = Array.isArray(targetEx.subQuestions) ? [...targetEx.subQuestions] : [];
      const alreadyHasAutoTf = existingSubs.some(sq => sq.id === 'sub_tf_verif' || sq.type === 'true_false');
      if (!alreadyHasAutoTf) {
        const tfContent = isEn
          ? formatProfessionalHtml(
              `<p><strong>True or False:</strong> Based on the concepts studied in "${unitTitle || targetEx.title || subject}", <strong>identify</strong> whether the main statement/hypothesis presented in this task is true or false, and <strong>justify</strong> your answer in one sentence.</p>`
            )
          : formatProfessionalHtml(
              `<p><strong>Vrai ou Faux :</strong> D'après les notions étudiées dans « ${unitTitle || targetEx.title || subject} », <strong>indiquer</strong> si l'affirmation ou propriété principale mobilisée dans cet exercice est exacte (Vrai) ou erronée (Faux), puis <strong>justifier</strong> brièvement.</p>`
            );

        if (existingSubs.length > 0) {
          existingSubs.push({
            id: 'sub_tf_verif',
            label: `${existingSubs.length + 1})`,
            content: tfContent,
            strandIndex: existingSubs[existingSubs.length - 1]?.strandIndex || 'ii',
            strandText: existingSubs[existingSubs.length - 1]?.strandText || '',
            type: 'true_false',
          });
          targetEx.subQuestions = existingSubs;
        } else if (targetEx.type === 'open') {
          // Transformer l'exercice en 2 sous-questions structurées : 1) Question principale + 2) Vrai/Faux de vérification
          const firstStrand = (firstCrit.strands || [])[0]?.replace(/^[ivx]+[\.\)]\s*/i, '') || '';
          const secondStrand = (firstCrit.strands || [])[1]?.replace(/^[ivx]+[\.\)]\s*/i, '') || firstStrand;
          targetEx.subQuestions = [
            {
              id: 'sub_1',
              label: '1)',
              content: targetEx.content,
              strandIndex: targetEx.strandIndex || 'i',
              strandText: targetEx.strandText || firstStrand,
              type: 'open',
            },
            {
              id: 'sub_tf_verif',
              label: '2)',
              content: tfContent,
              strandIndex: 'ii',
              strandText: secondStrand,
              type: 'true_false',
            },
          ];
          targetEx.content = isEn
            ? formatProfessionalHtml(`<p><strong>Context:</strong> Study the task elements below and <strong>complete</strong> both questions in order.</p>`)
            : formatProfessionalHtml(`<p><strong>Mise en situation :</strong> Prenez connaissance des éléments de l'exercice ci-dessous et <strong>répondez</strong> aux questions dans l'ordre.</p>`);
        }
      }
    }
  }

  return structured;
}

/**
 * Nettoyage et formatage local de sécurité :
 * Élimine les doublons exacts, applique le format HTML soigné sans aucun symbole **,
 * met en gras tous les mots-clés de consigne, structure automatiquement les questions et sous-questions,
 * ajoute automatiquement les questions d'étiquettes et Vrai/Faux si besoin,
 * et ne conserve/génère des visuels QUE pour les exercices de courbe, figure, diagramme, légende ou art.
 */
export function sanitizeAndFormatLocalAssessments(
  assessments: AssessmentData[],
  subject: string = '',
  unitTitle: string = '',
  gradeLevel: string = ''
): AssessmentData[] {
  const isEn = isLanguageAcquisitionSubject(subject) || /english|anglais|acquisition/i.test(subject);
  const savedCriteriaConfig = gradeLevel ? getCriteriaSync(subject, gradeLevel) : null;

  const cleanedCriteria = assessments.map(crit => {
    const savedCrit = savedCriteriaConfig?.criteria?.find(c => c.criterion === crit.criterion);
    const officialCriterionName = stripHtmlTags(savedCrit?.criterionName || crit.criterionName || (isEn ? `Criterion ${crit.criterion}` : `Critère ${crit.criterion}`));
    const officialStrands = (savedCrit?.strands?.length ? [...savedCrit.strands] : crit.strands || []).map(s => stripHtmlTags(s));

    const seenTitles = new Set<string>();
    const seenContents = new Set<string>();
    const uniqueExercises: AssessmentExercise[] = [];

    (crit.exercises || []).forEach((ex, idx) => {
      const cleanContent = formatProfessionalHtml(ex.content);
      const rawTitle = stripHtmlTags(ex.title) || (isEn ? `Task ${idx + 1}` : `Tâche ${idx + 1}`);
      const cleanTitle = isEn ? rawTitle.replace(/^Tâche\s+/i, 'Task ').replace(/^Exercice\s+/i, 'Task ') : rawTitle;
      const simpleContentKey = cleanContent.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 80);
      const simpleTitleKey = cleanTitle.toLowerCase().replace(/[^a-z0-9]/g, '');

      // Détection de doublons stricts
      if (simpleContentKey && seenContents.has(simpleContentKey)) {
        return;
      }
      if (simpleTitleKey && seenTitles.has(simpleTitleKey) && simpleContentKey && seenContents.has(simpleContentKey)) {
        return;
      }

      if (simpleContentKey) seenContents.add(simpleContentKey);
      if (simpleTitleKey) seenTitles.add(simpleTitleKey);

      const subQuestionsText = Array.isArray(ex.subQuestions)
        ? ex.subQuestions.map(sq => stripHtmlTags(sq.content || '')).join(' ')
        : '';

      // Validation stricte du visuel : supprime toute photo décorative et attache la vraie courbe/figure si requis
      const sanitizedVisual = sanitizeExerciseVisualsForDisplay({
        subject,
        unitTitle,
        exerciseTitle: cleanTitle,
        exerciseContent: cleanContent,
        subQuestionsText,
        imageUrl: ex.imageUrl,
        imageCaption: ex.imageCaption,
      });

      const sIdx = ex.strandIndex || 'i';
      const matchedSavedStrand = savedCrit?.strands?.find(s => s.toLowerCase().startsWith(`${sIdx.toLowerCase()}.`));

      uniqueExercises.push({
        ...ex,
        title: cleanTitle,
        content: cleanContent,
        criterionReference: ex.criterionReference
          ? (isEn ? stripHtmlTags(String(ex.criterionReference)).replace(/^Critère/i, 'Criterion') : stripHtmlTags(String(ex.criterionReference)))
          : (isEn ? `Criterion ${crit.criterion}: ${sIdx}.` : `Critère ${crit.criterion} : ${sIdx}.`),
        strandText: stripHtmlTags(matchedSavedStrand?.replace(/^[ivx]+[\.\)]\s*/i, '') || ex.strandText || ''),
        imageUrl: sanitizedVisual.imageUrl,
        imageCaption: sanitizedVisual.imageCaption,
        answer: ex.answer ? formatProfessionalHtml(ex.answer) : undefined,
        options:
          ex.type === 'multiple_choice'
            ? ensureFourQcmOptions(ex.options ? ex.options.map(o => stripHtmlTags(o)) : undefined, undefined, isEn)
            : ex.options
            ? ex.options.map(o => stripHtmlTags(o))
            : undefined,
        legendPrompts: Array.isArray(ex.legendPrompts)
          ? ex.legendPrompts.map(p => stripHtmlTags(p)).filter(Boolean)
          : undefined,
        subQuestions: ex.subQuestions?.map(sq => {
          const sqStrand = sq.strandIndex || 'i';
          const matchedSqStrand = savedCrit?.strands?.find(s => s.toLowerCase().startsWith(`${sqStrand.toLowerCase()}.`));
          return {
            ...sq,
            label: stripHtmlTags(sq.label),
            strandText: stripHtmlTags(matchedSqStrand?.replace(/^[ivx]+[\.\)]\s*/i, '') || sq.strandText || ''),
            content: formatProfessionalHtml(sq.content),
            options:
              sq.type === 'multiple_choice'
                ? ensureFourQcmOptions(sq.options ? sq.options.map(o => stripHtmlTags(o)) : undefined, undefined, isEn)
                : sq.options
                ? sq.options.map(o => stripHtmlTags(o))
                : undefined,
            legendPrompts: Array.isArray(sq.legendPrompts)
              ? sq.legendPrompts.map(p => stripHtmlTags(p)).filter(Boolean)
              : undefined,
          };
        }),
      });
    });

    return {
      ...crit,
      criterionName: officialCriterionName,
      strands: officialStrands,
      rubricRows: crit.rubricRows?.map(r => ({
        level: stripHtmlTags(r.level),
        descriptor: stripHtmlTags(r.descriptor),
      })),
      exercises: uniqueExercises,
    };
  });

  return autoEnrichAssessmentsWithLabelsAndTrueFalse(cleanedCriteria, subject, unitTitle);
}

// ═════════════════════════════════════════════════════════════════════════════
// HELPERS PARTAGÉS : QCM 4 CHOIX, EXERCICES DE LÉGENDES, NATURE & DIFFICULTÉ
// ═════════════════════════════════════════════════════════════════════════════

export type ExerciseQuestionNature =
  | 'open'
  | 'multiple_choice'
  | 'true_false'
  | 'labeling'
  | 'fill_blanks'
  | 'drawing';
export type ExerciseDifficultyLevel = 'facile' | 'moyen' | 'difficile';

export const EXERCISE_DIFFICULTY_META: Record<
  ExerciseDifficultyLevel,
  {
    label: string;
    labelEn: string;
    ibLevels: string;
    badgeClass: string;
    activeBtnClass: string;
    guidanceFr: string;
  }
> = {
  facile: {
    label: 'Facile',
    labelEn: 'Easy',
    ibLevels: 'Niv. 1–2',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    activeBtnClass: 'bg-emerald-600 text-white border-emerald-600 shadow-xs',
    guidanceFr:
      'Niveau accessible (repérage, rappel guidé, consignes simples et structurées, vocabulaire clair, niveaux PEI 1-2/3-4).',
  },
  moyen: {
    label: 'Moyen',
    labelEn: 'Medium',
    ibLevels: 'Niv. 3–6',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    activeBtnClass: 'bg-amber-500 text-white border-amber-500 shadow-xs',
    guidanceFr:
      'Niveau intermédiaire standard PEI (application dans un contexte familier, explication structurée et justification, niveaux PEI 3-6).',
  },
  difficile: {
    label: 'Difficile',
    labelEn: 'Hard',
    ibLevels: 'Niv. 7–8',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    activeBtnClass: 'bg-rose-600 text-white border-rose-600 shadow-xs',
    guidanceFr:
      'Niveau avancé / approfondissement PEI (situation complexe ou peu familière, analyse critique, synthèse et argumentation rigoureuse, niveaux PEI 7-8).',
  },
};

/**
 * Garantit TOUJOURS exactement au moins 4 choix QCM non-vides (jamais [] ni 0 choix).
 * Préserve les choix saisis par l'enseignant et complète les emplacements manquants jusqu'à 4.
 */
export function ensureFourQcmOptions(
  options?: string[],
  fallback?: string[],
  isEn: boolean = false
): string[] {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
  const defaultPrefix = isEn ? 'Option' : 'Proposition';
  const primary = Array.isArray(options)
    ? options.map(o => (typeof o === 'string' ? o.trim() : '')).filter(Boolean)
    : [];
  const secondary = Array.isArray(fallback)
    ? fallback.map(o => (typeof o === 'string' ? o.trim() : '')).filter(Boolean)
    : [];

  const base = primary.length > 0 ? primary : secondary;
  const result = [...base];
  while (result.length < 4) {
    const letter = letters[result.length] || `${result.length + 1}`;
    result.push(`${defaultPrefix} ${letter}`);
  }
  return result;
}

/**
 * Retourne la banque de mots donnée pour un exercice "Compléter les vides par des mots donnés".
 */
export function getNormalizedWordBank(
  itemOrBank?: string[] | { wordBank?: string[]; options?: string[] } | null,
  contentOrIsEn?: string | boolean
): string[] {
  const isEn = typeof contentOrIsEn === 'boolean' ? contentOrIsEn : false;
  const rawList = Array.isArray(itemOrBank)
    ? itemOrBank
    : Array.isArray(itemOrBank?.wordBank)
    ? itemOrBank.wordBank
    : [];
  if (rawList.length > 0) {
    const cleaned = rawList.map(w => stripHtmlTags(String(w)).trim()).filter(Boolean);
    if (cleaned.length > 0) return cleaned;
  }
  return isEn
    ? ['concept', 'prototype', 'user', 'criterion']
    : ['besoin', 'prototype', 'utilisateur', 'spécification'];
}

const FILL_BLANK_SLOT_REGEX =
  /_{2,}|\[\s*[-–—_.]*\s*\]|\(\s*\.{2,}\s*\)|\.{4,}|\[\d+\]|(?:^|\s)_(?=\s|[.,;:!?)]|$)/g;

/**
 * Supprime les lignes redondantes du type « Complétez avec les étiquettes : (1) ___ · (2) ___ · (3) ___ »
 * ajoutées en fin de texte lorsque le texte comporte déjà ses propres emplacements de mots manquants.
 */
export function cleanFillBlanksContent(html?: string): string {
  if (!html) return '';
  const redundantTrailingPattern =
    /(?:<p[^>]*>\s*)?(?:<(?:strong|b)[^>]*>\s*)?(?:Compl[ée]tez(?:\s+(?:avec\s+les\s+[ée]tiquettes|les\s+espaces\s+vides(?:\s+[àa]\s+l['’]aide\s+des\s+mots\s+donn[ée]s)?))?|Glissez\s+chaque\s+[ée]tiquette[^:<]*(?:texte)?|Complete\s+the\s+missing\s+(?:words|terms)|Drag\s+each\s+label[^:<]*)(?:\s*<\/(?:strong|b)>)?[^<]*:\s*(?:\(?\s*1\s*\)\s*(?:_+|\.{2,}|\[[^\]]*\]))[\s\S]*?(?:<\/p>|$)/gi;

  const stripped = html.replace(redundantTrailingPattern, '').trim();
  if (stripped && stripped !== html.trim()) {
    const remainingPlain = stripHtmlTags(stripped);
    if (new RegExp(FILL_BLANK_SLOT_REGEX.source).test(remainingPlain)) {
      return stripped;
    }
  }
  return html;
}

/**
 * S'assure qu'un texte à trous comporte des marqueurs ___ directement aux endroits convenables dans le texte
 * sans jamais ajouter de ligne supplémentaire (1) ___ · (2) ___ sous le texte.
 */
export function injectMissingBlanksIntoText(html: string, wordBank: string[]): string {
  const cleaned = cleanFillBlanksContent(html || '');
  const plain = stripHtmlTags(cleaned);
  if (new RegExp(FILL_BLANK_SLOT_REGEX.source).test(plain)) {
    return cleaned;
  }
  if (!cleaned.trim() || !Array.isArray(wordBank) || wordBank.length === 0) {
    return cleaned;
  }

  let updated = cleaned;
  for (const rawWord of wordBank) {
    const word = stripHtmlTags(String(rawWord || '')).trim();
    if (!word || word.length < 2) continue;
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tokens = updated.split(/(<[^>]+>)/g);
    let replaced = false;
    updated = tokens
      .map(tok => {
        if (replaced || tok.startsWith('<')) return tok;
        const re = new RegExp(`(^|[^\\p{L}\\p{N}_])(${escaped})(?=$|[^\\p{L}\\p{N}_])`, 'iu');
        if (re.test(tok)) {
          replaced = true;
          return tok.replace(re, '$1___');
        }
        return tok;
      })
      .join('');
  }
  return updated;
}

/**
 * Compte le nombre de vides (___, [...], (1), etc.) dans un énoncé de texte à trous.
 */
export function countFillBlanksSlots(
  contentOrItem?: string | { content?: string; wordBank?: string[] } | null,
  fallbackCount?: number
): number {
  const rawContent = typeof contentOrItem === 'string' ? contentOrItem : contentOrItem?.content || '';
  const cleanedContent = cleanFillBlanksContent(rawContent);
  const itemBank = typeof contentOrItem === 'object' && contentOrItem ? contentOrItem.wordBank : undefined;
  const plain = stripHtmlTags(cleanedContent);
  const matches = plain.match(FILL_BLANK_SLOT_REGEX);
  if (matches && matches.length > 0) {
    return Math.min(12, matches.length);
  }
  if (typeof fallbackCount === 'number' && fallbackCount > 0) {
    return Math.min(12, Math.max(2, fallbackCount));
  }
  if (Array.isArray(itemBank) && itemBank.length > 0) {
    return Math.min(12, Math.max(2, itemBank.length));
  }
  return 4;
}

export function parseFillBlanksAnswerMap(rawAnswer: string, slotCount: number): Record<number, string> {
  const result: Record<number, string> = {};
  if (!rawAnswer || !rawAnswer.trim()) return result;
  const lines = rawAnswer.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  let matched = false;
  lines.forEach(line => {
    const m = line.match(/^(\d+)\s*[\.\)\:\-]\s*(.*)$/);
    if (m) {
      const idx = parseInt(m[1], 10) - 1;
      if (idx >= 0 && idx < Math.max(slotCount, 12)) {
        result[idx] = m[2].replace(/^Trou\s*\d+\s*:\s*/i, '').replace(/^Blank\s*\d+\s*:\s*/i, '').trim();
        matched = true;
      }
    }
  });
  if (!matched) {
    lines.forEach((l, i) => {
      if (i < slotCount) result[i] = l;
    });
  }
  return result;
}

export function serializeFillBlanksAnswerMap(map: Record<number, string>, slotCount: number, isEn = false): string {
  const rows: string[] = [];
  for (let i = 0; i < slotCount; i++) {
    const val = (map[i] || '').trim();
    if (val) {
      rows.push(`${i + 1}. ${isEn ? 'Blank' : 'Trou'} ${i + 1} : ${val}`);
    }
  }
  return rows.join('\n');
}

/**
 * Détecte si un exercice ou une sous-question demande à l'élève d'écrire des légendes
 * (soit explicitement via type === 'labeling', soit via legendPrompts, soit via l'intitulé/énoncé).
 */
export function isLabelingExercise(item: {
  type?: string;
  title?: string;
  content?: string;
  legendPrompts?: string[];
}): boolean {
  if (!item) return false;
  if (item.type === 'labeling') return true;
  if (Array.isArray(item.legendPrompts) && item.legendPrompts.length > 0) return true;
  const plain = stripHtmlTags(`${item.title || ''} ${item.content || ''}`).toLowerCase();
  return /(?:l[ée]gend(?:e|es|er|ez)|compl[ée]t(?:er|ez)\s+(?:les\s+)?l[ée]gendes|indiqu(?:er|ez)\s+(?:les\s+)?l[ée]gendes|donn(?:er|ez)\s+(?:les\s+)?l[ée]gendes|[ée]cri(?:re|vez)\s+(?:les\s+)?l[ée]gendes|annot(?:er|ez)\s+(?:le\s+sch[ée]ma|la\s+figure|le\s+diagramme|le\s+croquis|l['’]image)|nomm(?:er|ez)\s+les\s+(?:parties|[ée]l[ée]ments|structures|organes|rep[èe]res)\s+(?:num[ée]rot[ée]s?|du\s+sch[ée]ma|de\s+la\s+figure)|label\s+the\s+(?:diagram|figure|parts|sketch)|write\s+the\s+labels)/i.test(
    plain
  );
}

/**
 * Retourne la liste normalisée des emplacements de légendes à écrire par l'élève (minimum 4 par défaut).
 */
export function getNormalizedLegendPrompts(
  item: {
    legendPrompts?: string[];
    content?: string;
    title?: string;
    interactiveModule?: { dropZones?: { prompt?: string }[] };
  },
  isEn: boolean = false
): string[] {
  if (Array.isArray(item.legendPrompts) && item.legendPrompts.length > 0) {
    const cleaned = item.legendPrompts.map(p => stripHtmlTags(p).trim()).filter(Boolean);
    if (cleaned.length > 0) return cleaned;
  }
  if (Array.isArray(item.interactiveModule?.dropZones) && item.interactiveModule!.dropZones!.length > 0) {
    const fromZones = item.interactiveModule!.dropZones!
      .map((z, i) => stripHtmlTags(z.prompt || '').trim() || (isEn ? `Label ${i + 1}` : `Légende ${i + 1}`))
      .filter(Boolean);
    if (fromZones.length > 0) return fromZones;
  }
  // Détection d'indices numérotés (1), (2), (3)... dans le texte
  const plain = stripHtmlTags(`${item.title || ''} ${item.content || ''}`);
  const numMatches = plain.match(/(?:n°\s*|rep[èe]re\s*|l[ée]gende\s*|\()([1-8])(?:\)|[\s\.,;:])/gi);
  const count = numMatches && numMatches.length >= 2 ? Math.min(8, Math.max(4, numMatches.length)) : 4;
  return Array.from({ length: count }, (_, idx) => (isEn ? `Label ${idx + 1}` : `Légende ${idx + 1}`));
}

/**
 * Parse la chaîne de réponse d'un exercice de légendes ("1. ... \n 2. ...") en map { 0: "...", 1: "..." }.
 */
export function parseLegendAnswerMap(rawAnswer: string, prompts: string[]): Record<number, string> {
  const result: Record<number, string> = {};
  if (!rawAnswer || !rawAnswer.trim()) return result;

  const lines = rawAnswer.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  let matchedAnyNumbered = false;
  lines.forEach(line => {
    const m = line.match(/^(\d+)\s*[\.\)\:\-]\s*(.*)$/);
    if (m) {
      const idx = parseInt(m[1], 10) - 1;
      if (idx >= 0 && idx < Math.max(prompts.length, 12)) {
        const val = m[2].replace(/^[^:]{1,40}\s*:\s*/, (full) => {
          const p = (prompts[idx] || '').trim().toLowerCase();
          return p && full.toLowerCase().includes(p) ? '' : full;
        });
        result[idx] = val.trim();
        matchedAnyNumbered = true;
      }
    }
  });

  if (!matchedAnyNumbered && lines.length > 0) {
    lines.forEach((line, i) => {
      if (i < prompts.length) result[i] = line;
    });
  }
  return result;
}

/**
 * Sérialise les légendes saisies par l'élève en texte propre et lisible pour la sauvegarde, la correction et l'impression.
 */
export function serializeLegendAnswerMap(map: Record<number, string>, prompts: string[]): string {
  const entries: string[] = [];
  prompts.forEach((prompt, idx) => {
    const val = (map[idx] || '').trim();
    if (val) {
      entries.push(`${idx + 1}. ${prompt} : ${val}`);
    }
  });
  return entries.join('\n');
}

/**
 * Parse une réponse Vrai / Faux pouvant inclure une justification optionnelle
 * (formats pris en charge : "Vrai", "Faux — ...", "True\nJustification: ...").
 */
export function parseTrueFalseAnswer(rawAnswer: string): { choice: string; justification: string } {
  const raw = (rawAnswer || '').trim();
  if (!raw) return { choice: '', justification: '' };

  const choiceMatch = raw.match(/^(Vrai|Faux|True|False)\b/i);
  if (!choiceMatch) {
    return {
      choice: '',
      justification: raw.replace(/^Justification\s*:\s*/i, '').trim(),
    };
  }

  const normalizedChoiceRaw = choiceMatch[1].toLowerCase();
  const choice =
    normalizedChoiceRaw === 'vrai'
      ? 'Vrai'
      : normalizedChoiceRaw === 'faux'
      ? 'Faux'
      : normalizedChoiceRaw === 'true'
      ? 'True'
      : 'False';

  const rest = raw
    .slice(choiceMatch[0].length)
    .replace(/^\s*(?:—|-|:|\r?\n)\s*/i, '')
    .replace(/^Justification\s*:\s*/i, '')
    .trim();

  return { choice, justification: rest };
}

/**
 * Sérialise un choix Vrai/Faux + justification optionnelle dans une chaîne lisible et compatible avec la correction.
 */
export function serializeTrueFalseAnswer(choice: string, justification: string, isEn = false): string {
  const cleanChoice = (choice || '').trim();
  const cleanJustif = (justification || '').trim();
  if (cleanChoice && cleanJustif) {
    return `${cleanChoice} — ${isEn ? 'Justification:' : 'Justification :'} ${cleanJustif}`;
  }
  if (cleanChoice) return cleanChoice;
  if (cleanJustif) return `${isEn ? 'Justification:' : 'Justification :'} ${cleanJustif}`;
  return '';
}

/**
 * Adapte par IA la nature (QCM 4 choix, Vrai/Faux, Compléter les vides, Dessin/Croquis, Légender un schéma, Rédaction)
 * et/ou le degré de difficulté (Facile, Moyen, Difficile) d'un exercice EXISTANT
 * tout en conservant STRICTEMENT le même exercice, son support (image/document/audio/vidéo),
 * son critère IB, TOUS ses aspects et sous-aspects (strandIndex / strandText),
 * ET le même nombre de sous-questions lorsqu'il comporte des sous-questions.
 */
export async function adaptExerciseFormatAndDifficultyWithAI(params: {
  exercise: AssessmentExercise;
  targetType: ExerciseQuestionNature;
  targetDifficulty: ExerciseDifficultyLevel;
  subject: string;
  grade: string;
  criterion: string;
  criterionName: string;
  strands: string[];
  preserveSubQuestions?: boolean;
}): Promise<Partial<AssessmentExercise>> {
  const {
    exercise,
    targetType,
    targetDifficulty,
    subject,
    grade,
    criterion,
    criterionName,
    strands,
    preserveSubQuestions,
  } = params;
  const isEn = isLanguageAcquisitionSubject(subject) || /english|anglais|acquisition/i.test(subject);
  const diffMeta = EXERCISE_DIFFICULTY_META[targetDifficulty] || EXERCISE_DIFFICULTY_META.moyen;

  const plainContent = stripHtmlTags(exercise.content || '');
  const preservedStrandIndex = exercise.strandIndex || 'i';
  const preservedStrandText =
    exercise.strandText ||
    strands.find(s => s.toLowerCase().startsWith(`${preservedStrandIndex.toLowerCase()}.`))?.replace(/^[ivx]+[\.\)]\s*/i, '') ||
    '';

  const existingSubs = Array.isArray(exercise.subQuestions) ? exercise.subQuestions : [];
  const shouldKeepSubCount = Boolean(preserveSubQuestions && existingSubs.length > 0);
  const existingSubSummary = existingSubs.length > 0
    ? existingSubs
        .map((sq, i) => `${sq.label || `${i + 1})`} [Aspect ${sq.strandIndex || 'i'}: ${sq.strandText || ''}] (${sq.type || 'open'}) ${stripHtmlTags(sq.content)}`)
        .join('\n')
    : '';

  const targetTypeInstructions: Record<ExerciseQuestionNature, string> = {
    open: 'Format RÉDACTION LIBRE : reformuler clairement l’énoncé du MÊME exercice pour une réponse rédigée / calculée par l’élève.',
    multiple_choice:
      'Format QCM (4 CHOIX OBLIGATOIRES) : conserver exactement le MÊME exercice et son contexte, formuler une question précise directement issue de l’exercice et générer AUTOMATIQUEMENT EXACTEMENT 4 propositions distinctes, réalistes, plausibles et directement liées à l’exercice dans "options" (JAMAIS de texte générique comme "Proposition A") ainsi que la bonne réponse exacte dans "correctAnswer" (identique à l’une des 4 options).',
    true_false:
      'Format VRAI OU FAUX : conserver exactement le MÊME exercice et son contexte, générer AUTOMATIQUEMENT une affirmation précise, claire et évaluable directement tirée de l’exercice (précédée du contexte si utile) que l’élève jugera Vrai ou Faux (avec brève justification), et indiquer exactement "Vrai" ou "Faux" (ou "True"/"False" en anglais) dans "correctAnswer".',
    labeling:
      'Format LÉGENDER UN SCHÉMA : conserver exactement le MÊME exercice et son support visuel, demander à l’élève d’écrire les légendes correspondantes et fournir 4 à 6 repères clairs dans "legendPrompts" ainsi que le corrigé dans "answer".',
    fill_blanks:
      'Format COMPLÉTER UN TEXTE AVEC DES ÉTIQUETTES À GLISSER : conserver exactement le MÊME exercice et ses notions, rédiger un texte cohérent et complet (1 à 2 paragraphes courts) directement lié à l’exercice dans lequel 3 à 5 mots-clés essentiels sont remplacés strictement par "___" directement dans les phrases de "content" (NE JAMAIS ajouter de ligne séparée du type « Complétez avec les étiquettes : (1) ___ · (2) ___ » sous le texte). Fournir UNIQUEMENT ces mots manquants exacts (nombre strictement égal au nombre de "___", aucun mot intrus en plus, mélangés dans le désordre) dans "wordBank" afin que l’élève glisse chaque étiquette au bon endroit pour rendre le texte complet, et donner l’ordre exact dans "answer".',
    drawing:
      'Format DESSIN / CROQUIS DE CONCEPTION : conserver exactement le MÊME exercice, demander à l’élève de réaliser un croquis, schéma annoté ou dessin de conception précis sur la toile de dessin intégrée (avec légendes/dimensions attendues) et fournir les critères de réussite dans "answer".',
  };

  const prompt = `Tu es un expert pédagogique du Programme d'Éducation Intermédiaire (PEI / IB MYP).
Tu dois ADAPTER UN EXERCICE EXISTANT sans JAMAIS changer son thème, son sujet ni ses critères/aspects IB, en générant AUTOMATIQUEMENT toutes les propositions adaptées à cet exercice précis.

DONNÉES DE L'EXERCICE ACTUEL (À CONSERVER) :
- Matière : ${subject} | Niveau : ${grade}
- Critère IB : Critère ${criterion} — ${criterionName}
- Aspect / Sous-aspect STRICTEMENT À CONSERVER : (${preservedStrandIndex}) ${preservedStrandText}
- Titre actuel : ${exercise.title}
- Énoncé actuel : ${plainContent}
${exercise.documentContent ? `- Document de référence : ${stripHtmlTags(exercise.documentContent).slice(0, 800)}` : ''}
${exercise.answer ? `- Corrigé / éléments de réponse existants : ${stripHtmlTags(exercise.answer).slice(0, 600)}` : ''}
${existingSubSummary ? `- Sous-questions actuelles (${existingSubs.length}) :\n${existingSubSummary}` : ''}

TRANSFORMATION DEMANDÉE :
1. NATURE CIBLE : ${targetType}
   ${targetTypeInstructions[targetType]}
2. DEGRÉ DE DIFFICULTÉ CIBLE : ${diffMeta.label.toUpperCase()} (${diffMeta.ibLevels})
   ${diffMeta.guidanceFr}
3. RÈGLES STRICTES :
   - Conserve le MÊME exercice, le MÊME contexte et le MÊME objectif pédagogique.
   - Génère des propositions 100% concrètes et adaptées au contenu exact de cet exercice (JAMAIS de valeurs génériques type "Proposition A", "mot 1", etc.).
   - Conserve STRICTEMENT l'aspect (${preservedStrandIndex}) et le sous-aspect associé.
   ${shouldKeepSubCount ? `- IMPORTANT : L'exercice comporte EXACTEMENT ${existingSubs.length} sous-questions. Tu DOIS retourner un tableau "subQuestions" contenant EXACTEMENT ${existingSubs.length} sous-questions, en conservant l'aspect (strandIndex et strandText) de chacune.` : ''}
   - Écris toutes les expressions mathématiques ou scientifiques en notation naturelle propre (ex: x², H₂O, ×, ÷, ≤, ≥, √) sans jamais utiliser de LaTeX ($...$, \\frac) ni de Markdown (**).
   - Langue de rédaction : ${isEn ? 'English' : 'Français'}.

Réponds UNIQUEMENT en JSON valide (sans texte avant ni après) selon ce schéma exact :
{
  "content": "Énoncé adapté de l'exercice${targetType === 'fill_blanks' ? ' contenant exactement 4 à 6 blancs marqués par ___' : ''}",
  "options": ["Choix contextuel 1", "Choix contextuel 2", "Choix contextuel 3", "Choix contextuel 4"],
  "correctAnswer": "${targetType === 'true_false' ? (isEn ? 'True' : 'Vrai') : 'Choix contextuel 1'}",
  "legendPrompts": ["Repère 1", "Repère 2", "Repère 3", "Repère 4"],
  "wordBank": ["étiquette 1", "étiquette 2", "étiquette 3", "étiquette 4"],
  "answer": "Corrigé indicatif détaillé"${shouldKeepSubCount ? `,
  "subQuestions": [
    { "label": "1)", "content": "...", "strandIndex": "i", "strandText": "...", "type": "open" }
  ]` : ''}
}`;

  try {
    const response = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: prompt,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.5,
        },
      }),
    });

    if (response.ok) {
      const data = await response.json();
      const rawText: string = data?.text || data?.result || data?.response || '';
      const cleanedRaw = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
      const jsonMatch = cleanedRaw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        const result: Partial<AssessmentExercise> = {
          type: targetType,
          difficulty: targetDifficulty,
          content: parsed.content ? formatProfessionalHtml(String(parsed.content)) : exercise.content,
          answer: parsed.answer ? formatProfessionalHtml(String(parsed.answer)) : exercise.answer,
          criterionReference: exercise.criterionReference,
          strandIndex: preservedStrandIndex,
          strandText: preservedStrandText,
        };

        if (shouldKeepSubCount) {
          const aiSubs = Array.isArray(parsed.subQuestions) ? parsed.subQuestions : [];
          result.subQuestions = existingSubs.map((origSq, idx) => {
            const genSq = aiSubs[idx];
            const sqType = (genSq?.type || origSq.type || 'open') as ExerciseQuestionNature;
            return {
              ...origSq,
              id: origSq.id || `sub_${idx + 1}`,
              label: origSq.label || `${idx + 1})`,
              content: genSq?.content ? formatProfessionalHtml(String(genSq.content)) : origSq.content,
              strandIndex: origSq.strandIndex || ['i', 'ii', 'iii', 'iv'][idx % 4],
              strandText: origSq.strandText || '',
              type: sqType,
              options:
                sqType === 'multiple_choice'
                  ? ensureFourQcmOptions(
                      Array.isArray(genSq?.options) ? genSq.options.map((o: any) => stripHtmlTags(String(o))) : origSq.options,
                      origSq.options,
                      isEn
                    )
                  : origSq.options,
              wordBank:
                sqType === 'fill_blanks'
                  ? Array.isArray(genSq?.wordBank) && genSq.wordBank.length > 0
                    ? genSq.wordBank.map((w: any) => stripHtmlTags(String(w)))
                    : getNormalizedWordBank(origSq, isEn)
                  : origSq.wordBank,
              legendPrompts:
                sqType === 'labeling'
                  ? Array.isArray(genSq?.legendPrompts) && genSq.legendPrompts.length > 0
                    ? genSq.legendPrompts.map((p: any) => stripHtmlTags(String(p)))
                    : getNormalizedLegendPrompts(origSq, isEn)
                  : origSq.legendPrompts,
            };
          });
          return result;
        }

        if (targetType === 'multiple_choice') {
          const cleanOpts = ensureFourQcmOptions(
            Array.isArray(parsed.options) ? parsed.options.map((o: any) => stripHtmlTags(String(o))) : exercise.options,
            exercise.options,
            isEn
          );
          result.options = cleanOpts;
          const proposedCorrect = parsed.correctAnswer ? stripHtmlTags(String(parsed.correctAnswer)).trim() : '';
          result.correctAnswer = cleanOpts.includes(proposedCorrect) ? proposedCorrect : cleanOpts[0];
          result.subQuestions = undefined;
        } else if (targetType === 'true_false') {
          const tfPair = isEn ? ['True', 'False'] : ['Vrai', 'Faux'];
          const rawCorrect = String(parsed.correctAnswer || '').toLowerCase();
          result.correctAnswer = rawCorrect.includes('faux') || rawCorrect.includes('false') ? tfPair[1] : tfPair[0];
          result.subQuestions = undefined;
        } else if (targetType === 'labeling') {
          const prompts =
            Array.isArray(parsed.legendPrompts) && parsed.legendPrompts.length > 0
              ? parsed.legendPrompts.map((p: any) => stripHtmlTags(String(p)).trim()).filter(Boolean)
              : getNormalizedLegendPrompts(exercise, isEn);
          result.legendPrompts = prompts;
          result.subQuestions = undefined;
        } else if (targetType === 'fill_blanks') {
          const bank =
            Array.isArray(parsed.wordBank) && parsed.wordBank.length > 0
              ? parsed.wordBank.map((w: any) => stripHtmlTags(String(w)).trim()).filter(Boolean)
              : getNormalizedWordBank(exercise, isEn);
          result.wordBank = bank;
          if (result.content) {
            result.content = injectMissingBlanksIntoText(result.content, bank);
          }
          result.subQuestions = undefined;
        } else if (targetType === 'drawing') {
          result.workspaceNeeded = true;
          result.subQuestions = undefined;
        }

        return result;
      }
    }
  } catch (err) {
    console.warn('Adaptation IA indisponible, application locale de la nature et difficulté:', err);
  }

  // Fallback local instantané et fiable
  const fallback: Partial<AssessmentExercise> = {
    type: targetType,
    difficulty: targetDifficulty,
    criterionReference: exercise.criterionReference,
    strandIndex: preservedStrandIndex,
    strandText: preservedStrandText,
  };
  if (shouldKeepSubCount) {
    fallback.subQuestions = existingSubs;
    return fallback;
  }
  if (targetType === 'multiple_choice') {
    const opts = ensureFourQcmOptions(exercise.options, undefined, isEn);
    fallback.options = opts;
    fallback.correctAnswer = exercise.correctAnswer && opts.includes(exercise.correctAnswer) ? exercise.correctAnswer : opts[0];
    fallback.subQuestions = undefined;
  } else if (targetType === 'true_false') {
    fallback.correctAnswer = exercise.correctAnswer || (isEn ? 'True' : 'Vrai');
    fallback.subQuestions = undefined;
  } else if (targetType === 'labeling') {
    fallback.legendPrompts = getNormalizedLegendPrompts(exercise, isEn);
    fallback.subQuestions = undefined;
  } else if (targetType === 'fill_blanks') {
    fallback.wordBank = getNormalizedWordBank(exercise, isEn);
    fallback.subQuestions = undefined;
  } else if (targetType === 'drawing') {
    fallback.workspaceNeeded = true;
    fallback.subQuestions = undefined;
  }
  return fallback;
}

/**
 * Génère automatiquement par IA les propositions adaptées pour une SOUS-QUESTION
 * lorsque l'enseignant choisit QCM, Vrai/Faux ou Texte à trous (étiquettes à glisser),
 * en se basant sur le contexte de l'exercice parent et le texte de la sous-question.
 */
export async function generateSubQuestionProposalsWithAI(params: {
  parentExercise: AssessmentExercise;
  subQuestion: AssessmentSubQuestion;
  targetType: 'multiple_choice' | 'true_false' | 'fill_blanks';
  subject: string;
  grade: string;
  criterion: string;
  criterionName?: string;
}): Promise<Partial<AssessmentSubQuestion>> {
  const { parentExercise, subQuestion, targetType, subject, grade, criterion, criterionName = '' } = params;
  const isEn = isLanguageAcquisitionSubject(subject) || /english|anglais|acquisition/i.test(subject);

  const parentPlain = stripHtmlTags(`${parentExercise.title || ''} ${parentExercise.content || ''}`).slice(0, 1000);
  const subPlain = stripHtmlTags(subQuestion.content || '').slice(0, 600);

  const typeSpec =
    targetType === 'multiple_choice'
      ? isEn
        ? 'Transform this sub-question into a 4-option MCQ directly based on the exercise. Generate EXACTLY 4 distinct, realistic, exercise-specific options in "options" and the exact matching answer in "correctAnswer".'
        : 'Transforme cette sous-question en QCM (4 choix) directement lié à l’exercice. Génère EXACTEMENT 4 propositions distinctes, réalistes et propres à l’exercice dans "options" et la bonne réponse exacte dans "correctAnswer".'
      : targetType === 'true_false'
      ? isEn
        ? 'Transform this sub-question into a clear, unambiguous True/False statement directly based on the exercise inside "content", and set "correctAnswer" to "True" or "False".'
        : 'Transforme cette sous-question en une affirmation précise et évaluable par Vrai ou Faux directement liée à l’exercice dans "content", et indique exactement "Vrai" ou "Faux" dans "correctAnswer".'
      : isEn
      ? 'Transform this sub-question into a fill-in-the-blanks text directly based on the exercise with 3 to 5 missing key words strictly marked as "___" directly inside the sentences of "content" (NEVER add a separate numbered line like "(1) ___ · (2) ___" below the text), and put ONLY those exact missing words (shuffled, no extra distractors) in "wordBank" so the student drags each label into the matching blank in the text.'
      : 'Transforme cette sous-question en texte à trous directement lié à l’exercice comportant 3 à 5 mots-clés manquants marqués strictement par "___" directement dans les phrases de "content" (NE JAMAIS ajouter de ligne séparée du type « Complétez avec les étiquettes : (1) ___ · (2) ___ » sous le texte), et renseigne UNIQUEMENT ces mots manquants exacts (mélangés dans le désordre, aucun mot intrus en plus) dans "wordBank" pour que l’élève glisse chaque étiquette dans le bon emplacement du texte.';

  const prompt = `Tu es un enseignant expert du PEI (IB MYP).
Génère automatiquement le contenu et les propositions de cette sous-question selon l'exercice :
- Matière : ${subject} | Niveau : ${grade} | Critère ${criterion} (${criterionName})
- Sous-aspect : (${subQuestion.strandIndex || 'i'}) ${subQuestion.strandText || ''}
- Contexte de l'exercice parent : ${parentPlain}
- Sous-question actuelle (${subQuestion.label}) : ${subPlain}
- Format demandé : ${targetType}
- Consigne : ${typeSpec}
- Langue : ${isEn ? '100% English' : 'Français'}. Aucun LaTeX brut ni Markdown **.

Réponds UNIQUEMENT en JSON valide :
{
  "content": "...",
  "options": [${targetType === 'multiple_choice' ? '"Choix 1", "Choix 2", "Choix 3", "Choix 4"' : ''}],
  "wordBank": [${targetType === 'fill_blanks' ? '"mot 1", "mot 2", "mot 3", "mot 4"' : ''}],
  "correctAnswer": "${targetType === 'true_false' ? (isEn ? 'True' : 'Vrai') : targetType === 'multiple_choice' ? 'Choix 1' : ''}",
  "answer": "Corrigé bref"
}`;

  try {
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: prompt,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.5,
        },
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const rawText = String(data?.text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
      const match = rawText.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        const nextContent = parsed.content ? formatProfessionalHtml(String(parsed.content)) : subQuestion.content;
        const result: Partial<AssessmentSubQuestion> = {
          type: targetType,
          content: nextContent,
          answer: parsed.answer ? formatProfessionalHtml(String(parsed.answer)) : subQuestion.answer,
        };
        if (targetType === 'multiple_choice') {
          const opts = ensureFourQcmOptions(
            Array.isArray(parsed.options) ? parsed.options.map((o: any) => stripHtmlTags(String(o))) : undefined,
            subQuestion.options,
            isEn
          );
          const corr = parsed.correctAnswer ? stripHtmlTags(String(parsed.correctAnswer)).trim() : '';
          result.options = opts;
          result.correctAnswer = opts.includes(corr) ? corr : opts[0];
        } else if (targetType === 'true_false') {
          const tf = isEn ? ['True', 'False'] : ['Vrai', 'Faux'];
          const rawC = String(parsed.correctAnswer || '').toLowerCase();
          result.correctAnswer = rawC.includes('faux') || rawC.includes('false') ? tf[1] : tf[0];
        } else if (targetType === 'fill_blanks') {
          const bank = Array.isArray(parsed.wordBank) && parsed.wordBank.length > 0
            ? parsed.wordBank.map((w: any) => stripHtmlTags(String(w)).trim()).filter(Boolean)
            : getNormalizedWordBank(subQuestion.wordBank, isEn);
          result.wordBank = bank;
          result.content = injectMissingBlanksIntoText(nextContent || '', bank);
        }
        return result;
      }
    }
  } catch (err) {
    console.warn('Génération IA des propositions de sous-question indisponible:', err);
  }

  // Fallback propre
  if (targetType === 'multiple_choice') {
    const opts = ensureFourQcmOptions(subQuestion.options, parentExercise.options, isEn);
    return { type: 'multiple_choice', options: opts, correctAnswer: subQuestion.correctAnswer || opts[0] };
  }
  if (targetType === 'true_false') {
    return { type: 'true_false', correctAnswer: subQuestion.correctAnswer || (isEn ? 'True' : 'Vrai') };
  }
  return { type: 'fill_blanks', wordBank: getNormalizedWordBank(subQuestion.wordBank || parentExercise.wordBank, isEn) };
}

/**
 * Génère automatiquement par IA un TABLEAU INTERACTIF À COMPLÉTER (en-têtes, lignes pré-remplies et cellules [...] à compléter)
 * entièrement contextualisé selon le contenu exact de l'exercice, de la matière et du critère IB.
 */
export async function generateInteractiveTableForExerciseWithAI(params: {
  exercise: AssessmentExercise;
  subject: string;
  grade: string;
  unitTitle?: string;
  criterion: string;
  criterionName?: string;
}): Promise<{ interactiveModule: InteractiveExerciseModule; answer?: string }> {
  const { exercise, subject, grade, unitTitle = '', criterion, criterionName = '' } = params;
  const isEn = isLanguageAcquisitionSubject(subject) || /english|anglais|acquisition/i.test(subject);

  const plainContent = stripHtmlTags(exercise.content || '').slice(0, 1200);
  const subText = Array.isArray(exercise.subQuestions)
    ? exercise.subQuestions.map(sq => `${sq.label} ${stripHtmlTags(sq.content || '')}`).join('\n').slice(0, 800)
    : '';

  const prompt = `Tu es un enseignant expert du Programme d'Éducation Intermédiaire (PEI / IB MYP).
L'enseignant souhaite joindre un TABLEAU INTERACTIF À COMPLÉTER PAR L'ÉLÈVE à cet exercice d'évaluation électronique.
Tu dois générer AUTOMATIQUEMENT les colonnes, les lignes de départ (propositions/données issues de l'exercice) et les cellules vides à compléter ("[...]"), le tout 100% adapté à l'exercice ci-dessous :

- Matière : ${subject} | Niveau : ${grade}
- Unité : ${unitTitle}
- Critère : Critère ${criterion} (${criterionName})
- Titre de l'exercice : ${exercise.title}
- Énoncé de l'exercice : ${plainContent}
${exercise.documentContent ? `- Document support : ${stripHtmlTags(exercise.documentContent).slice(0, 700)}` : ''}
${subText ? `- Sous-questions :\n${subText}` : ''}

RÈGLES STRICTES :
1. Propose 3 à 4 colonnes pertinentes ("tableHeaders") directement liées aux grandeurs, notions, critères ou étapes de CET exercice.
2. Propose 3 à 5 lignes concrètes ("tableRows") : la première colonne (et éventuellement certaines données connues de l'exercice) contient de vrais éléments précis tirés de l'exercice, et les cellules que l'élève doit compléter contiennent EXACTEMENT "[...]".
3. Ne mets JAMAIS de libellés génériques ("Point 1", "Case 1", "Mesure 1") : chaque intitulé de colonne et de ligne doit refléter exactement cet exercice !
4. Fournis également dans "answer" le corrigé complet du tableau (en HTML propre) pour l'enseignant.
5. Langue : ${isEn ? '100% English' : 'Français'}. Aucun LaTeX brut ni Markdown **.

Réponds UNIQUEMENT en JSON valide :
{
  "title": "${isEn ? 'Interactive Table to Complete — [Exercise focus]' : 'Tableau à compléter — [Thème exact de l’exercice]'}",
  "instructions": "${isEn ? 'Complete the empty cells [...] in the table below based on the exercise.' : 'Complétez les cases [...] du tableau ci-dessous à partir des données de l’exercice.'}",
  "tableHeaders": ["Colonne contextuelle 1", "Colonne contextuelle 2", "Colonne contextuelle 3"],
  "tableRows": [
    ["Élément concret 1 de l'exercice", "[...]", "[...]"],
    ["Élément concret 2 de l'exercice", "[...]", "[...]"],
    ["Élément concret 3 de l'exercice", "[...]", "[...]"]
  ],
  "answer": "<p>Corrigé détaillé du tableau...</p>"
}`;

  try {
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: prompt,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.5,
        },
      }),
    });

    if (res.ok) {
      const data = await res.json();
      const rawText = String(data?.text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
      const match = rawText.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        const headers: string[] =
          Array.isArray(parsed.tableHeaders) && parsed.tableHeaders.length >= 2
            ? parsed.tableHeaders.map((h: any) => stripHtmlTags(String(h)).trim()).filter(Boolean)
            : isEn
            ? ['Element / Concept', 'Analysis / Value', 'Justification']
            : ['Élément / Notion', 'Analyse / Valeur', 'Justification'];

        const rows: string[][] =
          Array.isArray(parsed.tableRows) && parsed.tableRows.length >= 2
            ? parsed.tableRows.map((r: any) => {
                const arr = Array.isArray(r) ? r.map((c: any) => stripHtmlTags(String(c ?? '')).trim()) : [];
                while (arr.length < headers.length) arr.push('[...]');
                return arr.slice(0, headers.length);
              })
            : [
                [stripHtmlTags(exercise.title || (isEn ? 'Item 1' : 'Élément 1')).slice(0, 40), ...Array(headers.length - 1).fill('[...]')],
                [isEn ? 'Element 2' : 'Élément 2', ...Array(headers.length - 1).fill('[...]')],
                [isEn ? 'Element 3' : 'Élément 3', ...Array(headers.length - 1).fill('[...]')],
              ];

        // S'assurer qu'au moins une cellule par ligne est complétable par l'élève
        const normalizedRows = rows.map(row => {
          const hasBlank = row.some(c => !c || c.includes('[...]'));
          if (!hasBlank && row.length >= 2) {
            return [...row.slice(0, row.length - 1), '[...]'];
          }
          return row;
        });

        return {
          interactiveModule: {
            type: 'table',
            title: stripHtmlTags(parsed.title || '') || (isEn ? `Table to Complete — ${exercise.title}` : `Tableau à compléter — ${exercise.title}`),
            instructions:
              stripHtmlTags(parsed.instructions || '') ||
              (isEn
                ? 'Complete the empty cells [...] in the table below. Your answers are saved automatically.'
                : 'Complétez les cases [...] dans le tableau ci-dessous. Vos réponses sont enregistrées automatiquement.'),
            tableHeaders: headers,
            tableRows: normalizedRows,
          },
          answer: parsed.answer ? formatProfessionalHtml(String(parsed.answer)) : undefined,
        };
      }
    }
  } catch (err) {
    console.warn('Génération IA du tableau interactif indisponible, repli local:', err);
  }

  return {
    interactiveModule: {
      type: 'table',
      title: isEn ? `Table to Complete — ${exercise.title}` : `Tableau à compléter — ${exercise.title}`,
      instructions: isEn
        ? 'Complete the empty cells [...] in the table below.'
        : 'Complétez les cases [...] dans le tableau ci-dessous selon la consigne.',
      tableHeaders: isEn
        ? ['Element / Aspect', 'Observation / Calculation', 'Conclusion / Justification']
        : ['Élément / Donnée', 'Analyse / Calcul', 'Conclusion / Justification'],
      tableRows: [
        [isEn ? 'Case 1' : 'Cas / Étape 1', '[...]', '[...]'],
        [isEn ? 'Case 2' : 'Cas / Étape 2', '[...]', '[...]'],
        [isEn ? 'Case 3' : 'Cas / Étape 3', '[...]', '[...]'],
      ],
    },
  };
}

/**
 * Construit un Dossier de conception complet et progressif pour la matière Design
 * autour d'une idée / d'un projet d'unité en passant par TOUS les critères IB (A, B, C, D)
 * et leurs aspects officiels (i, ii, iii, iv), avec des formats variés :
 * QCM (4 choix), Vrai/Faux, Compléter les vides par des mots donnés,
 * Dessin / Croquis de conception, Tableau à remplir et Rédaction.
 */
export async function generateProgressiveDesignDossierAssessments(params: {
  subject?: string;
  unitNumber?: string | number;
  unitTitle: string;
  gradeLevel: string;
  statementOfInquiry?: string;
  chapters?: string;
  keyConcept?: string;
  relatedConcepts?: string[];
  globalContext?: string;
  existingAssessments?: AssessmentData[];
}): Promise<AssessmentData[]> {
  const {
    unitTitle,
    gradeLevel,
    statementOfInquiry = '',
    chapters = '',
    keyConcept = '',
    relatedConcepts = [],
    globalContext = '',
    existingAssessments = [],
  } = params;

  const savedConfig = getCriteriaSync('Design', gradeLevel);
  const officialMeta: Record<string, { name: string; strands: string[] }> = {
    A: {
      name: 'Recherche et analyse',
      strands: [
        'i. expliquer et justifier la nécessité de trouver une solution à un problème pour un client ou un public cible déterminé',
        'ii. identifier et classer par ordre de priorité les recherches primaires et secondaires nécessaires pour développer une solution au problème',
        'iii. analyser une gamme de produits existants qui inspirent une solution au problème',
        'iv. élaborer un cahier des charges détaillé qui résume l’analyse des recherches pertinentes',
      ],
    },
    B: {
      name: 'Développement des idées',
      strands: [
        'i. élaborer un cahier des charges qui énonce clairement les critères de réussite pour la conception d’une solution',
        'ii. développer une gamme d’idées de conception réalisables pouvant être correctement interprétées par d’autres personnes',
        'iii. présenter la conception finale choisie et justifier sa sélection',
        'iv. élaborer des schémas/diagrammes de planification précis et détaillés et énoncer les exigences relatives à la création de la solution choisie',
      ],
    },
    C: {
      name: 'Création de la solution',
      strands: [
        'i. élaborer un plan logique décrivant l’utilisation efficace du temps et des ressources pour permettre à des pairs de le suivre afin de créer la solution',
        'ii. démontrer d’excellentes compétences techniques lors de la réalisation de la solution',
        'iii. suivre le plan pour créer la solution qui fonctionne comme prévu',
        'iv. justifier pleinement les modifications apportées à la conception choisie et au plan lors de la réalisation de la solution',
      ],
    },
    D: {
      name: 'Évaluation',
      strands: [
        'i. concevoir des méthodes d’essai détaillées et pertinentes permettant de générer des données pour mesurer la réussite de la solution',
        'ii. évaluer de manière critique la réussite de la solution par rapport au cahier des charges',
        'iii. expliquer comment la solution pourrait être améliorée',
        'iv. expliquer l’impact de la solution sur le client ou le public cible',
      ],
    },
  };

  const getCritInfo = (letter: 'A' | 'B' | 'C' | 'D') => {
    const fromSaved = savedConfig?.criteria?.find(c => c.criterion === letter);
    const fromExisting = existingAssessments.find(c => c.criterion === letter);
    return {
      criterion: letter,
      criterionName: fromSaved?.criterionName || fromExisting?.criterionName || officialMeta[letter].name,
      strands:
        fromSaved?.strands?.length
          ? fromSaved.strands
          : fromExisting?.strands?.length
          ? fromExisting.strands
          : officialMeta[letter].strands,
      rubricRows: fromExisting?.rubricRows || [],
    };
  };

  const buildStructuredFallback = (): AssessmentData[] => {
    const cA = getCritInfo('A');
    const cB = getCritInfo('B');
    const cC = getCritInfo('C');
    const cD = getCritInfo('D');
    const cleanStrand = (s?: string) => (s || '').replace(/^[ivx]+[\.\)]\s*/i, '').trim();

    return [
      {
        criterion: 'A',
        criterionName: cA.criterionName,
        maxPoints: 8,
        strands: cA.strands,
        rubricRows: cA.rubricRows,
        exercises: [
          {
            title: `Étape A1 — Identifier le problème et le besoin (${unitTitle})`,
            content: `<p><strong>Dossier de conception — Projet « ${unitTitle} » :</strong> Vous entamez le cycle de conception PEI pour imaginer et concevoir une solution concrète répondant à un besoin réel.</p><p><strong>Consigne :</strong> Parmi les affirmations suivantes, <strong>choisissez</strong> celle qui justifie le mieux la nécessité de concevoir votre solution pour le public cible.</p>`,
            criterionReference: `Critère A : i.`,
            strandIndex: 'i',
            strandText: cleanStrand(cA.strands[0]),
            type: 'multiple_choice',
            difficulty: 'facile',
            options: [
              `Répondre à un problème concret identifié auprès du client ou du public cible lié à « ${unitTitle} »`,
              'Reproduire un objet existant sans analyser les besoins des utilisateurs',
              'Choisir une solution esthétique sans vérifier sa faisabilité technique',
              'Ignorer les contraintes de sécurité, de budget et de temps du projet',
            ],
            correctAnswer: `Répondre à un problème concret identifié auprès du client ou du public cible lié à « ${unitTitle} »`,
          },
          {
            title: 'Étape A2 — Plan de recherche & analyse des produits existants',
            content: `<p><strong>Mise en situation :</strong> Avant de dessiner votre projet « ${unitTitle} », vous devez comparer des produits existants et structurer votre démarche de recherche.</p><p><strong>Consigne :</strong> <strong>Complétez</strong> le tableau comparatif ci-dessous (recherches primaires/secondaires et analyse de deux solutions existantes) puis <strong>rédigez</strong> votre synthèse du problème.</p>`,
            criterionReference: `Critère A : ii. et iii.`,
            strandIndex: 'iii',
            strandText: cleanStrand(cA.strands[2]),
            type: 'open',
            difficulty: 'moyen',
            interactiveModule: {
              type: 'table',
              title: 'Tableau d’analyse de produits existants (Critère A — ii & iii)',
              instructions: 'Remplissez les cellules [...] pour comparer deux produits existants inspirant votre conception.',
              tableHeaders: ['Produit / Solution analysée', 'Points forts (Fonction / Ergonomie)', 'Limites identifiées', 'Inspiration pour mon projet'],
              tableRows: [
                ['Produit existant n°1', '[...]', '[...]', '[...]'],
                ['Produit existant n°2', '[...]', '[...]', '[...]'],
              ],
            },
          },
          {
            title: 'Étape A3 — Synthèse du cahier d’analyse (mots donnés)',
            content: `<p><strong>Consigne :</strong> <strong>Complétez</strong> les vides ci-dessous à l’aide des mots donnés pour formuler le bilan de votre recherche :</p><p>Pour réussir la conception du projet « ${unitTitle} », le designer commence par identifier le ___ du public cible, puis il classe ses ___ par ordre de priorité. Après avoir analysé plusieurs ___ existants, il rédige un ___ clair qui guidera toute la suite du projet.</p>`,
            criterionReference: `Critère A : iv.`,
            strandIndex: 'iv',
            strandText: cleanStrand(cA.strands[3]),
            type: 'fill_blanks',
            difficulty: 'facile',
            wordBank: ['besoin', 'recherches', 'produits', 'cahier des charges', 'hasard'],
            answer: '1. besoin · 2. recherches · 3. produits · 4. cahier des charges',
          },
        ],
      },
      {
        criterion: 'B',
        criterionName: cB.criterionName,
        maxPoints: 8,
        strands: cB.strands,
        rubricRows: cB.rubricRows,
        exercises: [
          {
            title: 'Étape B1 — Cahier des charges & critères de réussite',
            content: `<p><strong>Consigne :</strong> <strong>Définissez</strong> dans le tableau ci-dessous les critères de réussite mesurables (esthétique, fonction, matériaux, sécurité, ergonomie) de votre conception pour « ${unitTitle} ».</p>`,
            criterionReference: `Critère B : i.`,
            strandIndex: 'i',
            strandText: cleanStrand(cB.strands[0]),
            type: 'open',
            difficulty: 'moyen',
            interactiveModule: {
              type: 'table',
              title: 'Cahier des charges mesurable (Critère B — i)',
              instructions: 'Précisez les exigences techniques et la méthode de vérification pour chaque critère.',
              tableHeaders: ['Critère (ACCESSFM)', 'Exigence précise de ma conception', 'Comment vérifier la réussite ?'],
              tableRows: [
                ['Fonction & Usage', '[...]', '[...]'],
                ['Esthétique & Forme', '[...]', '[...]'],
                ['Matériaux & Sécurité', '[...]', '[...]'],
              ],
            },
          },
          {
            title: 'Étape B2 — Croquis et esquisses d’idées de conception',
            content: `<p><strong>Consigne :</strong> <strong>Réalisez</strong> ci-dessous le dessin / croquis annoté de votre idée principale de conception pour « ${unitTitle} » (indiquez les parties principales, les matériaux et les dimensions approximatives). Vous pouvez aussi importer un croquis papier photographié dans la zone d’import en bas du dossier.</p>`,
            criterionReference: `Critère B : ii.`,
            strandIndex: 'ii',
            strandText: cleanStrand(cB.strands[1]),
            type: 'drawing',
            difficulty: 'moyen',
            workspaceNeeded: true,
          },
          {
            title: 'Étape B3 — Vérification et justification du choix final',
            content: `<p><strong>Affirmation (Vrai ou Faux) :</strong> Le choix de la conception finale doit être justifié uniquement par sa beauté visuelle, sans référence aux critères mesurables du cahier des charges.</p><p><strong>Consigne :</strong> <strong>Indiquez</strong> si cette affirmation est vraie ou fausse puis <strong>justifiez</strong> brièvement le choix de votre conception finale par rapport à votre cahier des charges.</p>`,
            criterionReference: `Critère B : iii.`,
            strandIndex: 'iii',
            strandText: cleanStrand(cB.strands[2]),
            type: 'true_false',
            difficulty: 'facile',
            correctAnswer: 'Faux',
          },
          {
            title: 'Étape B4 — Schéma de planification détaillé (dessin coté)',
            content: `<p><strong>Consigne :</strong> <strong>Dessinez</strong> le schéma technique / plan de réalisation détaillé de votre solution finale retenue (vues, cotes principales, assemblages, matériaux ou étapes clés).</p>`,
            criterionReference: `Critère B : iv.`,
            strandIndex: 'iv',
            strandText: cleanStrand(cB.strands[3]),
            type: 'drawing',
            difficulty: 'difficile',
            workspaceNeeded: true,
          },
        ],
      },
      {
        criterion: 'C',
        criterionName: cC.criterionName,
        maxPoints: 8,
        strands: cC.strands,
        rubricRows: cC.rubricRows,
        exercises: [
          {
            title: 'Étape C1 — Plan logique de fabrication (temps et ressources)',
            content: `<p><strong>Consigne :</strong> <strong>Élaborez</strong> étape par étape votre plan de réalisation afin qu’un pair puisse fabriquer votre solution « ${unitTitle} » sans erreur.</p>`,
            criterionReference: `Critère C : i.`,
            strandIndex: 'i',
            strandText: cleanStrand(cC.strands[0]),
            type: 'open',
            difficulty: 'moyen',
            interactiveModule: {
              type: 'table',
              title: 'Plan de fabrication et gestion du temps (Critère C — i)',
              instructions: 'Complétez les étapes, les outils/matériaux nécessaires et la durée estimée.',
              tableHeaders: ['Étape', 'Action précise à réaliser', 'Matériaux / Outils / Logiciels', 'Durée'],
              tableRows: [
                ['Étape 1', '[...]', '[...]', '[...]'],
                ['Étape 2', '[...]', '[...]', '[...]'],
                ['Étape 3', '[...]', '[...]', '[...]'],
              ],
            },
          },
          {
            title: 'Étape C2 — Suivi technique, réalisation du prototype et justification des modifications',
            content: `<p><strong>Consigne :</strong> <strong>Décrivez</strong> les compétences techniques mises en œuvre lors de la création de votre solution « ${unitTitle} », puis <strong>justifiez</strong> chaque modification apportée au plan ou au design initial. N’oubliez pas d’importer les photos/vidéos/fichiers de votre prototype dans la zone d’import du Dossier de conception ci-dessous.</p>`,
            criterionReference: `Critère C : ii., iii. et iv.`,
            strandIndex: 'iv',
            strandText: cleanStrand(cC.strands[3]),
            type: 'open',
            difficulty: 'difficile',
            subQuestions: [
              {
                id: 'sub_c_1',
                label: '1)',
                content: '<p><strong>Décrivez</strong> les techniques, outils ou logiciels utilisés et les précautions de sécurité respectées.</p>',
                strandIndex: 'ii',
                strandText: cleanStrand(cC.strands[1]),
                type: 'open',
              },
              {
                id: 'sub_c_2',
                label: '2)',
                content: '<p><strong>Expliquez et justifiez</strong> les modifications apportées par rapport à votre schéma de planification initial.</p>',
                strandIndex: 'iv',
                strandText: cleanStrand(cC.strands[3]),
                type: 'open',
              },
            ],
          },
        ],
      },
      {
        criterion: 'D',
        criterionName: cD.criterionName,
        maxPoints: 8,
        strands: cD.strands,
        rubricRows: cD.rubricRows,
        exercises: [
          {
            title: 'Étape D1 — Protocole d’essai et évaluation face au cahier des charges',
            content: `<p><strong>Consigne :</strong> <strong>Concevez</strong> vos tests de validation et <strong>notez</strong> les résultats obtenus pour évaluer objectivement votre solution « ${unitTitle} ».</p>`,
            criterionReference: `Critère D : i. et ii.`,
            strandIndex: 'i',
            strandText: cleanStrand(cD.strands[0]),
            type: 'open',
            difficulty: 'moyen',
            interactiveModule: {
              type: 'table',
              title: 'Grille de tests et d’évaluation critique (Critère D — i & ii)',
              instructions: 'Décrivez chaque test effectué, le résultat mesuré et le verdict face au cahier des charges.',
              tableHeaders: ['Critère testé', 'Méthode d’essai (comment tester ?)', 'Résultat observé', 'Objectif atteint ? (Oui/Partiel/Non)'],
              tableRows: [
                ['Fonctionnement', '[...]', '[...]', '[...]'],
                ['Ergonomie / Utilisateur', '[...]', '[...]', '[...]'],
                ['Qualité & Finition', '[...]', '[...]', '[...]'],
              ],
            },
          },
          {
            title: 'Étape D2 — Bilan critique (QCM) et perspectives d’amélioration',
            content: `<p><strong>Consigne :</strong> Pour valider la réussite d’une solution en Design PEI (Critère D), quelle démarche est la plus rigoureuse ?</p>`,
            criterionReference: `Critère D : ii.`,
            strandIndex: 'ii',
            strandText: cleanStrand(cD.strands[1]),
            type: 'multiple_choice',
            difficulty: 'facile',
            options: [
              'Comparer les données recueillies lors des tests utilisateurs à chaque critère du cahier des charges',
              'Donner uniquement son avis personnel sans réaliser de test',
              'Modifier le cahier des charges après coup pour cacher les défauts',
              'Évaluer uniquement le temps passé sans vérifier si le prototype fonctionne',
            ],
            correctAnswer: 'Comparer les données recueillies lors des tests utilisateurs à chaque critère du cahier des charges',
          },
          {
            title: 'Étape D3 — Améliorations concrètes et impact sur le public cible',
            content: `<p><strong>Consigne :</strong> <strong>Expliquez</strong> de manière argumentée comment votre solution « ${unitTitle} » pourrait être améliorée et quel est son impact concret sur le client ou le public cible.</p>`,
            criterionReference: `Critère D : iii. et iv.`,
            strandIndex: 'iv',
            strandText: cleanStrand(cD.strands[3]),
            type: 'open',
            difficulty: 'difficile',
            subQuestions: [
              {
                id: 'sub_d_1',
                label: '1)',
                content: '<p><strong>Proposez</strong> au moins deux améliorations concrètes et réalistes issues de vos tests.</p>',
                strandIndex: 'iii',
                strandText: cleanStrand(cD.strands[2]),
                type: 'open',
              },
              {
                id: 'sub_d_2',
                label: '2)',
                content: '<p><strong>Évaluez</strong> l’impact positif (et les limites éventuelles) de votre solution sur le client ou la communauté.</p>',
                strandIndex: 'iv',
                strandText: cleanStrand(cD.strands[3]),
                type: 'open',
              },
            ],
          },
        ],
      },
    ];
  };

  // Tentative de personnalisation fine par IA pour coller exactement au thème de l'unité
  const fallbackDossier = buildStructuredFallback();
  try {
    const prompt = `Tu es un enseignant expert en Design du Programme d'Éducation Intermédiaire (PEI / IB MYP).
Tu dois personnaliser un DOSSIER DE CONCEPTION progressif complet (Critères A, B, C et D) autour d'UNE SEULE idée / d'UN SEUL projet concret lié à cette unité :
- Titre de l'unité : "${unitTitle}"
- Classe : ${gradeLevel}
- Énoncé de recherche : "${statementOfInquiry}"
- Contexte mondial : "${globalContext}"
- Concept clé : "${keyConcept}" | Concepts connexes : ${relatedConcepts.join(', ')}
- Contenu / Chapitres : "${chapters}"

Conserve la structure progressive A → B → C → D en 4 critères avec des exercices variés (QCM 4 choix, Vrai/Faux, Compléter les vides avec wordBank, Dessin/Croquis type "drawing", Tableaux à remplir et Rédaction), alignés sur les aspects i, ii, iii, iv.
Renvoie UNIQUEMENT un JSON valide avec :
{
  "projectIdea": "Nom court et concret du projet à concevoir par l'élève",
  "projectBrief": "2 phrases de mise en situation claire présentant le client/public cible et le défi de conception",
  "qcmA1": { "question": "...", "options": ["...", "...", "...", "..."], "correctAnswer": "..." },
  "fillBlanksA3": { "sentenceWithBlanks": "Phrase avec 4 vides ___ ...", "wordBank": ["m1", "m2", "m3", "m4", "intrus"] },
  "drawingB2": "Consigne précise du croquis d'idées pour ce projet",
  "trueFalseB3": { "statement": "Affirmation Vrai/Faux liée au projet", "correctAnswer": "Faux" },
  "drawingB4": "Consigne précise du schéma de planification coté",
  "qcmD2": { "question": "...", "options": ["...", "...", "...", "..."], "correctAnswer": "..." }
}`;

    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, task: 'evaluation_optimize' }),
    });
    if (res.ok) {
      const data = await res.json();
      const rawText: string = data?.text || data?.result || data?.response || '';
      const match = rawText.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        const idea = parsed.projectIdea ? stripHtmlTags(String(parsed.projectIdea)) : unitTitle;
        const brief = parsed.projectBrief ? stripHtmlTags(String(parsed.projectBrief)) : '';

        // Enrichir le dossier structuré avec le contexte exact généré par l'IA
        if (parsed.qcmA1?.question) {
          const opts = ensureFourQcmOptions(parsed.qcmA1.options);
          fallbackDossier[0].exercises[0] = {
            ...fallbackDossier[0].exercises[0],
            title: `Étape A1 — Besoin & problème : ${idea}`,
            content: formatProfessionalHtml(
              `<p><strong>Projet du Dossier de conception : ${idea}</strong>${brief ? ` — ${brief}` : ''}</p><p><strong>Consigne :</strong> ${stripHtmlTags(String(parsed.qcmA1.question))}</p>`
            ),
            options: opts,
            correctAnswer: opts.includes(stripHtmlTags(String(parsed.qcmA1.correctAnswer || '')))
              ? stripHtmlTags(String(parsed.qcmA1.correctAnswer))
              : opts[0],
          };
        }
        if (parsed.fillBlanksA3?.sentenceWithBlanks) {
          fallbackDossier[0].exercises[2] = {
            ...fallbackDossier[0].exercises[2],
            content: formatProfessionalHtml(
              `<p><strong>Consigne :</strong> <strong>Complétez</strong> les vides à l'aide des mots donnés ci-dessous :</p><p>${stripHtmlTags(String(parsed.fillBlanksA3.sentenceWithBlanks))}</p>`
            ),
            wordBank: Array.isArray(parsed.fillBlanksA3.wordBank) && parsed.fillBlanksA3.wordBank.length >= 3
              ? parsed.fillBlanksA3.wordBank.map((w: any) => stripHtmlTags(String(w)))
              : fallbackDossier[0].exercises[2].wordBank,
          };
        }
        if (parsed.drawingB2) {
          fallbackDossier[1].exercises[1] = {
            ...fallbackDossier[1].exercises[1],
            title: `Étape B2 — Croquis de conception : ${idea}`,
            content: formatProfessionalHtml(`<p><strong>Consigne :</strong> ${stripHtmlTags(String(parsed.drawingB2))}</p>`),
          };
        }
        if (parsed.trueFalseB3?.statement) {
          fallbackDossier[1].exercises[2] = {
            ...fallbackDossier[1].exercises[2],
            content: formatProfessionalHtml(
              `<p><strong>Vrai ou Faux :</strong> ${stripHtmlTags(String(parsed.trueFalseB3.statement))}</p><p><strong>Consigne :</strong> <strong>Indiquez</strong> si cette affirmation est vraie ou fausse puis <strong>justifiez</strong> brièvement votre réponse.</p>`
            ),
            correctAnswer: /vrai|true/i.test(String(parsed.trueFalseB3.correctAnswer || '')) ? 'Vrai' : 'Faux',
          };
        }
        if (parsed.drawingB4) {
          fallbackDossier[1].exercises[3] = {
            ...fallbackDossier[1].exercises[3],
            title: `Étape B4 — Plan de réalisation coté : ${idea}`,
            content: formatProfessionalHtml(`<p><strong>Consigne :</strong> ${stripHtmlTags(String(parsed.drawingB4))}</p>`),
          };
        }
        if (parsed.qcmD2?.question) {
          const optsD = ensureFourQcmOptions(parsed.qcmD2.options);
          fallbackDossier[3].exercises[1] = {
            ...fallbackDossier[3].exercises[1],
            content: formatProfessionalHtml(`<p><strong>Consigne :</strong> ${stripHtmlTags(String(parsed.qcmD2.question))}</p>`),
            options: optsD,
            correctAnswer: optsD.includes(stripHtmlTags(String(parsed.qcmD2.correctAnswer || '')))
              ? stripHtmlTags(String(parsed.qcmD2.correctAnswer))
              : optsD[0],
          };
        }
      }
    }
  } catch (err) {
    console.warn('Génération IA du Dossier de conception indisponible, utilisation de la trame complète A-B-C-D:', err);
  }

  return fallbackDossier;
}



