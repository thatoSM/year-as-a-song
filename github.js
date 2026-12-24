'use strict';
// Free public GitHub data only: no token, no login, no server.
const API = 'https://api.github.com/';
const CI_DAYS = 90;          // GitHub keeps public workflow runs for at most 90 days
const CI_REPOS = 8;          // one request each, out of 60 an hour
const MAX_PAGES = 27;        // commit search: 10 a minute, so about two waits at most
const CACHE_MS = 3600000;

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class ApiError extends Error {
  constructor(message, kind) { super(message); this.kind = kind; }
}

async function call(path) {
  let res;
  try {
    res = await fetch(API + path, { headers: { Accept: 'application/vnd.github+json' } });
  } catch {
    throw new ApiError('Could not reach GitHub. Check your internet connection.', 'network');
  }
  if (res.ok) return res.json();
  const left = res.headers.get('x-ratelimit-remaining');
  const after = Number(res.headers.get('retry-after'));
  if (res.status === 429 || (res.status === 403 && (left === '0' || after))) {
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
    const e = new ApiError('GitHub’s free limit is used up.', 'limit');
    e.reset = after ? Date.now() + after * 1000 : reset || Date.now() + 60000;
    throw e;
  }
  if (res.status === 404 || res.status === 422) throw new ApiError('No public GitHub user with that name.', 'missing');
  throw new ApiError(`GitHub answered with an error (${res.status}). Try again in a minute.`, 'other');
}

// Newest first. Moving the end date back after each page gets past the 1,000-result cap.
async function getCommits(user, from, to, status) {
  const seen = new Map();
  let end = to;
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = encodeURIComponent(`author:${user} author-date:${from}..${end}`);
    let data;
    try {
      data = await call(`search/commits?q=${q}&sort=author-date&order=desc&per_page=100`);
    } catch (e) {
      if (e.kind !== 'limit') throw e;
      // Search limits reset within a minute, so wait and carry on.
      const until = Math.min(e.reset + 1000, Date.now() + 65000);
      while (Date.now() < until) {
        status(`GitHub allows 10 searches a minute. Waiting ${Math.ceil((until - Date.now()) / 1000)}s…`);
        await sleep(1000);
      }
      page--;
      continue;
    }
    for (const item of data.items) {
      seen.set(item.sha, { day: item.commit.author.date.slice(0, 10), repo: item.repository.full_name });
    }
    status(`Read ${seen.size} commits…`);
    if (data.total_count <= data.items.length) return { commits: [...seen.values()], partialFrom: null };
    const oldest = data.items[data.items.length - 1].commit.author.date.slice(0, 10);
    end = oldest < end ? oldest : isoDay(Date.parse(end) - 86400000);
    if (end < from) return { commits: [...seen.values()], partialFrom: null };
  }
  return { commits: [...seen.values()], partialFrom: end };
}

async function fetchYear(user, status = () => {}, now = Date.now()) {
  const key = `year-song:${user.toLowerCase()}`;
  try {
    const hit = JSON.parse(localStorage.getItem(key));
    if (hit && now - hit.at < CACHE_MS) return hit.data;
  } catch { /* storage blocked or bad entry */ }

  const to = isoDay(now);
  const from = isoDay(now - 364 * 86400000);
  status('Looking up repositories…');
  const repos = (await call(`users/${encodeURIComponent(user)}/repos?per_page=100&sort=created&direction=desc`))
    .filter((r) => !r.fork)
    .map((r) => ({ name: r.name, full: r.full_name, created: r.created_at.slice(0, 10) }));

  status('Reading a year of commits…');
  const { commits, partialFrom } = await getCommits(user, from, to, status);

  const counts = new Map();
  const ciSince = isoDay(now - CI_DAYS * 86400000);
  for (const c of commits) if (c.day >= ciSince) counts.set(c.repo, (counts.get(c.repo) || 0) + 1);
  const busiest = [...counts].sort((a, b) => b[1] - a[1]).slice(0, CI_REPOS).map(([full]) => full);

  const runs = [];
  let ciMissed = false;
  for (const full of busiest) {
    status(`Checking CI runs in ${full.split('/')[1]}…`);
    try {
      const data = await call(`repos/${full}/actions/runs?actor=${encodeURIComponent(user)}&created=%3E%3D${ciSince}&per_page=100`);
      for (const r of data.workflow_runs) {
        if (r.event === 'schedule' || r.event === 'dynamic') continue;
        runs.push({ repo: full, flow: r.workflow_id, branch: r.head_branch, result: r.conclusion, at: r.created_at });
      }
    } catch (e) {
      ciMissed = true;          // carry on with commits only
      if (e.kind === 'limit') break;
    }
  }

  const data = { user, from, to, repos, commits, runs, partialFrom, ciMissed };
  if (!ciMissed) {
    try { localStorage.setItem(key, JSON.stringify({ at: now, data })); } catch { /* full or blocked */ }
  }
  return data;
}

if (typeof module !== 'undefined') module.exports = { fetchYear, getCommits, ApiError };
