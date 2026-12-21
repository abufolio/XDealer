import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'xdealer.isPublic';

/**
 * Mark a route or controller as intentionally public (for example health
 * probes). Every other route passes through the global AuthGuard.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
