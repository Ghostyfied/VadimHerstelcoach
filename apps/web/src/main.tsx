import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { LanguageProvider } from './language/language-provider.tsx';
import { router } from './router.tsx';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('The page has no element with the id root');
}

createRoot(container).render(
  <StrictMode>
    <LanguageProvider>
      <RouterProvider router={router} />
    </LanguageProvider>
  </StrictMode>,
);
