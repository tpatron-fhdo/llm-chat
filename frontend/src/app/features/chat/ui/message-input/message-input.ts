import {
  ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input,
  model, output, viewChild,
} from '@angular/core';

export const MAX_MESSAGE_LENGTH = 20_000;

@Component({
  selector: 'app-message-input',
  templateUrl: './message-input.html',
  styleUrl: './message-input.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MessageInput {
  readonly streaming = input(false);
  readonly disabled = input(false);
  readonly draft = model('');
  readonly send = output<string>();
  readonly stop = output<void>();

  protected readonly maxLength = MAX_MESSAGE_LENGTH;
  protected readonly canSend = computed(() => this.draft().trim().length > 0 && !this.disabled());

  private readonly field = viewChild.required<ElementRef<HTMLTextAreaElement>>('field');
  private readonly injector = inject(Injector);

  constructor() {
    // Höhe an den Inhalt anpassen, auch wenn der Entwurf von außen gesetzt wird (Vorschläge).
    effect(() => {
      this.draft();
      afterNextRender(() => this.resize(), { injector: this.injector });
    });
  }

  focus(): void {
    this.field().nativeElement.focus();
  }

  protected onInput(event: Event): void {
    this.draft.set((event.target as HTMLTextAreaElement).value);
  }

  protected onKeydown(event: KeyboardEvent): void {
    // Desktop: Enter sendet, Shift+Enter ergibt einen Zeilenumbruch. Mobil (Touch): Enter = Zeilenumbruch.
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !touch) {
      event.preventDefault();
      this.submit();
    }
  }

  protected submit(): void {
    if (this.streaming()) {
      this.stop.emit();
      return;
    }
    if (!this.canSend()) {
      return;
    }
    this.send.emit(this.draft().trim());
    this.draft.set('');
  }

  private resize(): void {
    const el = this.field().nativeElement;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }
}
