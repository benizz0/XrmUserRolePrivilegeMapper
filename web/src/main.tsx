import { render } from 'preact';
import { detectHost } from './gateway/detectHost';
import { App } from './ui/App';
import { errorText } from './ui/labels';
import './ui/styles.css';

const root = document.getElementById('app')!;

detectHost().then(
  (host) => render(<App host={host} />, root),
  (error: unknown) => render(<p class="fatal">{errorText(error)}</p>, root),
);
