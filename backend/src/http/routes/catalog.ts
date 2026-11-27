import { Router } from 'express';
import { listCategories, listServices } from '../../catalog/service.ts';
import { authenticate } from '../middleware/authenticate.ts';

export const catalogRouter = Router();

/**
 * Signed in, but no permission needed: every role may read what the company sells.
 * This is the only directory a customer is ever offered. There is no equivalent
 * endpoint listing technicians.
 */
catalogRouter.use(authenticate);

catalogRouter.get('/categories', async (_req, res) => {
  res.json({ categories: await listCategories() });
});

catalogRouter.get('/categories/:code/services', async (req, res) => {
  res.json({ services: await listServices(req.params.code) });
});
