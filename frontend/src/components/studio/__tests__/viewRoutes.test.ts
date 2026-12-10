import { pathToView, viewToPath } from '../viewRoutes';
import { describe, expect, it } from 'vitest';

describe('viewRoutes', () => {
  it('maps the models view to /models in both directions', () => {
    expect(viewToPath('models')).toBe('/models');
    expect(pathToView('/models')).toBe('models');
  });

  it('keeps existing manage views intact', () => {
    expect(viewToPath('knowledge-bases')).toBe('/knowledge-bases');
    expect(viewToPath('retrieval-logs')).toBe('/retrieval-logs');
    expect(pathToView('/admin-users')).toBe('admin-users');
  });

  it('treats knowledge base detail as its parent view', () => {
    expect(pathToView('/knowledge-bases/kb-1')).toBe('knowledge-bases');
  });

  it('falls back to chat for unknown paths', () => {
    expect(pathToView('/not-a-real-page')).toBe('chat');
  });
});
