// Conexão com o MariaDB, criação das tabelas e dados iniciais.
const mysql = require('mysql2/promise');
const crypto = require('crypto');

// Standalone installs can keep their original database environment variables.
const scopedConfig = Boolean(process.env.ESCALA_DB_NAME);
const databaseSetting = (key) => process.env[(scopedConfig ? 'ESCALA_DB_' : 'DB_') + key];

const pool = mysql.createPool({
  host: databaseSetting('HOST') || 'localhost',
  port: Number(databaseSetting('PORT') || 3306),
  user: databaseSetting('USER'),
  password: databaseSetting('PASSWORD'),
  database: databaseSetting('NAME'),
  charset: 'utf8mb4',
  dateStrings: true,
  waitForConnections: true,
  connectionLimit: 5,
});

const newToken = () => crypto.randomBytes(12).toString('base64url');

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS teams (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    slug VARCHAR(120) NOT NULL UNIQUE,
    sort INT NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS people (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    phone VARCHAR(30) NULL,
    token VARCHAR(64) NOT NULL UNIQUE,
    is_admin TINYINT(1) NOT NULL DEFAULT 0,
    active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS roles (
    id INT AUTO_INCREMENT PRIMARY KEY,
    team_id INT NOT NULL,
    name VARCHAR(120) NOT NULL,
    sort INT NOT NULL DEFAULT 0,
    active TINYINT(1) NOT NULL DEFAULT 1,
    FOREIGN KEY (team_id) REFERENCES teams(id)
  )`,
  // Quem pode servir em qual função (também define quem faz parte da equipe)
  `CREATE TABLE IF NOT EXISTS person_roles (
    person_id INT NOT NULL,
    role_id INT NOT NULL,
    PRIMARY KEY (person_id, role_id),
    FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE CASCADE,
    FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
  )`,
  // Cultos fixos da semana (0 = domingo ... 6 = sábado)
  `CREATE TABLE IF NOT EXISTS service_templates (
    id INT AUTO_INCREMENT PRIMARY KEY,
    team_id INT NOT NULL,
    weekday TINYINT NOT NULL,
    label VARCHAR(60) NOT NULL,
    sort INT NOT NULL DEFAULT 0,
    FOREIGN KEY (team_id) REFERENCES teams(id)
  )`,
  `CREATE TABLE IF NOT EXISTS services (
    id INT AUTO_INCREMENT PRIMARY KEY,
    team_id INT NOT NULL,
    date DATE NOT NULL,
    label VARCHAR(60) NOT NULL,
    sort INT NOT NULL DEFAULT 0,
    UNIQUE KEY uniq_service (team_id, date, label),
    FOREIGN KEY (team_id) REFERENCES teams(id)
  )`,
  `CREATE TABLE IF NOT EXISTS assignments (
    service_id INT NOT NULL,
    role_id INT NOT NULL,
    person_id INT NOT NULL,
    PRIMARY KEY (service_id, role_id),
    FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE,
    FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
    FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE CASCADE
  )`,
  // label NULL = o dia inteiro
  `CREATE TABLE IF NOT EXISTS unavailability (
    id INT AUTO_INCREMENT PRIMARY KEY,
    person_id INT NOT NULL,
    date DATE NOT NULL,
    label VARCHAR(60) NULL,
    UNIQUE KEY uniq_unav (person_id, date, label),
    FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS swaps (
    id INT AUTO_INCREMENT PRIMARY KEY,
    service_id INT NOT NULL,
    role_id INT NOT NULL,
    from_person_id INT NOT NULL,
    to_person_id INT NULL,
    status ENUM('open','accepted','cancelled') NOT NULL DEFAULT 'open',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMP NULL,
    FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE,
    FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
    FOREIGN KEY (from_person_id) REFERENCES people(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS activity (
    id INT AUTO_INCREMENT PRIMARY KEY,
    team_id INT NOT NULL,
    text VARCHAR(400) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
];

async function migrate() {
  for (const sql of SCHEMA) await pool.query(sql);
}

async function seed() {
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM teams');
  if (n > 0) return;

  const [team] = await pool.query(
    "INSERT INTO teams (name, slug) VALUES ('Escala de Cultos', 'cultos')"
  );
  const teamId = team.insertId;

  const roleNames = ['Abertura', 'Ensino', 'Som / Áudio', 'Recepção / Porteiro'];
  const roleIds = {};
  for (const [i, name] of roleNames.entries()) {
    const [r] = await pool.query('INSERT INTO roles (team_id, name, sort) VALUES (?,?,?)', [teamId, name, i]);
    roleIds[name] = r.insertId;
  }

  const templates = [
    [0, 'Manhã', 0],
    [0, 'Noite', 1],
    [3, 'Noite', 2],
  ];
  for (const [weekday, label, sort] of templates) {
    await pool.query('INSERT INTO service_templates (team_id, weekday, label, sort) VALUES (?,?,?,?)', [teamId, weekday, label, sort]);
  }

  // Equipe inicial. Ailton não faz abertura nem ensino.
  const men = [
    ['Daniel', roleNames],
    ['Calebe', roleNames],
    ['Leandro', roleNames],
    ['Hudson', roleNames],
    ['Ailton', ['Som / Áudio', 'Recepção / Porteiro']],
  ];
  for (const [name, roles] of men) {
    const [p] = await pool.query('INSERT INTO people (name, token) VALUES (?,?)', [name, newToken()]);
    for (const r of roles) await pool.query('INSERT INTO person_roles VALUES (?,?)', [p.insertId, roleIds[r]]);
  }
}

// Garante que exista um administrador. O link do admin usa ADMIN_TOKEN.
async function ensureAdmin() {
  const token = process.env.ADMIN_TOKEN;
  const name = (scopedConfig ? process.env.ESCALA_ADMIN_NAME : process.env.ADMIN_NAME) || 'Pastor Mike';
  const [[admin]] = await pool.query('SELECT * FROM people WHERE is_admin = 1 ORDER BY id LIMIT 1');
  if (!admin) {
    const t = token || newToken();
    await pool.query('INSERT INTO people (name, token, is_admin) VALUES (?,?,1)', [name, t]);
    if (!token) console.log(`[ajuda] Link do administrador: /p/${t}`);
  } else if (token && admin.token !== token) {
    await pool.query('UPDATE people SET token = ? WHERE id = ?', [token, admin.id]);
  }
}

async function init() {
  await migrate();
  await seed();
  await ensureAdmin();
}

module.exports = { pool, init, newToken };
