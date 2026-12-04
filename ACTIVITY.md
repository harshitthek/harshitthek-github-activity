# Harshit's GitHub Activity cards

The Vercel project serves six SVGs under `/api/cards/`. Select a card on the home page, adjust the options, and choose Update preview. The page generates HTML, Markdown, and direct image links for the GitHub profile README.

| Card | Path under `/api/cards/` | Options |
| --- | --- | --- |
| GitHub stats | `stats` | `hide_logo=true` |
| GitHub streak | `streak` | `hide_border=true`, `ring_color`, `fire_color` |
| Contribution history | `profile-details` | `name=Harshit` |
| Languages by repo | `repos-per-language` | `exclude`, `exclude_repos` |
| Productive time | `productive-time` | `timeZone=Asia/Kolkata`, `exclude_repos` |
| GitHub trophies | `trophies` | `row`, `column`, `title`, `rank`, `no-frame`, `no-bg`, `margin-w`, `margin-h` |

All six cards use Tokyo Night by default on the configured deployment. To change a card, edit its URL in the profile README. Use `theme` for a preset and options such as `title_color=bf91f3`, `text_color=c7d2fe`, or `bg_color=161622` for hex colors. Trophy rank medals retain their theme colors. The streak follows dates returned by the GitHub contribution calendar. Productive time uses Asia/Kolkata in the profile embed.

## Vercel settings

- `ACTIVITY_GITHUB_USER=harshitthek` restricts the deployed endpoints to this profile.
- `GITHUB_TOKEN` authenticates GitHub API requests. Add it as a sensitive production variable. Use a dedicated credential that can read public data and has zero access to private repositories.
- If the secret has a different name, set `ACTIVITY_GITHUB_TOKEN_ENV` to that name. This deployment uses `GitHubActivityCards`. Store the token value in the named secret.
- `ACTIVITY_CACHE_SECONDS` sets the Vercel cache to 60–86400 seconds. The default is 1800, with 24-hour `stale-while-revalidate` and `stale-if-error` CDN fallback. The downstream cache header requests 60 seconds. GitHub's contribution indexing and image proxy can add delay.

## Upstream source

- The base and four summary cards come from [GitHub Profile Summary Cards](https://github.com/vn7n24fzkq/github-profile-summary-cards/tree/a83c680336e7701aa6bb43c3928b4d3e21169e96). See [LICENSE](LICENSE).
- The daily streak calculation adapts [GitHub Readme Streak Stats](https://github.com/DenverCoder1/github-readme-streak-stats/tree/775f8eeae2ff304e8375b24a3c00f717421b48a3). See [its MIT license](LICENSE-github-readme-streak-stats).
- `src/trophy-upstream/` contains renderer code from [GitHub Profile Trophy](https://github.com/ryo-ma/github-profile-trophy/tree/43736b50a82fca73c8df1c81abb40aa03519975c). See [its MIT license](LICENSE-github-profile-trophy).
