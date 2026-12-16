import { Pipe, type PipeTransform, inject } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import DOMPurify from 'dompurify';
import { marked } from 'marked';

// Links aus Modellantworten immer in neuem Tab und ohne Referrer/Opener öffnen.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

/**
 * Wandelt Markdown in sicheres HTML. Modellausgaben sind nicht vertrauenswürdig: Das HTML wird zuerst mit
 * DOMPurify bereinigt, erst danach darf Angular es als sicher durchlassen.
 */
@Pipe({ name: 'markdown' })
export class MarkdownPipe implements PipeTransform {
  private readonly sanitizer = inject(DomSanitizer);

  transform(source: string | null | undefined): SafeHtml {
    const html = marked.parse(source ?? '', { async: false, gfm: true, breaks: true });
    const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
    return this.sanitizer.bypassSecurityTrustHtml(clean);
  }
}
