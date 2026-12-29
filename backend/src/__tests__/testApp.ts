import { createApp } from '../app';
import { getConfig } from '../config/env';

export { createApp };
/** Shared app built from the test environment (see env.ts). */
export const app = createApp(getConfig());
