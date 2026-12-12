import './styles/tokens.css';
import './styles/fonts.css';
import './styles/base.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { LanguageProvider } from './language/language-provider.tsx';
import { routes } from './router.tsx';
import { SessionProvider } from './session/session-provider.tsx';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('The page has no element with the id root');
}

const router = createBrowserRouter(routes);

createRoot(container).render(
  <StrictMode>
    <LanguageProvider>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </LanguageProvider>
  </StrictMode>,
);
