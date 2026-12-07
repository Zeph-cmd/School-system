const fs = require('fs');
const path = require('path');

function readGeneratedCredentials() {
  const credentialsDirectory = path.resolve(__dirname, '..', 'database');
  const files = fs.readdirSync(credentialsDirectory)
    .filter((name) => /^test-account-credentials-.*\.txt$/.test(name))
    .sort()
    .reverse();

  if (files.length === 0) return null;

  const credentials = {};
  const contents = fs.readFileSync(path.join(credentialsDirectory, files[0]), 'utf8');
  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^(admin|teacher|parent): (username|password)=(.+)$/);
    if (match) {
      credentials[`${match[1]}${match[2] === 'password' ? 'Password' : 'Username'}`] = match[3];
    }
  }

  const required = ['adminPassword', 'teacherPassword', 'parentPassword'];
  if (required.some((key) => !credentials[key])) {
    throw new Error(`Generated test credentials file is incomplete: ${files[0]}`);
  }
  return credentials;
}

function loadTestCredentials() {
  return readGeneratedCredentials() || require('../database/seed').FRESH_CREDENTIALS;
}

module.exports = loadTestCredentials();
