/**
 * Recognisable values of the server's settings, given to the web app's build, which the built
 * files must not contain. The last is a name Vite hands to browser code and no source file reads.
 */
export const BUILD_ENVIRONMENT_MARKERS = {
  DATABASE_URL: 'postgres://marker-role:marker-password@marker-host.invalid:1/marker_database',
  PUBLIC_BASE_URL: 'https://marker-public-base-url.invalid',
  VITE_SERVER_SETTING_MARKER: 'marker-vite-prefixed-setting',
} as const;
