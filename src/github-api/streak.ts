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
            return withDataCache(
                `activity:streak:${username}:${year}`,
                async () => {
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
