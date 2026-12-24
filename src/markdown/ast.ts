export type MarkdownInline =
  | { type: 'text'; text: string }
  | { type: 'strong'; text: string }
  | { type: 'italic'; text: string }
  | { type: 'code'; text: string }
  | { type: 'math'; text: string }
  | { type: 'link'; text: string; url: string };

export type TableAlign = 'left' | 'center' | 'right' | null;

export type MarkdownBlock =
  | {
      type: 'heading';
      level: 1 | 2 | 3;
      text: string;
      inlines: MarkdownInline[];
    }
  | { type: 'paragraph'; text: string; inlines: MarkdownInline[] }
  | { type: 'code'; lang: string; content: string; closed: boolean }
  | { type: 'math'; content: string; closed: boolean }
  | { type: 'blockquote'; text: string; inlines: MarkdownInline[] }
  | { type: 'list'; ordered: boolean; items: string[] }
  | {
      type: 'table';
      headers: string[];
      rows: string[][];
      alignments: TableAlign[];
    }
  | { type: 'hr' };

export interface ParseMarkdownOptions {
  /** Enable streaming tolerance for unclosed fences, math blocks, and inline spans. */
  streaming?: boolean;
}
