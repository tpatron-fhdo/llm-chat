import {
  ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, effect, inject, input, output,
  signal, untracked, viewChild,
} from '@angular/core';
import type { ChatMessage } from '../../models/chat.models';
import { MessageBubble } from '../message-bubble/message-bubble';

const NEAR_BOTTOM_PX = 80;
export const SUGGESTIONS: readonly string[] = [
  'Fasse einen Text in drei Sätzen zusammen: ',
  'Erkläre mir einen Begriff einfach: ',
  'Formuliere eine höfliche E-Mail zu: ',
];

@Component({
  selector: 'app-message-list',
  imports: [MessageBubble],
  templateUrl: './message-list.html',
  styleUrl: './message-list.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MessageList {
  readonly messages = input.required<readonly ChatMessage[]>();
  readonly streaming = input(false);
  readonly loading = input(false);
  readonly regenerate = output<void>();
  readonly suggest = output<string>();

  protected readonly suggestions = SUGGESTIONS;
  protected readonly stickToBottom = signal(true);

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly injector = inject(Injector);

  constructor() {
    // Bei neuen oder wachsenden Nachrichten mitscrollen, solange der Nutzer am Ende ist.
    effect(() => {
      this.messages();
      untracked(() => {
        if (this.stickToBottom()) {
          afterNextRender(() => this.scrollToEnd(), { injector: this.injector });
        }
      });
    });
  }

  protected onScroll(): void {
    const el = this.scroller()?.nativeElement;
    if (el) {
      this.stickToBottom.set(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX);
    }
  }

  protected jumpToEnd(): void {
    this.stickToBottom.set(true);
    this.scrollToEnd();
  }

  private scrollToEnd(): void {
    const el = this.scroller()?.nativeElement;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }
}
