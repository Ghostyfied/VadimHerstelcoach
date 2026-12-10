import { createBrowserRouter } from 'react-router';
import { LanguageSwitch } from './language/language-switch.tsx';

export const router = createBrowserRouter([{ path: '/', element: <LanguageSwitch /> }]);
