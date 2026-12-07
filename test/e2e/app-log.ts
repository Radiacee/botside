import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APP_PORT } from '../../fixtures/manifest';

/**
 * The file the end-to-end app server's output (build and `next start`) is copied to, one per
 * port, so that a test can read what the server logged while it ran.
 */
export const APP_LOG = join(tmpdir(), `botside-app-${APP_PORT}.log`);
