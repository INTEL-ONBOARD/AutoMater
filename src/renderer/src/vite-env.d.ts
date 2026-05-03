/// <reference types="vite/client" />

import type { AutomaterApi } from '../../shared/types';

declare global {
  interface Window {
    automater: AutomaterApi;
  }
}
