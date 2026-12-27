import { beforeEach } from 'vitest';
import { setLanguage } from '../src/labels';

// Les tests lisent les textes français. Sans cela ils suivraient la langue de repli, l'anglais.
beforeEach(() => setLanguage(1036));
setLanguage(1036);
