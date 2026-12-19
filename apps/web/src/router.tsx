import type { RouteObject } from 'react-router';
import { PublicLayout } from './layouts/public-layout.tsx';
import { SignedInLayout } from './layouts/signed-in-layout.tsx';
import { TeamTrainingPage } from './screens/client-overview/team-training-page.tsx';
import { ClientListPage } from './screens/clients/client-list-page.tsx';
import { ClientSummaryPage } from './screens/clients/client-summary-page.tsx';
import { InvitationPage } from './screens/invitation/invitation-page.tsx';
import { EditExercisePage, NewExercisePage } from './screens/library/exercise-form.tsx';
import { ExercisePage } from './screens/library/exercise-page.tsx';
import { LibraryPage } from './screens/library/library-page.tsx';
import { NotFoundPage } from './screens/not-found/not-found-page.tsx';
import { ForgotPasswordPage } from './screens/password-reset/forgot-password-page.tsx';
import { ResetPasswordPage } from './screens/password-reset/reset-password-page.tsx';
import { PracticeSettingsPage } from './screens/practice-settings/practice-settings-page.tsx';
import { PractitionersPage } from './screens/practitioners/practitioners-page.tsx';
import { SchemaEditorPage } from './screens/schema-editor/schema-editor-page.tsx';
import { SecondStepPage } from './screens/second-step/second-step-page.tsx';
import { SettingsPage } from './screens/settings/settings-page.tsx';
import { SetupPage } from './screens/setup/setup-page.tsx';
import { SetupLinkPage } from './screens/setup-link/setup-link-page.tsx';
import { SignInPage } from './screens/sign-in/sign-in-page.tsx';
import { TeamOverviewPage } from './screens/team-overview/team-overview-page.tsx';
import { TrainingPage } from './screens/training/training-page.tsx';
import { StoredTrainingPage } from './screens/trainings/stored-training-page.tsx';
import { TrainingsPage } from './screens/trainings/trainings-page.tsx';
import { RequireRole, RequireSession, StartPage } from './session/guards.tsx';
import { ErrorNotice } from './ui/error-notice.tsx';

// Each layout holds a route without a path or element: an error in any of its pages is shown
// inside it. The guards are layout routes too, inside the layout's main region. The pages an
// email's link opens are under no guard: a guard would send a signed-in person elsewhere, and the
// link in the address would be lost. Asking for a reset link is open to anyone.
export const routes: RouteObject[] = [
  {
    element: <PublicLayout />,
    children: [
      {
        errorElement: <ErrorNotice code="unexpected" />,
        children: [
          {
            element: <RequireSession status="signed-out" />,
            children: [{ path: 'sign-in', element: <SignInPage /> }],
          },
          {
            element: <RequireSession status="second-step" />,
            children: [{ path: 'sign-in/code', element: <SecondStepPage /> }],
          },
          {
            element: <RequireSession status="setup" />,
            children: [{ path: 'setup', element: <SetupPage /> }],
          },
          { path: 'invitation', element: <InvitationPage /> },
          { path: 'setup-link', element: <SetupLinkPage /> },
          { path: 'reset-password', element: <ResetPasswordPage /> },
          { path: 'forgot-password', element: <ForgotPasswordPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
  {
    element: <SignedInLayout />,
    children: [
      {
        errorElement: <ErrorNotice code="unexpected" />,
        children: [
          {
            element: <RequireSession status="full" />,
            children: [
              { index: true, element: <StartPage /> },
              { path: 'settings', element: <SettingsPage /> },
              {
                element: <RequireRole audience="client" />,
                children: [
                  { path: 'training/:workoutKey', element: <TrainingPage /> },
                  { path: 'trainings', element: <TrainingsPage /> },
                  { path: 'trainings/:id', element: <StoredTrainingPage /> },
                ],
              },
              {
                element: <RequireRole audience="practitioner" />,
                children: [
                  { path: 'clients', element: <ClientListPage /> },
                  { path: 'clients/:clientId', element: <ClientSummaryPage /> },
                  { path: 'clients/:clientId/schema', element: <SchemaEditorPage /> },
                  {
                    path: 'clients/:clientId/trainings/:trainingId',
                    element: <TeamTrainingPage />,
                  },
                  { path: 'library', element: <LibraryPage /> },
                  // The router ranks the fixed `new` above an exercise's id, in any order.
                  { path: 'library/new', element: <NewExercisePage /> },
                  { path: 'library/:exerciseId', element: <ExercisePage /> },
                  { path: 'library/:exerciseId/edit', element: <EditExercisePage /> },
                  {
                    element: <RequireRole audience="owner" />,
                    children: [
                      { path: 'practitioners', element: <PractitionersPage /> },
                      { path: 'team-overview', element: <TeamOverviewPage /> },
                      { path: 'practice', element: <PracticeSettingsPage /> },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
];
