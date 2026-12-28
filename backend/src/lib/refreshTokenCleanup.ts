import { logger } from './logger';
import { deleteExpiredRefreshTokens } from '../modules/auth/auth.service';
import { REFRESH_TOKEN_CLEANUP_INTERVAL_MS } from '../constants/auth.constants';

/**
 * @description Deletes long-expired refresh tokens once at startup and then on a fixed interval,
 * so the table stops growing with every refresh. Like the other jobs, a run that is still going
 * when the next is due makes that next one skip rather than overlap.
 */
export const startRefreshTokenCleanup = (): NodeJS.Timeout => {
  let isRunInProgress = false;

  const runCleanup = () => {
    if (isRunInProgress) return;
    isRunInProgress = true;

    void deleteExpiredRefreshTokens()
      .then((deletedCount) => {
        if (deletedCount > 0) {
          logger.info({ deletedCount }, 'Deleted expired refresh tokens');
        }
      })
      .catch((error: unknown) => {
        logger.error(error, 'Refresh token cleanup failed');
      })
      .finally(() => {
        isRunInProgress = false;
      });
  };

  runCleanup();
  return setInterval(runCleanup, REFRESH_TOKEN_CLEANUP_INTERVAL_MS);
};
