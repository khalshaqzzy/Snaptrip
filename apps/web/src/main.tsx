import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { createRouter } from './app/router.js';
import { noteSessionEnded } from './app/session.js';
import { queryClient, startDataProvider } from './lib/data/client.js';
import { Button } from './ui/button.js';
import { EmptyState } from './ui/feedback.js';
import './styles/app.css';

const root = createRoot(document.getElementById('root')!);

startDataProvider({ onSessionEnded: noteSessionEnded })
  .then(() => {
    const router = createRouter();
    root.render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </StrictMode>,
    );
  })
  .catch(() =>
    root.render(
      <main className="px-4">
        <EmptyState
          title="Snaptrip is not available right now"
          action={<Button onClick={() => location.reload()}>Try again</Button>}
        >
          Your trips are safe. Try again in a few minutes.
        </EmptyState>
      </main>,
    ),
  );
