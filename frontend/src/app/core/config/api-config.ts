import { InjectionToken } from '@angular/core';

/**
 * Basis-URL des Backends. Überall `/api`: In der Entwicklung leitet der Dev-Server per Proxy weiter
 * (proxy.conf.json), im Docker-Betrieb übernimmt nginx das. So gibt es keine CORS-Probleme.
 */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => '/api',
});
