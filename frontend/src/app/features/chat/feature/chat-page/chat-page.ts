import {
  ChangeDetectionStrategy, Component, ElementRef, effect, inject, input, signal, untracked, viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { ChatStore } from '../../data-access/chat-store';
import { ConversationList } from '../../ui/conversation-list/conversation-list';
import { MessageInput } from '../../ui/message-input/message-input';
import { MessageList } from '../../ui/message-list/message-list';

@Component({
  selector: 'app-chat-page',
  imports: [ConversationList, MessageList, MessageInput],
  templateUrl: './chat-page.html',
  styleUrl: './chat-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(keydown.escape)': 'closeOverlays()' },
})
export class ChatPage {
  /** Kommt aus der Route `/c/:id` (withComponentInputBinding); ohne ID ist es eine neue Unterhaltung. */
  readonly id = input<string>();

  protected readonly store = inject(ChatStore);
  private readonly router = inject(Router);

  protected readonly drawerOpen = signal(false);
  protected readonly menuOpen = signal(false);
  protected readonly draft = signal('');
  protected readonly renameValue = signal('');

  private readonly composer = viewChild<MessageInput>(MessageInput);
  private readonly renameDialog = viewChild<ElementRef<HTMLDialogElement>>('renameDialog');
  private readonly deleteDialog = viewChild<ElementRef<HTMLDialogElement>>('deleteDialog');

  constructor() {
    void this.store.loadConversations();
    effect(() => {
      const id = this.id();
      untracked(() => {
        if (id) {
          void this.store.open(id);
        } else {
          this.store.startNew();
        }
      });
    });
  }

  protected onSend(text: string): void {
    void this.store.send(text, (id) => void this.router.navigate(['/c', id], { replaceUrl: true }));
  }

  protected onSuggest(text: string): void {
    this.draft.set(text);
    this.composer()?.focus();
  }

  protected newConversation(): void {
    this.closeOverlays();
    void this.router.navigate(['/']);
  }

  protected closeOverlays(): void {
    this.drawerOpen.set(false);
    this.menuOpen.set(false);
  }

  protected openRename(): void {
    this.menuOpen.set(false);
    this.renameValue.set(this.store.activeConversation()?.title ?? '');
    this.renameDialog()?.nativeElement.showModal();
  }

  protected async saveRename(event: Event): Promise<void> {
    event.preventDefault();
    const id = this.store.activeId();
    const title = this.renameValue().trim();
    this.renameDialog()?.nativeElement.close();
    if (id && title) {
      await this.store.rename(id, title);
    }
  }

  protected openDelete(): void {
    this.menuOpen.set(false);
    this.deleteDialog()?.nativeElement.showModal();
  }

  protected async confirmDelete(): Promise<void> {
    const id = this.store.activeId();
    this.deleteDialog()?.nativeElement.close();
    if (id && (await this.store.remove(id))) {
      void this.router.navigate(['/']);
    }
  }
}
