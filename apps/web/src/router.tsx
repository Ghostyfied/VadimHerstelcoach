import type { RouteObject } from 'react-router';
import { PublicLayout } from './layouts/public-layout.tsx';
import { NotFoundPage } from './screens/not-found/not-found-page.tsx';
import { StartPage, StartPageChecking, startPageLoader } from './screens/start/start-page.tsx';
import { ErrorNotice } from './ui/error-notice.tsx';

export const routes: RouteObject[] = [
  {
    element: <PublicLayout />,
    children: [
      {
        // A route without a path or element: an error in any page is shown inside the layout.
        errorElement: <ErrorNotice code="unexpected" />,
        children: [
          {
            index: true,
            loader: startPageLoader,
            element: <StartPage />,
            hydrateFallbackElement: <StartPageChecking />,
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];
