import { render } from 'preact';
import { detectHost } from './gateway/detectHost';
import { errorText, matchLanguage } from './labels';
import { App } from './ui/App';
import { showLanguage } from './ui/labels';
import { Notice } from './ui/Notice';
import './ui/styles.css';

const root = document.getElementById('app')!;

// Tant que l'hôte n'a pas répondu, et s'il ne répond pas : la langue du navigateur.
showLanguage(matchLanguage(navigator.language));

detectHost().then(
  (host) => {
    if (host.language.initial !== null) showLanguage(matchLanguage(host.language.initial));
    render(<App host={host} />, root);
  },
  (error: unknown) => render(<Notice level="error">{errorText(error)}</Notice>, root),
);
