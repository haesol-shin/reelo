import type { Job } from '@/shared/api/client';

/**
 * The text key that says why a job failed, from the error code the server gave it.
 * A job without a code keeps the caller's own sentence.
 */
export function jobFailureKey(job: Pick<Job, 'error'>, fallback: string): string {
  const code = job.error?.code;
  return code === undefined ? fallback : `errors.job.${code}`;
}
