import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { MarkdownView } from '../markdown-view/markdown-view';
import type { ChatMessage } from '../../models/chat.models';

@Component({
  selector: 'app-message-bubble',
  imports: [MarkdownView],
  templateUrl: './message-bubble.html',
  styleUrl: './message-bubble.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MessageBubble {
  readonly message = input.required<ChatMessage>();
  /** Nur bei der letzten Antwort, solange nichts gestreamt wird. */
  readonly canRegenerate = input(false);
  readonly regenerate = output<void>();

  protected readonly copied = signal(false);

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.message().content);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1500);
    } catch {
      // Zwischenablage nicht verfügbar (z. B. unsichere Verbindung): still ignorieren
    }
  }
}
