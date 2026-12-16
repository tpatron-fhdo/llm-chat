import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { groupConversations } from '../../data-access/group-conversations';
import type { ConversationSummary } from '../../models/chat.models';

@Component({
  selector: 'app-conversation-list',
  imports: [RouterLink],
  templateUrl: './conversation-list.html',
  styleUrl: './conversation-list.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConversationList {
  readonly conversations = input.required<readonly ConversationSummary[]>();
  readonly activeId = input<string | null>(null);
  readonly newConversation = output<void>();
  /** Wird nach Auswahl gemeldet, z. B. um die Schublade auf dem Smartphone zu schließen. */
  readonly selected = output<void>();

  protected readonly groups = computed(() => groupConversations(this.conversations()));
}
