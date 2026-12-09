import { generate } from '../src/generate';
import { parse, tokenize } from '../src/parser';
import {
  type WgslStructLayout,
  generateWgslDts,
  linkWesl,
  lintWgsl,
  minifyWgsl,
  parseWgsl,
  reflectWgsl,
  tokenizeWgsl,
} from '../src/wgsl/index';
import { type LangMode, PRESETS } from './presets';

const editor = document.getElementById('editor') as HTMLTextAreaElement;
const gutter = document.getElementById('gutter') as HTMLPreElement;
const editorLabel = document.getElementById('editor-label') as HTMLSpanElement;
const parseStats = document.getElementById('parse-stats') as HTMLSpanElement;
const presetSelect = document.getElementById(
  'preset-select',
) as HTMLSelectElement;
const outputTabs = document.getElementById('output-tabs') as HTMLDivElement;
const outputBody = document.getElementById('output-body') as HTMLDivElement;
const copyOutBtn = document.getElementById('copy-out-btn') as HTMLButtonElement;
const shareBtn = document.getElementById('share-btn') as HTMLButtonElement;
const themeBtn = document.getElementById('theme-btn') as HTMLButtonElement;
const langButtons = [
  ...document.querySelectorAll<HTMLButtonElement>('[data-lang]'),
];

let lang: LangMode = 'wgsl';
let activeTab = 'layout';
let lastCopyable = '';
const weslConditions: Record<string, boolean> = { ENABLE_FOG: true };

const WGSL_TABS = [
  { id: 'layout', label: 'Layout & .d.ts' },
  { id: 'lint', label: 'Lint' },
  { id: 'ast', label: 'AST' },
  { id: 'tokens', label: 'Tokens' },
  { id: 'wesl', label: 'WESL & Minify' },
];

const JS_TABS = [
  { id: 'ast', label: 'AST' },
  { id: 'tokens', label: 'Tokens' },
  { id: 'codegen', label: 'Codegen' },
];

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const syncGutter = (): void => {
  const count = editor.value.split('\n').length;
  const lines: string[] = [];
  for (let i = 1; i <= count; i++) lines.push(String(i));
  gutter.textContent = lines.join('\n');
};

const jumpToLine = (line: number): void => {
  const parts = editor.value.split('\n');
  let offset = 0;
  for (let i = 0; i < Math.min(line - 1, parts.length); i++) {
    offset += parts[i].length + 1;
  }
  editor.focus();
  editor.setSelectionRange(offset, offset + (parts[line - 1]?.length ?? 0));
};

const renderAstNode = (
  key: string | null,
  value: unknown,
  depth: number,
): HTMLElement => {
  if (value === null || typeof value !== 'object') {
    const row = el('div', 'ast-leaf');
    if (key !== null) {
      row.append(el('span', 'ast-key', `${key}: `));
    }
    const cls =
      typeof value === 'string'
        ? 'ast-str'
        : typeof value === 'number'
        ? 'ast-num'
        : 'ast-kind';
    row.append(
      el(
        'span',
        cls,
        typeof value === 'string' ? JSON.stringify(value) : String(value),
      ),
    );
    return row;
  }

  const details = el('details');
  if (depth < 2) details.open = true;
  const summary = el('summary');
  if (key !== null) summary.append(el('span', 'ast-key', `${key}: `));

  if (Array.isArray(value)) {
    summary.append(el('span', 'ast-kind', `Array(${value.length})`));
    details.append(summary);
    value.forEach((item, idx) =>
      details.append(renderAstNode(String(idx), item, depth + 1)),
    );
    return details;
  }

  const obj = value as Record<string, unknown>;
  const entries = Object.entries(obj).filter(([k]) => k !== 'tokens');
  const tag =
    typeof obj.kind === 'string'
      ? obj.kind
      : typeof obj.type === 'string'
      ? obj.type
      : 'Object';
  const nameHint = typeof obj.name === 'string' ? ` "${obj.name}"` : '';
  summary.append(
    el('span', 'ast-kind', `${tag}${nameHint} {${entries.length}}`),
  );
  details.append(summary);
  for (const [k, v] of entries) {
    details.append(renderAstNode(k, v, depth + 1));
  }
  return details;
};

interface Segment {
  start: number;
  end: number;
  kind: 'field' | 'hole';
  label: string;
  typeText?: string;
  colorIdx: number;
}

const renderStructRuler = (layout: WgslStructLayout): HTMLElement => {
  const card = el('div', 'card');
  const head = el('div', 'card-head');
  head.append(
    el('span', 'card-title', `struct ${layout.name}`),
    el(
      'span',
      'card-meta',
      `size: ${layout.size} B · align: ${layout.align} B · ${layout.fields.length} fields`,
    ),
  );
  card.append(head);

  const scale = el('div', 'ruler-scale');
  scale.append(el('span', '', 'off'));
  for (let b = 0; b < 16; b++) scale.append(el('span', '', String(b)));
  card.append(scale);

  const segs: Segment[] = [];
  let cursor = 0;
  layout.fields.forEach((f, idx) => {
    if (f.offset > cursor) {
      segs.push({
        start: cursor,
        end: f.offset,
        kind: 'hole',
        label: `pad ${f.offset - cursor} B`,
        colorIdx: 0,
      });
    }
    segs.push({
      start: f.offset,
      end: f.offset + f.size,
      kind: 'field',
      label: f.name,
      typeText: `${f.type} (${f.size} B)`,
      colorIdx: idx % 3,
    });
    cursor = f.offset + f.size;
  });
  if (layout.size > cursor) {
    segs.push({
      start: cursor,
      end: layout.size,
      kind: 'hole',
      label: `tail pad ${layout.size - cursor} B`,
      colorIdx: 0,
    });
  }

  const totalRows = Math.max(1, Math.ceil(layout.size / 16));
  for (let r = 0; r < totalRows; r++) {
    const rowStart = r * 16;
    const rowEnd = rowStart + 16;
    const row = el('div', 'ruler-row');
    row.append(el('span', 'row-off', `${rowStart}`));

    for (const seg of segs) {
      const s = Math.max(seg.start, rowStart);
      const e = Math.min(seg.end, rowEnd);
      if (s >= e) continue;
      const colStart = s - rowStart + 2;
      const colSpan = e - s;
      const cell = el(
        'div',
        seg.kind === 'hole'
          ? 'mem-cell mem-hole'
          : `mem-cell mem-field c${seg.colorIdx}`,
      );
      cell.style.gridColumn = `${colStart} / span ${colSpan}`;
      cell.title =
        seg.kind === 'hole'
          ? `Implicit padding: bytes ${seg.start}..${seg.end} (${
              seg.end - seg.start
            } B)`
          : `${seg.label}: ${seg.typeText} @ offset ${seg.start}`;
      cell.textContent = seg.label;
      if (seg.typeText && colSpan >= 6) {
        cell.append(el('span', 'mem-type', seg.typeText));
      }
      row.append(cell);
    }
    card.append(row);
  }

  return card;
};

const extractConditionNames = (source: string): string[] => {
  const names = new Set<string>();
  for (const m of source.matchAll(/@if\s*\(([^)]+)\)/g)) {
    for (const id of m[1].matchAll(/\b[A-Z_]\w*\b/gi)) {
      names.add(id[0]);
    }
  }
  return [...names];
};

const renderTabs = (lintCount: number): void => {
  const tabs = lang === 'wgsl' ? WGSL_TABS : JS_TABS;
  if (!tabs.some((t) => t.id === activeTab)) activeTab = tabs[0].id;
  outputTabs.innerHTML = '';
  for (const t of tabs) {
    const btn = el(
      'button',
      `tab-btn${t.id === activeTab ? ' is-active' : ''}`,
      t.label,
    );
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(t.id === activeTab));
    if (t.id === 'lint' && lintCount > 0) {
      btn.append(el('span', 'tab-pill', String(lintCount)));
    }
    btn.addEventListener('click', () => {
      activeTab = t.id;
      run();
    });
    outputTabs.append(btn);
  }
};

const run = (): void => {
  const src = editor.value;
  syncGutter();
  lastCopyable = '';
  copyOutBtn.hidden = true;
  outputBody.innerHTML = '';

  const t0 = performance.now();

  if (lang === 'wgsl') {
    try {
      const mod = parseWgsl(src);
      const diags = lintWgsl(mod);
      const refl = reflectWgsl(mod);
      const elapsed = performance.now() - t0;
      parseStats.textContent = `${elapsed.toFixed(2)} ms · ${
        mod.tokens.length
      } tokens · ${mod.declarations.length} decls`;
      renderTabs(diags.length);

      if (activeTab === 'layout') {
        const structs = Object.values(refl.structs);
        if (structs.length === 0) {
          outputBody.append(
            el(
              'div',
              'ok-banner',
              'No WGSL struct declarations found in this module.',
            ),
          );
        } else {
          for (const s of structs) outputBody.append(renderStructRuler(s));
        }

        if (refl.bindings.length > 0 || refl.entryPoints.length > 0) {
          const metaCard = el('div', 'card');
          metaCard.append(el('div', 'card-title', 'Bindings & Entry Points'));
          const chips = el('div', 'chips');
          chips.style.marginTop = '8px';
          for (const b of refl.bindings) {
            const c = el('span', 'chip');
            c.append(
              el('span', 'chip-kind', `@g(${b.group})@b(${b.binding})`),
              `${b.name}: ${b.type}`,
            );
            chips.append(c);
          }
          for (const ep of refl.entryPoints) {
            const c = el('span', 'chip');
            c.append(el('span', 'chip-kind', `@${ep.stage}`), `${ep.name}()`);
            chips.append(c);
          }
          metaCard.append(chips);
          outputBody.append(metaCard);
        }

        const dts = generateWgslDts(refl);
        lastCopyable = dts;
        copyOutBtn.hidden = false;
        const dtsCard = el('div', 'card');
        dtsCard.append(el('div', 'card-head', undefined));
        dtsCard.firstElementChild!.append(
          el('span', 'card-title', 'Generated TypeScript Layout (.d.ts)'),
          el('span', 'card-meta', 'W3C Table 15.4.1'),
        );
        dtsCard.append(el('pre', 'code-block', dts));
        outputBody.append(dtsCard);
      } else if (activeTab === 'lint') {
        if (diags.length === 0) {
          outputBody.append(
            el(
              'div',
              'ok-banner',
              '0 diagnostics — no reverse smoothstep, struct shadowing, or duplicate bindings.',
            ),
          );
        } else {
          for (const d of diags) {
            const box = el(
              'div',
              `diag${d.severity === 'warning' ? ' diag-warn' : ''}`,
            );
            const top = el('div', 'diag-top');
            top.append(
              el('span', 'diag-rule', d.rule),
              el('span', 'diag-loc', `line ${d.line}:${d.column}`),
            );
            box.append(top, el('div', 'diag-msg', d.message));
            box.addEventListener('click', () => jumpToLine(d.line));
            outputBody.append(box);
          }
        }
      } else if (activeTab === 'ast') {
        const tree = el('div', 'ast-tree');
        tree.append(renderAstNode('WgslModule', mod, 0));
        outputBody.append(tree);
      } else if (activeTab === 'tokens') {
        const tokens = tokenizeWgsl(src, { includeComments: true });
        const chips = el('div', 'chips');
        for (const tok of tokens) {
          const c = el('span', 'chip');
          c.title = `line ${tok.line}:${tok.column}`;
          c.append(el('span', 'chip-kind', tok.kind), tok.value || 'EOF');
          chips.append(c);
        }
        outputBody.append(chips);
      } else if (activeTab === 'wesl') {
        const condNames = extractConditionNames(src);
        if (condNames.length > 0) {
          const bar = el('div', 'cond-bar');
          bar.append(el('span', 'pane-meta', 'WESL @if flags:'));
          for (const name of condNames) {
            if (!(name in weslConditions)) weslConditions[name] = true;
            const lbl = el('label', 'cond-item');
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = weslConditions[name];
            cb.addEventListener('change', () => {
              weslConditions[name] = cb.checked;
              run();
            });
            lbl.append(cb, name);
            bar.append(lbl);
          }
          outputBody.append(bar);
        }

        const linked = linkWesl({
          rootModuleName: 'main',
          weslSrc: { 'main.wesl': src },
          conditions: weslConditions,
          dce: true,
        });
        const min = minifyWgsl(linked.code);
        lastCopyable = linked.code;
        copyOutBtn.hidden = false;

        const linkCard = el('div', 'card');
        const linkHead = el('div', 'card-head');
        linkHead.append(
          el('span', 'card-title', 'Linked WESL Output'),
          el(
            'span',
            'card-meta',
            linked.strippedDeclarations.length
              ? `stripped: ${linked.strippedDeclarations.join(', ')}`
              : '0 declarations stripped',
          ),
        );
        linkCard.append(linkHead, el('pre', 'code-block', linked.code));
        outputBody.append(linkCard);

        const minCard = el('div', 'card');
        const minHead = el('div', 'card-head');
        const saved =
          src.length > 0 ? Math.round((1 - min.length / src.length) * 100) : 0;
        minHead.append(
          el('span', 'card-title', 'Minified WGSL'),
          el(
            'span',
            'card-meta',
            `${src.length} B → ${min.length} B (-${saved}%)`,
          ),
        );
        minCard.append(minHead, el('pre', 'code-block', min));
        outputBody.append(minCard);
      }
    } catch (err) {
      renderTabs(0);
      outputBody.append(
        el(
          'div',
          'err-banner',
          String(err instanceof Error ? err.message : err),
        ),
      );
    }
    return;
  }

  // JavaScript mode
  try {
    const tokens = tokenize(src);
    const ast = parse(src);
    const elapsed = performance.now() - t0;
    parseStats.textContent = `${elapsed.toFixed(2)} ms · ${
      tokens.length
    } tokens`;
    renderTabs(0);

    if (activeTab === 'ast') {
      const tree = el('div', 'ast-tree');
      tree.append(renderAstNode('Program', ast, 0));
      outputBody.append(tree);
    } else if (activeTab === 'tokens') {
      const chips = el('div', 'chips');
      for (const tok of tokens) {
        const c = el('span', 'chip');
        c.append(
          el('span', 'chip-kind', String(tok.type)),
          String(tok.value ?? ''),
        );
        chips.append(c);
      }
      outputBody.append(chips);
    } else if (activeTab === 'codegen') {
      const out = generate(ast);
      lastCopyable = out;
      copyOutBtn.hidden = false;
      const card = el('div', 'card');
      card.append(el('div', 'card-title', 'Generated JavaScript (from AST)'));
      const pre = el('pre', 'code-block', out);
      pre.style.marginTop = '10px';
      card.append(pre);
      outputBody.append(card);
    }
  } catch (err) {
    renderTabs(0);
    outputBody.append(
      el('div', 'err-banner', String(err instanceof Error ? err.message : err)),
    );
  }
};

const syncPresets = (): void => {
  presetSelect.innerHTML = '';
  for (const p of PRESETS) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.label;
    presetSelect.append(opt);
  }
};

const loadPreset = (id: string): void => {
  const p = PRESETS.find((x) => x.id === id) ?? PRESETS[0];
  lang = p.lang;
  activeTab = p.defaultTab ?? (lang === 'wgsl' ? 'layout' : 'ast');
  presetSelect.value = p.id;
  editorLabel.textContent = p.file;
  editor.value = p.code;
  for (const b of langButtons) {
    const on = b.dataset.lang === lang;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-selected', String(on));
  }
  run();
};

const encodeState = (): string => {
  const bytes = new TextEncoder().encode(editor.value);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `#lang=${lang}&tab=${activeTab}&code=${encodeURIComponent(btoa(bin))}`;
};

const tryRestoreFromHash = (): boolean => {
  const raw = location.hash.slice(1);
  if (!raw) return false;
  const params = new URLSearchParams(raw);
  const codeB64 = params.get('code');
  if (!codeB64) return false;
  try {
    const bin = atob(decodeURIComponent(codeB64));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    lang = params.get('lang') === 'js' ? 'js' : 'wgsl';
    activeTab = params.get('tab') || (lang === 'wgsl' ? 'layout' : 'ast');
    editorLabel.textContent = lang === 'wgsl' ? 'shared.wesl' : 'shared.js';
    editor.value = new TextDecoder().decode(bytes);
    for (const b of langButtons) {
      const on = b.dataset.lang === lang;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
    }
    run();
    return true;
  } catch {
    return false;
  }
};

// Event wiring
editor.addEventListener('input', run);
editor.addEventListener('scroll', () => {
  gutter.scrollTop = editor.scrollTop;
});
editor.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const s = editor.selectionStart;
    const end = editor.selectionEnd;
    editor.value = `${editor.value.slice(0, s)}  ${editor.value.slice(end)}`;
    editor.selectionStart = editor.selectionEnd = s + 2;
    run();
  }
});

presetSelect.addEventListener('change', () => loadPreset(presetSelect.value));

for (const b of langButtons) {
  b.addEventListener('click', () => {
    const next = b.dataset.lang as LangMode;
    if (next === lang) return;
    const match = PRESETS.find((p) => p.lang === next);
    if (match) loadPreset(match.id);
  });
}

copyOutBtn.addEventListener('click', () => {
  if (!lastCopyable) return;
  void navigator.clipboard.writeText(lastCopyable).then(() => {
    copyOutBtn.textContent = 'Copied';
    setTimeout(() => {
      copyOutBtn.textContent = 'Copy';
    }, 1200);
  });
});

shareBtn.addEventListener('click', () => {
  const hash = encodeState();
  history.replaceState(null, '', hash);
  void navigator.clipboard.writeText(location.href).then(() => {
    shareBtn.textContent = 'Link copied';
    setTimeout(() => {
      shareBtn.textContent = 'Share';
    }, 1400);
  });
});

const applyTheme = (theme: 'light' | 'dark'): void => {
  document.documentElement.dataset.theme = theme;
  themeBtn.textContent = theme === 'dark' ? 'Light' : 'Dark';
};
const initialTheme = matchMedia('(prefers-color-scheme: dark)').matches
  ? 'dark'
  : 'light';
applyTheme(initialTheme);
themeBtn.addEventListener('click', () => {
  applyTheme(
    document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark',
  );
});

syncPresets();
if (!tryRestoreFromHash()) loadPreset(PRESETS[0].id);
