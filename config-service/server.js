import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import apiRoutes from './src/routes/apiRoutes.js';
import configService from './src/services/configService.js';
import healthController from './src/controllers/healthController.js';

const app = express();
const PORT = process.env.PORT || 3001;

// Behind a proxy, the hops (e.g. 1) or proxy addresses to trust for the client IP the rate limits count by
const trustProxy = process.env.MEETINGS_TRUST_PROXY;
if (trustProxy) app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);

// Websites allowed to call this service from a browser, e.g. https://meet.example.com
const allowedOrigins = (process.env.MEETINGS_ALLOWED_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);
if (!allowedOrigins.length) {
  console.warn(
    'MEETINGS_ALLOWED_ORIGINS is not set: any website can call this service from a browser',
  );
}

// Middleware
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Strict-Transport-Security': 'max-age=31536000',
  });
  next();
});
app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : undefined));
app.use(express.json());

// Routes
app.use('/api', apiRoutes);
app.get('/health', healthController.check);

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
    console.error('Failed to initialize config service:', error);
    process.exit(1);
  });
