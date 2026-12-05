BEGIN;

CREATE TABLE IF NOT EXISTS telegram_links (
  telegram_link_id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(user_id),
  role VARCHAR(50) NOT NULL,
  chat_id BIGINT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  linked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS telegram_link_codes (
  code TEXT PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(user_id),
  role VARCHAR(50) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS telegram_alerts_log (
  telegram_alert_id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(user_id),
  chat_id BIGINT NOT NULL,
  message TEXT NOT NULL,
  status VARCHAR(10) NOT NULL CHECK (status IN ('sent', 'failed')),
  error TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMIT;
