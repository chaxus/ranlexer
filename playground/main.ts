import 'ranui/style';
import 'ranui/button';
import 'ranui/checkbox';
import 'ranui/select';
import 'ranui/state-dot';
import 'ranui/theme-switch';
import message from 'ranui/message';
import { initTheme } from 'ranui/theme';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  clamp,
  debounce,
} from 'ranuts/utils';
import { generate } from '../src/generate';
import { parse, tokenize } from '../src/parser';
import {
  type WgslStructDecl,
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

initTheme();

const workspace = document.getElementById('workspace') as HTMLElement;
const resizer = document.getElementById('resizer') as HTMLDivElement;
const editor = document.getElementById('editor') as HTMLTextAreaElement;
const gutter = document.getElementById('gutter') as HTMLPreElement;
const editorLabel = document.getElementById('editor-label') as HTMLSpanElement;
const parseStats = document.getElementById('parse-stats') as HTMLSpanElement;
const parseDot = document.getElementById('parse-dot') as HTMLElement;
const presetSelect = document.getElementById('preset-select') as HTMLElement;
const outputTabs = document.getElementById('output-tabs') as HTMLDivElement;
const outputBody = document.getElementById('output-body') as HTMLDivElement;
const copyOutBtn = document.getElementById('copy-out-btn') as HTMLElement;
const shareBtn = document.getElementById('share-btn') as HTMLElement;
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

const selectRange = (start: number, end: number): void => {
  const len = editor.value.length;
  const s = clamp(start, 0, len);
  const e = clamp(Math.max(end, s), 0, len);
  editor.focus();
  editor.setSelectionRange(s, e);
  const lineIdx = editor.value.slice(0, s).split('\n').length - 1;
  const lineHeight = parseFloat(getComputedStyle(editor).lineHeight) || 20.8;
  const targetTop = Math.max(0, lineIdx * lineHeight - editor.clientHeight / 3);
  editor.scrollTop = targetTop;
  gutter.scrollTop = targetTop;
};

const jumpToLine = (line: number): void => {
  const parts = editor.value.split('\n');
  let offset = 0;
  for (let i = 0; i < Math.min(line - 1, parts.length); i++) {
    offset += parts[i].length + 1;
  }
  selectRange(offset, offset + (parts[line - 1]?.length ?? 0));
};

const extractSpan = (
  obj: Record<string, unknown>,
): { start: number; end: number } | null => {
  if (typeof obj.start === 'number' && typeof obj.end === 'number') {
    return { start: obj.start, end: obj.end };
  }
  const span = obj.span as Record<string, unknown> | undefined;
  if (span && typeof span.start === 'number' && typeof span.end === 'number') {
    return { start: span.start, end: span.end };
  }
  return null;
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

  const range = extractSpan(obj);
  if (range && range.end > range.start) {
    const btn = el('button', 'ast-span', `${range.start}..${range.end}`);
    btn.type = 'button';
    btn.title = 'Highlight in source editor';
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      selectRange(range.start, range.end);
    });
    summary.append(btn);
  }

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
  srcSpan?: { start: number; end: number };
}

const renderStructRuler = (
  layout: WgslStructLayout,
  decl?: WgslStructDecl,
): HTMLElement => {
  const memberSpans = new Map<string, { start: number; end: number }>();
  if (decl) {
    for (const m of decl.members) {
      memberSpans.set(m.name, { start: m.span.start, end: m.span.end });
    }
  }

  const segs: Segment[] = [];
  let cursor = 0;
  let holeCount = 0;
  let wastedBytes = 0;

  layout.fields.forEach((f, idx) => {
    if (f.offset > cursor) {
      const gap = f.offset - cursor;
      holeCount++;
      wastedBytes += gap;
      segs.push({
        start: cursor,
        end: f.offset,
        kind: 'hole',
        label: `pad ${gap} B`,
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
      srcSpan: memberSpans.get(f.name),
    });
    cursor = f.offset + f.size;
  });

  if (layout.size > cursor) {
    const tail = layout.size - cursor;
    holeCount++;
    wastedBytes += tail;
    segs.push({
      start: cursor,
      end: layout.size,
      kind: 'hole',
      label: `tail pad ${tail} B`,
      colorIdx: 0,
    });
  }

  const card = el('div', 'card');
  const head = el('div', 'card-head');
  const titleGroup = el('div', 'card-title-group');
  const title = el(
    'span',
    decl ? 'card-title is-clickable' : 'card-title',
    `struct ${layout.name}`,
  );
  if (decl) {
    title.title = 'Click to highlight struct in editor';
    title.addEventListener('click', () =>
      selectRange(decl.span.start, decl.span.end),
    );
  }
  const holePill = el(
    'span',
    wastedBytes > 0 ? 'pill pill-danger' : 'pill pill-ok',
    wastedBytes > 0
      ? `${holeCount} ${
          holeCount === 1 ? 'hole' : 'holes'
        } · ${wastedBytes} B pad`
      : '0 holes · packed',
  );
  titleGroup.append(title, holePill);

  head.append(
    titleGroup,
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
      const clickable = Boolean(seg.srcSpan);
      const cell = el(
        'div',
        seg.kind === 'hole'
          ? 'mem-cell mem-hole'
          : `mem-cell mem-field c${seg.colorIdx}${
              clickable ? ' is-clickable' : ''
            }`,
      );
      cell.style.gridColumn = `${colStart} / span ${colSpan}`;
      cell.title =
        seg.kind === 'hole'
          ? `Implicit padding: bytes ${seg.start}..${seg.end} (${
              seg.end - seg.start
            } B)`
          : `${seg.label}: ${seg.typeText} @ offset ${seg.start} (click to highlight)`;
      cell.textContent = seg.label;
      if (seg.typeText && colSpan >= 6) {
        cell.append(el('span', 'mem-type', seg.typeText));
      }
      if (seg.srcSpan) {
        const span = seg.srcSpan;
        cell.addEventListener('click', () => selectRange(span.start, span.end));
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
      parseDot.setAttribute('state', diags.length > 0 ? 'waiting' : 'running');
      parseStats.textContent = `${elapsed.toFixed(2)} ms · ${
        mod.tokens.length
      } tokens · ${mod.declarations.length} decls`;
      renderTabs(diags.length);

      if (activeTab === 'layout') {
        const structDecls = new Map<string, WgslStructDecl>();
        for (const decl of mod.declarations) {
          if (decl.kind === 'struct') structDecls.set(decl.name, decl);
        }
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
          for (const s of structs) {
            outputBody.append(renderStructRuler(s, structDecls.get(s.name)));
          }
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
        const dtsHead = el('div', 'card-head');
        dtsHead.append(
          el('span', 'card-title', 'Generated TypeScript Layout (.d.ts)'),
          el('span', 'card-meta', 'W3C Table 15.4.1'),
        );
        dtsCard.append(dtsHead, el('pre', 'code-block', dts));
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
          const c = el('span', 'chip is-clickable');
          c.title = `line ${tok.line}:${tok.column} (${tok.start}..${tok.end})`;
          c.append(el('span', 'chip-kind', tok.kind), tok.value || 'EOF');
          c.addEventListener('click', () => selectRange(tok.start, tok.end));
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
            const item = el('div', 'cond-item');
            const cb = document.createElement('r-checkbox');
            if (weslConditions[name]) cb.setAttribute('checked', 'true');
            cb.textContent = name;
            cb.addEventListener('change', (ev) => {
              const detail = (ev as CustomEvent<{ checked: boolean }>).detail;
              weslConditions[name] = Boolean(detail?.checked);
              run();
            });
            item.append(cb);
            bar.append(item);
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
      parseDot.setAttribute('state', 'error');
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
    parseDot.setAttribute('state', 'running');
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
        const c = el('span', 'chip is-clickable');
        c.title = `${tok.start}..${tok.end}`;
        c.append(
          el('span', 'chip-kind', String(tok.type)),
          String(tok.value ?? ''),
        );
        c.addEventListener('click', () => selectRange(tok.start, tok.end));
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
    parseDot.setAttribute('state', 'error');
    renderTabs(0);
    outputBody.append(
      el('div', 'err-banner', String(err instanceof Error ? err.message : err)),
    );
  }
};

const syncPresets = (): void => {
  presetSelect.innerHTML = '';
  for (const p of PRESETS) {
    const opt = document.createElement('r-option');
    opt.setAttribute('value', p.id);
    opt.setAttribute('label', p.label);
    opt.textContent = p.label;
    presetSelect.append(opt);
  }
};

const loadPreset = (id: string): void => {
  const p = PRESETS.find((x) => x.id === id) ?? PRESETS[0];
  lang = p.lang;
  activeTab = p.defaultTab ?? (lang === 'wgsl' ? 'layout' : 'ast');
  presetSelect.setAttribute('value', p.id);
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
  return `#lang=${lang}&tab=${activeTab}&code=${bytesToBase64Url(bytes)}`;
};

const shareCurrentState = (): void => {
  const hash = encodeState();
  history.replaceState(null, '', hash);
  void navigator.clipboard.writeText(location.href).then(() => {
    message?.success('Share link copied to clipboard');
  });
};

const tryRestoreFromHash = (): boolean => {
  const raw = location.hash.slice(1);
  if (!raw) return false;
  const params = new URLSearchParams(raw);
  const codeB64 = params.get('code');
  if (!codeB64) return false;
  try {
    const bytes = base64UrlToBytes(codeB64);
    if (!bytes) return false;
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

const debouncedRun = debounce(run, 60);

// Resizable desktop split pane
let dragging = false;
resizer.addEventListener('pointerdown', (e) => {
  dragging = true;
  document.body.classList.add('is-resizing');
  resizer.setPointerCapture(e.pointerId);
});
resizer.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const rect = workspace.getBoundingClientRect();
  const pct = clamp(((e.clientX - rect.left) / rect.width) * 100, 25, 75);
  workspace.style.setProperty('--split-left', `${pct.toFixed(2)}%`);
});
const stopDrag = (): void => {
  if (!dragging) return;
  dragging = false;
  document.body.classList.remove('is-resizing');
};
resizer.addEventListener('pointerup', stopDrag);
resizer.addEventListener('pointercancel', stopDrag);
resizer.addEventListener('dblclick', () => {
  workspace.style.removeProperty('--split-left');
});

// Event wiring
editor.addEventListener('input', () => {
  syncGutter();
  debouncedRun();
});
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

window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    shareCurrentState();
  }
});

presetSelect.addEventListener('change', (ev) => {
  const detail = (ev as CustomEvent<{ value?: string }>).detail;
  if (detail?.value) loadPreset(detail.value);
});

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
    message?.success('Copied to clipboard');
  });
});

shareBtn.addEventListener('click', shareCurrentState);

syncPresets();
if (!tryRestoreFromHash()) loadPreset(PRESETS[0].id);
