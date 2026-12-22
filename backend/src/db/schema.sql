CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  email VARCHAR(120) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matches (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(160) NOT NULL,
  team_a VARCHAR(60) NOT NULL,
  team_b VARCHAR(60) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'live',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS balls (
  id SERIAL PRIMARY KEY,
  match_id VARCHAR(64) NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq INT NOT NULL,
  innings INT NOT NULL DEFAULT 1,
  over_num INT NOT NULL,
  ball_num INT NOT NULL,
  runs INT NOT NULL DEFAULT 0,
  is_wicket BOOLEAN NOT NULL DEFAULT FALSE,
  event_type VARCHAR(20) NOT NULL DEFAULT 'run',
  commentary TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (match_id, seq)
);

CREATE TABLE IF NOT EXISTS predictions (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id VARCHAR(64) NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings INT NOT NULL,
  over_num INT NOT NULL,
  predicted_runs INT NOT NULL,
  is_correct BOOLEAN,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, match_id, innings, over_num)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id SERIAL PRIMARY KEY,
  match_id VARCHAR(64) NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO matches (id, title, team_a, team_b, status)
VALUES ('demo', 'Krikbuzz Demo T20: India vs Australia', 'IND', 'AUS', 'live')
ON CONFLICT (id) DO NOTHING;