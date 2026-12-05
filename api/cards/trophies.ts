import type {VercelRequest, VercelResponse} from '@vercel/node';
import {ACTIVITY_CACHE_SECONDS} from '../../src/const/cache';
import {resolveTheme} from '../../src/const/theme';
import {fetchActivityUser} from '../../src/github-api/activity-graphql';
import {Card} from '../../src/trophy-upstream/card';
import {COLORS} from '../../src/trophy-upstream/theme';
import {GitHubUserAll, UserInfo} from '../../src/trophy-upstream/user_info';
import {handleCard} from '../../src/server/handle-card';
import {withDataCache} from '../../src/utils/data-cache';

// Adapted from ryo-ma/github-profile-trophy. Repository data is limited to public repos.
const TROPHY_QUERY = `query ActivityTrophies($login: String!) {
    user(login: $login) {
        createdAt
        contributionsCollection {
            totalCommitContributions
            totalPullRequestReviewContributions
        }
        organizations(first: 1) { totalCount }
        followers(first: 1) { totalCount }
        openIssues: issues(states: OPEN) { totalCount }
        closedIssues: issues(states: CLOSED) { totalCount }
        pullRequests(first: 1) { totalCount }
        repositories(first: 50, privacy: PUBLIC, ownerAffiliations: OWNER, orderBy: {direction: DESC, field: STARGAZERS}) {
            totalCount
            nodes {
                languages(first: 2, orderBy: {direction: DESC, field: SIZE}) { nodes { name } }
                stargazerCount
                createdAt
            }
        }
    }
}`;

function margin(input: unknown) {
    return typeof input === 'string' && /^\d{1,2}$/.test(input) ? Math.min(Number(input), 32) : 8;
}

function list(input: unknown) {
    return typeof input === 'string' ? input.split(',').map(value => value.trim()) : [];
}

function limit(input: unknown, fallback: number) {
    return typeof input === 'string' && /^[1-8]$/.test(input) ? Number(input) : fallback;
}

export default (req: VercelRequest, res: VercelResponse) =>
    handleCard(req, res, 'trophies_card', async (username, theme, override, token) => {
        const data = await withDataCache(
            `activity:trophies:${username.toLowerCase()}`,
            () => fetchActivityUser<GitHubUserAll>(token, TROPHY_QUERY, {login: username}),
            {freshSeconds: ACTIVITY_CACHE_SECONDS}
        );
        const colors = resolveTheme(theme, override);
        const base = COLORS[theme] || COLORS.tokyonight;
        return new Card(
            list(req.query.title),
            list(req.query.rank),
            limit(req.query.column, 8),
            limit(req.query.row, 1),
            110,
            margin(req.query['margin-w']),
            margin(req.query['margin-h']),
            req.query['no-bg'] === 'true',
            req.query['no-frame'] === 'true'
        ).render(UserInfo.fromCombined(data), {
            ...base,
            BACKGROUND: colors.background,
            TITLE: colors.title,
            TEXT: colors.text,
            ICON_CIRCLE: override.icon ?? base.ICON_CIRCLE,
            NEXT_RANK_BAR: override.chart ?? base.NEXT_RANK_BAR
        });
    });
