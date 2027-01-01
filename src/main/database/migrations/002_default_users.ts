import type { DatabaseSync } from 'node:sqlite';
import { seedDefaultUsers } from '../auth';
import type { Migration } from './001_initial_schema';

export const defaultUsersMigration: Migration = {
  version: 2,
  name: '002_default_users',
  up: (db: DatabaseSync) => {
    seedDefaultUsers(db);
  },
};
