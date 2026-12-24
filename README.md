# Your Year, as a Song

Type a GitHub username and hear the last year as a song of about 90 seconds.

**Play:** https://thatosm.github.io/year-as-a-song/

## How the song is made

| In your history | In the song |
|---|---|
| A day with commits | Notes (more commits, higher pitch) |
| Days without | Silence, shortened to 6 seconds at most |
| The longest gap of a week or more | The dropout |
| A new repo | A new instrument |
| A failed CI run | A chord that does not resolve |
| The next pass of that workflow on that branch | The resolution |
| The end | Everything together, then "You kept going." |

Nothing is invented. With no CI data the song uses commits only. A failure that never passed is never resolved. A thin history makes a shorter song.

## What GitHub allows without a login

- **Commits:** a year, through commit search. Public repos, default branches only. 10 searches a minute, 100 commits each.
- **CI runs:** the last 90 days only, checked for your 8 busiest repos.
- **Everything else:** 60 requests an hour per internet connection. One song costs about 10. Results are kept in your browser for an hour.
- Days are as written in each commit's own time zone. CI runs are dated in UTC.

## Run the check

```
npm ci
npx playwright install chromium
npm test
```

## Licences

The page ships no third-party code, fonts, images or audio. Sound is made with the Web Audio API, reusing the engine from [half-a-song](https://github.com/thatoSM/half-a-song). Testing uses playwright (Apache-2.0).
