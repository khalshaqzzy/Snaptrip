import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loadDataProvider } from './lib/data/provider.js';

const root = createRoot(document.getElementById('root')!);
const render = (text: string) =>
  root.render(
    <StrictMode>
      <main>
        <h1>Snaptrip</h1>
        <p>{text}</p>
      </main>
    </StrictMode>,
  );

loadDataProvider()
  .then((provider) => provider.feed.list({ filters: {}, cursor: null }))
  .then(({ entries }) => render(`${entries.length} trips to explore`))
  .catch(() => render('Snaptrip is not available right now.'));
