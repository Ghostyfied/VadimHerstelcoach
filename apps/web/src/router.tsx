import type { RouteObject } from 'react-router';
import { PublicLayout } from './layouts/public-layout.tsx';
import { NotFoundPage } from './screens/not-found/not-found-page.tsx';

export const routes: RouteObject[] = [
  {
    element: <PublicLayout />,
    children: [{ index: true }, { path: '*', element: <NotFoundPage /> }],
  },
];
