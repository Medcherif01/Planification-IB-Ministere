/**
 * Formateur typographique Mathématique & Scientifique pour les Évaluations Électroniques.
 *
 * Transforme systématiquement toute notation brute (LaTeX $...$, $$...$$, \(...\), \[...\],
 * \frac{a}{b}, \sqrt{x}, \vec{AB}, \times, \cdot, puissances x^2 / 10^{-3}, indices x_1 / u_{n+1},
 * formules chimiques H2O / CO2 / H2SO4 / SO4^2-, unités m/s^2 / cm^3 / mol·L^-1, opérateurs <=, >=, !=, ->)
 * en écriture mathématique et scientifique HTML lisible et rigoureuse (fractions empilées, racines,
 * exposants <sup>, indices <sub>, lettres grecques et symboles Unicode).
 *
 * Aucun symbole LaTeX brut ($, \(, \), \[, \], \frac, \sqrt, \times, \cdot, ^, _) ne reste visible.
 */

const LATEX_SYMBOLS: Record<string, string> = {
  // Opérateurs & relations
  times: '×',
  cdot: '·',
  div: '÷',
  pm: '±',
  mp: '∓',
  leq: '≤',
  le: '≤',
  leqslant: '≤',
  geq: '≥',
  ge: '≥',
  geqslant: '≥',
  neq: '≠',
  ne: '≠',
  approx: '≈',
  equiv: '≡',
  sim: '∼',
  simeq: '≃',
  cong: '≅',
  propto: '∝',
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  sum: '∑',
  prod: '∏',
  int: '∫',
  iint: '∬',
  oint: '∮',
  // Flèches
  rightarrow: '→',
  to: '→',
  longrightarrow: '⟶',
  leftarrow: '←',
  leftrightarrow: '↔',
  rightleftharpoons: '⇌',
  Rightarrow: '⇒',
  implies: '⇒',
  Leftarrow: '⇐',
  Leftrightarrow: '⇔',
  iff: '⇔',
  mapsto: '↦',
  uparrow: '↑',
  downarrow: '↓',
  // Ensembles & logique
  in: '∈',
  notin: '∉',
  subset: '⊂',
  subseteq: '⊆',
  supset: '⊃',
  supseteq: '⊇',
  cup: '∪',
  cap: '∩',
  emptyset: '∅',
  varnothing: '∅',
  forall: '∀',
  exists: '∃',
  neg: '¬',
  land: '∧',
  lor: '∨',
  // Géométrie & mesures
  angle: '∠',
  measuredangle: '∡',
  perp: '⊥',
  parallel: '∥',
  triangle: '△',
  degree: '°',
  circ: '°',
  prime: '′',
  dots: '…',
  ldots: '…',
  cdots: '⋯',
  vdots: '⋮',
  ddots: '⋱',
  therefore: '∴',
  because: '∵',
  // Lettres grecques minuscules
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'ϑ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  varpi: 'ϖ',
  rho: 'ρ',
  varrho: 'ϱ',
  sigma: 'σ',
  varsigma: 'ς',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  // Lettres grecques majuscules
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Upsilon: 'Υ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  // Fonctions standard
  sin: 'sin',
  cos: 'cos',
  tan: 'tan',
  cot: 'cot',
  sec: 'sec',
  csc: 'csc',
  arcsin: 'arcsin',
  arccos: 'arccos',
  arctan: 'arctan',
  sinh: 'sinh',
  cosh: 'cosh',
  tanh: 'tanh',
  ln: 'ln',
  log: 'log',
  exp: 'exp',
  lim: 'lim',
  max: 'max',
  min: 'min',
  sup: 'sup',
  inf: 'inf',
  det: 'det',
  gcd: 'PGCD',
  lcm: 'PPCM',
  deg: 'deg',
  mod: 'mod',
  pmod: 'mod',
};

const BLACKBOARD_BOLD: Record<string, string> = {
  R: 'ℝ',
  N: 'ℕ',
  Z: 'ℤ',
  Q: 'ℚ',
  C: 'ℂ',
  K: '𝕂',
  P: 'ℙ',
  E: '𝔼',
};

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  n: 'ⁿ', i: 'ⁱ', x: 'ˣ', y: 'ʸ', a: 'ᵃ', b: 'ᵇ', c: 'ᶜ',
  d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', j: 'ʲ', k: 'ᵏ',
  l: 'ˡ', m: 'ᵐ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ',
  u: 'ᵘ', v: 'ᵛ', w: 'ʷ', z: 'ᶻ',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎',
  a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ',
  m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ',
  u: 'ᵤ', v: 'ᵥ', x: 'ₓ',
};

/**
 * Lit un argument entre accolades `{...}` (avec gestion des accolades imbriquées)
 * à partir de l'index `startIdx`. Retourne `{ value, endIdx }` ou `null`.
 */
function readBracedArg(input: string, startIdx: number): { value: string; endIdx: number } | null {
  let i = startIdx;
  while (i < input.length && /\s/.test(input[i])) i++;
  if (i >= input.length) return null;

  if (input[i] !== '{') {
    // Argument court sur un caractère ou commande \xxx
    if (input[i] === '\\') {
      const m = input.slice(i).match(/^\\[a-zA-Z]+/);
      if (m) return { value: m[0], endIdx: i + m[0].length };
    }
    return { value: input[i], endIdx: i + 1 };
  }

  let depth = 0;
  const contentStart = i + 1;
  for (; i < input.length; i++) {
    if (input[i] === '{') depth++;
    else if (input[i] === '}') {
      depth--;
      if (depth === 0) {
        return { value: input.slice(contentStart, i), endIdx: i + 1 };
      }
    }
  }
  return { value: input.slice(contentStart), endIdx: input.length };
}

/**
 * Lit un argument optionnel entre crochets `[...]` à partir de `startIdx`.
 */
function readBracketArg(input: string, startIdx: number): { value: string; endIdx: number } | null {
  let i = startIdx;
  while (i < input.length && /\s/.test(input[i])) i++;
  if (i >= input.length || input[i] !== '[') return null;

  let depth = 0;
  const contentStart = i + 1;
  for (; i < input.length; i++) {
    if (input[i] === '[') depth++;
    else if (input[i] === ']') {
      depth--;
      if (depth === 0) {
        return { value: input.slice(contentStart, i), endIdx: i + 1 };
      }
    }
  }
  return null;
}

/**
 * Formate une expression chimique dans `\ce{...}` (ex: H2O, SO4^2-, Fe^2+, ->, <->).
 */
function formatChemistryExprToHtml(expr: string): string {
  let s = expr.trim();
  s = s.replace(/<=>|<->/g, ' ⇌ ').replace(/->/g, ' → ').replace(/<-/g, ' ← ');
  // Exposants de charge explicites : ^2+, ^2-, ^+, ^-
  s = s.replace(/\^\{([^}]+)\}/g, '<sup>$1</sup>');
  s = s.replace(/\^([0-9]*[+-])/g, '<sup>$1</sup>');
  // Indices après élément chimique ou parenthèse fermante : H2O, Ca(OH)2, SO4
  s = s.replace(/([A-Z][a-z]?|\))(\d+)/g, '$1<sub>$2</sub>');
  return s;
}

/**
 * Convertit le cœur d'une expression mathématique LaTeX (sans les délimiteurs $...$) en HTML typographique.
 */
function renderLatexCoreToHtml(raw: string): string {
  if (!raw) return '';
  let expr = raw.trim();

  // Retirer les commandes purement décoratives ou d'espacement
  expr = expr
    .replace(/\\displaystyle\b/g, '')
    .replace(/\\textstyle\b/g, '')
    .replace(/\\scriptstyle\b/g, '')
    .replace(/\\left\s*([()[\]|.]|\\\{|\\\})/g, (_, d) => (d === '.' ? '' : d.replace(/^\\/, '')))
    .replace(/\\right\s*([()[\]|.]|\\\{|\\\})/g, (_, d) => (d === '.' ? '' : d.replace(/^\\/, '')))
    .replace(/\\big[lrmg]?\s*([()[\]|]|\\\{|\\\})/g, (_, d) => d.replace(/^\\/, ''))
    .replace(/\\Big[lrmg]?\s*([()[\]|]|\\\{|\\\})/g, (_, d) => d.replace(/^\\/, ''))
    .replace(/\\\{/g, '{')
    .replace(/\\\}/g, '}')
    .replace(/\\,/g, '\u202F')
    .replace(/\\;/g, ' ')
    .replace(/\\:/g, ' ')
    .replace(/\\!/g, '')
    .replace(/\\quad/g, ' ')
    .replace(/\\qquad/g, '  ')
    .replace(/\\\s/g, ' ')
    .replace(/\\\\/g, '<br/>')
    .replace(/\\%/g, '%');

  // Traitement récursif des commandes structurelles (\frac, \sqrt, \vec, \overline, \widehat, \text, \ce, \mathbb)
  let out = '';
  let i = 0;
  while (i < expr.length) {
    if (expr[i] === '\\') {
      const cmdMatch = expr.slice(i).match(/^\\([a-zA-Z]+)/);
      if (cmdMatch) {
        const cmd = cmdMatch[1];
        const afterCmd = i + cmdMatch[0].length;

        if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac' || cmd === 'cfrac') {
          const num = readBracedArg(expr, afterCmd);
          if (num) {
            const den = readBracedArg(expr, num.endIdx);
            if (den) {
              out += `<span class="math-frac"><span class="math-num">${renderLatexCoreToHtml(num.value)}</span><span class="math-den">${renderLatexCoreToHtml(den.value)}</span></span>`;
              i = den.endIdx;
              continue;
            }
          }
        }

        if (cmd === 'sqrt') {
          const optIdx = readBracketArg(expr, afterCmd);
          const arg = readBracedArg(expr, optIdx ? optIdx.endIdx : afterCmd);
          if (arg) {
            const rootPrefix = optIdx ? `<sup class="math-root-index">${renderLatexCoreToHtml(optIdx.value)}</sup>` : '';
            out += `${rootPrefix}<span class="math-sqrt"><span class="math-radical">√</span><span class="math-radicand">${renderLatexCoreToHtml(arg.value)}</span></span>`;
            i = arg.endIdx;
            continue;
          }
        }

        if (cmd === 'vec' || cmd === 'overrightarrow') {
          const arg = readBracedArg(expr, afterCmd);
          if (arg) {
            out += `<span class="math-vec">${renderLatexCoreToHtml(arg.value)}</span>`;
            i = arg.endIdx;
            continue;
          }
        }

        if (cmd === 'overline' || cmd === 'bar') {
          const arg = readBracedArg(expr, afterCmd);
          if (arg) {
            out += `<span class="math-overline">${renderLatexCoreToHtml(arg.value)}</span>`;
            i = arg.endIdx;
            continue;
          }
        }

        if (cmd === 'widehat' || cmd === 'hat') {
          const arg = readBracedArg(expr, afterCmd);
          if (arg) {
            out += `<span class="math-hat">${renderLatexCoreToHtml(arg.value)}</span>`;
            i = arg.endIdx;
            continue;
          }
        }

        if (cmd === 'ce' || cmd === 'chem') {
          const arg = readBracedArg(expr, afterCmd);
          if (arg) {
            out += `<span class="math-chem">${formatChemistryExprToHtml(arg.value)}</span>`;
            i = arg.endIdx;
            continue;
          }
        }

        if (cmd === 'mathbb') {
          const arg = readBracedArg(expr, afterCmd);
          if (arg) {
            const mapped = BLACKBOARD_BOLD[arg.value.trim()] || arg.value.trim();
            out += mapped;
            i = arg.endIdx;
            continue;
          }
        }

        if (
          cmd === 'text' ||
          cmd === 'textrm' ||
          cmd === 'mathrm' ||
          cmd === 'operatorname' ||
          cmd === 'unit' ||
          cmd === 'units' ||
          cmd === 'si'
        ) {
          const arg = readBracedArg(expr, afterCmd);
          if (arg) {
            out += `<span class="math-text">${arg.value}</span>`;
            i = arg.endIdx;
            continue;
          }
        }

        if (cmd === 'mathbf' || cmd === 'textbf' || cmd === 'boldsymbol') {
          const arg = readBracedArg(expr, afterCmd);
          if (arg) {
            out += `<strong>${renderLatexCoreToHtml(arg.value)}</strong>`;
            i = arg.endIdx;
            continue;
          }
        }

        if (cmd === 'textit' || cmd === 'mathit') {
          const arg = readBracedArg(expr, afterCmd);
          if (arg) {
            out += `<em>${renderLatexCoreToHtml(arg.value)}</em>`;
            i = arg.endIdx;
            continue;
          }
        }

        if (cmd === 'begin' || cmd === 'end') {
          const arg = readBracedArg(expr, afterCmd);
          if (arg) {
            if (cmd === 'begin' && /cases/i.test(arg.value)) out += '{ ';
            i = arg.endIdx;
            continue;
          }
        }

        if (LATEX_SYMBOLS[cmd] !== undefined) {
          out += LATEX_SYMBOLS[cmd];
          i = afterCmd;
          continue;
        }

        // Commande inconnue : garder son argument éventuel proprement sans le backslash
        const fallbackArg = expr[afterCmd] === '{' ? readBracedArg(expr, afterCmd) : null;
        if (fallbackArg) {
          out += renderLatexCoreToHtml(fallbackArg.value);
          i = fallbackArg.endIdx;
        } else {
          out += cmd;
          i = afterCmd;
        }
        continue;
      }
    }

    // Exposant : ^{...} ou ^x
    if (expr[i] === '^') {
      if (expr.slice(i + 1).startsWith('\\circ') || expr.slice(i + 1).startsWith('{\\circ}')) {
        out += '°';
        i += expr.slice(i + 1).startsWith('{\\circ}') ? 8 : 6;
        continue;
      }
      const arg = readBracedArg(expr, i + 1);
      if (arg) {
        const renderedSup = renderLatexCoreToHtml(arg.value).replace(/^-/, '−');
        out += `<sup>${renderedSup}</sup>`;
        i = arg.endIdx;
        continue;
      }
    }

    // Indice : _{...} ou _x
    if (expr[i] === '_') {
      const arg = readBracedArg(expr, i + 1);
      if (arg) {
        out += `<sub>${renderLatexCoreToHtml(arg.value)}</sub>`;
        i = arg.endIdx;
        continue;
      }
    }

    // Accolades de regroupement résiduelles
    if (expr[i] === '{' || expr[i] === '}') {
      i++;
      continue;
    }

    out += expr[i];
    i++;
  }

  // Nettoyage final des opérateurs ASCII dans l'expression mathématique
  out = out
    .replace(/<=>/g, '⇔')
    .replace(/<->/g, '↔')
    .replace(/=>/g, '⇒')
    .replace(/->/g, '→')
    .replace(/<=/g, '≤')
    .replace(/>=/g, '≥')
    .replace(/!=/g, '≠')
    .replace(/\+-/g, '±')
    .replace(/(\d|\)|[a-zA-Z])\s*\*\s*(\d|\(|[a-zA-Z])/g, '$1 × $2');

  return out;
}

// Liste des formules chimiques courantes (collège / lycée / PEI) pour formatage sûr en texte libre
const KNOWN_CHEMICAL_FORMULAS: Record<string, string> = {
  H2O: 'H<sub>2</sub>O',
  H2O2: 'H<sub>2</sub>O<sub>2</sub>',
  CO2: 'CO<sub>2</sub>',
  O2: 'O<sub>2</sub>',
  O3: 'O<sub>3</sub>',
  N2: 'N<sub>2</sub>',
  H2: 'H<sub>2</sub>',
  Cl2: 'Cl<sub>2</sub>',
  Br2: 'Br<sub>2</sub>',
  I2: 'I<sub>2</sub>',
  F2: 'F<sub>2</sub>',
  CH4: 'CH<sub>4</sub>',
  C2H6: 'C<sub>2</sub>H<sub>6</sub>',
  C2H4: 'C<sub>2</sub>H<sub>4</sub>',
  C3H8: 'C<sub>3</sub>H<sub>8</sub>',
  C4H10: 'C<sub>4</sub>H<sub>10</sub>',
  C6H12O6: 'C<sub>6</sub>H<sub>12</sub>O<sub>6</sub>',
  C12H22O11: 'C<sub>12</sub>H<sub>22</sub>O<sub>11</sub>',
  C2H5OH: 'C<sub>2</sub>H<sub>5</sub>OH',
  CH3COOH: 'CH<sub>3</sub>COOH',
  NH3: 'NH<sub>3</sub>',
  H2SO4: 'H<sub>2</sub>SO<sub>4</sub>',
  HNO3: 'HNO<sub>3</sub>',
  H3PO4: 'H<sub>3</sub>PO<sub>4</sub>',
  H2CO3: 'H<sub>2</sub>CO<sub>3</sub>',
  Na2CO3: 'Na<sub>2</sub>CO<sub>3</sub>',
  NaHCO3: 'NaHCO<sub>3</sub>',
  CaCO3: 'CaCO<sub>3</sub>',
  CaCl2: 'CaCl<sub>2</sub>',
  MgCl2: 'MgCl<sub>2</sub>',
  Fe2O3: 'Fe<sub>2</sub>O<sub>3</sub>',
  Fe3O4: 'Fe<sub>3</sub>O<sub>4</sub>',
  CuSO4: 'CuSO<sub>4</sub>',
  AgNO3: 'AgNO<sub>3</sub>',
  KMnO4: 'KMnO<sub>4</sub>',
  SO2: 'SO<sub>2</sub>',
  SO3: 'SO<sub>3</sub>',
  NO2: 'NO<sub>2</sub>',
  N2O: 'N<sub>2</sub>O',
  NH4Cl: 'NH<sub>4</sub>Cl',
  Al2O3: 'Al<sub>2</sub>O<sub>3</sub>',
  SiO2: 'SiO<sub>2</sub>',
  ZnCl2: 'ZnCl<sub>2</sub>',
  BaSO4: 'BaSO<sub>4</sub>',
};

const KNOWN_CHEM_REGEX = new RegExp(
  `\\b(${Object.keys(KNOWN_CHEMICAL_FORMULAS).join('|')})\\b`,
  'g'
);

/**
 * Formate les notations mathématiques & scientifiques dans un nœud de texte brut (hors balises HTML).
 */
function formatTextNodeMathAndScience(text: string): string {
  if (!text) return text;

  let s = text;

  // 1. Blocs LaTeX explicites : $$...$$ et \[...\]
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, inner) => {
    return `<span class="math-block">${renderLatexCoreToHtml(inner)}</span>`;
  });
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, inner) => {
    return `<span class="math-block">${renderLatexCoreToHtml(inner)}</span>`;
  });

  // 2. Blocs LaTeX en ligne : \(...\)
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, inner) => {
    return `<span class="math-inline">${renderLatexCoreToHtml(inner)}</span>`;
  });

  // 3. Blocs LaTeX délimités par $...$ (sans confondre avec des montants comme "$50 et $100")
  s = s.replace(/(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$/g, (full, inner) => {
    const trimmed = inner.trim();
    // Si c'est manifestement un prix suivi d'une autre devise (ex: "$50 ... $100"), ignorer
    if (/^\d[\d\s,.]*\s+(?:et|ou|and|or|à|to|pour|par|en|de|le|la|les)\s+/i.test(trimmed)) {
      return full;
    }
    return `<span class="math-inline">${renderLatexCoreToHtml(trimmed)}</span>`;
  });

  // 4. Si le texte hors délimiteurs contient encore des commandes LaTeX brutes (\frac, \sqrt, \vec, \times, \alpha...)
  //    On ne traite que les segments qui ne sont pas déjà dans un <span> généré ci-dessus
  const subParts = s.split(/(<[^>]+>)/g);
  let insideMathSpan = 0;

  const formattedParts = subParts.map(part => {
    if (part.startsWith('<')) {
      if (/^<span\s+class="math-/i.test(part)) insideMathSpan++;
      else if (/^<\/span>/i.test(part) && insideMathSpan > 0) insideMathSpan--;
      return part;
    }
    if (insideMathSpan > 0 || !part) return part;

    let t = part;

    // 4a. Commandes LaTeX structurelles hors délimiteurs ($...$)
    if (/\\(?:frac|dfrac|tfrac|sqrt|vec|overrightarrow|overline|widehat|ce|mathbb|text|mathrm|mathbf)\b/.test(t)) {
      t = t.replace(
        /\\(?:d|t)?frac\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}|\\sqrt(?:\[[^\]]+\])?\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}|\\(?:vec|overrightarrow|overline|widehat|ce|mathbb|text|mathrm|mathbf)\{[^{}]*\}/g,
        match => `<span class="math-inline">${renderLatexCoreToHtml(match)}</span>`
      );
    }

    // 4b. Commandes LaTeX symboliques hors délimiteurs (\times, \cdot, \leq, \pi, \Delta, \rightarrow...)
    t = t.replace(/\\([a-zA-Z]+)\b/g, (m, cmd) => {
      if (LATEX_SYMBOLS[cmd] !== undefined) return LATEX_SYMBOLS[cmd];
      return m;
    });

    // 4c. Racines carrées écrites sqrt(...)
    t = t.replace(
      /\bsqrt\(([^()]+)\)/gi,
      (_, inner) =>
        `<span class="math-sqrt"><span class="math-radical">√</span><span class="math-radicand">${inner}</span></span>`
    );

    // 4d. Multiplication explicite avec puissances de 10 (ex: 3 * 10^8, 6,02 * 10^-23)
    t = t.replace(/(\d+(?:[.,]\d+)?)\s*[*xX]\s*10\^\{?([+-]?\d+)\}?/g, (_, coef, exp) => {
      const cleanExp = String(exp).replace(/^-/, '−');
      return `${coef} × 10<sup>${cleanExp}</sup>`;
    });

    // 4e. Puissances avec accolades ou exposants numériques/signés (10^-3, x^2, cm^3, m/s^2, s^-1, x^{n+1})
    t = t.replace(/\^\{([^}]+)\}/g, (_, exp) => `<sup>${String(exp).replace(/^-/, '−')}</sup>`);
    t = t.replace(
      /([A-Za-z0-9\)°µΩπ])(\^)(-[0-9]+|[0-9]+[+-]?|[+-])(?![A-Za-z0-9])/g,
      (_, base, _caret, exp) => `${base}<sup>${String(exp).replace(/^-/, '−')}</sup>`
    );

    // 4f. Indices mathématiques explicites : x_{1}, u_{n+1}, v_0, R_1 (sans casser les identifiants snake_case longs)
    t = t.replace(/([A-Za-z])_\{([^}]+)\}/g, '$1<sub>$2</sub>');
    t = t.replace(/(^|[\s(=+\-×÷,;:])([A-Za-z])_([0-9]+|[ijkmn])(?![A-Za-z0-9_])/g, '$1$2<sub>$3</sub>');

    // 4g. Formules chimiques courantes & ions : Ca(OH)2, H2O, CO2, SO4^2-, H3O+, OH-, Fe^2+
    t = t.replace(/\bCa\(OH\)2\b/g, 'Ca(OH)<sub>2</sub>');
    t = t.replace(/\bFe\(OH\)2\b/g, 'Fe(OH)<sub>2</sub>');
    t = t.replace(/\bFe\(OH\)3\b/g, 'Fe(OH)<sub>3</sub>');
    t = t.replace(/\bCu\(OH\)2\b/g, 'Cu(OH)<sub>2</sub>');
    t = t.replace(/\bMg\(OH\)2\b/g, 'Mg(OH)<sub>2</sub>');
    t = t.replace(/\bAl\(OH\)3\b/g, 'Al(OH)<sub>3</sub>');
    t = t.replace(/\b(SO4|CO3|PO4|NO3|NH4|H3O|OH)(\^?)([23]?[+-])(?![A-Za-z0-9])/g, (_, base, _c, charge) => {
      const formattedBase = base.replace(/([A-Za-z])(\d+)/g, '$1<sub>$2</sub>');
      return `${formattedBase}<sup>${charge.replace('-', '−')}</sup>`;
    });
    t = t.replace(/\b(Fe|Cu|Zn|Ca|Mg|Al|Na|K|Ag|Cl|H)\^([23]?[+-])(?![A-Za-z0-9])/g, (_, el, charge) => {
      return `${el}<sup>${charge.replace('-', '−')}</sup>`;
    });
    t = t.replace(KNOWN_CHEM_REGEX, match => KNOWN_CHEMICAL_FORMULAS[match] || match);

    // 4h. Opérateurs mathématiques ASCII en texte libre
    t = t
      .replace(/<=>/g, '⇔')
      .replace(/<->/g, '↔')
      .replace(/(^|\s)=>(\s|$)/g, '$1⇒$2')
      .replace(/(^|\s)->(\s|$)/g, '$1→$2')
      .replace(/(^|\s)<=(\s|\d|[a-zA-Z(])/g, '$1≤$2')
      .replace(/(^|\s)>=(\s|\d|[a-zA-Z(])/g, '$1≥$2')
      .replace(/(^|\s)!=(\s|\d|[a-zA-Z(])/g, '$1≠$2')
      .replace(/(\d|\))\s*\*\s*(\d|\()/g, '$1 × $2')
      .replace(/\bpi\b(?=\s*[×*/+\-)^])/g, 'π');

    return t;
  });

  return formattedParts.join('');
}

/**
 * Formate un contenu HTML (déjà nettoyé) afin que toute écriture mathématique et scientifique
 * soit affichée proprement (fractions empilées, exposants, indices, racines, symboles, chimie),
 * sans jamais toucher aux attributs HTML (src, href, class, etc.).
 */
export function formatMathAndScienceToHtml(html: string): string {
  if (!html) return '';

  // Protéger les balises HTML existantes et ne traiter que les nœuds textuels
  const tokens = html.split(/(<[^>]+>)/g);
  let skipDepth = 0;

  return tokens
    .map(token => {
      if (token.startsWith('<')) {
        if (/^<(?:script|style|svg)\b/i.test(token) && !/\/>$/.test(token)) skipDepth++;
        else if (/^<\/(?:script|style|svg)\b/i.test(token)) skipDepth = Math.max(0, skipDepth - 1);
        return token;
      }
      if (skipDepth > 0 || !token) return token;
      return formatTextNodeMathAndScience(token);
    })
    .join('');
}

function toUnicodeSuperscript(str: string): string {
  return str
    .split('')
    .map(ch => SUPERSCRIPT_MAP[ch] ?? ch)
    .join('');
}

function toUnicodeSubscript(str: string): string {
  return str
    .split('')
    .map(ch => SUBSCRIPT_MAP[ch] ?? ch)
    .join('');
}

/**
 * Convertit une chaîne (titre, option QCM, légende...) en texte brut propre avec
 * écriture mathématique et scientifique Unicode (², ³, ⁻¹, ₂, ×, ÷, ≤, ≥, ≠, √, π, →),
 * sans aucun symbole LaTeX brut ($...$, \frac, \sqrt, etc.).
 */
export function formatMathAndSciencePlainText(raw?: string): string {
  if (!raw) return '';
  let html = formatMathAndScienceToHtml(raw);

  // Convertir les fractions empilées en (num)/(den) ou num/den lisible
  html = html.replace(
    /<span class="math-frac"><span class="math-num">([\s\S]*?)<\/span><span class="math-den">([\s\S]*?)<\/span><\/span>/gi,
    (_, n, d) => {
      const cleanN = n.replace(/<[^>]+>/g, '').trim();
      const cleanD = d.replace(/<[^>]+>/g, '').trim();
      const nPart = cleanN.length > 2 && /[+\-\s]/.test(cleanN) ? `(${cleanN})` : cleanN;
      const dPart = cleanD.length > 2 && /[+\-\s]/.test(cleanD) ? `(${cleanD})` : cleanD;
      return `${nPart}/${dPart}`;
    }
  );

  // Convertir les racines carrées
  html = html.replace(
    /<span class="math-sqrt"><span class="math-radical">√<\/span><span class="math-radicand">([\s\S]*?)<\/span><\/span>/gi,
    (_, inner) => {
      const cleanInner = inner.replace(/<[^>]+>/g, '').trim();
      return cleanInner.length <= 2 ? `√${cleanInner}` : `√(${cleanInner})`;
    }
  );

  // Convertir <sup> et <sub> en exposants / indices Unicode
  html = html.replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, (_, inner) => toUnicodeSuperscript(inner.replace(/<[^>]+>/g, '')));
  html = html.replace(/<sub[^>]*>([\s\S]*?)<\/sub>/gi, (_, inner) => toUnicodeSubscript(inner.replace(/<[^>]+>/g, '')));

  // Retirer toutes les autres balises HTML
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}
