import type { Routes } from '@angular/router';
import { ChatPage } from './features/chat/feature/chat-page/chat-page';

export const routes: Routes = [
  { path: '', component: ChatPage, title: 'OpenEuroLLM' },
  { path: 'c/:id', component: ChatPage, title: 'OpenEuroLLM' },
  { path: '**', redirectTo: '' },
];
