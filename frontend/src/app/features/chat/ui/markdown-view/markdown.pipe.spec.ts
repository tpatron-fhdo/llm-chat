import { SecurityContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { beforeEach, describe, expect, it } from 'vitest';
import { MarkdownPipe } from './markdown.pipe';

describe('MarkdownPipe', () => {
  let pipe: MarkdownPipe;
  let sanitizer: DomSanitizer;
  const html = (md: string) => sanitizer.sanitize(SecurityContext.HTML, pipe.transform(md)) ?? '';

  beforeEach(() => {
    TestBed.configureTestingModule({});
    pipe = TestBed.runInInjectionContext(() => new MarkdownPipe());
    sanitizer = TestBed.inject(DomSanitizer);
  });

  it('rendert Markdown', () => {
    const out = html('**fett** und `code`');
    expect(out).toContain('<strong>fett</strong>');
    expect(out).toContain('<code>code</code>');
  });

  it('entfernt Skripte und Event-Handler aus Modellausgaben', () => {
    const out = html('Hallo <script>alert(1)</script><img src=x onerror="alert(2)">');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('onerror');
  });

  it('öffnet Links in neuem Tab ohne Opener', () => {
    const out = html('[Link](https://example.org)');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer"');
  });

  it('toleriert unvollständiges Markdown beim Streaming (offener Codeblock)', () => {
    expect(html('```ts\nconst a = 1;')).toContain('<pre>');
  });
});
