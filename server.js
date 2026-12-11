require('dotenv').config();
require('express-async-errors');

const express = require('express');
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const flash = require('connect-flash');
const helmet = require('helmet');
const methodOverride = require('method-override');
const path = require('path');

const { query, sessionOptions, testConnection } = require('./src/db');
const { cleanEnvValue, getDbConfig } = require('./src/config/db-config');
const { attachLocals } = require('./src/middleware/auth');
const { migrate } = require('./db/migrate');
const { seed } = require('./db/seed');

const authRoutes = require('./src/routes/auth');
const dashboardRoutes = require('./src/routes/dashboard');
const taskRoutes = require('./src/routes/tasks');
const calendarRoutes = require('./src/routes/calendar');
const clockRoutes = require('./src/routes/clock');
const visitRoutes = require('./src/routes/visits');
const competencyRoutes = require('./src/routes/competency');
const ledgerRoutes = require('./src/routes/pay-ledger');
const domainRoutes = require('./src/routes/domains');

const app = express();
const port = process.env.PORT || 3000;

app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'src/views'));

app.get('/healthz', (req, res) => {
  res.json({ ok: true });
});

app.get('/readyz', async (req, res) => {
  const cleanedPassword = cleanEnvValue(process.env.DB_PASSWORD);
  try {
    const tables = await query(`
      SELECT TABLE_NAME AS tableName
      FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME IN ('users', 'task_domains', 'tasks', 'clock_events', 'visit_logs', 'pay_ledger')
      ORDER BY TABLE_NAME
    `);
    res.json({
      ok: tables.length === 6,
      db: {
        host: process.env.DB_HOST || 'missing',
        name: process.env.DB_NAME || 'missing',
        user: process.env.DB_USER || 'missing',
        passwordSet: Boolean(process.env.DB_PASSWORD),
        passwordLength: cleanedPassword.length
      },
      tables: tables.map((table) => table.tableName)
    });
  } catch (error) {
    res.status(500).json({
      ok: false,
      db: {
        host: process.env.DB_HOST || 'missing',
        name: process.env.DB_NAME || 'missing',
        user: process.env.DB_USER || 'missing',
        passwordSet: Boolean(process.env.DB_PASSWORD),
        passwordLength: cleanedPassword.length
      },
      error: {
        code: error.code || 'UNKNOWN',
        message: error.message
      }
    });
  }
});

app.use(helmet({ contentSecurityPolicy: false }));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'src/views/tools.html'));
});

const escalaPath = '/escala';
const escalaDatabase = cleanEnvValue(process.env.ESCALA_DB_NAME);
const escalaUnavailable = (req, res) => {
  res.status(503).type('text').send('A Escala está temporariamente indisponível.');
};

if (escalaDatabase && escalaDatabase !== getDbConfig().database &&
    process.env.ESCALA_DB_USER && process.env.ADMIN_TOKEN) {
  process.env.BASE_PATH = escalaPath;
  const escala = require('./escala/server');
  const escalaReady = escala.init().then(() => true).catch((error) => {
    console.error('Escala database setup failed:', error.code || error.name);
    return false;
  });

  app.use(escalaPath, async (req, res, next) => {
    if (await escalaReady) return next();
    escalaUnavailable(req, res);
  }, escala.router);
} else {
  console.warn('Escala requires a separate ESCALA_DB_NAME, ESCALA_DB_USER and ADMIN_TOKEN.');
  app.use(escalaPath, escalaUnavailable);
}

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(methodOverride('_method'));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor/sortablejs', express.static(path.join(__dirname, 'node_modules/sortablejs')));
app.use(
  session({
    key: 'mission_property_tracker.sid',
    secret: process.env.SESSION_SECRET || 'dev-only-change-me',
    resave: false,
    saveUninitialized: false,
    store: new MySQLStore(sessionOptions),
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 8
    }
  })
);
app.use(flash());
app.use(attachLocals);

app.use('/', authRoutes);
app.use('/dashboard', dashboardRoutes);
app.use('/tasks', taskRoutes);
app.use('/calendar', calendarRoutes);
app.use('/clock', clockRoutes);
app.use('/visits', visitRoutes);
app.use('/competency', competencyRoutes);
app.use('/pay-ledger', ledgerRoutes);
app.use('/domains', domainRoutes);

app.use((req, res) => {
  res.status(404).render('errors/404', { title: 'Not Found' });
});

app.use((err, req, res, next) => {
  console.error(err);
  if (req.flash) {
    req.flash('error', err.message || 'Something went wrong.');
  }
  res.status(500).render('errors/500', { title: 'Server Error' });
});

app.listen(port, () => {
  console.log(`Mission Property Tracker running at http://localhost:${port}`);
  Promise.resolve()
    .then(() => testConnection())
    .then(() => migrate())
    .then(() => seed())
    .then(() => {
      console.log('Database setup verified.');
    })
    .catch((error) => {
      console.error('Database setup failed:', error.message);
    });
});
