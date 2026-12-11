export interface WalkableNode {
  type: string;
}

export interface WalkContext {
  skip: () => void;
  abort: () => void;
}

export type WalkOperate<T extends WalkableNode = WalkableNode> = (
  this: WalkContext,
  node: T,
  parent?: T,
  prop?: string,
) => void;

export interface WalkOptions<T extends WalkableNode = WalkableNode> {
  enter?: WalkOperate<T>;
  leave?: WalkOperate<T>;
}

const SKIP_KEYS = new Set(['loc', 'span', '_scope', 'tokens']);

const isWalkableNode = (value: unknown): value is WalkableNode =>
  value != null &&
  typeof value === 'object' &&
  typeof (value as { type?: unknown }).type === 'string';

/**
 * Re-entrant AST walker compatible with both ESTree (JS) and TSESTree (TS) nodes.
 * Supports `this.skip()` to skip a node's children and `this.abort()` to halt traversal.
 */
export function walk<T extends WalkableNode = WalkableNode>(
  ast: WalkableNode,
  { enter, leave }: WalkOptions<T>,
): void {
  let aborted = false;

  const visit = (
    node: WalkableNode,
    parent: WalkableNode | undefined,
    prop?: string,
  ): void => {
    if (!node || aborted) return;

    let skipped = false;
    const context: WalkContext = {
      skip: () => {
        skipped = true;
      },
      abort: () => {
        aborted = true;
      },
    };

    if (enter) {
      enter.call(context, node as T, parent as T | undefined, prop);
      if (skipped || aborted) return;
    }

    const record = node as unknown as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (SKIP_KEYS.has(key)) continue;
      const value = record[key];
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
          const item = value[i];
          if (isWalkableNode(item)) {
            visit(item, node, key);
            if (aborted) return;
          }
        }
      } else if (isWalkableNode(value)) {
        visit(value, node, key);
        if (aborted) return;
      }
    }

    if (leave && !aborted) {
      leave.call(context, node as T, parent as T | undefined, prop);
    }
  };

  visit(ast, undefined);
}
