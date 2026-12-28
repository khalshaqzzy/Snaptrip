/** Development-only component sheet at /kit.html. Production builds only include index.html. */
import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { queryClient } from '../../lib/data/client.js';
import '../../styles/app.css';
import { Hero } from '../home/hero.js';
import { ObjectLight } from '../../ui/objects.js';
import KitPage from './kit.js';

const pages = { '#hero': <Hero /> };
const router = createMemoryRouter([
  { path: '/', element: pages[location.hash as keyof typeof pages] ?? <KitPage /> },
]);
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ObjectLight />
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
