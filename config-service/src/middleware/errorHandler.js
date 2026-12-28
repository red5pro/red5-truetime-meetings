import { describeError } from '../utils/describeError.js';

// Express's own handler would answer with the stack trace, and log request text that isn't valid JSON
// eslint-disable-next-line no-unused-vars -- Express knows an error handler by its four parameters
export default function errorHandler(error, req, res, next) {
  const status = error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) console.error('Unhandled error:', describeError(error));
  if (res.headersSent) return res.destroy();
  res.status(status).json({ error: status === 500 ? 'Internal server error' : 'Invalid request' });
}
