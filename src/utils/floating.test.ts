import { afterEach, describe, expect, it } from 'vitest';
import floating, { escapeHtml } from './floating';

describe('escapeHtml', () => {
  it('escapes every character that can start markup or end an attribute', () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });

  it('leaves plain names and emoji alone', () => {
    expect(escapeHtml('Alex Kim 😀')).toBe('Alex Kim 😀');
  });

  it('turns anything else into text', () => {
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(42)).toBe('42');
  });
});

describe('floating a reaction', () => {
  let stop: (() => void) | undefined;

  afterEach(() => {
    stop?.();
    document.body.innerHTML = '';
  });

  it('shows an escaped name as text, so markup in it never runs', () => {
    const name = '<img src=x onerror="window.hacked = true">';

    stop = floating({ content: `<span>${escapeHtml(name)}</span>`, duration: 1, repeat: 1 });

    expect(document.querySelector('img')).toBeNull();
    expect(document.body.textContent).toContain(name);
  });
});
