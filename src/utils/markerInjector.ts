import fs from 'fs-extra';

export interface InjectAtMarkerParams {
  /** Absolute path to the file to inject into. */
  filePath: string;
  /** Marker identifier, e.g. 'nodehexagen:cradle-injection-point'. Must match a line of the form `${commentPrefix} ${marker} (DO NOT REMOVE THIS LINE)` in the target file. */
  marker: string;
  /** Identifier that scopes this injection so re-running it updates in place instead of duplicating, e.g. a resource class name. */
  resourceId: string;
  /** Block of code to inject, without any tag comments. */
  content: string;
  /** Line comment prefix for the target file's language. Defaults to '//'. */
  commentPrefix?: string;
}

export interface InjectAtMarkerResult {
  injected: boolean;
  /** Present when injected is false, explains why (missing file, missing marker, mismatched tags). */
  reason?: string;
}

function startTagFor(prefix: string, marker: string, resourceId: string): string {
  return `${prefix} nodehexagen:resource-start:${resourceId}:${marker}`;
}

function endTagFor(prefix: string, marker: string, resourceId: string): string {
  return `${prefix} nodehexagen:resource-end:${resourceId}:${marker}`;
}

function markerLineFor(prefix: string, marker: string): string {
  return `${prefix} ${marker} (DO NOT REMOVE THIS LINE)`;
}

/**
 * Idempotently injects a tagged block of content into a file at a named marker.
 *
 * - If a block previously injected for the same (marker, resourceId) exists, it is replaced in place.
 * - Otherwise the block is spliced in immediately before the marker line, which is left intact so
 *   subsequent calls (for other resources) can insert before it too.
 * - If the marker line cannot be found at all, nothing is written and `{ injected: false }` is returned
 *   so the caller can fall back to a manual instruction instead of crashing.
 */
export async function injectAtMarker(params: InjectAtMarkerParams): Promise<InjectAtMarkerResult> {
  const { filePath, marker, resourceId, content, commentPrefix = '//' } = params;

  if (!(await fs.pathExists(filePath))) {
    return { injected: false, reason: `File not found: ${filePath}` };
  }

  const original = await fs.readFile(filePath, 'utf-8');
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const lines = original.split(/\r\n|\n/);

  const startTag = startTagFor(commentPrefix, marker, resourceId);
  const endTag = endTagFor(commentPrefix, marker, resourceId);
  const markerLine = markerLineFor(commentPrefix, marker);

  const startIdx = lines.findIndex((l) => l.trim() === startTag);
  const markerIdx = lines.findIndex((l) => l.trim() === markerLine);

  let indent = '';
  if (markerIdx !== -1) {
    indent = lines[markerIdx].match(/^(\s*)/)?.[1] ?? '';
  } else if (startIdx !== -1) {
    indent = lines[startIdx].match(/^(\s*)/)?.[1] ?? '';
  }

  const bodyLines = content.replace(/\n+$/, '').split('\n');
  const taggedLines = [startTag, ...bodyLines, endTag].map((l) => (l.length > 0 ? indent + l : l));

  if (startIdx !== -1) {
    const endIdx = lines.findIndex((l, i) => i > startIdx && l.trim() === endTag);
    if (endIdx === -1) {
      return {
        injected: false,
        reason: `Found start tag without a matching end tag for resource "${resourceId}" at marker "${marker}" in ${filePath}`,
      };
    }
    const newLines = [...lines.slice(0, startIdx), ...taggedLines, ...lines.slice(endIdx + 1)];
    const updated = newLines.join(eol);
    if (updated !== original) {
      await fs.writeFile(filePath, updated, 'utf-8');
    }
    return { injected: true };
  }

  if (markerIdx === -1) {
    return { injected: false, reason: `Marker "${marker}" not found in ${filePath}` };
  }

  const newLines = [...lines.slice(0, markerIdx), ...taggedLines, ...lines.slice(markerIdx)];
  await fs.writeFile(filePath, newLines.join(eol), 'utf-8');
  return { injected: true };
}
