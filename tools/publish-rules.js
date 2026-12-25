#!/usr/bin/env node
// Publishes database.rules.json to the live Firebase database.
// Run by .github/workflows/publish-rules.yml; no dependencies.
//
// It reads the live rules first. If they match no version of the file in this
// repository's history, someone edited them in the Firebase console, so it
// stops instead of undoing that edit. OVERWRITE=true publishes anyway.
//
// FIREBASE_SERVICE_ACCOUNT holds the service account's JSON key. Never print it.

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const FILE = 'database.rules.json';
const PROJECT = 'leap-of-love-2f1f30';
const RULES_URL = `https://${PROJECT}-default-rtdb.asia-southeast1.firebasedatabase.app/.settings/rules.json`;
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPES = 'https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/firebase.database';

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });

// The same rules always give the same string, whatever their spacing or key order.
function canonical(text) {
  const sort = (v) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])]))
    : v);
  try { return JSON.stringify(sort(JSON.parse(text))); } catch { return null; }
}

function readKey() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('The FIREBASE_SERVICE_ACCOUNT secret is not set in the "firebase" environment.');
  let key;
  // JSON.parse errors quote their input, so don't let one reach the log.
  try { key = JSON.parse(raw); } catch { throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON. Paste the whole key file.'); }
  if (!key || key.type !== 'service_account' || !key.client_email || !key.private_key) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT is not a service account key.');
  }
  if (key.project_id !== PROJECT) throw new Error(`The key belongs to another project, not ${PROJECT}.`);
  return key;
}

async function accessToken(key) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iss: key.client_email, scope: SCOPES, aud: TOKEN_URL, iat: now, exp: now + 600,
  })}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(unsigned), key.private_key).toString('base64url');
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  });
  if (!res.ok) throw new Error(`Google refused the key (${res.status}). It may have been deleted or disabled.`);
  return (await res.json()).access_token;
}

async function rules(token, body) {
  const res = await fetch(RULES_URL, {
    method: body ? 'PUT' : 'GET',
    headers: { Authorization: `Bearer ${token}` },
    body,
  });
  const text = await res.text();
  if (res.status === 401 || res.status === 403) {
    throw new Error(`Firebase refused access (${res.status}). The service account needs the "Firebase Realtime Database Admin" role.`);
  }
  if (!res.ok) throw new Error(`Firebase answered ${res.status}: ${text}`);
  return text;
}

async function main() {
  const wanted = fs.readFileSync(path.join(ROOT, FILE), 'utf8');
  if (!canonical(wanted)) throw new Error(`${FILE} is not valid JSON.`);

  const token = await accessToken(readKey());
  const live = await rules(token);
  if (canonical(live) === canonical(wanted)) {
    console.log('The live rules already match. Nothing to publish.');
    return;
  }

  const known = git('log', '--format=%H', '--diff-filter=AM', '--', FILE).trim().split('\n')
    .some((commit) => canonical(git('show', `${commit}:${FILE}`)) === canonical(live));
  if (!known && process.env.OVERWRITE !== 'true') {
    console.log(`Live rules:\n${live}`);
    throw new Error(`The live rules were edited outside this repository, so nothing was published. Copy the edit into ${FILE}, or run this workflow by hand with "overwrite" ticked.`);
  }

  await rules(token, wanted);
  if (canonical(await rules(token)) !== canonical(wanted)) throw new Error('Published, but the live rules do not match the file.');
  console.log('Published the new rules.');
}

main().catch((e) => {
  console.log(`::error::${e.message.replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`);
  process.exit(1);
});
