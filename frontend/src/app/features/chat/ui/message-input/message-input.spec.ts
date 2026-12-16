import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MessageInput } from './message-input';

describe('MessageInput', () => {
  let fixture: ComponentFixture<MessageInput>;
  let sent: string[];
  let stopped: number;

  const textarea = () => fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
  const button = () => fixture.nativeElement.querySelector('button.send') as HTMLButtonElement;

  function type(text: string): void {
    textarea().value = text;
    textarea().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [MessageInput] }).compileComponents();
    fixture = TestBed.createComponent(MessageInput);
    sent = [];
    stopped = 0;
    fixture.componentInstance.send.subscribe((t) => sent.push(t));
    fixture.componentInstance.stop.subscribe(() => stopped++);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    fixture.detectChanges();
  });

  it('sendet mit Enter und leert das Feld', () => {
    type('  Hallo  ');
    textarea().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    fixture.detectChanges();

    expect(sent).toEqual(['Hallo']);
    expect(textarea().value).toBe('');
  });

  it('macht mit Shift+Enter einen Zeilenumbruch statt zu senden', () => {
    type('Hallo');
    const event = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, cancelable: true });
    textarea().dispatchEvent(event);

    expect(sent).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });

  it('sendet auf Touch-Geräten nicht mit Enter', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    type('Hallo');
    textarea().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));

    expect(sent).toEqual([]);
  });

  it('sperrt den Senden-Button bei leerer Eingabe', () => {
    expect(button().disabled).toBe(true);
    type('x');
    expect(button().disabled).toBe(false);
  });

  it('zeigt während des Streamings einen Stopp-Button', () => {
    fixture.componentRef.setInput('streaming', true);
    fixture.detectChanges();

    expect(button().getAttribute('aria-label')).toBe('Antwort stoppen');
    button().click();
    expect(stopped).toBe(1);
    expect(sent).toEqual([]);
  });
});
