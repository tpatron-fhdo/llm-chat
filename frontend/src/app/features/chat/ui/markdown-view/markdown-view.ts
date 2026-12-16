import { ChangeDetectionStrategy, Component, ViewEncapsulation, input } from '@angular/core';
import { MarkdownPipe } from './markdown.pipe';

@Component({
  selector: 'app-markdown-view',
  imports: [MarkdownPipe],
  template: `<div class="md" [innerHTML]="source() | markdown"></div>`,
  styleUrl: './markdown-view.css',
  encapsulation: ViewEncapsulation.None, // Das HTML entsteht zur Laufzeit, daher globale Klassen unter .md
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MarkdownView {
  readonly source = input.required<string>();
}
