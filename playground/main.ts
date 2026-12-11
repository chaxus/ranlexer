import 'ranui/style';
import 'ranui/button';
import 'ranui/card';
import 'ranui/checkbox';
import 'ranui/select';
import 'ranui/state-dot';
import 'ranui/tab';
import 'ranui/tabpane';
import 'ranui/theme-switch';
import message from 'ranui/message';
import { initTheme } from 'ranui/theme';
import {
  ButtonBuilder,
  type Child,
  Div,
  For,
  type Getter,
  Header,
  Main,
  Match,
  Nav,
  Section,
  Span,
  Switch,
  View,
  batch,
  computed,
  createRef,
  createRoot,
  onCleanup,
  signal,
} from '@alixex/ranview';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  clamp,
  debounce,
} from 'ranuts/utils';
import { generate } from '../src/generate';
import { parse, tokenize } from '../src/parser';
import {
  type TsProgram,
  type TsToken,
  generateTs,
  parseTs,
  stripTypes,
  tokenizeTs,
} from '../src/ts/index';
import {
  type WgslDiagnostic,
  type WgslModule,
  type WgslReflection,
  type WgslStructDecl,
  type WgslStructLayout,
  generateWgslDts,
  generateWgslPacker,
  linkWesl,
  lintWgsl,
  minifyWgsl,
  parseWgsl,
  reflectWgsl,
  tokenizeWgsl,
} from '../src/wgsl/index';
import { type LangMode, PRESETS } from './presets';

initTheme();

type MobilePane = 'editor' | 'output';

interface TabDef {
  id: string;
  label: string;
}

const WGSL_TABS: TabDef[] = [
  { id: 'layout', label: 'Layout & .d.ts' },
  { id: 'lint', label: 'Lint' },
  { id: 'ast', label: 'AST' },
  { id: 'tokens', label: 'Tokens' },
  { id: 'wesl', label: 'WESL & Minify' },
];

const TS_TABS: TabDef[] = [
  { id: 'strip', label: 'Strip Types (JS)' },
  { id: 'ast', label: 'AST' },
  { id: 'format', label: 'Format (TS)' },
  { id: 'tokens', label: 'Tokens' },
];

const JS_TABS: TabDef[] = [
  { id: 'ast', label: 'AST' },
  { id: 'tokens', label: 'Tokens' },
  { id: 'codegen', label: 'Codegen' },
];

type AnalysisResult =
  | {
      kind: 'wgsl';
      src: string;
      elapsed: number;
      mod: WgslModule;
      diags: WgslDiagnostic[];
      refl: WgslReflection;
      dts: string;
      packer: string;
    }
  | {
      kind: 'ts';
      src: string;
      elapsed: number;
      tokens: TsToken[];
      ast: TsProgram;
      stripped: string;
      formatted: string;
    }
  | {
      kind: 'js';
      src: string;
      elapsed: number;
      tokens: ReturnType<typeof tokenize>;
      ast: ReturnType<typeof parse>;
    }
  | {
      kind: 'error';
      message: string;
    };

const useMediaQuery = (query: string): Getter<boolean> => {
  const mql = window.matchMedia(query);
  const [matches, setMatches] = signal(mql.matches);
  const onChange = (ev: MediaQueryListEvent): void => setMatches(ev.matches);
  mql.addEventListener('change', onChange);
  onCleanup(() => mql.removeEventListener('change', onChange));
  return matches;
};

const copyText = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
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

const extractConditionNames = (source: string): string[] => {
  const names = new Set<string>();
  for (const m of source.matchAll(/@if\s*\(([^)]+)\)/g)) {
    for (const id of m[1].matchAll(/\b[A-Z_]\w*\b/gi)) {
      names.add(id[0]);
    }
  }
  return [...names];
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

const renderAstNode = (
  key: string | null,
  value: unknown,
  depth: number,
  onSelectRange: (start: number, end: number) => void,
): Child => {
  if (value == null || typeof value !== 'object') {
    const cls =
      typeof value === 'string'
        ? 'ast-str'
        : typeof value === 'number'
          ? 'ast-num'
          : 'ast-kind';
    return Div()
      .class('ast-leaf')
      .children(
        key != null ? Span().class('ast-key').text(`${key}: `) : null,
        Span()
          .class(cls)
          .text(
            typeof value === 'string' ? JSON.stringify(value) : String(value),
          ),
      );
  }

  if (Array.isArray(value)) {
    return View('details')
      .boolAttr('open', depth < 2)
      .children(
        View('summary').children(
          key != null ? Span().class('ast-key').text(`${key}: `) : null,
          Span().class('ast-kind').text(`Array(${value.length})`),
        ),
        value.map((item, idx) =>
          renderAstNode(String(idx), item, depth + 1, onSelectRange),
        ),
      );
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
  const range = extractSpan(obj);

  return View('details')
    .boolAttr('open', depth < 2)
    .children(
      View('summary').children(
        key != null ? Span().class('ast-key').text(`${key}: `) : null,
        Span().class('ast-kind').text(`${tag}${nameHint} {${entries.length}}`),
        range && range.end > range.start
          ? ButtonBuilder()
              .class('ast-span')
              .attrs({ type: 'button', title: 'Highlight in source editor' })
              .text(`${range.start}..${range.end}`)
              .on('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                onSelectRange(range.start, range.end);
              })
          : null,
      ),
      entries.map(([k, v]) => renderAstNode(k, v, depth + 1, onSelectRange)),
    );
};

const renderStructRuler = (
  layout: WgslStructLayout,
  decl: WgslStructDecl | undefined,
  onSelectRange: (start: number, end: number) => void,
): Child => {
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

  const totalRows = Math.max(1, Math.ceil(layout.size / 16));
  const rows: Child[] = [];
  for (let r = 0; r < totalRows; r++) {
    const rowStart = r * 16;
    const rowEnd = rowStart + 16;
    const cells: Child[] = [];

    for (const seg of segs) {
      const s = Math.max(seg.start, rowStart);
      const e = Math.min(seg.end, rowEnd);
      if (s >= e) continue;
      const colStart = s - rowStart + 2;
      const colSpan = e - s;
      const clickable = Boolean(seg.srcSpan);
      const cell = Div().class('mem-cell');
      if (seg.kind === 'hole') {
        cell.addClass('mem-hole');
      } else {
        cell.addClass('mem-field', `c${seg.colorIdx}`);
        if (clickable) cell.addClass('is-clickable');
      }
      cell
        .style('grid-column', `${colStart} / span ${colSpan}`)
        .attr(
          'title',
          seg.kind === 'hole'
            ? `Implicit padding: bytes ${seg.start}..${seg.end} (${
                seg.end - seg.start
              } B)`
            : `${seg.label}: ${seg.typeText} @ offset ${seg.start} (click to highlight)`,
        )
        .children(
          seg.label,
          seg.typeText && colSpan >= 6
            ? Span().class('mem-type').text(seg.typeText)
            : null,
        );
      if (seg.srcSpan) {
        const span = seg.srcSpan;
        cell.on('click', () => onSelectRange(span.start, span.end));
      }
      cells.push(cell);
    }

    rows.push(
      Div()
        .class('ruler-row')
        .children(Span().class('row-off').text(String(rowStart)), cells),
    );
  }

  const byteCols = Array.from({ length: 16 }, (_, b) => Span().text(String(b)));

  return View('r-card')
    .class('pg-card')
    .attrs({
      heading: `struct ${layout.name}`,
      description: `size: ${layout.size} B · align: ${layout.align} B · ${layout.fields.length} fields`,
    })
    .children(
      Div()
        .attr('slot', 'extra')
        .class('card-extra')
        .children(
          Span()
            .class(wastedBytes > 0 ? 'pill pill-danger' : 'pill pill-ok')
            .text(
              wastedBytes > 0
                ? `${holeCount} ${
                    holeCount === 1 ? 'hole' : 'holes'
                  } · ${wastedBytes} B pad`
                : '0 holes · packed',
            ),
          decl
            ? View('r-button')
                .class('card-jump-btn')
                .attr('type', 'text')
                .text('Locate ↗')
                .on('click', () =>
                  onSelectRange(decl.span.start, decl.span.end),
                )
            : null,
        ),
      Div()
        .class('ruler-scroll')
        .children(
          Div()
            .class('ruler-inner')
            .children(
              Div().class('ruler-scale').children(Span().text('off'), byteCols),
              rows,
            ),
        ),
    );
};

const WGSL_TYPE_RE =
  /^(?:bool|f16|f32|i32|u32|vec[234][fiuh]?|mat[234]x[234][fh]?|array|atomic|ptr|sampler|texture_\w+)$/;

const renderHighlightedSource = (src: string, mode: LangMode): Child[] => {
  const nodes: Child[] = [];
  let cursor = 0;

  const pushSlice = (start: number, end: number, cls?: string): void => {
    if (start > cursor) {
      nodes.push(src.slice(cursor, start));
    }
    const text = src.slice(start, end);
    nodes.push(cls ? Span().class(cls).text(text) : text);
    cursor = end;
  };

  if (mode === 'wgsl') {
    let tokens;
    try {
      tokens = tokenizeWgsl(src, { includeComments: true });
    } catch {
      return [src.endsWith('\n') || src.length === 0 ? `${src}\n` : src];
    }
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]!;
      if (tok.kind === 'eof') break;
      if (tok.value === '@' && tokens[i + 1]?.kind === 'ident') {
        const next = tokens[i + 1]!;
        pushSlice(tok.start, next.end, 'hl-attr');
        i++;
        continue;
      }
      const cls =
        tok.kind === 'comment'
          ? 'hl-com'
          : tok.kind === 'keyword'
            ? 'hl-kw'
            : tok.kind === 'number'
              ? 'hl-num'
              : tok.kind === 'ident' && WGSL_TYPE_RE.test(tok.value)
                ? 'hl-type'
                : undefined;
      if (cls) pushSlice(tok.start, tok.end, cls);
    }
  } else {
    const tokens = tokenizeTs(src, { includeComments: true });
    for (const tok of tokens) {
      if (tok.kind === 'eof') break;
      const cls =
        tok.kind === 'comment'
          ? 'hl-com'
          : tok.kind === 'keyword'
            ? 'hl-kw'
            : tok.kind === 'string' ||
                tok.kind === 'template' ||
                tok.kind === 'regex'
              ? 'hl-str'
              : tok.kind === 'number'
                ? 'hl-num'
                : undefined;
      if (cls) pushSlice(tok.start, tok.end, cls);
    }
  }

  if (cursor < src.length) nodes.push(src.slice(cursor));
  if (src.endsWith('\n') || src.length === 0) nodes.push('\n');
  return nodes;
};

const parseInitialState = (): {
  lang: LangMode;
  tab: string;
  presetId: string;
  file: string;
  code: string;
} => {
  const raw = location.hash.slice(1);
  if (raw) {
    const params = new URLSearchParams(raw);
    const codeB64 = params.get('code');
    if (codeB64) {
      try {
        const bytes = base64UrlToBytes(codeB64);
        if (bytes) {
          const rawLang = params.get('lang');
          const lang: LangMode =
            rawLang === 'js' ? 'js' : rawLang === 'ts' ? 'ts' : 'wgsl';
          const defaultTab =
            lang === 'wgsl' ? 'layout' : lang === 'ts' ? 'strip' : 'ast';
          const file =
            lang === 'wgsl'
              ? 'shared.wesl'
              : lang === 'ts'
                ? 'shared.ts'
                : 'shared.js';
          return {
            lang,
            tab: params.get('tab') || defaultTab,
            presetId: '',
            file,
            code: new TextDecoder().decode(bytes),
          };
        }
      } catch {
        // Fall through to default preset
      }
    }
  }
  const p = PRESETS[0];
  return {
    lang: p.lang,
    tab: p.defaultTab ?? (p.lang === 'wgsl' ? 'layout' : 'ast'),
    presetId: p.id,
    file: p.file,
    code: p.code,
  };
};

const mount = document.getElementById('app') ?? document.body;

createRoot(() => {
  const initial = parseInitialState();

  const [lang, setLang] = signal<LangMode>(initial.lang);
  const [activeTab, setActiveTab] = signal<string>(initial.tab);
  const [presetId, setPresetId] = signal<string>(initial.presetId);
  const [editorLabel, setEditorLabel] = signal<string>(initial.file);
  const [source, setSource] = signal<string>(initial.code);
  const [parsedSource, setParsedSource] = signal<string>(initial.code);
  const [weslConditions, setWeslConditions] = signal<Record<string, boolean>>({
    ENABLE_FOG: true,
  });
  const [mobilePane, setMobilePane] = signal<MobilePane>('editor');
  const [splitLeft, setSplitLeft] = signal<number | null>(null);
  const [splitTop, setSplitTop] = signal<number | null>(null);

  const isStacked = useMediaQuery('(max-width: 900px)');
  const isSinglePane = useMediaQuery(
    '(max-width: 640px), (max-height: 500px) and (max-width: 900px)',
  );

  const workspaceRef = createRef<HTMLElement>();
  const editorRef = createRef<HTMLTextAreaElement>();
  const highlightRef = createRef<HTMLPreElement>();
  const gutterRef = createRef<HTMLPreElement>();
  const resizerRef = createRef<HTMLDivElement>();

  const scheduleParse = debounce((next: string) => {
    setParsedSource(next);
  }, 60);

  const tabs = computed<TabDef[]>(() => {
    const mode = lang();
    return mode === 'wgsl' ? WGSL_TABS : mode === 'ts' ? TS_TABS : JS_TABS;
  });

  const resolvedTab = computed<string>(() => {
    const list = tabs();
    const cur = activeTab();
    return list.some((t) => t.id === cur) ? cur : list[0].id;
  });

  const gutterLineCount = computed<number>(() => source().split('\n').length);

  const errorLines = computed<Set<number>>(() => {
    const res = analysis();
    const set = new Set<number>();
    if (res.kind === 'wgsl') {
      for (const d of res.diags) set.add(d.line);
    }
    return set;
  });

  const analysis = computed<AnalysisResult>(() => {
    const src = parsedSource();
    const mode = lang();
    const t0 = performance.now();
    if (mode === 'wgsl') {
      try {
        const mod = parseWgsl(src);
        const diags = lintWgsl(mod);
        const refl = reflectWgsl(mod);
        const elapsed = performance.now() - t0;
        const dts = generateWgslDts(refl);
        const packer = generateWgslPacker(refl);
        return { kind: 'wgsl', src, elapsed, mod, diags, refl, dts, packer };
      } catch (err) {
        return {
          kind: 'error',
          message: String(err instanceof Error ? err.message : err),
        };
      }
    }
    if (mode === 'ts') {
      try {
        const tokens = tokenizeTs(src);
        const ast = parseTs(src);
        const stripped = stripTypes(ast);
        const formatted = generateTs(ast);
        const elapsed = performance.now() - t0;
        return { kind: 'ts', src, elapsed, tokens, ast, stripped, formatted };
      } catch (err) {
        return {
          kind: 'error',
          message: String(err instanceof Error ? err.message : err),
        };
      }
    }
    try {
      const tokens = tokenize(src);
      const ast = parse(src);
      const elapsed = performance.now() - t0;
      return { kind: 'js', src, elapsed, tokens, ast };
    } catch (err) {
      return {
        kind: 'error',
        message: String(err instanceof Error ? err.message : err),
      };
    }
  });

  const weslResult = computed(() => {
    const res = analysis();
    if (res.kind !== 'wgsl') return null;
    const condNames = extractConditionNames(res.src);
    const current = weslConditions();
    const effective: Record<string, boolean> = {};
    for (const name of condNames) {
      effective[name] = name in current ? current[name] : true;
    }
    const linked = linkWesl({
      rootModuleName: 'main',
      weslSrc: { 'main.wesl': res.src },
      conditions: effective,
      dce: true,
    });
    const minified = minifyWgsl(linked.code);
    return { condNames, effective, linked, minified, srcLen: res.src.length };
  });

  const jsCodegen = computed<string>(() => {
    const res = analysis();
    if (res.kind !== 'js') return '';
    return generate(res.ast);
  });

  const lintCount = computed<number>(() => {
    const res = analysis();
    return res.kind === 'wgsl' ? res.diags.length : 0;
  });

  const parseState = computed<string>(() => {
    const res = analysis();
    if (res.kind === 'error') return 'error';
    if (res.kind === 'wgsl' && res.diags.length > 0) return 'warning';
    return 'success';
  });

  const parseStats = computed<string>(() => {
    const res = analysis();
    if (res.kind === 'wgsl') {
      return `${res.elapsed.toFixed(2)} ms · ${res.mod.tokens.length} tokens · ${res.mod.declarations.length} decls`;
    }
    if (res.kind === 'ts') {
      return `${res.elapsed.toFixed(2)} ms · ${res.tokens.length} tokens · ${res.ast.body.length} stmts`;
    }
    if (res.kind === 'js') {
      return `${res.elapsed.toFixed(2)} ms · ${res.tokens.length} tokens`;
    }
    return 'parse error';
  });

  const copyableOutput = computed<string>(() => {
    const res = analysis();
    const tab = resolvedTab();
    if (res.kind === 'wgsl' && tab === 'layout') return res.dts;
    if (res.kind === 'wgsl' && tab === 'wesl') {
      return weslResult()?.linked.code ?? '';
    }
    if (res.kind === 'ts' && tab === 'strip') return res.stripped;
    if (res.kind === 'ts' && tab === 'format') return res.formatted;
    if (res.kind === 'js' && tab === 'codegen') return jsCodegen();
    return '';
  });

  const selectRange = (start: number, end: number): void => {
    if (isSinglePane() && mobilePane() !== 'editor') {
      setMobilePane('editor');
    }
    const ed = editorRef.current;
    const gt = gutterRef.current;
    if (!ed) return;
    const len = ed.value.length;
    const s = clamp(start, 0, len);
    const e = clamp(Math.max(end, s), 0, len);
    ed.focus();
    ed.setSelectionRange(s, e);
    const lineIdx = ed.value.slice(0, s).split('\n').length - 1;
    const lineHeight = parseFloat(getComputedStyle(ed).lineHeight) || 20.8;
    const targetTop = Math.max(0, lineIdx * lineHeight - ed.clientHeight / 3);
    ed.scrollTop = targetTop;
    if (gt) gt.scrollTop = targetTop;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = targetTop;
      highlightRef.current.scrollLeft = ed.scrollLeft;
    }
  };

  const jumpToLine = (line: number): void => {
    const parts = source().split('\n');
    let offset = 0;
    for (let i = 0; i < Math.min(line - 1, parts.length); i++) {
      offset += parts[i].length + 1;
    }
    selectRange(offset, offset + (parts[line - 1]?.length ?? 0));
  };

  const loadPreset = (id: string): void => {
    const p = PRESETS.find((x) => x.id === id) ?? PRESETS[0];
    batch(() => {
      setLang(p.lang);
      setActiveTab(p.defaultTab ?? (p.lang === 'wgsl' ? 'layout' : 'ast'));
      setPresetId(p.id);
      setEditorLabel(p.file);
      setSource(p.code);
      setParsedSource(p.code);
    });
    if (editorRef.current) editorRef.current.value = p.code;
  };

  const shareCurrentState = (): void => {
    const bytes = new TextEncoder().encode(source());
    const params = new URLSearchParams({
      lang: lang(),
      tab: resolvedTab(),
      code: bytesToBase64Url(bytes),
    });
    history.replaceState(null, '', `#${params.toString()}`);
    void copyText(location.href).then((ok) => {
      if (ok) {
        message?.success('Share link copied to clipboard');
      } else {
        message?.error('Failed to copy share link');
      }
    });
  };

  // Global Cmd/Ctrl+S shortcut
  const onGlobalKeydown = (e: KeyboardEvent): void => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      shareCurrentState();
    }
  };
  window.addEventListener('keydown', onGlobalKeydown);
  onCleanup(() => window.removeEventListener('keydown', onGlobalKeydown));

  // Resizer pointer & keyboard logic
  let dragging = false;
  const stopDrag = (): void => {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('is-resizing', 'is-resizing-row');
  };

  const onResizerPointerDown = (e: PointerEvent): void => {
    dragging = true;
    document.body.classList.add(
      isStacked() ? 'is-resizing-row' : 'is-resizing',
    );
    resizerRef.current?.setPointerCapture(e.pointerId);
  };

  const onResizerPointerMove = (e: PointerEvent): void => {
    if (!dragging || !workspaceRef.current) return;
    const rect = workspaceRef.current.getBoundingClientRect();
    if (isStacked()) {
      setSplitTop(clamp(((e.clientY - rect.top) / rect.height) * 100, 22, 78));
    } else {
      setSplitLeft(clamp(((e.clientX - rect.left) / rect.width) * 100, 25, 75));
    }
  };

  const resetSplit = (): void => {
    batch(() => {
      setSplitLeft(null);
      setSplitTop(null);
    });
  };

  const onResizerKeydown = (e: KeyboardEvent): void => {
    const step = 4;
    if (isStacked()) {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSplitTop((v) => clamp((v ?? 42) - step, 22, 78));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSplitTop((v) => clamp((v ?? 42) + step, 22, 78));
      }
    } else {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSplitLeft((v) => clamp((v ?? 47) - step, 25, 75));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setSplitLeft((v) => clamp((v ?? 47) + step, 25, 75));
      }
    }
    if (e.key === 'Enter' || e.key === 'Home') {
      e.preventDefault();
      resetSplit();
    }
  };

  // Topbar
  const topbar = Header()
    .class('topbar')
    .children(
      Div()
        .class('brand-group')
        .children(
          Span().class('brand').text('ranlexer'),
          Span().class('badge').text('v0.2.0'),
          View('r-tabs')
            .class('pg-tabs-bar lang-tabs')
            .attr('type', 'segment')
            .attr('active', lang)
            .on('change', (ev) => {
              const next = (ev as CustomEvent<{ active?: string }>).detail
                ?.active as LangMode | undefined;
              if (!next || next === lang()) return;
              const match = PRESETS.find((p) => p.lang === next);
              if (match) loadPreset(match.id);
            })
            .children(
              View('r-tab').attrs({ 'r-key': 'wgsl', label: 'WGSL / WESL' }),
              View('r-tab').attrs({ 'r-key': 'ts', label: 'TypeScript' }),
              View('r-tab').attrs({ 'r-key': 'js', label: 'JavaScript' }),
            ),
        ),
      Div()
        .class('controls')
        .children(
          View('r-select')
            .id('preset-select')
            .class('preset-select')
            .attr('placeholder', 'Select preset')
            .attr('value', presetId)
            .on('change', (ev) => {
              const detail = (ev as CustomEvent<{ value?: string }>).detail;
              if (detail?.value) loadPreset(detail.value);
            })
            .children(
              PRESETS.map((p) =>
                View('r-option')
                  .attrs({ value: p.id, label: p.label })
                  .text(p.label),
              ),
            ),
          View('r-button')
            .id('share-btn')
            .text('Share')
            .on('click', shareCurrentState),
          View('r-theme-switch').id('theme-switch'),
          View('a')
            .class('gh-link')
            .attrs({
              href: 'https://github.com/chaxus/ranlexer',
              target: '_blank',
              rel: 'noopener',
            })
            .children(View('r-button').text('GitHub ↗')),
        ),
    );

  // Mobile single-pane switcher (ranui r-tabs segment)
  const mobilePaneBar = Nav()
    .id('mobile-pane-bar')
    .class('mobile-pane-bar')
    .label('Workspace view')
    .children(
      View('r-tabs')
        .class('pg-tabs-bar mobile-pane-tabs')
        .attrs({ type: 'segment', align: 'center' })
        .attr('active', mobilePane)
        .on('change', (ev) => {
          const next = (ev as CustomEvent<{ active?: string }>).detail
            ?.active as MobilePane | undefined;
          if (next === 'editor' || next === 'output') setMobilePane(next);
        })
        .children(
          View('r-tab').attrs({ 'r-key': 'editor', label: 'Editor' }),
          View('r-tab')
            .attr('r-key', 'output')
            .attr('label', () =>
              lintCount() > 0 ? `Output (${lintCount()})` : 'Output',
            ),
        ),
    );

  // Editor pane
  const editorPane = Section()
    .class('pane pane-editor')
    .label('Source code editor')
    .children(
      Div()
        .class('pane-head')
        .children(
          Div()
            .class('pane-title-group')
            .children(
              View('r-state-dot').id('parse-dot').attr('state', parseState),
              Span().id('editor-label').class('pane-title').text(editorLabel),
            ),
          Span().id('parse-stats').class('pane-meta').text(parseStats),
        ),
      Div()
        .class('editor-shell')
        .children(
          View<HTMLPreElement>('pre')
            .id('gutter')
            .class('gutter')
            .ariaHidden(true)
            .ref(gutterRef)
            .children(() => {
              const count = gutterLineCount();
              const errs = errorLines();
              const items: Child[] = [];
              for (let i = 1; i <= count; i++) {
                const lineEl = Span().class('gutter-line').text(String(i));
                if (errs.has(i)) lineEl.addClass('is-error');
                items.push(lineEl);
              }
              return items;
            }),
          Div()
            .class('editor-stage')
            .children(
              View<HTMLPreElement>('pre')
                .class('editor-highlight')
                .ariaHidden(true)
                .ref(highlightRef)
                .children(() => renderHighlightedSource(source(), lang())),
              View<HTMLTextAreaElement>('textarea')
                .id('editor')
                .class('editor')
                .attrs({
                  spellcheck: 'false',
                  autocomplete: 'off',
                  autocorrect: 'off',
                  autocapitalize: 'off',
                })
                .label('Source code')
                .ref(editorRef)
                .on('input', (ev) => {
                  const val = (ev.currentTarget as HTMLTextAreaElement).value;
                  setSource(val);
                  scheduleParse(val);
                })
                .on('scroll', () => {
                  const ed = editorRef.current;
                  if (!ed) return;
                  if (gutterRef.current)
                    gutterRef.current.scrollTop = ed.scrollTop;
                  if (highlightRef.current) {
                    highlightRef.current.scrollTop = ed.scrollTop;
                    highlightRef.current.scrollLeft = ed.scrollLeft;
                  }
                })
                .on('keydown', (e) => {
                  if (e.key === 'Tab') {
                    e.preventDefault();
                    const ed = editorRef.current;
                    if (!ed) return;
                    const s = ed.selectionStart;
                    const end = ed.selectionEnd;
                    const next = `${ed.value.slice(0, s)}  ${ed.value.slice(end)}`;
                    ed.value = next;
                    ed.selectionStart = ed.selectionEnd = s + 2;
                    setSource(next);
                    setParsedSource(next);
                  }
                }),
            ),
        ),
    );

  // Output pane
  const outputPane = Section()
    .class('pane pane-output')
    .label('Analysis output')
    .children(
      Div()
        .class('pane-head pane-head-tabs')
        .children(
          View('r-tabs')
            .id('output-tabs')
            .class('pg-tabs-bar output-tabs')
            .attr('type', 'line')
            .attr('active', resolvedTab)
            .on('change', (ev) => {
              const next = (ev as CustomEvent<{ active?: string }>).detail
                ?.active;
              if (next) setActiveTab(next);
            })
            .children(
              For({
                each: tabs,
                key: (t) => t.id,
                render: (t) =>
                  View('r-tab')
                    .attr('r-key', t.id)
                    .attr('label', () =>
                      t.id === 'lint' && lintCount() > 0
                        ? `${t.label} (${lintCount()})`
                        : t.label,
                    ),
              }),
            ),
          View('r-button')
            .id('copy-out-btn')
            .class('copy-btn')
            .boolAttr('hidden', () => !copyableOutput())
            .text('Copy')
            .on('click', () => {
              const text = copyableOutput();
              if (!text) return;
              void copyText(text).then((ok) => {
                if (ok) {
                  message?.success('Copied to clipboard');
                } else {
                  message?.error('Failed to copy');
                }
              });
            }),
        ),
      Div()
        .id('output-body')
        .class('output-body')
        .children(
          Switch({
            children: [
              // Parse error
              Match({
                when: () => {
                  const res = analysis();
                  return res.kind === 'error' ? res.message : null;
                },
                children: (errMsg) => Div().class('err-banner').text(errMsg),
              }),

              // WGSL: Layout & .d.ts
              Match({
                when: () => {
                  const res = analysis();
                  return res.kind === 'wgsl' && resolvedTab() === 'layout'
                    ? res
                    : null;
                },
                children: (wgsl) => () => {
                  const res = wgsl();
                  const structDecls = new Map<string, WgslStructDecl>();
                  for (const decl of res.mod.declarations) {
                    if (decl.kind === 'struct')
                      structDecls.set(decl.name, decl);
                  }
                  const structs = Object.values(res.refl.structs);
                  const hasBindingsOrEps =
                    res.refl.bindings.length > 0 ||
                    res.refl.entryPoints.length > 0;

                  return [
                    structs.length === 0
                      ? Div()
                          .class('ok-banner')
                          .text(
                            'No WGSL struct declarations found in this module.',
                          )
                      : structs.map((s) =>
                          renderStructRuler(
                            s,
                            structDecls.get(s.name),
                            selectRange,
                          ),
                        ),
                    hasBindingsOrEps
                      ? View('r-card')
                          .class('pg-card')
                          .attr('heading', 'Bindings & Entry Points')
                          .children(
                            Div()
                              .class('chips')
                              .children(
                                res.refl.bindings.map((b) =>
                                  Span()
                                    .class('chip')
                                    .children(
                                      Span()
                                        .class('chip-kind')
                                        .text(`@g(${b.group})@b(${b.binding})`),
                                      `${b.name}: ${b.type}`,
                                    ),
                                ),
                                res.refl.entryPoints.map((ep) =>
                                  Span()
                                    .class('chip')
                                    .children(
                                      Span()
                                        .class('chip-kind')
                                        .text(`@${ep.stage}`),
                                      `${ep.name}()`,
                                    ),
                                ),
                              ),
                          )
                      : null,
                    structs.length > 0
                      ? View('r-card')
                          .class('pg-card')
                          .attr('heading', 'Uniform Buffer Writer (TypeScript)')
                          .attr(
                            'description',
                            'Zero-dependency DataView packer ready for device.queue.writeBuffer()',
                          )
                          .children(
                            Div()
                              .attr('slot', 'extra')
                              .class('card-extra')
                              .children(
                                View('r-button')
                                  .class('card-jump-btn')
                                  .text('Copy Writer')
                                  .on('click', () => {
                                    void copyText(res.packer).then((ok) => {
                                      if (ok) {
                                        message?.success(
                                          'Uniform Buffer writer copied',
                                        );
                                      } else {
                                        message?.error('Failed to copy');
                                      }
                                    });
                                  }),
                              ),
                            View('pre').class('code-block').text(res.packer),
                          )
                      : null,
                    View('r-card')
                      .class('pg-card')
                      .attr('heading', 'Generated TypeScript Layout (.d.ts)')
                      .children(
                        Div()
                          .attr('slot', 'extra')
                          .class('card-extra')
                          .children(
                            Span().class('card-meta').text('W3C Table 15.4.1'),
                            View('r-button')
                              .class('card-jump-btn')
                              .text('Copy .d.ts')
                              .on('click', () => {
                                void copyText(res.dts).then((ok) => {
                                  if (ok) {
                                    message?.success('.d.ts copied');
                                  } else {
                                    message?.error('Failed to copy');
                                  }
                                });
                              }),
                          ),
                        View('pre').class('code-block').text(res.dts),
                      ),
                  ];
                },
              }),

              // WGSL: Lint
              Match({
                when: () => {
                  const res = analysis();
                  return res.kind === 'wgsl' && resolvedTab() === 'lint'
                    ? res
                    : null;
                },
                children: (wgsl) => () => {
                  const diags = wgsl().diags;
                  if (diags.length === 0) {
                    return Div()
                      .class('ok-banner')
                      .text(
                        '0 diagnostics — no reverse smoothstep, struct shadowing, or duplicate bindings.',
                      );
                  }
                  return diags.map((d) => {
                    const box = Div().class('diag');
                    if (d.severity === 'warning') box.addClass('diag-warn');
                    return box
                      .on('click', () => jumpToLine(d.line))
                      .children(
                        Div()
                          .class('diag-top')
                          .children(
                            Span().class('diag-rule').text(d.rule),
                            Span()
                              .class('diag-loc')
                              .text(`line ${d.line}:${d.column}`),
                          ),
                        Div().class('diag-msg').text(d.message),
                      );
                  });
                },
              }),

              // WGSL: AST
              Match({
                when: () => {
                  const res = analysis();
                  return res.kind === 'wgsl' && resolvedTab() === 'ast'
                    ? res
                    : null;
                },
                children: (wgsl) => () =>
                  Div()
                    .class('ast-tree')
                    .children(
                      renderAstNode('WgslModule', wgsl().mod, 0, selectRange),
                    ),
              }),

              // WGSL: Tokens
              Match({
                when: () => {
                  const res = analysis();
                  return res.kind === 'wgsl' && resolvedTab() === 'tokens'
                    ? res
                    : null;
                },
                children: (wgsl) => () => {
                  const tokens = tokenizeWgsl(wgsl().src, {
                    includeComments: true,
                  });
                  return Div()
                    .class('chips')
                    .children(
                      tokens.map((tok) =>
                        Span()
                          .class('chip is-clickable')
                          .attr(
                            'title',
                            `line ${tok.line}:${tok.column} (${tok.start}..${tok.end})`,
                          )
                          .on('click', () => selectRange(tok.start, tok.end))
                          .children(
                            Span().class('chip-kind').text(tok.kind),
                            tok.value || 'EOF',
                          ),
                      ),
                    );
                },
              }),

              // WGSL: WESL & Minify
              Match({
                when: () => {
                  const res = analysis();
                  return res.kind === 'wgsl' && resolvedTab() === 'wesl'
                    ? res
                    : null;
                },
                children: () => () => {
                  const w = weslResult();
                  if (!w) return null;
                  const saved =
                    w.srcLen > 0
                      ? Math.round((1 - w.minified.length / w.srcLen) * 100)
                      : 0;
                  return [
                    w.condNames.length > 0
                      ? Div()
                          .class('cond-bar')
                          .children(
                            Span().class('pane-meta').text('WESL @if flags:'),
                            w.condNames.map((name) =>
                              Div()
                                .class('cond-item')
                                .children(
                                  View('r-checkbox')
                                    .boolAttr(
                                      'checked',
                                      w.effective[name],
                                      'true',
                                    )
                                    .text(name)
                                    .on('change', (ev) => {
                                      const detail = (
                                        ev as CustomEvent<{ checked: boolean }>
                                      ).detail;
                                      setWeslConditions((prev) => ({
                                        ...prev,
                                        [name]: Boolean(detail?.checked),
                                      }));
                                    }),
                                ),
                            ),
                          )
                      : null,
                    View('r-card')
                      .class('pg-card')
                      .attr('heading', 'Linked WESL Output')
                      .children(
                        Span()
                          .attr('slot', 'extra')
                          .class('card-meta')
                          .text(
                            w.linked.strippedDeclarations.length
                              ? `stripped: ${w.linked.strippedDeclarations.join(', ')}`
                              : '0 declarations stripped',
                          ),
                        View('pre').class('code-block').text(w.linked.code),
                      ),
                    View('r-card')
                      .class('pg-card')
                      .attr('heading', 'Minified WGSL')
                      .children(
                        Span()
                          .attr('slot', 'extra')
                          .class('card-meta')
                          .text(
                            `${w.srcLen} B → ${w.minified.length} B (-${saved}%)`,
                          ),
                        View('pre').class('code-block').text(w.minified),
                      ),
                  ];
                },
              }),

              // TS: Strip Types (JS)
              Match({
                when: () => {
                  const res = analysis();
                  return res.kind === 'ts' && resolvedTab() === 'strip'
                    ? res
                    : null;
                },
                children: (ts) => () =>
                  View('r-card')
                    .class('pg-card')
                    .attr('heading', 'Type-Stripped JavaScript')
                    .attr(
                      'description',
                      'Erases interfaces, type aliases, generics, as/satisfies, and type-only imports',
                    )
                    .children(
                      View('pre').class('code-block').text(ts().stripped),
                    ),
              }),

              // TS: AST
              Match({
                when: () => {
                  const res = analysis();
                  return res.kind === 'ts' && resolvedTab() === 'ast'
                    ? res
                    : null;
                },
                children: (ts) => () =>
                  Div()
                    .class('ast-tree')
                    .children(
                      renderAstNode('Program', ts().ast, 0, selectRange),
                    ),
              }),

              // TS: Format (TS)
              Match({
                when: () => {
                  const res = analysis();
                  return res.kind === 'ts' && resolvedTab() === 'format'
                    ? res
                    : null;
                },
                children: (ts) => () =>
                  View('r-card')
                    .class('pg-card')
                    .attr('heading', 'Generated TypeScript (from TSESTree AST)')
                    .children(
                      View('pre').class('code-block').text(ts().formatted),
                    ),
              }),

              // TS: Tokens
              Match({
                when: () => {
                  const res = analysis();
                  return res.kind === 'ts' && resolvedTab() === 'tokens'
                    ? res
                    : null;
                },
                children: (ts) => () => {
                  const tokens = tokenizeTs(ts().src, {
                    includeComments: true,
                  });
                  return Div()
                    .class('chips')
                    .children(
                      tokens.map((tok) =>
                        Span()
                          .class('chip is-clickable')
                          .attr(
                            'title',
                            `line ${tok.line}:${tok.column} (${tok.start}..${tok.end})`,
                          )
                          .on('click', () => selectRange(tok.start, tok.end))
                          .children(
                            Span().class('chip-kind').text(tok.kind),
                            tok.value || 'EOF',
                          ),
                      ),
                    );
                },
              }),

              // JS: AST
              Match({
                when: () => {
                  const res = analysis();
                  return res.kind === 'js' && resolvedTab() === 'ast'
                    ? res
                    : null;
                },
                children: (js) => () =>
                  Div()
                    .class('ast-tree')
                    .children(
                      renderAstNode('Program', js().ast, 0, selectRange),
                    ),
              }),

              // JS: Tokens
              Match({
                when: () => {
                  const res = analysis();
                  return res.kind === 'js' && resolvedTab() === 'tokens'
                    ? res
                    : null;
                },
                children: (js) => () =>
                  Div()
                    .class('chips')
                    .children(
                      js().tokens.map((tok) =>
                        Span()
                          .class('chip is-clickable')
                          .attr('title', `${tok.start}..${tok.end}`)
                          .on('click', () => selectRange(tok.start, tok.end))
                          .children(
                            Span().class('chip-kind').text(String(tok.type)),
                            String(tok.value ?? ''),
                          ),
                      ),
                    ),
              }),

              // JS: Codegen
              Match({
                when: () => {
                  const res = analysis();
                  return res.kind === 'js' && resolvedTab() === 'codegen'
                    ? res
                    : null;
                },
                children: () =>
                  View('r-card')
                    .class('pg-card')
                    .attr('heading', 'Generated JavaScript (from AST)')
                    .children(View('pre').class('code-block').text(jsCodegen)),
              }),
            ],
          }),
        ),
    );

  // Workspace
  const workspace = Main()
    .id('workspace')
    .class('workspace')
    .ref(workspaceRef)
    .data('mobile-pane', mobilePane)
    .cssVar('--split-left', () => {
      const v = splitLeft();
      return v == null ? '' : `${v.toFixed(2)}%`;
    })
    .cssVar('--split-top', () => {
      const v = splitTop();
      return v == null ? '' : `${v.toFixed(2)}%`;
    })
    .children(
      editorPane,
      Div()
        .id('resizer')
        .class('resizer')
        .ref(resizerRef)
        .role('separator')
        .tabIndex(0)
        .aria('orientation', () => (isStacked() ? 'horizontal' : 'vertical'))
        .label('Resize editor and output panes')
        .attr('title', 'Drag to resize · Double-click to reset')
        .on('pointerdown', onResizerPointerDown)
        .on('pointermove', onResizerPointerMove)
        .on('pointerup', stopDrag)
        .on('pointercancel', stopDrag)
        .on('dblclick', resetSplit)
        .on('keydown', onResizerKeydown),
      outputPane,
    );

  mount.replaceChildren(
    topbar.build(),
    mobilePaneBar.build(),
    workspace.build(),
  );

  // Seed initial textarea content
  if (editorRef.current) {
    editorRef.current.value = initial.code;
  }
});
