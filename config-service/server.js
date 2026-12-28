import 'dotenv/config';
import express from 'express';
import corsMiddleware from './src/middleware/corsMiddleware.js';
import apiRoutes from './src/routes/apiRoutes.js';
import configService from './src/services/configService.js';
import healthController from './src/controllers/healthController.js';
import { describeError } from './src/utils/describeError.js';

const app = express();
const PORT = process.env.PORT || 3001;

// Behind a proxy, the hops (e.g. 1) or proxy addresses to trust for the client IP the rate limits count by
const trustProxy = process.env.MEETINGS_TRUST_PROXY;
if (trustProxy) app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);

// Middleware
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Strict-Transport-Security': 'max-age=31536000',
    // Answers hold tokens, host keys and settings
    'Cache-Control': 'no-store',
  });
  next();
});
app.use(corsMiddleware());
app.use(express.json());

// Routes
app.use('/api', apiRoutes);
app.get('/health', healthController.check);

// Express's own handler would answer with the stack trace, and log request text that isn't valid JSON
// eslint-disable-next-line no-unused-vars -- Express knows an error handler by its four parameters
app.use((error, req, res, next) => {
  const status = error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) console.error('Unhandled error:', describeError(error));
  if (res.headersSent) return res.destroy();
  res.status(status).json({ error: status === 500 ? 'Internal server error' : 'Invalid request' });
});

// Start server
configService
  .initialize()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Config service running on port ${PORT}`);
      console.log(`Config stored in: ${configService.describeStorage()}`);
    });
  })
  .catch((error) => {
    // The message says what to fix; the error itself can hold the settings being stored
    console.error('Failed to initialize config service:', error.message);
    process.exit(1);
  });
