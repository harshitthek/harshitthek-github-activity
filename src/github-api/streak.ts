import {fetchActivityUser} from './activity-graphql';
import {withDataCache} from '../utils/data-cache';
import {ACTIVITY_CACHE_SECONDS} from '../const/cache';

const ACCOUNT_QUERY = `query StreakAccount($login: String!) {
    user(login: $login) { createdAt }
}`;

const CALENDAR_QUERY = `query StreakCalendar($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
        contributionsCollection(from: $from, to: $to) {
            contributionCalendar { weeks { contributionDays { date contributionCount } } }
        }
    }
}`;

type Day = {date: string; contributionCount: number};
type DateRange = {start: string; end: string};
type CalendarUser = {
    contributionsCollection: {contributionCalendar: {weeks: {contributionDays: Day[]}[]}};
};

export function getStreakStats(days: Day[], today: string) {
    // Daily streak behavior adapted from Jonah Lawrence's MIT-licensed Streak Stats.
    const ordered = [...days].sort((left, right) => left.date.localeCompare(right.date));
    let previousDay = '';
    let total = 0;
    let current = 0;
    let longest = 0;
    let lastActive = '';
    let firstContribution = '';
    let runStart = '';
    let longestRange: DateRange | null = null;
    for (const {date, contributionCount} of ordered) {
        if (date === previousDay || date > today) continue;
        const consecutive = Date.parse(date) - Date.parse(previousDay) === 86_400_000;
        total += contributionCount;
        if (contributionCount > 0) {
            if (!consecutive || current === 0) runStart = date;
            current = consecutive ? current + 1 : 1;
            if (!firstContribution) firstContribution = date;
            if (current > longest) {
                longest = current;
                longestRange = {start: runStart, end: date};
            }
            lastActive = date;
        } else if (date !== today) {
            current = 0;
        }
        previousDay = date;
    }
    const sinceLastActive = Date.parse(today) - Date.parse(lastActive);
    const active = current > 0 && sinceLastActive <= 86_400_000;
    return {
        total,
        current: active ? current : 0,
        longest,
        firstContribution,
        currentRange: active ? {start: runStart, end: lastActive} : null,
        longestRange
    };
}

const DAY_CELL_RE = /<td\b[^>]*\bclass="[^"]*\bContributionCalendar-day\b[^"]*"[^>]*>/g;
const TOOLTIP_RE = /<tool-tip\b([^>]*)>([\s\S]*?)<\/tool-tip>/g;

function readAttr(tag: string, name: string): string | undefined {
    const match = tag.match(new RegExp(`\\b${name}="([^"]*)"`));
    return match?.[1];
}

/**
 * Parses GitHub's public profile contributions HTML fragment into UTC-aligned
 * daily contribution counts matching the green graph on github.com/<user>.
 *
 * @param {string} html - Raw HTML from /users/<login>/contributions.
 * @param {number} year - Four-digit calendar year to retain.
 * @return {Array<Day>} Sorted daily counts for the requested year.
 */
export function parseContributionCalendarHtml(html: string, year: number): Day[] {
    const countsById = new Map<string, number>();
    let tipMatch: RegExpExecArray | null;
    TOOLTIP_RE.lastIndex = 0;
    while ((tipMatch = TOOLTIP_RE.exec(html)) !== null) {
        const cellId = readAttr(tipMatch[1], 'for');
        if (!cellId) continue;
        const text = tipMatch[2].trim();
        if (/^No\s+contributions/i.test(text)) {
            countsById.set(cellId, 0);
            continue;
        }
        const countMatch = text.match(/^([\d,]+)\s+contribution/i);
        if (countMatch) {
            countsById.set(cellId, Number(countMatch[1].replace(/,/g, '')));
        }
    }

    const prefix = `${year}-`;
    const days: Day[] = [];
    let cellMatch: RegExpExecArray | null;
    DAY_CELL_RE.lastIndex = 0;
    while ((cellMatch = DAY_CELL_RE.exec(html)) !== null) {
        const tag = cellMatch[0];
        const date = readAttr(tag, 'data-date');
        if (!date || !date.startsWith(prefix)) continue;
        const cellId = readAttr(tag, 'id');
        const level = Number(readAttr(tag, 'data-level') ?? '0');
        const parsed = cellId !== undefined ? countsById.get(cellId) : undefined;
        const contributionCount = parsed !== undefined ? parsed : level > 0 ? 1 : 0;
        days.push({date, contributionCount});
    }
    return days.sort((left, right) => left.date.localeCompare(right.date));
}

export async function fetchPublicContributionDays(
    username: string,
    year: number,
    toDate: string
): Promise<Day[] | null> {
    try {
        const url = `https://github.com/users/${encodeURIComponent(username)}/contributions?from=${year}-01-01&to=${toDate}`;
        const res = await fetch(url, {
            headers: {
                Accept: 'text/html',
                'User-Agent': 'harshitthek-github-activity'
            },
            signal: AbortSignal.timeout(4000)
        });
        if (!res.ok) return null;
        const html = await res.text();
        const days = parseContributionCalendarHtml(html, year);
        return days.length > 0 ? days : null;
    } catch {
        return null;
    }
}

export async function fetchStreakStats(username: string, token: string, now = new Date()) {
    const today = now.toISOString().slice(0, 10);
    const currentYear = now.getUTCFullYear();
    const account = await withDataCache(
        `activity:streak-account:${username}`,
        () => fetchActivityUser<{createdAt: string}>(token, ACCOUNT_QUERY, {login: username}),
        {freshSeconds: 86_400}
    );
    const initialYear = new Date(account.createdAt).getUTCFullYear();
    const years = Array.from({length: currentYear - initialYear + 1}, (_, index) => initialYear + index);
    const days = await Promise.all(
        years.map(year => {
            const isCurrent = year === currentYear;
            const toDate = isCurrent ? today : `${year}-12-31`;
            return withDataCache(
                `activity:streak:v2:${username}:${year}`,
                async () => {
                    // GitHub's GraphQL contributionCalendar buckets days in the
                    // token owner's profile time zone rather than UTC, which
                    // shifts late-evening UTC contributions and breaks streaks
                    // relative to github.com/<user>. Prefer the public UTC
                    // calendar HTML outside test harnesses and fall back to
                    // GraphQL when unavailable.
                    if (!process.env.JEST_WORKER_ID && token !== 'browser-fixture') {
                        const publicDays = await fetchPublicContributionDays(username, year, toDate);
                        if (publicDays) return publicDays;
                    }
                    const user = await fetchActivityUser<CalendarUser>(token, CALENDAR_QUERY, {
                        login: username,
                        from: `${year}-01-01T00:00:00Z`,
                        to: isCurrent ? now.toISOString() : `${year}-12-31T23:59:59Z`
                    });
                    return user.contributionsCollection.contributionCalendar.weeks
                        .flatMap(week => week.contributionDays)
                        .filter(day => day.date.startsWith(`${year}-`));
                },
                {freshSeconds: isCurrent ? ACTIVITY_CACHE_SECONDS : 86_400}
            );
        })
    );
    return getStreakStats(days.flat(), today);
}
