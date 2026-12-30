// Project-owned adapter. Add authentication and application-specific error handling here.
import { createRequest } from '@netba/ui/dist/data/response.js';

export const request = createRequest(fetch, location.origin);
