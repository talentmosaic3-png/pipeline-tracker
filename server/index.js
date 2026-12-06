import app from './app.js';
import { aiAvailable, aiModel } from './ai.js';
import * as storage from './storage.js';

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`Pipeline Tracker on http://localhost:${port}  (DB: ${process.env.DATABASE_URL ? 'Postgres' : 'local PGlite'} · files: ${storage.storageName()} · AI: ${aiAvailable() ? aiModel() : 'not configured — fallback mode'})`));
