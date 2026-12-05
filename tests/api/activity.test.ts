import type {VercelRequest, VercelResponse} from '@vercel/node';
import axios from 'axios';
import MockAdapter from 'axios-mock-adapter';
import {JSDOM} from 'jsdom';
import streak from '../../api/cards/streak';
import trophies from '../../api/cards/trophies';

jest.mock('@vercel/functions', () => ({waitUntil: jest.fn()}));

describe('personal GitHub activity endpoints', () => {
    const originalEnv = process.env;
    let github: InstanceType<typeof MockAdapter>;

    beforeEach(() => {
        process.env = {
            ...originalEnv,
            ACTIVITY_GITHUB_USER: 'harshitthek',
            ACTIVITY_GITHUB_TOKEN_ENV: 'GitHubActivityCards',
            GitHubActivityCards: 'fixture'
        };
        delete process.env.GITHUB_TOKEN;
        github = new MockAdapter(axios, {onNoMatch: 'throwException'});
    });

    afterEach(() => {
        github.restore();
        process.env = originalEnv;
    });

    async function render(handler: typeof streak, query: Record<string, string> = {}) {
        const req = {query, headers: {}} as VercelRequest;
        const res = {
            setHeader: jest.fn(),
            send: jest.fn(),
            status: jest.fn().mockReturnThis()
        };
        await handler(req, res as unknown as VercelResponse);
        return res;
    }

    it('rejects an alternate user without calling GitHub', async () => {
        const res = await render(streak, {username: 'octocat'});
        expect(res.status).toHaveBeenCalledWith(400);
        expect(github.history.post).toHaveLength(0);
    });

    it('returns a themed SVG with the daily streak and a short cache policy', async () => {
        const today = new Date().toISOString().slice(0, 10);
        const days = [{date: today, contributionCount: 3}];
        const user = {
            createdAt: `${today}T00:00:00Z`,
            contributionsCollection: {contributionCalendar: {weeks: [{contributionDays: days}]}}
        };
        github.onPost('https://api.github.com/graphql').reply(200, {data: {user}});
        const res = await render(streak, {
            bg_color: '123456',
            ring_color: 'ff4455',
            fire_color: 'rgb(0,0,0)',
            hide_border: 'true'
        });
        const svg = new JSDOM(res.send.mock.calls[0][0], {contentType: 'image/svg+xml'}).window.document;
        expect(svg.querySelector('title')?.textContent).toBe('GitHub contribution streak');
        expect(svg.querySelector('rect')?.getAttribute('fill')).toBe('#123456');
        expect(svg.querySelector('rect')?.getAttribute('stroke')).toBe('none');
        expect(svg.querySelector('circle')?.getAttribute('stroke')).toBe('#ff4455');
        expect(svg.querySelector('g > path')?.getAttribute('fill')).toBe('#70a5fd');
        expect(svg.querySelector('text[x="247.5"][y="80"]')?.textContent).toBe('1');
        expect(svg.documentElement.textContent).toContain('Current Streak');
        expect(svg.documentElement.textContent).toContain('Present');
        expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'public, max-age=60, must-revalidate');
        expect(res.setHeader).toHaveBeenCalledWith(
            'Vercel-CDN-Cache-Control',
            expect.stringContaining('stale-while-revalidate=86400')
        );
    });

    it('renders a single trophy row using only public repositories in the query', async () => {
        const user = {
            createdAt: '2022-01-01T00:00:00Z',
            contributionsCollection: {
                totalCommitContributions: 300,
                restrictedContributionsCount: 1000,
                totalPullRequestReviewContributions: 40
            },
            organizations: {totalCount: 3},
            followers: {totalCount: 30},
            openIssues: {totalCount: 3},
            closedIssues: {totalCount: 20},
            pullRequests: {totalCount: 50},
            repositories: {totalCount: 0, nodes: []}
        };
        github.onPost('https://api.github.com/graphql').reply(200, {data: {user}});
        const res = await render(trophies, {row: '1', column: '1'});
        const svg = new JSDOM(res.send.mock.calls[0][0], {contentType: 'image/svg+xml'}).window.document;
        expect(svg.documentElement.getAttribute('viewBox')).toBe('0 0 110 110');
        expect(svg.documentElement.children).toHaveLength(1);
        expect(JSON.parse(github.history.post[0].data).query).toContain('privacy: PUBLIC');

        const filtered = await render(trophies, {title: 'Commit,PR,-PR', row: '1', column: '2'});
        const filteredSvg = new JSDOM(filtered.send.mock.calls[0][0], {contentType: 'image/svg+xml'}).window.document;
        expect(filteredSvg.documentElement.children).toHaveLength(1);
        expect(filteredSvg.documentElement.textContent).toContain('300pt');
        expect(filteredSvg.documentElement.textContent).not.toContain('PullRequest');
    });

    it('does not cache a failed GitHub request as a successful card', async () => {
        github.onPost('https://api.github.com/graphql').reply(401);
        const res = await render(trophies);
        expect(res.status).toHaveBeenCalledWith(502);
        expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
        expect(res.setHeader).not.toHaveBeenCalledWith('Vercel-CDN-Cache-Control', expect.any(String));
    });
});
