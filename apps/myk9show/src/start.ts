/**
 * The file index.html loads, and nothing imports it (MYK9-3451).
 *
 * A built file is renamed when a file it names is renamed. The full app (`./router`) names every
 * page, so the file that names it changes whenever any page does. Keeping that name here, rather
 * than in main.tsx whose code every page shares, stops one page's change renaming the whole app.
 * scripts/check-rename-radius.js holds this on the built output.
 */
// Must stay first: it fills in what Safari before 15.4 lacks (MYK9-3543).
import './boot/oldSafariFallbacks';
import { startInstallPromptCapture } from './boot/installPromptCapture';
import { captureScannedJoinCode, watchForScannedJoinCode } from './boot/scannedJoinCode';

// The browser makes its install offer once per page load, so listen before anything else loads.
startInstallPromptCapture();

// Before anything that reports the address: a scanned code is in it (MYK9-3705).
captureScannedJoinCode();
watchForScannedJoinCode();

void import('./main').then(({ startApp }) => startApp(() => import('./router')));
