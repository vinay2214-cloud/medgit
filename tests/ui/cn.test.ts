/**
 * `cn` keeps the project's font-size utilities (from the `--text-*` tokens) next to colour utilities.
 */
import { describe, expect, it } from 'vitest';
import { cn } from '@ui/lib/utils';

describe('cn and the project font sizes', () => {
  // Validates: project-bootstrap 3.1
  it.each(['display', 'title', 'heading', 'body', 'data', 'small', 'mono'])('text-%s survives a following text colour', (size) => {
    expect(cn(`text-${size} font-semibold`, 'text-ink-muted').split(' ')).toEqual([`text-${size}`, 'font-semibold', 'text-ink-muted']);
  });

  // Validates: project-bootstrap 3.1
  it('a later size still replaces an earlier size, and a later colour an earlier colour', () => {
    expect(cn('text-body', 'text-small')).toBe('text-small');
    expect(cn('text-ink', 'text-conflict')).toBe('text-conflict');
    expect(cn('h-6 text-small', 'bg-resolved-bg text-resolved')).toBe('h-6 text-small bg-resolved-bg text-resolved');
  });
});
